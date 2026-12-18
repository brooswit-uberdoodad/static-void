"""Standalone Windows private Solo matrix row, local approved inputs only."""
from pathlib import Path,PurePosixPath
from hashlib import sha256
import json,os,stat,struct,sys,zipfile

ELECTRON='911cf1d9f6f0af55971f53a3e316b5c22706eaba6c54095f976446932c3cfd82'
SERVER='74d315f7a7752b3ea7f7ca1f0dc31b06f1e1007c044a157fbf207229efb8b00a'
TOOLS={'spacetimedb-cli.exe':'fa9a2f2191690e7cac119ef6c42b81cf5785f5214bfff604964cb0838d470259',
       'spacetimedb-standalone.exe':'e9ab45cc00bbe4e14f43c27e2c7e743d0dbb97986b3be3d8380c6a3576118189'}
NOTICES={'spacetimedb/LICENSE.txt':'fecd17ec686df05232dcf1a2282e5868e135abaa077b977da6f9c6cf6f2e341c',
 'base64-js/LICENSE':'5b37224c080cdcc97c871ada971c224e9926370fe74f11b539aa1cf9f3b1aca1',
 'safe-stable-stringify/LICENSE':'3a6d6de49d284a36c5d271ef0e62eca1838cc460dd7630e3f2c347c8f5b2232a'}
APP='resources/app/'
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
from launcher import wrappers
def require(ok):
    if not ok: raise ValueError('unexpected private Windows input')
def sha(b):return sha256(b).hexdigest()
def encode(d):return (json.dumps(d,sort_keys=True,indent=2)+'\n').encode()
def read(p,h=None):
    require(p.is_file() and p.resolve()==p)
    b=p.read_bytes()
    require(h is None or sha(b)==h)
    return b
def pe(b):
    require(b[:2]==b'MZ')
    off=struct.unpack_from('<I',b,60)[0]
    require(b[off:off+6]==b'PE\0\0\x64\x86')
def inputs(config,web,vendor,server,helper,module,licenses,gocopy):
    profile=json.loads(read(config))
    require(profile['profile']=='private-solo-win32-x64-v1')
    conf=read(config.with_name('solo.json'),profile['soloSha256'])
    cfg=json.loads(conf)
    raw=read(web/'web.json',profile['webManifest'])
    data=json.loads(raw)
    require(len(data['files'])==profile['webAssets'])
    require(sha(''.join(x['sha256']+'  '+x['path']+'\n' for x in data['files']).encode())==data['digest']==profile['webDigest'])
    for f in data['files']:
        yield APP+'web/'+f['path'],read(web/'game'/f['path'],f['sha256'])
    yield APP+'web.json',raw
    yield APP+'solo.json',conf
    yield APP+'windows.json',encode(profile)
    pkg={k:cfg[k] for k in ('name','productName','version')}
    yield APP+'package.json',encode(dict(pkg,main='main.cjs',private=True))
    for name,source in wrappers('win32-x64').items():
        yield APP+name,read(source)
    yield APP+'sidecar/module.js',read(module,cfg['moduleSha256'])
    yield APP+'sidecar/solo-host.exe',read(helper,profile['helperSha256'])
    for name,h in NOTICES.items():yield 'notices/'+name,read(licenses/name,h)
    yield 'notices/go/copyright',read(gocopy,'a739b83e49889464462830f3c992b275f5acba9380d859f64bb75d71b18c1e03')
    for archive,pin in [(server,SERVER),(vendor,ELECTRON)]:
        require(sha(read(archive))==pin)
        with zipfile.ZipFile(archive) as src:
            if pin==SERVER:require(sorted(src.namelist())==sorted(TOOLS))
            else:require(src.read('version').strip()==b'45.7.0')
            for t in src.infolist():
                if t.is_dir() or t.filename=='resources/default_app.asar':continue
                require(not stat.S_ISLNK(t.external_attr>>16))
                b=src.read(t)
                name=t.filename
                if pin==SERVER:
                    require(sha(b)==TOOLS[name])
                    name=APP+'sidecar/'+name
                elif name=='electron.exe':
                    require(sha(b)=='ec4ab5bd768c11b5aa5768faabe122ccd007ebb17718c8280cff4b5c608bbe7e')
                    name=cfg['productName']+'.exe'
                    require(name.lower()!='electron.exe')
                yield name,b

def add(z,name,data,seen):
    p=PurePosixPath(name)
    require(name==p.as_posix() and not p.is_absolute() and '..' not in p.parts and not any(c in name for c in '\\:\n\r'))
    require(name.casefold() not in seen)
    seen.add(name.casefold())
    if name.endswith('.exe'):pe(data)
    entry=zipfile.ZipInfo(name,(1980,1,1,0,0,0))
    entry.external_attr=(stat.S_IFREG|(0o755 if name.endswith('.exe') else 0o644))<<16
    z.writestr(entry,data,compress_type=zipfile.ZIP_DEFLATED,compresslevel=3)
def pack(paths,out):
    os.umask(0o077)
    rows=[];seen=set()
    with zipfile.ZipFile(out,'x') as z:
        for name,data in inputs(*paths):
            add(z,name,data,seen)
            rows.append(dict(path=name,bytes=len(data),sha256=sha(data)))
        add(z,'inventory.json',encode(dict(platform='win32-x64',channel='private-solo',nativeTested=False,
            publishable=False,electron='45.7.0',spacetimedb='2.8.3',runtimeSha256=ELECTRON,
            serverZipSha256=SERVER,files=sorted(rows,key=lambda r:r['path']))),seen)
if __name__=='__main__':
    if len(sys.argv)!=10:sys.exit('package.py CONFIG WEB ELECTRON_ZIP SERVER_ZIP HELPER MODULE SDK_DEPS GO_NOTICE NEW_ZIP')
    paths=[Path(n).absolute() for n in sys.argv[1:]]
    pack(paths[:-1],paths[-1])
