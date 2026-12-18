"""Offline, private paired inputs only. Trust the independently reviewed profile pin, never the output directory."""
import argparse
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parent))
import package_solo as pack
from package_solo import require, check, win, mac, TARGETS, wrappers

CHANNELS = {'browser': ('staging', 'STATIC_VOID_BROWSER'),
            'private-solo': ('private-solo', 'STATIC_VOID_DESKTOP_SOLO')}
PACKAGE = 'Packages/com.brooswit.staticvoid'


def pin(value, label, size=64):
    require(isinstance(value, str) and len(value) == size and re.fullmatch('[0-9a-f]+', value)
            and value != '0'*size, 'missing or invalid pin: ' + label)
    return value


def git(repo, *args):
    return subprocess.check_output(
        ['git', '--no-replace-objects', '-C', repo, *args], timeout=10,
        env={'PATH': '/usr/bin:/bin', 'GIT_CONFIG_NOSYSTEM': '1', 'GIT_CONFIG_GLOBAL': '/dev/null',
             'GIT_NO_LAZY_FETCH': '1', 'GIT_ALLOW_PROTOCOL': ''})


def verify_source(p, engine, game):
    src = p['sources']
    for role, repo in [('engine', engine), ('game', game)]:
        rev = pin(src[role]['commit'], role, 40)
        require(git(repo, 'cat-file', '-t', rev) == b'commit\n', 'not a commit')
        tree, embedded = git(repo, 'rev-parse', rev+'^{tree}', rev+':'+PACKAGE).decode().splitlines()
        require(tree == pin(src[role]['tree'], role+' tree', 40)
                and embedded == pin(src['packageTree'], 'package', 40), 'source or embedded tree')
    raw = git(game, 'show', src['game']['commit']+':staging/static-void-package.lock.json')
    require(win.sha(raw) == pin(src['lockSha256'], 'lock'), 'package lock')
    lock = json.loads(raw)
    require(all(lock[k] == src['engine'][k] for k in ('commit', 'tree')), 'game engine pin')
    rev = src['engine']['commit']
    paths = git(engine, 'ls-tree', '-r', '--name-only', rev, '--', PACKAGE).decode().splitlines()
    require(paths and sorted(paths) == [row['path'] for row in lock['files']], 'package file set')
    for row in lock['files']:
        require(win.sha(git(engine, 'show', rev+':'+row['path'])) == row['sha256'], 'package file')
    # The packaging tools may advance separately; packaged code must not.
    # Engine commits before the packaging/ move kept these wrappers in desktop/solo/.
    home = 'packaging/desktop/' if git(engine, 'ls-tree', '--name-only', rev, '--', 'packaging/desktop') else 'desktop/solo/'
    files = {path for target in TARGETS for path in wrappers(target).values()}
    for path in files:
        name = path.relative_to(Path(__file__).resolve().parent)
        require(mac.read(path) == git(engine, 'show', rev+':'+home+str(name)),
                'wrapper drift: '+str(name))


def policy(a):
    p = json.loads(mac.read(a.profile, pin(a.pin, 'reviewed profile')))
    require(p['schema'] == 'private-solo-pair-v2' and p['publishable'] is False
            and p['targets'] == list(TARGETS) and set(p['outputs']) == set(CHANNELS)
            and (p['unity'], p['electron'], p['spacetimedb']) == ('6000.3.30f1', '45.7.0', '2.8.3'),
            'wrong private profile or matrix')
    for name, pair in CHANNELS.items():
        row = p['outputs'][name]
        require((row['channel'], row['define']) == pair, 'channel or define')
    cfg, w = p['config'], p['windows']
    require(re.fullmatch('[a-z0-9-]{1,63}', cfg['database'])
            and re.fullmatch('[a-z0-9-]+', cfg['name']) and cfg['name'] != 'electron'
            and re.fullmatch('[A-Za-z0-9 -]+', cfg['productName']) and cfg['productName'].lower() != 'electron'
            and re.fullmatch(r'\d+\.\d+\.\d+-solo\.\d+', cfg['version']), 'private identity')
    require(w['target'] == 'win32-x64' and w['moduleSha256'] == cfg['moduleSha256']
            and w['database'] == cfg['database'], 'Windows binding mismatch')
    check(a.module, pin(cfg['moduleSha256'], 'server module'))
    verify_source(p, a.engine, a.game)
    return p


