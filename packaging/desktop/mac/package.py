"""Build a private, unsigned unpacked Electron tree from local, pinned inputs only."""
import struct, tarfile, sys
import hashlib, json, os, plistlib, re, shutil, stat, tempfile, zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
from launcher import wrappers
RUNTIMES = {
    "darwin-arm64": "6ccded869a1211225ae94258a0988429fe02aedbdafd979e09fb91c9445a01b3",
    "darwin-x64": "1c1610dd4f2176690ad8b89a4db62f1beef155c05db372bd5c5c4493f5bc3091",
}
NOTICES = {
    'base64-js/LICENSE':'5b37224c080cdcc97c871ada971c224e9926370fe74f11b539aa1cf9f3b1aca1',
    'safe-stable-stringify/LICENSE':'3a6d6de49d284a36c5d271ef0e62eca1838cc460dd7630e3f2c347c8f5b2232a',
    'spacetimedb/LICENSE.txt':'fecd17ec686df05232dcf1a2282e5868e135abaa077b977da6f9c6cf6f2e341c',
}
def require(valid):
    if not valid:
        raise ValueError('unexpected macOS private Solo input')

def read(path, pin=None):
    require(path.is_file() and path.resolve()==path)
    data=path.read_bytes()
    require(not pin or hashlib.sha256(data).hexdigest()==pin)
    return data

# Mac subset of the reviewed Join.3 assembler (643eac1c).
def runtime(root, archive, target, cfg):
    product=cfg['productName']
    links=[]
    with archive.open('rb') as f:
        require(hashlib.file_digest(f,'sha256').hexdigest()==RUNTIMES[target])
        with zipfile.ZipFile(f) as z:
            for entry in z.infolist():
                name=entry.filename
                require(not name.startswith('/') and '..' not in name.split('/'))
                if entry.is_dir() or name in ['resources/default_app.asar','Electron.app/Contents/Resources/default_app.asar']:
                    continue
                p=root/name
                p.parent.mkdir(parents=True,exist_ok=True)
                mode=entry.external_attr>>16
                if stat.S_ISLNK(mode):
                    require(name.startswith('Electron.app/Contents/Frameworks/'))
                    target_path=z.read(entry).decode()
                    require(not os.path.isabs(target_path))
                    links.append((p,target_path))
                else:
                    with z.open(entry) as src,p.open('xb') as dst:
                        shutil.copyfileobj(src,dst)
                    p.chmod(0o755 if mode&0o111 else 0o644)
    for p,link in links:
        p.symlink_to(link)
    name=product
    require(re.fullmatch('[A-Za-z0-9][A-Za-z0-9 -]{1,60}',name) and name.lower()!='electron')
    contents=root/'Electron.app/Contents'
    require(len(links)==14 and all(p.resolve(strict=True).is_relative_to(contents/'Frameworks') for p,_ in links))
    for notice in ['LICENSE','LICENSES.chromium.html']:
        (root/notice).rename(contents/'Resources'/notice)
    for role in [None,'','GPU','Renderer','Plugin']:
        suffix='' if role is None else ' Helper'+(' ('+role+')' if role else '')
        ident=cfg['appId']+('' if role is None else '.helper'+('.'+role.lower() if role else ''))
        exe='Electron'+suffix
        base=contents if role is None else contents/'Frameworks'/(exe+'.app')/'Contents'
        require((base/'MacOS'/exe).stat().st_mode&0o111)
        # ElectronMainDelegate checks the vendor helper paths first. Keep all four.
        if role is None:
            require(not (base/'MacOS'/name).exists())
            (base/'MacOS'/exe).rename(base/'MacOS'/name)
            exe=name
        plist=base/'Info.plist'
        data=plistlib.loads(plist.read_bytes())
        data.update(CFBundleExecutable=exe,CFBundleName=product+suffix,CFBundleDisplayName=product+suffix,
                    CFBundleIdentifier=ident,CFBundleVersion=str(cfg['macBuild']),
                    CFBundleShortVersionString=cfg['version'].split('-')[0])
        plist.write_bytes(plistlib.dumps(data))
    app=root/(product+'.app')
    contents.parent.rename(app)
    return app/'Contents/Resources/app'

DB=json.loads((HERE/'darwin-2.8.3.json').read_text())
CPU={'arm64':0x100000c,'x64':0x1000007}

def digest(file):
    with file.open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()

def native(header,arch):
    require(struct.unpack_from('<II',header)==(0xfeedfacf,CPU[arch]))

def sidecars(archive,arch,helpers):
    pins=DB[arch]
    require(digest(archive)==pins['archive'])
    helpers.mkdir()
    with tarfile.open(archive,'r:gz') as t:
        members=t.getmembers()
        require(len(members)==2 and {m.name for m in members}=={'spacetimedb-cli','spacetimedb-standalone'})
        for m in members:
            require(m.isfile() and m.mode&0o111)
            p=helpers/m.name
            with t.extractfile(m) as src,p.open('xb') as dst:
                shutil.copyfileobj(src,dst)
            require(digest(p)==pins[m.name.split('-')[1]])
            with p.open('rb') as f:
                native(f.read(8),arch)
            p.chmod(0o755)

def put(p,data):
    p.parent.mkdir(parents=True,exist_ok=True)
    with p.open('xb') as f:
        f.write(data)
    p.chmod(0o644)

