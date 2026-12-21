"""Compare the isolated studio's static responses with the local build."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path
import json,subprocess
origin='https://convene-research-preview.vercel.app/'
def verify(file):
    name=file.relative_to('dist').as_posix()
    data=subprocess.check_output(['curl','--fail','-sS','--max-time','90',origin+name])
    if file.read_bytes()!=data: raise ValueError('Mismatch: '+name)
    return dict(file=name,size=len(data),sha256=sha256(data).hexdigest())
with ThreadPoolExecutor(3) as executor:
    results=list(executor.map(verify,sorted(x for x in Path('dist').rglob('*') if x.is_file())))
print(json.dumps(dict(origin=origin,files=results),indent=2))
