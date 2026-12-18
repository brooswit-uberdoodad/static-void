"""Static selection: a packaged app only carries its own boot implementation."""
from pathlib import Path

HERE = Path(__file__).resolve().parent
TARGETS = ('linux-x64', 'win32-x64', 'darwin-arm64', 'darwin-x64')

def wrappers(target):
    if target not in TARGETS:
        raise ValueError('unsupported Solo target')
    files = {name: HERE/name for name in ('main.cjs', 'authority.cjs', 'preload.cjs')}
    if target == 'win32-x64':
        files['private-boot.cjs'] = HERE/'windows/boot.cjs'
    else:
        files.update({name: HERE/name for name in
                      ('private-boot.cjs', 'local-child.cjs', 'schema.cjs')})
        if target.startswith('darwin-'):
            files['private-runtime.cjs'] = HERE/'mac/private-runtime.cjs'
            files['darwin-2.8.3.json'] = HERE/'mac/darwin-2.8.3.json'
        else:
            files['private-runtime.cjs'] = HERE/'private-runtime.cjs'
    if not all(p.is_file() and p.resolve() == p for p in files.values()):
        raise ValueError('missing launcher component')
    return files
