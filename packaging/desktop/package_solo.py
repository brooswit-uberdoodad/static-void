"""Offline private Solo entry. Default is read-only; --out explicitly requests new packaging."""
import argparse
import gzip
import hashlib
import io
import json
import os
from pathlib import Path
import re
import stat
import sys
import tarfile
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parent))
from launcher import TARGETS, wrappers
from mac import package as mac
from windows import package as win

LINUX_ELECTRON = '12d485d751fd7b301898d7186704f8826e639d9d246be12edc7f3bb0090e768d'
LINUX_TOOLS = {
    'spacetimedb-cli': 'e0f306bfa1e5e09c4243b8bc6075a6a390135830c9df600002fc986823c2f32a',
    'spacetimedb-standalone': 'd53ce792f9fa4a6ff3bca3831c67e5451f5fa45f8489e1d4f0f500bb7b15fd44',
}
GO_NOTICE = 'a739b83e49889464462830f3c992b275f5acba9380d859f64bb75d71b18c1e03'


def require(ok, message):
    if not ok:
        raise ValueError(message)


def check(file, pin):
    require(file.is_file() and file.resolve() == file and mac.digest(file) == pin,
            'missing or wrong input: ' + file.name)


def machine(header, target):
    if target == 'linux-x64':
        require(header[:6] == b'\x7fELF\x02\x01' and header[18:20] == b'\x3e\0', 'expected ELF x64')
    elif target == 'win32-x64':
        win.pe(header)
    elif target in TARGETS:
        mac.native(header, target.split('-')[1])
    else:
        raise ValueError('unsupported machine')


def binary(stream, pin, target):
    start = stream.read(4096)
    machine(start, target)
    h = hashlib.sha256(start)
    for block in iter(lambda: stream.read(1048576), b''):
        h.update(block)
    require(h.hexdigest() == pin, 'sidecar digest mismatch')


def native_inputs(a, profile):
    target = a.target
    if target == 'win32-x64':
        require(a.helper and a.go_notice, 'Windows helper and notice required')
        check(a.go_notice, GO_NOTICE)
        check(a.helper, profile['helperSha256'])
        with a.helper.open('rb') as f:
            machine(f.read(4096), target)
        check(a.runtime, win.SERVER)
        with zipfile.ZipFile(a.runtime) as z:
            require(sorted(z.namelist()) == sorted(win.TOOLS), 'wrong Windows pair')
            for name, pin in win.TOOLS.items():
                with z.open(name) as f:
                    binary(f, pin, target)
        return win.ELECTRON, 'electron.exe'
    require(not a.helper and not a.go_notice, 'Windows inputs on a different platform')
    if target == 'linux-x64':
        for name, pin in LINUX_TOOLS.items():
            tool = a.runtime/name
            check(tool, pin)
            with tool.open('rb') as f:
                machine(f.read(4096), target)
        return LINUX_ELECTRON, 'electron'
    arch = target.split('-')[1]
    pins = mac.DB[arch]
    check(a.runtime, pins['archive'])
    expected = {'spacetimedb-cli': pins['cli'], 'spacetimedb-standalone': pins['standalone']}
    with tarfile.open(a.runtime, 'r|gz') as t:
        for m in t:
            require(m.isfile() and m.name in expected and m.mode & 0o111, 'wrong Mac pair')
            binary(t.extractfile(m), expected.pop(m.name), target)
    require(not expected, 'missing Mac tool')
    return mac.RUNTIMES[target], 'Electron.app/Contents/MacOS/Electron'


def preflight(a):
    wrappers(a.target)
    spec = json.loads(a.profile.read_bytes())
    require(spec['channel'] == 'private-solo' and spec['publishable'] is False
            and set(spec['frozen']) == set(TARGETS), 'not a private Solo profile')
    cfg = json.loads(mac.read(a.profile.with_name('solo.json'), spec['config']))
    require(re.fullmatch('[a-z0-9-]+', cfg['name']) and re.fullmatch('[A-Za-z0-9 -]+', cfg['productName'])
            and re.fullmatch('[a-zA-Z0-9.-]+', cfg['version'])
            and 'electron' not in (cfg['name'], cfg['productName'].lower()), 'invalid product')
    check(a.module, cfg['moduleSha256'])
    web = json.loads(mac.read(a.web/'web.json', spec['webManifest']))
    assets = web['files']
    require(len(assets) == len({f['path'].casefold() for f in assets}) == 31, 'Web set mismatch')
    for item in assets:
        p = Path(item['path'])
        require(not p.is_absolute() and '..' not in p.parts, 'invalid Web path')
        check(a.web/'game'/p, item['sha256'])
    win_profile = json.loads(mac.read(a.profile.with_name('windows-solo.json'), spec['windowsProfile']))
    mac_profile = json.loads(mac.read(a.profile.with_name('mac-solo.json'), spec['macProfile']))
    require(win_profile['webManifest'] == mac_profile['webManifestSha256'] == spec['webManifest']
            and win_profile['soloSha256'] == mac_profile['configSha256'] == spec['config']
            and win_profile['webEngine'] == mac_profile['unityEngine'] == spec['frozen']['linux-x64']['engine']
            and win_profile['webGame'] == mac_profile['unityGame'] == spec['frozen']['linux-x64']['game']
            and win_profile['webDigest'] == web['digest'], 'cross-target input mismatch')
    verify_vendor(a, win_profile)
    return cfg, web, spec


