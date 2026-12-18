"""No executables invoked; use the same inputs as package.py, without OUT."""
from pathlib import Path
import io,sys,zipfile
sys.path.insert(0,str(Path(__file__).resolve().parent))
from package import add,pe,inputs
def reject(fn):
    try:fn()
    except (ValueError,OSError):return
    raise AssertionError('unexpected admission')
p=[Path(n).absolute() for n in sys.argv[1:]]
assert len(p)==8
for index in [2,3,4,5,7]:
    wrong=p.copy()
    wrong[index]=p[0]
    reject(lambda: sum(len(data) for _,data in inputs(*wrong)))
for n in ['../x','C:/x','/app','app//x','app\\file']:
    reject(lambda:add(None,n,b'',set()))
reject(lambda:add(None,'Main.cjs',b'',{'main.cjs'}))
reject(lambda:pe(b'not PE'))
with zipfile.ZipFile(io.BytesIO(),'w') as f:
    add(f,'ok',b'',set())
print('PASS wrong Electron, runtime ZIP, helper, module, notice, traversal, duplicate and non-PE rejected')
