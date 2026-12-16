# Parche idempotente de src/app.js para los módulos v4 (backend-patches).
# Uso:  python3 patch_app_v4.py <raíz-api> [--dry-run]
# Hace copia de seguridad src/app.js.bak-v4 antes de escribir. Falla sin tocar nada si no encuentra las anclas.
import sys, os, re, shutil
root = sys.argv[1]
dry = '--dry-run' in sys.argv
p = os.path.join(root, 'src/app.js')
s = open(p, encoding='utf8').read()
orig = s

# 1) Middlewares que deben ir DESPUÉS del parser JSON y ANTES de las rutas
EARLY = [
    "app.use(require('./middleware/control_guard')());  // v4: blindaje PapuAdmin\n",
    "app.use(require('./routes/auth_v4').denyHashLogin);  // v4: DISABLE_HASH_LOGIN=1\n",
    "app.use('/api/notifications', require('./routes/notifications_v4').restrictLegacyList);  // v4: RESTRICT_NOTIFICATIONS=1\n",
    "app.use('/api/admin', require('./routes/admin_gate_v4').requireAdminPanel);  // v4: ADMIN_PANEL_ENFORCE=1\n",
]
m = re.search(r"^.*app\.use\(\s*express\.json\([^\n]*\n", s, re.M)
assert m, 'ANCLA NO ENCONTRADA: no hay una línea app.use(express.json(...)) en app.js'
first_route = re.search(r"^\s*app\.use\(\s*['\"]/api/", s, re.M)
assert first_route and first_route.start() >= m.end(), 'express.json() debe estar antes de las rutas /api'
ins = ''.join(l for l in EARLY if l not in s)
if ins:
    s = s[:m.end()] + ins + s[m.end():]
    print('app.js: middlewares v4 agregados después de express.json()')
else:
    print('app.js ya tiene los middlewares v4')

# 2) Rutas v4 (junto a las v3)
ROUTES = [
    "app.use('/api/v4/ai',            require('./routes/ai_v4'));\n",
    "app.use('/api/v4/admin-gate',    require('./routes/admin_gate_v4'));\n",
    "app.use('/api/v4/auth',          require('./routes/auth_v4'));\n",
    "app.use('/api/v4/atomic',        require('./routes/atomic_v4'));\n",
    "app.use('/api/v4/vault-ops',     require('./routes/vault_ops_v4'));\n",
    "app.use('/api/v4/notifications', require('./routes/notifications_v4'));\n",
]
a = "app.use('/api/loans',        require('./routes/loans'));\n"
assert s.count(a) == 1, 'ANCLA NO ENCONTRADA: ' + a.strip()
add = ''.join(l for l in ROUTES if l not in s)
if add:
    s = s.replace(a, a + add)
    print('app.js: rutas v4 montadas')
else:
    print('app.js ya tiene las rutas v4')

if s == orig:
    print('Sin cambios.')
elif dry:
    print('--dry-run: no se escribió nada')
else:
    shutil.copy(p, p + '.bak-v4')
    open(p, 'w', encoding='utf8').write(s)
    print('Escrito', p, '(copia en app.js.bak-v4)')
