#!/usr/bin/env python3
# Monta el módulo PapuAdmin v2 (routes/papuadmin_v2.js) en src/app.js. Idempotente.
# Uso:  python3 patch_app_papuadmin_v2.py <raíz-api> [--dry-run]
# Hace copia src/app.js.bak-papuadmin-v2 antes de escribir.
import sys, os, re, shutil
root = sys.argv[1]
dry = '--dry-run' in sys.argv
p = os.path.join(root, 'src/app.js')
s = open(p, encoding='utf8').read()
LINE = "app.use('/api/admin/system/v2', require('./routes/papuadmin_v2'));  // PapuAdmin v2\n"

if "require('./routes/papuadmin_v2')" in s:
    print('app.js ya monta PapuAdmin v2. Sin cambios.')
    sys.exit(0)
if not os.path.exists(os.path.join(root, 'src/routes/papuadmin_v2.js')):
    print('FALTA src/routes/papuadmin_v2.js: cópialo antes.'); sys.exit(1)

anchor = None
for pat in [r"^.*app\.use\(\s*['\"]/api/v4/music['\"].*\n",
            r"^.*app\.use\(\s*controlGuard.*\n",
            r"^.*require\(\s*['\"]\./middleware/control_guard['\"]\s*\).*\n",
            r"^.*app\.use\(\s*express\.json\(.*\n"]:
    m = re.search(pat, s, re.M)
    if m:
        anchor = m; break
if anchor:
    s = s[:anchor.end()] + LINE + s[anchor.end():]
    where = 'después de: ' + anchor.group(0).strip()
else:
    m = re.search(r"^.*(module\.exports\s*=|app\.listen\().*\n", s, re.M)
    if not m:
        print('ANCLA NO ENCONTRADA: no se tocó nada'); sys.exit(1)
    s = s[:m.start()] + LINE + s[m.start():]
    where = 'antes de: ' + m.group(0).strip()

print('app.js: ruta /api/admin/system/v2 montada (' + where + ')')
if dry:
    print('--dry-run: no se escribió nada')
else:
    if not os.path.exists(p + '.bak-papuadmin-v2'):
        shutil.copy(p, p + '.bak-papuadmin-v2')
    open(p, 'w', encoding='utf8').write(s)
    print('Escrito', p, '(copia en app.js.bak-papuadmin-v2)')