def verify_vendor(a, win_profile):
    for name, pin in mac.NOTICES.items():
        check(a.notices/name, pin)
    pin, launcher = native_inputs(a, win_profile)
    check(a.electron, pin)
    with zipfile.ZipFile(a.electron) as vendor:
        require(vendor.read('version').strip() == b'45.7.0', 'wrong Electron')
        with vendor.open(launcher) as f:
            machine(f.read(4096), a.target)

def linux_files(a, cfg, web, spec):
    # Only enumerate known assets; no recursive copy of developer or save directories.
    check(a.electron, LINUX_ELECTRON)
    with zipfile.ZipFile(a.electron) as z:
        for item in z.infolist():
            if item.is_dir() or item.filename == 'resources/default_app.asar':
                continue
            require(stat.S_ISREG(item.external_attr >> 16), 'unexpected vendor entry')
            yield (cfg['name'] if item.filename == 'electron' else item.filename,
                   z.read(item), 0o755 if item.external_attr >> 16 & 0o111 else 0o644)
    app = 'resources/app/'
    pkg = {k: cfg[k] for k in ('name', 'productName', 'version')}
    yield app+'package.json', win.encode(dict(pkg, main='main.cjs', private=True)), 0o600
    yield app+'solo.json', mac.read(a.profile.with_name('solo.json'), spec['config']), 0o644
    yield app+'web.json', mac.read(a.web/'web.json', spec['webManifest']), 0o644
    for name, src in wrappers('linux-x64').items():
        yield app+name, mac.read(src), 0o644
    for name, pin in LINUX_TOOLS.items():
        yield app+'sidecar/'+name, mac.read(a.runtime/name, pin), 0o755
    yield app+'sidecar/module.js', mac.read(a.module, cfg['moduleSha256']), 0o644
    for name, pin in mac.NOTICES.items():
        yield 'notices/'+name, mac.read(a.notices/name, pin), 0o644
    for item in web['files']:
        yield app+'web/'+item['path'], mac.read(a.web/'game'/item['path'], item['sha256']), 0o644


def linux_pack(a, cfg, web, spec, out):
    rows, seen = [], set()
    with out.open('xb') as raw, gzip.GzipFile(fileobj=raw, filename='', mode='wb', mtime=0, compresslevel=3) as gz, \
            tarfile.open(fileobj=gz, mode='w|', format=tarfile.GNU_FORMAT) as tar:
        def add(name, data, mode):
            p = Path(name)
            require(name == p.as_posix() and not p.is_absolute() and '..' not in p.parts
                    and name.casefold() not in seen, 'bad Linux path')
            seen.add(name.casefold())
            ent = tarfile.TarInfo(cfg['productName']+'/'+name)
            ent.mode, ent.size = mode, len(data)
            tar.addfile(ent, io.BytesIO(data))
        for name, data, mode in linux_files(a, cfg, web, spec):
            add(name, data, mode)
            rows.append(dict(path=name, sha256=win.sha(data), bytes=len(data), mode=oct(mode)))
        inventory = dict(private=True, publishable=False, nativeTested=False, platform=a.target,
                         electron='45.7.0', spacetimedb='2.8.3', web=web['digest'],
                         module=cfg['moduleSha256'], files=sorted(rows, key=lambda r: r['path']))
        add('inventory.json', win.encode(inventory), 0o600)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('target', choices=TARGETS)
    for name in ('profile','web','module','electron','runtime','notices'):
        parser.add_argument(name, type=lambda s: Path(s).absolute())
    for name in ('helper','go-notice','out'):
        parser.add_argument('--'+name, type=lambda s: Path(s).absolute())
    a = parser.parse_args()
    cfg, web, spec = preflight(a)
    emit(a, cfg, web, spec)


def emit(a, cfg, web, spec, provenance=None):
    print('PASS', a.target, 'inputs only;', len(web['files']), 'Web;', web['digest'],
          'boot:', wrappers(a.target)['private-boot.cjs'].relative_to(Path(__file__).parent))
    if not a.out:
        return
    os.umask(0o077)
    a.out.mkdir(mode=0o700)  # never reuse a previous output
    stem = cfg['productName'].replace(' ', '-')+'-'+cfg['version']+'-'+a.target
    if a.target == 'linux-x64':
        archive = a.out/(stem+'.tar.gz')
        linux_pack(a, cfg, web, spec, archive)
    elif a.target == 'win32-x64':
        archive = a.out/(stem+'.zip')
        win.pack([a.profile.with_name('windows-solo.json'), a.web, a.electron, a.runtime,
                  a.helper, a.module, a.notices, a.go_notice], archive)
    else:
        archive = a.out/(stem+'.zip')
        mac.main(a.target.split('-')[1], a.profile.with_name('mac-solo.json'),
                 a.web, a.module, a.electron, a.runtime, a.notices, a.out)
    receipt = dict(target=a.target, archive=archive.name, bytes=archive.stat().st_size,
                   sha256=mac.digest(archive), web=web['digest'], module=cfg['moduleSha256'],
                   private=True, publishable=False, nativeTested=False)
    if provenance is not None:
        receipt['provenance'] = provenance
    with (a.out/'candidate.json').open('xb') as f:
        f.write(win.encode(receipt))


if __name__ == '__main__':
    main()
