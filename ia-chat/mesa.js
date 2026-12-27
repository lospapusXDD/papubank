/* Mesa de las IAs: aquí el dueño aprueba lo que espera su sí y prende o apaga lo que puede hacer cada agente.
 * Usa la sesión de papusbank de este navegador. Todo se pinta con textContent: lo que escriben las IAs nunca se ejecuta. */
(function () {
  'use strict';
  const RAIZ = window.IA_CHAT_API || 'https://papusbank.serveousercontent.com/api', API = RAIZ + '/v4/ia-ops';
  const NOMBRES = { grok: 'Grok Bot', claude: 'Claude', 'bot-extra': 'bot-extra' };
  const PERMISOS = [['leer', 'Leer', 'Consulta las tablas permitidas, los ajustes y el estado'], ['proponer', 'Preparar cambios', 'Prepara cambios en la base, ajustes del bot y anuncios'], ['revisar', 'Revisar al otro', 'Aplica o deshace los cambios en la base que preparó el otro agente']];
  const ESTADOS = { pendiente: 'esperando', aprobado: 'aprobado', en_curso: 'en curso', aplicado: 'aplicado', rechazado: 'rechazado', vencido: 'venció', deshecho: 'deshecho', retirado: 'retirado', fallo: 'falló' };
  const $ = (id) => document.getElementById(id);
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const fecha = (d) => new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(d));
  const dice = (v) => (v === true ? 'sí' : v === false ? 'no' : v == null ? 'vacío' : Array.isArray(v) ? (v.length ? v.join(', ') : 'vacía') : typeof v === 'object' ? JSON.stringify(v) : String(v));
  const nombre = (q) => NOMBRES[q] || q;
  let ocupado = false, relojAviso = null;

  const tok = () => localStorage.getItem('papubank_jwt') || '';
  async function refrescar() {
    const rt = localStorage.getItem('papubank_refresh'); if (!rt) return false;
    try {
      const r = await fetch(RAIZ + '/v4/auth/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: rt }) });
      if (!r.ok) return false; const j = await r.json();
      if (j.accessToken) localStorage.setItem('papubank_jwt', j.accessToken); if (j.refreshToken) localStorage.setItem('papubank_refresh', j.refreshToken);
      return !!j.accessToken;
    } catch (e) { return false; }
  }
  async function api(m, p, b, otra) {
    if (!tok()) throw Object.assign(new Error(), { status: 401 });
    let r; try { r = await fetch(API + p, { method: m, cache: 'no-store', headers: { Authorization: 'Bearer ' + tok(), ...(b ? { 'Content-Type': 'application/json' } : {}) }, body: b ? JSON.stringify(b) : undefined }); }
    catch (e) { throw Object.assign(new Error('No hay conexión con el servidor'), { status: 0 }); }
    if (r.status === 401 && !otra && await refrescar()) return api(m, p, b, true);
    const j = await r.json().catch(() => null);
    if (!r.ok) throw Object.assign(new Error((j && (j.error || j.nota)) || 'Error ' + r.status), { status: r.status });
    return j;
  }
  function aviso(t) { const a = $('aviso'); a.textContent = t; a.hidden = false; clearTimeout(relojAviso); relojAviso = setTimeout(() => { a.hidden = true; }, 6000); }

  async function actuar(boton, fn) {
    if (ocupado) return; ocupado = true; if (boton) boton.disabled = true;
    try { aviso(await fn()); } catch (e) { aviso(e.message || 'No se pudo'); } finally { ocupado = false; await cargar(); }
  }
  function boton(t, cl, fn) { const b = el('button', cl, t); b.type = 'button'; b.onclick = () => actuar(b, fn); return b; }

  function caja(x, vence) {
    const c = el('div', 'caja'), cab = el('div', 'cab');
    cab.append(el('span', 'quien ' + x.agente, nombre(x.agente)), el('span', '', '#' + x.id + ' · ' + fecha(x.created_at)));
    if (x.tipo === 'bd' && x.base === 'sunlit') cab.append(el('span', 'est', 'sunlit'));
    const viejo = x.estado === 'pendiente' && Date.now() - new Date(x.created_at) > vence * 3600000;
    cab.append(el('span', 'est ' + (viejo ? 'vencido' : x.estado), viejo ? 'venció' : x.espera === 'agente' ? 'lo revisa el otro agente' : ESTADOS[x.estado] || x.estado)); c.append(cab, el('div', 'motivo', x.motivo));
    if (x.tipo === 'anuncio') c.append(el('div', 'ayuda', 'Anuncio para el grupo'), el('div', 'texto', x.pedido.texto));
    else {
      const g = el('div', 'dif'); g.append(el('span', 'h', x.tipo === 'ajuste' ? 'Ajuste' : x.pedido.tabla), el('span', 'h', 'Antes'), el('span', 'h', 'Después'));
      const linea = (k, a, d) => g.append(el('span', '', k), el('span', 'a', a), el('span', 'd', d));
      if (x.tipo === 'ajuste') linea(x.pedido.clave, dice(x.pedido.antes), dice(x.pedido.valor));
      else for (const f of x.ejemplo) { const id = Object.values(f.fila).join(' · '); for (const k of Object.keys(f.despues || {})) linea((id ? id + ' · ' : '') + k, f.antes ? dice(f.antes[k]) : 'fila nueva', dice(f.despues[k])); }
      c.append(g); if (x.tipo === 'bd' && x.filas > x.ejemplo.length) c.append(el('div', 'ayuda', 'Son ' + x.filas + ' filas. Aquí ves las primeras ' + x.ejemplo.length + '.'));
    }
    if (x.resuelto_por) c.append(el('div', 'ayuda', nombre(x.resuelto_por) + ' · ' + fecha(x.resuelto_at) + (x.detalle ? ' · ' + x.detalle : ''))); else if (x.detalle) c.append(el('div', 'ayuda', x.detalle));
    const bs = el('div', 'bot'), va = (que) => async () => { const r = await api('POST', '/cambios/' + x.id + '/' + que, {}); return '#' + x.id + ': ' + (ESTADOS[r.estado] || r.estado) + (r.nota ? '. ' + r.nota : ''); };
    if (x.estado === 'pendiente' && !viejo) bs.append(boton('No', '', va('rechazar')), boton(x.tipo === 'anuncio' ? 'Sí, publícalo' : 'Sí, aplícalo', 'si', va('aprobar')));
    else if (x.estado === 'aplicado' && x.tipo !== 'anuncio') bs.append(boton('Deshacer', '', va('deshacer')));
    if (bs.childNodes.length) c.append(bs);
    return c;
  }
  const llenar = (id, hijos, nada) => $(id).replaceChildren(...(hijos.length ? hijos : [el('p', 'nada', nada)]));

  function pintar(p) {
    const fresco = (x) => x.estado === 'pendiente' && Date.now() - new Date(x.created_at) < p.vence_h * 3600000, tuyo = (x) => fresco(x) && x.espera === 'dueno';
    llenar('tuyos', p.cambios.filter(tuyo).map((x) => caja(x, p.vence_h)), 'Nada espera tu sí.');
    llenar('cambios', p.cambios.filter((x) => !tuyo(x)).slice(0, 20).map((x) => caja(x, p.vence_h)), 'Todavía no hay cambios.');
    llenar('accesos', p.agentes.map((a) => {
      const c = el('div', 'caja'); c.append(el('div', 'quien ' + a.name, a.display_name || nombre(a.name)));
      for (const [k, t, ayuda] of PERMISOS) {
        const l = el('label', 'sw'), s = el('span', '', t), i = el('input'); i.type = 'checkbox'; i.checked = !!a[k]; s.append(el('small', '', ayuda)); l.append(s, i); c.append(l);
        i.onchange = () => actuar(i, async () => { const b = Object.fromEntries(PERMISOS.map(([q]) => [q, !!a[q]])); b[k] = i.checked; await api('POST', '/permisos/' + encodeURIComponent(a.name), b); return (a.display_name || nombre(a.name)) + ': ' + t.toLowerCase() + (i.checked ? ' prendido' : ' apagado'); });
      }
      return c;
    }), 'No hay agentes.');
    llenar('ajustes', Object.entries(p.ajustes).map(([k, v]) => { const f = el('div', 'fila'), i = el('span', '', v.descripcion); i.append(el('small', '', k + (v.sensible ? ' · espera tu sí' : '') + (v.cambiado ? ' · lo cambió ' + nombre(v.por) : ''))); f.append(i, el('b', '', dice(v.valor))); return f; }), 'El bot todavía no tiene ajustes en la lista.');
    llenar('bitacora', p.bitacora.slice(0, 30).map((b) => { const f = el('div', 'fila'), i = el('span', '', nombre(b.quien) + ' · ' + b.op); if (b.resumen) i.append(el('small', '', b.resumen.slice(0, 140))); f.append(i, el('b', '', (b.ok ? '' : 'no · ') + fecha(b.created_at))); return f; }), 'Sin movimientos.');
  }
  function puerta(e) {
    const g = $('gate'); g.replaceChildren(); g.className = 'gate err'; g.hidden = false; $('todo').hidden = true;
    if (e.status === 401) { const a = el('a', '', 'Entra a PapusBank'); a.href = '../'; g.append('No has entrado en este navegador. ', a, ' con tu cuenta y vuelve aquí.'); }
    else g.append(e.status === 403 ? 'Esto solo lo ve la cuenta dueña de PapusBank.' : e.status === 404 ? 'El servidor todavía no tiene la mesa instalada.' : e.message);
  }
  async function cargar() {
    if (ocupado) return;
    try { const p = await api('GET', '/panel'); $('gate').hidden = true; $('todo').hidden = false; if (!ocupado) pintar(p); } catch (e) { if ($('todo').hidden || [401, 403].includes(e.status)) puerta(e); else aviso(e.message); }
  }
  cargar(); setInterval(() => { if (!document.hidden) cargar(); }, 20000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) cargar(); });
})();