def output(p, name, folder):
    row = p['outputs'][name]
    manifest = json.loads(mac.read(folder/'web.json', pin(row['manifestSha256'], name+' manifest')))
    rows = manifest['files']
    paths = [item['path'] for item in rows]
    require(len(paths) == len(set(map(str.casefold, paths))) == 31 and paths == sorted(paths)
            and win.sha(''.join(n+'\n' for n in paths).encode()) == pin(p['pathsSha256'], 'paths'), 'asset set')
    root = folder/'game'
    require(root.is_dir() and root.resolve() == root, 'game root')
    expected = set(paths)
    for path in paths:
        require(Path(path).as_posix() == path and not Path(path).is_absolute()
                and '..' not in Path(path).parts and '\\' not in path, 'unsafe asset path')
        expected.update(str(d) for d in Path(path).parents if str(d) != '.')
    require({str(f.relative_to(root)) for f in root.rglob('*')} == expected, 'unexpected payload')
    lines, overlay = [], []
    for item in rows:
        path, sha = item['path'], pin(item['sha256'], 'asset')
        check(root/path, sha)
        lines.append(sha+'  '+path+'\n')
        if path.startswith('TemplateData/StaticVoidNetwork/'):
            overlay.append(lines[-1])
    require(len(overlay) == 14 and win.sha(''.join(overlay).encode()) == pin(p['overlaySha256'], 'overlay'),
            'wrong network overlay')
    require(win.sha(''.join(lines).encode()) == manifest['digest'] == pin(row['digest'], name+' digest'),
            'wrong output digest')
    framework = mac.read(root/'Build/out.framework.js')
    for marker in (b'staticvoid://app/index.html?solo=1', b'staticVoidSolo', b'ws://127.0.0.1:3000'):
        require((marker in framework) == (name == 'private-solo'), 'unexpected transport')
    return manifest


def paired(p, folder):
    # All four private targets require the same complete pair. Null is a hold.
    w = p['windows']
    for name, row in p['outputs'].items():
        for key in ('manifestSha256', 'digest'):
            pin(row[key], name+' '+key)
    helper_pin = pin(w['helperSha256'], 'module-bound Windows helper')
    require(p['outputs']['browser']['digest'] != p['outputs']['private-solo']['digest'], 'duplicate output')
    output(p, 'browser', folder/'browser')
    web = output(p, 'private-solo', folder/'private-solo')
    exe = mac.read(folder/'solo-host.exe', helper_pin)
    win.pe(exe)
    # Consistency check only. The reviewed helper digest, not a string search,
    # attests the exact build with the two Go -X linker arguments.
    require(w['database'].encode() in exe and w['moduleSha256'].encode() in exe, 'helper binding')
    return web


def profiles(p, folder):
    # Adapt only the reviewed fields into the original platform packaging contracts.
    # No write to game configuration and no fabricated legacy "frozen" record.
    config = win.encode(p['config'])
    cfg = win.sha(config)
    web = p['outputs']['private-solo']
    manifest = web['manifestSha256']
    engine, game = (p['sources'][r]['commit'] for r in ('engine','game'))
    windows = dict(profile='private-solo-win32-x64-v1', soloSha256=cfg, webAssets=31,
                   webManifest=manifest, webDigest=web['digest'], webEngine=engine,
                   webGame=game, helperSha256=p['windows']['helperSha256'])
    darwin = dict(appId=p['mac']['appId'], macBuild=p['mac']['macBuild'], configSha256=cfg,
                  webManifestSha256=manifest, unityEngine=engine, unityGame=game)
    for name, data in [('solo.json',config), ('windows-solo.json',win.encode(windows)),
                       ('mac-solo.json',win.encode(darwin))]:
        with (folder/name).open('xb') as f:
            f.write(data)
    return windows, dict(config=cfg, webManifest=manifest)


def run(a):
    p = policy(a)
    if a.sources_only:
        require(not any((a.inputs, a.target, a.out, a.electron, a.runtime, a.notices, a.go_notice)),
                'source check cannot consume outputs')
        print('PASS private source and module only:', p['sources']['game']['commit'])
        return
    require(a.inputs and a.target and a.runtime and a.notices and a.electron, 'incomplete private target')
    web = paired(p, a.inputs)
    a.web = a.inputs/'private-solo'
    a.helper = a.inputs/'solo-host.exe' if a.target == 'win32-x64' else None
    with tempfile.TemporaryDirectory() as tmp:
        a.profile = Path(tmp).resolve()/'solo.json'
        windows, spec = profiles(p, a.profile.parent)
        pack.verify_vendor(a, windows)
        pack.emit(a, p['config'], web, spec, dict(profileSha256=a.pin, sources=p['sources'],
                  outputs=p['outputs'], windows=p['windows'], channel='private-solo'))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--pin', required=True, help='independent reviewed profile SHA-256')
    for name in ('profile', 'engine', 'game', 'module'):
        parser.add_argument(name, type=lambda s: Path(s).absolute())
    parser.add_argument('--sources-only', action='store_true')
    parser.add_argument('--target', choices=TARGETS)
    for name in ('inputs', 'electron', 'runtime', 'notices', 'go-notice', 'out'):
        parser.add_argument('--'+name, type=lambda s: Path(s).absolute())
    args = parser.parse_args()
    try:
        run(args)
    except (OSError, KeyError, TypeError, ValueError, subprocess.SubprocessError, zipfile.BadZipFile) as e:
        parser.error(str(e))


if __name__ == '__main__':
    main()
