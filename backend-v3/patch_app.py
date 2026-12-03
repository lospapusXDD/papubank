# Parche idempotente de src/app.js.  Uso: python3 patch_app.py <raíz-api> casino|loans
import sys, os
root, which = sys.argv[1], sys.argv[2]
LINES = {
    'casino': "app.use('/api/v3/casino',    require('./routes/casino_v3'));\n",
    'loans':  "app.use('/api/v3/loans',     require('./routes/loans_v3'));\n",
}
p = os.path.join(root, 'src/app.js'); s = open(p, encoding='utf8').read()
line = LINES[which]
if line in s: print('app.js ya tiene', which); sys.exit(0)
a = "app.use('/api/loans',        require('./routes/loans'));\n"
assert s.count(a) == 1, 'ANCLA NO ENCONTRADA en app.js'
s = s.replace(a, a + line); open(p, 'w', encoding='utf8').write(s); print('app.js: montado', which)