def populate(root,arch,profile,unity,module,electron,db,notices):
    spec=json.loads(read(profile))
    raw=read(profile.with_name('solo.json'),spec['configSha256'])
    cfg=json.loads(raw)
    web=read(unity/'web.json',spec['webManifestSha256'])
    assets=json.loads(web)['files']
    require(len(assets)==len({r['path'].casefold() for r in assets})==31)
    app=runtime(root,electron,'darwin-'+arch,{**cfg,**spec})
    require(read(root/'version').strip()==b'45.7.0')
    sidecars(db,arch,app.parents[1]/'Helpers')
    package={k:cfg[k] for k in ('name','productName','version')}
    package.update(main='main.cjs',private=True)
    put(app/'package.json',json.dumps(package,indent=2).encode())
    put(app/'solo.json',raw)
    put(app/'web.json',web)
    for name,source in wrappers('darwin-'+arch).items():
        put(app/name,read(source))
    put(app/'sidecar/module.js',read(module,cfg['moduleSha256']))
    for name,pin in NOTICES.items():
        put(app.parent/'notices'/name,read(notices/name,pin))
    for asset in assets:
        file=Path(asset['path'])
        require(not file.is_absolute() and '..' not in file.parts)
        put(app/'web'/file,read(unity/'game'/file,asset['sha256']))
    return app.parents[2],cfg

def archive(bundle,out):
    with zipfile.ZipFile(out,'x',compression=zipfile.ZIP_DEFLATED,compresslevel=3) as z:
        for p in [bundle,*sorted(bundle.rglob('*'))]:
            name=p.relative_to(bundle.parent).as_posix()
            mode=p.lstat().st_mode
            directory=stat.S_ISDIR(mode)
            i=zipfile.ZipInfo(name+('/' if directory else ''))
            i.create_system=3
            i.external_attr=((stat.S_IFDIR|0o755 if directory else mode)<<16) | (16 if directory else 0)
            if stat.S_ISLNK(mode):
                require(p.resolve(strict=True).is_relative_to(bundle/'Contents/Frameworks'))
                z.writestr(i,os.readlink(p))
            elif directory:
                z.writestr(i,b'')
            else:
                require(stat.S_ISREG(mode))
                i.compress_type=zipfile.ZIP_DEFLATED
                with p.open('rb') as src,z.open(i,'w') as dst:
                    shutil.copyfileobj(src,dst)

def verify(zip_path,bundle,cfg,arch):
    expected={p.relative_to(bundle.parent).as_posix():p for p in bundle.rglob('*')
              if p.is_symlink() or p.is_file()}
    files=[]
    with zipfile.ZipFile(zip_path) as z:
        names=z.namelist()
        require(len(names)==len({n.casefold() for n in names}))
        require({n for n in names if not n.endswith('/')}==set(expected))
        links=0
        for name,p in sorted(expected.items()):
            info=z.getinfo(name)
            mode=info.external_attr>>16
            require(mode==p.lstat().st_mode)
            if stat.S_ISLNK(mode):
                require(z.read(info).decode()==os.readlink(p))
                links+=1
            else:
                with z.open(info) as stream:
                    require(hashlib.file_digest(stream,'sha256').hexdigest()==digest(p))
            files.append(dict(path=name,bytes=info.file_size,mode=oct(mode),
                              sha256=hashlib.sha256(z.read(info)).hexdigest() if stat.S_ISLNK(mode) else digest(p)))
        require(links==14)
        base=bundle.name+'/Contents/'
        plists=[n for n in expected if n.endswith('.app/Contents/Info.plist')]
        require(len(plists)==5)
        ids=set()
        def check_exe(name):
            require(z.getinfo(name).external_attr>>16==stat.S_IFREG|0o755)
            with z.open(name) as f:
                native(f.read(8),arch)
        for n in plists:
            p=plistlib.loads(z.read(n))
            ids.add(p['CFBundleIdentifier'])
            check_exe(n[:-10]+'MacOS/'+p['CFBundleExecutable'])
        require(len(ids)==5)
        check_exe(base+'MacOS/'+cfg['productName'])
        for role in ['standalone','cli']:
            check_exe(base+'Helpers/spacetimedb-'+role)
        require(len([n for n in expected if n.startswith(base+'Resources/app/web/')])==31)
    return files

def main(arch,profile,unity,module,electron,db,notices,out):
    require(arch in CPU)
    os.umask(0o077)
    with tempfile.TemporaryDirectory(dir=out) as tmp:
        root=Path(tmp)/'build'
        root.mkdir()
        bundle,cfg=populate(root,arch,profile,unity,module,electron,db,notices)
        z=Path(tmp)/(cfg['productName'].replace(' ','-')+'-'+cfg['version']+'-darwin-'+arch+'.zip')
        archive(bundle,z)
        files=verify(z,bundle,cfg,arch)
        manifest=dict(private=True,publishable=False,nativeTested=False,signedForDistribution=False,
                      architecture=arch,profile=json.loads(read(profile)),game=cfg,
                      electron='45.7.0',electronZip=digest(electron),spacetimedb='2.8.3',
                      runtime=DB[arch],files=files,archive=z.name,sha256=digest(z),bytes=z.stat().st_size)
        inv=z.with_suffix('.json')
        inv.write_text(json.dumps(manifest,indent=2,sort_keys=True)+'\n')
        os.link(z,out/z.name)
        os.link(inv,out/inv.name)
        print(manifest['sha256'],z.name,manifest['bytes'],len(files),'verified files and links')

if __name__=='__main__':
    main(sys.argv[1],*(Path(x).absolute() for x in sys.argv[2:]))
