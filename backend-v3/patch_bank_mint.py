#!/usr/bin/env python3
"""Cierra el agujero de POST /api/bank/mint para no-admins: antes el usuario mandaba `amount` y `pusdDeduct`
por separado y el servidor no comprobaba la tasa (0,01 P-USD podía acuñar cualquier cantidad de PPC).
Ahora, si no es admin, amount tiene que ser exactamente pusdDeduct × 10.000 (pusdDeduct con 2 decimales).
Uso: patch_bank_mint.py <raiz-del-api>   · idempotente · toca solo src/routes/bank.js
"""
import sys, os
MARK = '// v3: tasa fija en mint de usuario'
p = os.path.join(sys.argv[1], 'src/routes/bank.js'); s = open(p, encoding='utf-8').read()
if MARK in s: print('ya aplicado'); sys.exit(0)
anchor = "      const deductAmt = parseFloat(pusdDeduct);\n"
assert s.count(anchor) == 1, 'no encuentro el ancla en /mint'
block = anchor + """      %s
      if (!isNaN(deductAmt) && (Math.abs(deductAmt * 100 - Math.round(deductAmt * 100)) > 1e-6 || amt !== Math.round(deductAmt * 100) * 100)) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'La tasa es 1 P-USD = 10.000 PPC (usa el Exchange)' });
      }
""" % MARK
s = s.replace(anchor, block, 1); open(p, 'w', encoding='utf-8').write(s); print('bank.js parcheado')
