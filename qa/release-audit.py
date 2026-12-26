"""Audit a Bublek release ZIP without extracting or printing credentials.
Usage: python qa/release-audit.py ../Bublek-3.1-Telegram.zip
"""
import re,sys,stat,json
from pathlib import Path,PurePosixPath
from zipfile import ZipFile
from hashlib import sha256
src=Path(sys.argv[1])
with ZipFile(src) as z:
    assert z.testzip() is None
    ns=z.namelist();assert len(ns)==len(set(ns)) and all(n.startswith('Iskrik/') for n in ns)
    assert not any(n.lower().startswith('iskrik/docs/previews/iskrik-') for n in ns)
    required=['README.md','CONTRACT-V3.md','package.json','web/art.js','web/app.js','web/wardrobe-catalog.js','qa/custom-flow.mjs','qa/REPORT_V3_RU.md','qa/visual-v3.py','docs/previews/Bublek-3.1-demo.html']
    assert all('Iskrik/'+p in ns for p in required)
    assert 'Бублек'.encode() in z.read('Iskrik/web/index.html')
    assert b'bagel-body' in z.read('Iskrik/web/art.js') and b'bagel-body' in z.read('Iskrik/docs/previews/Bublek-3.1-demo.html')
    migrations=[n for n in ns if n.startswith('Iskrik/supabase/migrations/') and n.endswith('.sql')];assert len(migrations)==5
    assert any('pair_chat.sql' in n for n in migrations) and any('bublek.sql' in n for n in migrations)
    assert json.loads(z.read('Iskrik/package.json'))['version'].startswith('3.1.')
    for f in z.infolist():
        p=PurePosixPath(f.filename);assert not p.is_absolute() and '..' not in p.parts
        assert not stat.S_ISLNK(f.external_attr>>16)
        assert not any(x.lower() in {'.git','node_modules','__pycache__','.branches','.temp'} or x.startswith('.env') and x!='.env.example' for x in p.parts)
        assert not any(x in p.name.lower() for x in ('secret.yml','credentials.json','autogroup','id_rsa','id_ed25519')) and p.suffix.lower() not in {'.pem','.key','.pfx','.sqlite','.log'}
        if p.suffix.lower() in {'.pdf','.png'}:continue
        d=z.read(f)
        assert not re.search(rb'\b[1-9]\d{6,12}:[A-Za-z0-9_-]{35,}\b|\bsb_secret_[A-Za-z0-9_-]{20,}|\bgh[pousr]_[A-Za-z0-9_-]{35,}|-----BEGIN (?:EC |RSA |OPENSSH )?PRIVATE KEY-----',d),p
        if p.parts[1]=='web':assert not re.search(rb'\b(?:BOT_TOKEN|SUPABASE_SERVICE_ROLE_KEY|TELEGRAM_WEBHOOK_SECRET|REMINDER_SECRET)\b',d),p
print(len(ns),'files; 5 migrations; release metadata, CRC, safe names, credentials and client secret patterns checked. SHA-256:',sha256(src.read_bytes()).hexdigest())
