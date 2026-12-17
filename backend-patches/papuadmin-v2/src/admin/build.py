#!/usr/bin/env python3
# Construye admin-app.html v3 a partir del admin-app.html base + piezas pa3.*  (idempotente: se niega si ya tiene pa3)
import sys, re, json, os
D = os.path.dirname(os.path.abspath(__file__))
src, out = sys.argv[1], sys.argv[2]
s = open(src, encoding='utf-8').read()
if 'id="pa3-js"' in s: sys.exit('Ese archivo ya tiene la capa pa3')
P = json.load(open(os.path.join(D, 'pa3.parts.json'), encoding='utf-8'))
rd = lambda f: open(os.path.join(D, f), encoding='utf-8').read()
removed = []

def block(s, marker_id):
    """Devuelve (inicio, fin) del <div ... id="marker_id"> balanceado."""
    i = s.find('id="%s"' % marker_id); assert i > 0, marker_id
    st = s.rfind('<div', 0, i); depth = 0; pos = st
    for m in re.finditer(r'<div\b|</div>', s[st:]):
        depth += 1 if m.group(0) == '<div' else -1
        if depth == 0: return st, st + m.end()
    raise Exception('sin cierre ' + marker_id)

# 1) asistente nuevo en lugar del modal viejo (mismo id: los botones de siempre lo abren)
a, b = block(s, 'modal-voice')
c0 = s.rfind('<!-- MODAL: ASISTENTE DE VOZ', 0, a)
s = s[:c0 if c0 > 0 and a - c0 < 200 else a] + P['asst'].strip() + s[b:]
# 2) cámara rediseñada (mismos ids que usa el código de streaming)
a, b = block(s, 'modal-cam-live'); s = s[:a] + P['cam'].strip() + s[b:]
# 3) quitar funciones falsas o repetidas
for mid, why in [('modal-pairing', 'Pairing de 6 dígitos: solo guardaba el código en el mismo navegador; no vinculaba nada'),
                 ('modal-update', 'Actualización v1.7: texto viejo fijo; los APK siguen en "Compartir App"')]:
    a, b = block(s, mid); s = s[:a] + s[b:]; removed.append(why)
GRID_OUT = {'Usuarios': 'ya está en la barra de secciones', 'Muro / Foro': 'ya está en la barra (Muro)', 'Terminal PC': 'ya está en la barra',
            'APPS &amp; Flatpak': 'ya está en la barra (Apps)', 'APPS & Flatpak': 'ya está en la barra (Apps)', 'Forzar Videos': 'ya está en la barra (TikTok)',
            'Presentación': 'casi igual a Modo Kiosco', 'Actualización': 'info vieja', 'APK Owner': 'repetido: está en Compartir App', 'APK Co-Owner': 'repetido: está en Compartir App',
            'APK Admin': 'repetido: está en Compartir App', 'Pairing 6-digit': 'función falsa'}
def drop_btn(m):
    lbl = re.search(r'class="action-label"[^>]*>([^<]*)<', m.group(0)); l = lbl.group(1).strip() if lbl else ''
    if l in GRID_OUT: removed.append('Botón "%s" del inicio: %s' % (l.replace('&amp;', '&'), GRID_OUT[l])); return ''
    return m.group(0)
s = re.sub(r'[ \t]*<button class="action-btn"[^>]*>[\s\S]*?</button>\n?', drop_btn, s)
# botón del asistente → nuevo
s = re.sub(r'(<button class="action-btn"[^>]*data-keywords="asistente voz[^"]*"[^>]*onclick=")openModal\(\'modal-voice\'\)', r"\1paAsst.open()", s)
s = s.replace('>Asistente Voz</div>', '>Papu IA</div>', 1)
# 4) barra de navegación: grupo Principal con Papu IA, Cámara IA y Ayuda
nav_add = ('<div class="pa-group">Principal</div>\n'
  '      <button class="pa-act" onclick="paToggleMore(false);paAsst.open()">' + P['icons']['mic'].replace('<svg', '<svg class="icon-svg"') + '<span>Papu IA</span><i class="pa-dot" style="background:var(--pa-violet)"></i></button>\n'
  '      <button class="pa-act" onclick="paToggleMore(false);openLiveCamModal()">' + P['icons']['cam'].replace('<svg', '<svg class="icon-svg"') + '<span>Cámara IA</span><i class="pa-dot" style="background:var(--pa-pink)"></i></button>\n'
  '      <button class="pa-act" onclick="paToggleMore(false);paHelp.open()">' + P['icons']['help'].replace('<svg', '<svg class="icon-svg"') + '<span>Ayuda</span><i class="pa-dot" style="background:#a3e635"></i></button>\n      ')
k = s.find('<div class="pa-nav-scroll">'); assert k > 0
k2 = s.find('<div class="pa-group">', k); s = s[:k2] + nav_add + s[k2:]
# 5) Centro rápido arriba del inicio
k = s.find('<div class="page active" id="page-home">'); assert k > 0
k = s.find('>', k) + 1; s = s[:k] + '\n' + P['home'] + s[k:]
# 6) estilos y lógica
s = s.replace('</head>', rd('pa3.css.html') + '</head>', 1)
js = P['extra'] + '<script>window.__PA3_ICONS=' + json.dumps(P['icons']) + ';</' + 'script>\n' + rd('pa3.jsA.html') + rd('pa3.jsB.html') + rd('pa3.jsC.html')
k = s.rfind('</body>'); s = s[:k] + js + s[k:]
open(out, 'w', encoding='utf-8').write(s)
print('OK', out, len(s)); print('QUITADO:'); [print(' -', r) for r in removed]
