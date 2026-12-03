# Parche idempotente para src/routes/loans.js: la aprobación admin antigua no toca cuentas con préstamo v2 activo.
import sys, os
p = os.path.join(sys.argv[1], 'src/routes/loans.js'); s = open(p, encoding='utf8').read()
MARK = '// v3: no pisar préstamos v2'
if MARK in s: print('loans.js ya parcheado'); sys.exit(0)
a = "    const loan = loanRow.rows[0];\n"
assert s.count(a) == 1, 'ANCLA NO ENCONTRADA en loans.js'
s = s.replace(a, a + """    """ + MARK + """
    const v2 = await client.query("SELECT 1 FROM loans_v2 WHERE nick=$1 AND status='active' LIMIT 1", [loan.nick]).catch(() => ({ rows: [] }));
    const legacy = await client.query('SELECT loan_active FROM bank_accounts WHERE nick=$1', [loan.nick]);
    if (v2.rows.length || (legacy.rows[0] && legacy.rows[0].loan_active)) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Ese usuario ya tiene un préstamo activo' });
    }
""")
open(p, 'w', encoding='utf8').write(s); print('loans.js parcheado')
