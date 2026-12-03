# Parche idempotente de src/app.js.
# Uso: python3 patch_app.py <raíz-api> casino|loans|exchange|stocks|invest|birthdays|eco   (eco = los 4 últimos)
import sys, os
root, which = sys.argv[1], sys.argv[2]
LINES = {
    'casino':    "app.use('/api/v3/casino',    require('./routes/casino_v3'));\n",
    'loans':     "app.use('/api/v3/loans',     require('./routes/loans_v3'));\n",
    'exchange':  "app.use('/api/v3/exchange',  require('./routes/exchange_v3'));\n",
    'stocks':    "app.use('/api/v3/stocks',    require('./routes/stocks_v3'));\n",
    'invest':    "app.use('/api/v3/invest',    require('./routes/invest_v3'));\n",
    'birthdays': "app.use('/api/v3/birthdays', require('./routes/birthdays_v3'));\n",
}
GROUPS = {'eco': ['exchange', 'stocks', 'invest', 'birthdays']}
p = os.path.join(root, 'src/app.js'); s = open(p, encoding='utf8').read()
a = "app.use('/api/loans',        require('./routes/loans'));\n"
assert s.count(a) == 1, 'ANCLA NO ENCONTRADA en app.js'
for w in GROUPS.get(which, [which]):
    line = LINES[w]
    if line in s: print('app.js ya tiene', w); continue
    s = s.replace(a, a + line); a = a  # siempre justo después de /api/loans
    print('app.js: montado', w)
open(p, 'w', encoding='utf8').write(s)
