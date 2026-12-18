"""Tiny offline pair. No game, live source, DB, native tool or product build."""
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import active_solo as gate
from package_solo import TARGETS, win


class Source(unittest.TestCase):
    def test_mixed_sources(self):
        src = dict(engine=dict(commit='1'*40,tree='a'*40),game=dict(commit='2'*40,tree='b'*40),
                   packageTree='c'*40)
        path = gate.PACKAGE+'/data'
        lock = win.encode(dict(src['engine'],files=[dict(path=path,sha256=win.sha(b'file'))]))
        src['lockSha256'] = win.sha(lock)
        objects = {'1'*40:'a'*40, '2'*40:'b'*40}

        def git(role,cmd,*args):
            if cmd == 'cat-file':
                return b'commit\n'
            if cmd == 'rev-parse':
                return (objects.get(args[0][:40],'d'*40)+'\n'+'c'*40+'\n').encode()
            if cmd == 'ls-tree':
                return path.encode()+b'\n'
            return lock if role=='game' else b'file'

        with patch.object(gate,'git',side_effect=git), patch.object(gate,'wrappers',return_value={}):
            gate.verify_source(dict(sources=src),'engine','game')
            for row,key,bad in [(src['game'],'commit','3'*40),(src['engine'],'tree','f'*40),
                                (src,'packageTree','d'*40),(src,'lockSha256','a'*64)]:
                with patch.dict(row,{key:bad}), self.assertRaises(ValueError):
                    gate.verify_source(dict(sources=src),'engine','game')


    def test_wrapper_home(self):
        src = dict(engine=dict(commit='1'*40,tree='a'*40),game=dict(commit='2'*40,tree='b'*40),
                   packageTree='c'*40)
        path = gate.PACKAGE+'/data'
        lock = win.encode(dict(src['engine'],files=[dict(path=path,sha256=win.sha(b'file'))]))
        src['lockSha256'] = win.sha(lock)
        objects = {'1'*40:'a'*40, '2'*40:'b'*40}
        wrapper = Path(gate.__file__).resolve().parent/'main.cjs'
        for moved in (True, False):
            shown = []

            def git(role,cmd,*args):
                if cmd == 'cat-file':
                    return b'commit\n'
                if cmd == 'rev-parse':
                    return (objects.get(args[0][:40],'d'*40)+'\n'+'c'*40+'\n').encode()
                if cmd == 'ls-tree':
                    if args[-1] == 'packaging/desktop':
                        return b'packaging/desktop\n' if moved else b''
                    return path.encode()+b'\n'
                if role == 'engine' and ':' in args[0] and not args[0].endswith(path):
                    shown.append(args[0].split(':',1)[1])
                    return b'wrapper'
                return lock if role=='game' else b'file'

            with patch.object(gate,'git',side_effect=git), \
                 patch.object(gate,'wrappers',return_value={'main':wrapper}), \
                 patch.object(gate.mac,'read',return_value=b'wrapper'):
                gate.verify_source(dict(sources=src),'engine','game')
            self.assertEqual(shown, ['packaging/desktop/main.cjs' if moved else 'desktop/solo/main.cjs'])

