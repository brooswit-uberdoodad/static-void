"""No real packages, binaries, network, credentials or Electron."""
import io
import json
from pathlib import Path
import re
import sys
import tarfile
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import package_solo as m


class Matrix(unittest.TestCase):
    def test_router(self):
        for target in m.TARGETS:
            files = m.wrappers(target)
            win = target == 'win32-x64'
            mac = target.startswith('darwin-')
            self.assertEqual(files['private-boot.cjs'].parent.name, 'windows' if win else 'desktop')
            self.assertEqual('schema.cjs' in files, not win)
            self.assertEqual('darwin-2.8.3.json' in files, mac)
            if not win:
                self.assertEqual(files['private-runtime.cjs'].parent.name, 'mac' if mac else 'desktop')
            provided = set(files) | {'package.json', 'web.json', 'solo.json'}
            if win:
                provided.add('windows.json')
            for src in files.values():
                if src.suffix == '.cjs':
                    for local in re.findall(r"require\('\./([^']+)'\)", src.read_text()):
                        self.assertIn(local, provided)
        with self.assertRaises(ValueError):
            m.wrappers('win32-arm64')

    def test_cpu_and_bytes(self):
        pe = bytearray(96)
        pe[:2], pe[60], pe[64:70] = b'MZ', 64, b'PE\0\0\x64\x86'
        heads = {'linux-x64':b'\x7fELF\x02\x01'+bytes(12)+b'\x3e\0',
                 'win32-x64':bytes(pe),
                 'darwin-x64':bytes.fromhex('cffaedfe07000001'),
                 'darwin-arm64':bytes.fromhex('cffaedfe0c000001')}
        for target, header in heads.items():
            m.binary(io.BytesIO(header), m.win.sha(header), target)
            with self.assertRaises(ValueError):
                m.binary(io.BytesIO(header+b'x'), m.win.sha(header), target)
            for wrong in heads.keys()-{target}:
                with self.assertRaises(ValueError):
                    m.machine(header, wrong)

    def test_missing_native_dependency(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for target in m.TARGETS:
                a = SimpleNamespace(target=target, runtime=root, helper=None, go_notice=None)
                with self.assertRaises(ValueError):
                    m.native_inputs(a, {})

    def test_linux_envelope(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)/'demo.tar.gz'
            args = SimpleNamespace(target='linux-x64')
            rows = [('app', b'test', 0o755), ('resources/app/main.cjs', b'stub', 0o644)]
            def pack():
                with patch.object(m, 'linux_files', return_value=rows):
                    m.linux_pack(args, dict(productName='Test', moduleSha256='stub'),
                                 dict(digest='stub'), {}, out)
            pack()
            with tarfile.open(out) as z:
                self.assertEqual(z.getmember('Test/app').mode, 0o755)
                self.assertFalse(json.load(z.extractfile('Test/inventory.json'))['publishable'])
            with self.assertRaises(FileExistsError):
                pack()


if __name__ == '__main__':
    unittest.main()
