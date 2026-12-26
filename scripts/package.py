"""Reproducible source archive (Python standard library), without credentials or runtime caches.
Run from the root: python scripts/package.py ../Bublek-3.1-Telegram.zip
"""
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
import hashlib, sys, re
root=Path(__file__).resolve().parents[1]
dst=Path(sys.argv[1] if len(sys.argv)>1 else root.parent/'Bublek-3.1-Telegram.zip').resolve()
tops={'README.md','CONTRACT.md','CONTRACT-V3.md','package.json','.gitignore','.env.example','.github','docs','qa','scripts','supabase','tests','web'}
def expected(p):
 r=p.relative_to(root)
 if r.parts[0] not in tops or p.is_symlink() or not p.is_file():return False
 if r.parts[:2]==('docs','previews') and (p.name.startswith('iskrik-') or p.name=='Iskrik-offline-demo.html'): return False
 if any(x in ('.temp','.branches','.git','node_modules','__pycache__') or (x.startswith('.env') and x!='.env.example') for x in r.parts):return False
 if p.suffix.lower() not in ('.md','.json','.sql','.mjs','.js','.ts','.css','.html','.svg','.png','.pdf','.py','.toml','.yml','.txt','.sh','.example') and p.name!='.gitignore':return False
 return True
files=sorted((p for p in root.rglob('*') if expected(p)),key=lambda p:p.relative_to(root).as_posix())
assert len(files)>25
with ZipFile(dst,'w',compression=ZIP_DEFLATED,compresslevel=9) as z:
 for p in files:
  data=p.read_bytes()
  # Release never contains local paths or real Telegram-like tokens; obvious synthetic QA fixtures are allowed.
  if p.suffix not in ('.png','.pdf'):
   if b'/' + b'workspace/scratch/' in data and p.name!='package.py':raise ValueError('Private workspace path: '+str(p.relative_to(root)))
   if re.search(rb'\b[1-9]\d{6,12}:[A-Za-z0-9_-]{35,}\b',data):raise ValueError('Potential token: '+str(p.relative_to(root)))
  name='Iskrik/'+p.relative_to(root).as_posix();entry=ZipInfo(name,(2026,1,1,0,0,0));entry.compress_type=ZIP_DEFLATED;entry.external_attr=0o100644<<16
  z.writestr(entry,data,compress_type=ZIP_DEFLATED,compresslevel=9)
with ZipFile(dst) as z:
 assert z.testzip() is None
 for p in files:assert z.read('Iskrik/'+p.relative_to(root).as_posix())==p.read_bytes()
print(len(files),'files;',dst.stat().st_size,'bytes; SHA-256',hashlib.sha256(dst.read_bytes()).hexdigest())