class Active(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.module = self.root/'module.js'
        self.module.write_bytes(b'server')
        self.profile = self.root/'review.json'
        self.hash = win.sha(self.module.read_bytes())
        self.exe = self.root/'solo-host.exe'
        pe = bytearray(80)
        pe[:2], pe[60], pe[64:70] = b'MZ', 64, b'PE\0\0\x64\x86'
        self.exe.write_bytes(pe+b'demo\0'+self.hash.encode())
        src = {name:dict(commit=h*40,tree=t*40) for name,h,t in [('game','a','b'),('engine','c','d')]}
        self.p = dict(schema='private-solo-pair-v2', publishable=False, targets=list(TARGETS),
                      unity='6000.3.30f1', electron='45.7.0', spacetimedb='2.8.3',
                      config=dict(name='demo',productName='Demo',version='0.1.0-solo.2',
                                  moduleSha256=self.hash,database='demo'),
                      mac=dict(appId='example.demo',macBuild=2), sources=src,
                      windows=dict(target='win32-x64',database='demo',moduleSha256=self.hash,
                                   helperSha256=win.sha(self.exe.read_bytes())),outputs={})
        paths = sorted(['Build/out.framework.js','index.html']+[f'Build/file{i}' for i in range(15)]
                       +[f'TemplateData/StaticVoidNetwork/file{i}' for i in range(14)])
        self.p['pathsSha256'] = win.sha(''.join(n+'\n' for n in paths).encode())
        for name,(channel,define) in gate.CHANNELS.items():
            out = self.root/name
            items, lines = [], []
            for n in paths:
                b = n.encode()
                if n.endswith('framework.js') and name=='private-solo':
                    b += b'staticvoid://app/index.html?solo=1 staticVoidSolo ws://127.0.0.1:3000'
                f = out/'game'/n
                f.parent.mkdir(exist_ok=True,parents=True)
                f.write_bytes(b)
                items.append(dict(path=n,sha256=win.sha(b)))
                lines.append(win.sha(b)+'  '+n+'\n')
            digest = win.sha(''.join(lines).encode())
            self.p['overlaySha256'] = win.sha(''.join(l for l in lines if 'StaticVoidNetwork/' in l).encode())
            raw = win.encode(dict(files=items,digest=digest))
            (out/'web.json').write_bytes(raw)
            self.p['outputs'][name] = dict(channel=channel,define=define,digest=digest,manifestSha256=win.sha(raw))
        for obj, key in [(gate,'verify_source'),(gate.pack,'verify_vendor')]:
            mock = patch.object(obj,key)
            mock.start()
            self.addCleanup(mock.stop)

    def invoke(self, target='linux-x64', pin=None):
        data = win.encode(self.p)
        self.profile.write_bytes(data)
        args = ['active_solo.py','--pin',pin or win.sha(data),str(self.profile),'engine','game',str(self.module),
                '--target',target,'--inputs',str(self.root),'--runtime','runtime','--electron','electron',
                '--notices','notices']
        if target=='win32-x64':
            args.extend(['--go-notice','copyright'])
        with patch.object(sys,'argv',args), patch.object(gate.pack,'emit',side_effect=self.inspect) as emit:
            with patch('builtins.print'):
                gate.main()
            emit.assert_called_once()

    def inspect(self, a,cfg,web,spec,provenance):
        self.assertEqual(a.web,self.root/'private-solo')
        self.assertEqual(web['digest'],self.p['outputs']['private-solo']['digest'])
        self.assertEqual(a.helper,self.exe if a.target=='win32-x64' else None)
        self.assertEqual(cfg['moduleSha256'],self.hash)
        self.assertEqual(provenance['sources'],self.p['sources'])
        self.assertEqual(provenance['outputs'],self.p['outputs'])
        self.assertNotIn('frozen',spec)
        windows = json.loads(a.profile.with_name('windows-solo.json').read_bytes())
        mac = json.loads(a.profile.with_name('mac-solo.json').read_bytes())
        self.assertEqual(windows['webGame'],mac['unityGame'])
        self.assertEqual(windows['helperSha256'],self.p['windows']['helperSha256'])
        self.assertEqual(windows['webManifest'],mac['webManifestSha256'])
        self.assertEqual(windows['soloSha256'],win.sha(a.profile.read_bytes()))

    def denied(self, *args, **kwargs):
        with patch.object(gate.argparse.ArgumentParser,'error',side_effect=ValueError) as error:
            with self.assertRaises(ValueError):
                self.invoke(*args,**kwargs)
            error.assert_called_once()

    def test_matrix(self):
        for target in TARGETS:
            self.invoke(target)
        self.denied('linux-arm64')

    def test_review_pin_and_scope(self):
        self.denied(pin='a'*64)
        for key,val in [('publishable',True),('targets',list(TARGETS[:-1])),('schema','private-solo')]:
            with patch.dict(self.p,{key:val}):
                self.denied()
        for key in ('overlaySha256','pathsSha256'):
            with patch.dict(self.p,{key:'a'*64}):
                self.denied()

    def test_holds_all_targets(self):
        for row in self.p['outputs'].values():
            for key,value in [('manifestSha256',None),('digest','bad'),('digest','f'*64),
                              ('define','STATIC_VOID_OTHER'),('channel','production')]:
                with patch.dict(row,{key:value}):
                    self.denied()
        with patch.dict(self.p['windows'],helperSha256=None):
            for target in TARGETS:
                self.denied(target)

    def test_mixed_module_or_helper(self):
        with patch.dict(self.p['windows'],moduleSha256='a'*64):
            self.denied()
        with patch.dict(self.p['windows'],helperSha256='b'*64):
            self.denied()
        self.module.write_bytes(b'old server')
        self.denied()
        self.module.write_bytes(b'server')
        self.exe.write_bytes(self.exe.read_bytes().replace(self.hash.encode(),b'f'*64))
        with patch.dict(self.p['windows'],helperSha256=win.sha(self.exe.read_bytes())):
            self.denied('win32-x64')

    def test_output_confusion_even_with_swapped_hashes(self):
        b, s = self.p['outputs'].values()
        self.assertRaisesRegex(ValueError,'unexpected transport',gate.output,
            dict(self.p,outputs={'browser':s}),'browser',self.root/'private-solo')
        with patch.dict(s,digest=b['digest']):
            self.denied()
        (self.root/'browser/web.json').write_bytes((self.root/'private-solo/web.json').read_bytes())
        self.denied()

    def test_unknown_missing_or_wrong_asset(self):
        root = self.root/'private-solo/game'
        extra = root/'debug.txt'
        extra.write_bytes(b'no')
        self.denied()
        extra.unlink()
        path = root/'Build/file4'
        path.write_bytes(b'old')
        self.denied()
        path.unlink()
        self.denied()
        path.symlink_to(root/'Build/file3')
        self.denied()


if __name__ == '__main__':
    unittest.main()
