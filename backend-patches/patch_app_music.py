# Monta el módulo de música (routes/music_v4.js) en src/app.js. Idempotente.
# Uso:  python3 patch_app_music.py <raíz-api> [--dry-run]
# Hace copia src/app.js.bak-music antes de escribir. No toca nada de los parches v4.
import sys, os, re, shutil
root = sys.argv[1]
dry = '--dry-run' in sys.argv
p = os.path.join(root, 'src/app.js')
s = open(p, encoding='utf8').read()
LINE = "app.use('/api/v4/music',         require('./routes/music_v4'));  // música desde la PC\n"

if "require('./routes/music_v4')" in s:
    print('app.js ya tiene la ruta de música. Sin cambios.')
    sys.exit(0)
if not os.path.exists(os.path.join(root, 'src/routes/music_v4.js')):
    print('FALTA src/routes/music_v4.js: cópialo antes.'); sys.exit(1)
if not os.path.exists(os.path.join(root, 'src/middleware/auth.js')):
    print('FALTA src/middleware/auth.js'); sys.exit(1)

anchor = None
for pat in [r"^.*app\.use\(\s*['\"]/api/v4/notifications['\"].*\n",
            r"^.*app\.use\(\s*['\"]/api/loans['\"].*\n",
            r"^.*app\.use\(\s*['\"]/api/auth['\"].*\n"]:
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

print('app.js: ruta /api/v4/music montada (' + where + ')')
if dry:
    print('--dry-run: no se escribió nada')
else:
    shutil.copy(p, p + '.bak-music')
    open(p, 'w', encoding='utf8').write(s)
    print('Escrito', p, '(copia en app.js.bak-music)')
