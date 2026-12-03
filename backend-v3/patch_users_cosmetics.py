#!/usr/bin/env python3
"""Permite nick_color y active_title en PUT /api/users/:nick, validados en el servidor.

Uso: patch_users_cosmetics.py <raiz-del-api>
Idempotente. Toca solo src/routes/users.js.
- nick_color: null/'' lo quita; si no, tiene que ser rainbow|fire|ice|neon|gold y el usuario
  tiene que tener el item nick_<color> en user_inventory (sin vencer).
- active_title: null/'' lo quita; si no, máx. 100 caracteres y el usuario tiene que tener un item
  de tipo title con item_id = <titulo> o title_<titulo> (sin vencer).
- Los admins se saltan la comprobación del inventario, pero no la del formato.
"""
import sys, os

MARK = '// v3: nick_color / active_title validados'
root = sys.argv[1]
p = os.path.join(root, 'src/routes/users.js')
s = open(p, encoding='utf-8').read()
if MARK in s:
    print('ya aplicado'); sys.exit(0)

anchor = "    const allowed = ['avatar',"
assert s.count(anchor) == 1, 'no encuentro la lista allowed'

block = """    %s
    {
      const NICK_COLORS = ['rainbow', 'fire', 'ice', 'neon', 'gold'];
      const owns = async (sql, params) => isAdmin || (await pool.query(sql, params)).rows.length > 0;
      const notExpired = '(expires_at IS NULL OR expires_at > NOW())';
      if (req.body.nickColor !== undefined && req.body.nick_color === undefined) req.body.nick_color = req.body.nickColor;
      if (req.body.activeTitle !== undefined && req.body.active_title === undefined) req.body.active_title = req.body.activeTitle;
      if (req.body.nick_color !== undefined) {
        const c = req.body.nick_color == null ? '' : String(req.body.nick_color).trim().toLowerCase().replace(/^nick_/, '');
        if (!c) req.body.nick_color = null;
        else if (!NICK_COLORS.includes(c)) return res.status(400).json({ error: 'Color de nick inválido' });
        else if (!(await owns(`SELECT 1 FROM user_inventory WHERE LOWER(nick)=LOWER($1) AND item_id=$2 AND ${notExpired} LIMIT 1`, [nick, 'nick_' + c])))
          return res.status(403).json({ error: 'No tienes ese color de nick' });
        else req.body.nick_color = c;
      }
      if (req.body.active_title !== undefined) {
        const t = req.body.active_title == null ? '' : String(req.body.active_title).trim().replace(/^title_/, '');
        if (!t) req.body.active_title = null;
        else if (t.length > 100 || /[<>]/.test(t)) return res.status(400).json({ error: 'Título inválido' });
        else if (!(await owns(`SELECT 1 FROM user_inventory WHERE LOWER(nick)=LOWER($1) AND item_type='title' AND item_id IN ($2, $3) AND ${notExpired} LIMIT 1`, [nick, t, 'title_' + t])))
          return res.status(403).json({ error: 'No tienes ese título' });
        else req.body.active_title = t;
      }
    }

""" % MARK
s = s.replace(anchor, block + anchor, 1)

old = "'profile_anthem', 'profileAnthem'];"
assert s.count(old) == 1, 'no encuentro el final de allowed'
s = s.replace(old, "'profile_anthem', 'profileAnthem', 'nick_color', 'active_title'];", 1)
open(p, 'w', encoding='utf-8').write(s)
print('aplicado')
