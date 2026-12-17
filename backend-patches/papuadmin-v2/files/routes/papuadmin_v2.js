/**
 * PapuAdmin v2 — Centro rápido + Asistente "Papu IA" con acciones PERMITIDAS (sin shell libre).
 * Va en: src/routes/papuadmin_v2.js   ·  se monta en /api/admin/system/v2 (patch_app_papuadmin_v2.py)
 *
 * Seguridad:
 *  - Toda ruta exige sesión de PapuAdmin (se pregunta al propio GET /api/control/status, como control_guard).
 *  - Nunca se arma un comando de shell con texto del usuario: execFile/spawn con argumentos fijos y validados.
 *  - Lista blanca de acciones. Las riesgosas (cerrar/matar, apagar, reiniciar, instalar, borrar a la papelera,
 *    cambiar ajustes) devuelven needsConfirm y solo corren con POST /assist/confirm (un uso, 2 minutos).
 *  - Bloqueado siempre: sudo, rm -rf, formatear discos, dd, archivos de claves (.ssh, .env, llaves...),
 *    carpetas del sistema y carpetas raíz del usuario.
 *  - Cada acción queda en logs/assistant-actions.log (JSON por línea).
 * Variables opcionales: GROQ_API_KEY (ya existe para PapuBot), PA_ASSIST_MODELS, PA_SERVICE_NAME (def. papusbank),
 *   PA_ASSIST_DRYRUN=1 (pruebas: no ejecuta nada en la PC), PA_ASSIST_LOG.
 */
'use strict';
const express = require('express');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');

const router = express.Router();
const PORT = process.env.PORT || 3001;
const HOME = os.homedir();
const API_ROOT = process.cwd();
const LOG_DIR = path.join(API_ROOT, 'logs');
const ACTION_LOG = process.env.PA_ASSIST_LOG || path.join(LOG_DIR, 'assistant-actions.log');
const DRY = process.env.PA_ASSIST_DRYRUN === '1';
const SERVICE = process.env.PA_SERVICE_NAME || 'papusbank';
const STARTED = Date.now();
const UA = 'PapuAdmin/2 (+home server)';
const dryLog = [];

router.use(express.json({ limit: '64kb' }));

// ── sesión de PapuAdmin ──
const authCache = new Map();
function controlOk(req) {
  if (process.env.PA_TEST_AUTH && req.get('x-control-token') === process.env.PA_TEST_AUTH) return Promise.resolve(true);
  const tok = req.get('x-control-token') || (req.get('authorization') || '').replace(/^Bearer\s+/i, '') || '';
  const cookie = req.get('cookie') || '';
  if (!tok && !/pb_control=/.test(cookie)) return Promise.resolve(false);
  const ck = crypto.createHash('sha256').update(tok + '|' + cookie).digest('hex');
  const c = authCache.get(ck);
  if (c && c.exp > Date.now()) return Promise.resolve(c.ok);
  return new Promise((resolve) => {
    const r = http.request({ host: '127.0.0.1', port: PORT, path: '/api/control/status', method: 'GET', timeout: 4000,
      headers: { cookie, 'x-control-token': tok, authorization: tok ? 'Bearer ' + tok : '' } }, (resp) => {
      resp.resume();
      const ok = resp.statusCode === 200;
      authCache.set(ck, { ok, exp: Date.now() + (ok ? 30000 : 5000) });
      if (authCache.size > 300) authCache.clear();
      resolve(ok);
    });
    r.on('error', () => resolve(false)); r.on('timeout', () => { r.destroy(); resolve(false); });
    r.end();
  });
}
router.use(async (req, res, next) => {
  try { if (await controlOk(req)) return next(); } catch (_) {}
  res.status(401).json({ error: 'Clave de control requerida' });
});

// ── límite simple por IP ──
const hits = new Map();
function limited(req, max) {
  const ip = String((req.headers['x-forwarded-for'] || '').split(',')[0] || req.ip || '').trim();
  const now = Date.now(); let h = hits.get(ip);
  if (!h || h.reset < now) { h = { n: 0, reset: now + 60000 }; hits.set(ip, h); }
  if (hits.size > 500) hits.clear();
  return ++h.n > max;
}
function ipOf(req) { return String((req.headers['x-forwarded-for'] || '').split(',')[0] || req.ip || '').trim(); }

// ── entorno gráfico (el API puede correr sin las variables de la sesión) ──
function guiEnv() {
  const uid = typeof process.getuid === 'function' ? process.getuid() : 1000;
  const run = process.env.XDG_RUNTIME_DIR || '/run/user/' + uid;
  const env = Object.assign({}, process.env, { XDG_RUNTIME_DIR: run });
  if (!env.DBUS_SESSION_BUS_ADDRESS && fs.existsSync(run + '/bus')) env.DBUS_SESSION_BUS_ADDRESS = 'unix:path=' + run + '/bus';
  if (!env.WAYLAND_DISPLAY) { try { const w = fs.readdirSync(run).find((f) => /^wayland-\d+$/.test(f)); if (w) env.WAYLAND_DISPLAY = w; } catch (_) {} }
  if (!env.DISPLAY) env.DISPLAY = ':0';
  if (!env.YDOTOOL_SOCKET) { for (const s of [run + '/.ydotool_socket', '/tmp/.ydotool_socket']) if (fs.existsSync(s)) { env.YDOTOOL_SOCKET = s; break; } }
  return env;
}
const toolCache = { t: 0, m: {} };
const TOOL_NAMES = ['wpctl', 'pactl', 'amixer', 'playerctl', 'ydotool', 'wtype', 'xdotool', 'spectacle', 'grim', 'gnome-screenshot', 'loginctl',
  'brightnessctl', 'gtk-launch', 'kioclient', 'kioclient5', 'gio', 'xdg-open', 'flatpak', 'powerprofilesctl', 'dbus-send', 'pkill', 'systemctl',
  'journalctl', 'df', 'find', 'pm2', 'systemd-run'];
function tools() {
  if (Date.now() - toolCache.t < 60000) return toolCache.m;
  const dirs = String(process.env.PATH || '/usr/bin:/bin').split(':').concat(['/usr/bin', '/usr/local/bin', HOME + '/.local/bin']);
  const m = {};
  for (const n of TOOL_NAMES) { m[n] = dirs.some((d) => { try { fs.accessSync(path.join(d, n), fs.constants.X_OK); return true; } catch (_) { return false; } }); }
  toolCache.t = Date.now(); toolCache.m = m; return m;
}
function has(n) { return !!tools()[n]; }

function run(file, args, opts) {
  opts = opts || {};
  if (DRY && !opts.readOnly) { dryLog.push([file].concat(args).join(' ')); if (dryLog.length > 200) dryLog.shift(); return Promise.resolve({ ok: true, code: 0, stdout: opts.dryOut || '', stderr: '' }); }
  return new Promise((resolve) => {
    cp.execFile(file, args, { timeout: opts.timeout || 8000, maxBuffer: 2 * 1024 * 1024, env: opts.gui === false ? process.env : guiEnv(), windowsHide: true },
      (err, stdout, stderr) => resolve({ ok: !err, code: err ? (err.code || 1) : 0, stdout: String(stdout || ''), stderr: String(stderr || '').slice(0, 500) }));
  });
}
function spawnDetached(file, args) {
  if (DRY) { dryLog.push('[bg] ' + [file].concat(args).join(' ')); return true; }
  try { const c = cp.spawn(file, args, { detached: true, stdio: 'ignore', env: guiEnv() }); c.on('error', () => {}); c.unref(); return true; } catch (_) { return false; }
}
function logAction(entry) {
  try {
    fs.mkdirSync(path.dirname(ACTION_LOG), { recursive: true });
    fs.appendFile(ACTION_LOG, JSON.stringify(Object.assign({ t: new Date().toISOString() }, entry)) + '\n', () => {});
  } catch (_) {}
}
function tailFile(file, lines) {
  try {
    const st = fs.statSync(file); const len = Math.min(st.size, 262144);
    const fd = fs.openSync(file, 'r'); const buf = Buffer.alloc(len); fs.readSync(fd, buf, 0, len, st.size - len); fs.closeSync(fd);
    return buf.toString('utf8').split('\n').filter(Boolean).slice(-lines);
  } catch (_) { return null; }
}
function redact(s) {
  return String(s).replace(/(Bearer\s+)[\w.\-~+/=]+/gi, '$1***')
    .replace(/((?:token|key|password|passwd|clave|secret|mt|jwt)["']?\s*[=:]\s*["']?)[^\s"'&,;]+/gi, '$1***');
}
function getJSON(url, ms) {
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), ms || 8000);
  return fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: ctrl.signal })
    .then((r) => { clearTimeout(t); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .finally(() => clearTimeout(t));
}
function localGet(p, ms) {
  return new Promise((resolve) => {
    const r = http.get({ host: '127.0.0.1', port: p.port || PORT, path: p.path, timeout: ms || 3000 }, (resp) => {
      let d = ''; resp.setEncoding('utf8'); resp.on('data', (c) => { if (d.length < 200000) d += c; });
      resp.on('end', () => { let j = null; try { j = JSON.parse(d); } catch (_) {} resolve({ status: resp.statusCode, json: j }); });
    });
    r.on('error', () => resolve({ status: 0 })); r.on('timeout', () => { r.destroy(); resolve({ status: 0 }); });
  });
}
function norm(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[¿?¡!.,;:]+/g, ' ').replace(/\s+/g, ' ').trim(); }

// ── reglas de seguridad ──
const BLOCK_TEXT = [/\bsudo\b/i, /\bsu\s+-/i, /\brm\s+-[a-z]*[rf]/i, /\bmkfs/i, /\bdd\s+if=/i, /\bwipefs\b/i, /\bshred\b/i, /\b(fdisk|parted|gdisk)\b/i,
  /:\(\)\s*\{/, /chmod\s+-R\s+777/i, />\s*\/dev\/(sd|nvme|mmc)/i, /\bformat(ea|ear|ees|ee)?\b.*\b(disco|particion|usb|ssd|nvme)/i, /\bchown\s+-R\b/i, /curl[^|]*\|\s*(ba)?sh/i];
const SENSITIVE_PATH = [/\/\.ssh(\/|$)/, /\/\.gnupg(\/|$)/, /(^|\/)\.env(\.|$)/, /\.(pem|key|p12|pfx|kdbx|gpg)$/i, /id_(rsa|ed25519|ecdsa|dsa)/, /\/\.password-store/,
  /kwallet|keyring/i, /\/(key4\.db|logins\.json|cookies(\.sqlite)?)$/i, /\/\.config\/(google-chrome|BraveSoftware|chromium|discord)\//i, /(^|\/)(shadow|passwd|sudoers)$/,
  /(credential|secret|token|contrase|password)/i];
const PROTECTED_DIRS = ['Documentos', 'Documents', 'Descargas', 'Downloads', 'Escritorio', 'Desktop', 'Imágenes', 'Pictures', 'Música', 'Music', 'Vídeos', 'Videos',
  'Público', 'Public', 'Plantillas', 'Templates', '.config', '.local', '.cache', '.gemini', 'papusbank-media', 'papubank-push'];
const PROTECTED_PROCS = ['systemd', 'init', 'kwin_wayland', 'kwin_x11', 'kwin', 'plasmashell', 'sddm', 'xwayland', 'Xwayland', 'Xorg', 'sshd', 'ssh', 'pipewire',
  'wireplumber', 'dbus-daemon', 'dbus-broker', 'node', 'pm2', 'ngrok', 'cloudflared', 'tailscaled', 'wg', 'NetworkManager', 'polkitd', 'login', 'bash', 'zsh', 'fish'];
function blockedText(t) { return BLOCK_TEXT.some((r) => r.test(t)); }
function safeHomePath(p, forDelete) {
  if (typeof p !== 'string' || !p || p.length > 500 || p.includes('\0')) return { ok: false, why: 'Ruta inválida' };
  let real; try { real = fs.realpathSync(p.replace(/^~(?=\/|$)/, HOME)); } catch (_) { return { ok: false, why: 'No encontré ese archivo' }; }
  if (!(real === HOME || real.startsWith(HOME + '/'))) return { ok: false, why: 'Solo puedo tocar archivos dentro de tu carpeta personal' };
  if (SENSITIVE_PATH.some((r) => r.test(real))) return { ok: false, why: 'Ese archivo es sensible (claves o credenciales); está bloqueado' };
  const rel = path.relative(HOME, real);
  if (real === HOME || PROTECTED_DIRS.includes(rel)) return { ok: false, why: 'Esa es una carpeta principal; está protegida' };
  if (forDelete) {
    if (real === API_ROOT || real.startsWith(API_ROOT + '/') || API_ROOT.startsWith(real + '/')) return { ok: false, why: 'Eso es parte del servidor de PapusBank; está protegido' };
    if (rel.startsWith('.')) return { ok: false, why: 'Los archivos ocultos de configuración están protegidos' };
  }
  return { ok: true, path: real };
}

// ── teclas permitidas (ydotool usa códigos de linux/input-event-codes.h) ──
const KEYS = { enter: [28, 'Return'], escape: [1, 'Escape'], tab: [15, 'Tab'], backspace: [14, 'BackSpace'], space: [57, 'space'], up: [103, 'Up'], down: [108, 'Down'],
  left: [105, 'Left'], right: [106, 'Right'], pageup: [104, 'Prior'], pagedown: [109, 'Next'], home: [102, 'Home'], end: [107, 'End'], f5: [63, 'F5'], f11: [87, 'F11'],
  delete: [111, 'Delete'], alt: [56, 'alt'], ctrl: [29, 'ctrl'], shift: [42, 'shift'], super: [125, 'super'], f4: [62, 'F4'], c: [46, 'c'], v: [47, 'v'], z: [44, 'z'],
  a: [30, 'a'], t: [20, 't'], w: [17, 'w'], d: [32, 'd'], l: [38, 'l'], r: [19, 'r'], plus: [13, 'plus'], minus: [12, 'minus'] };
const KEY_ALIASES = { intro: 'enter', entrar: 'enter', esc: 'escape', escape: 'escape', borrar: 'backspace', retroceso: 'backspace', espacio: 'space', arriba: 'up',
  abajo: 'down', izquierda: 'left', derecha: 'right', suprimir: 'delete', inicio: 'home', fin: 'end', tabulador: 'tab' };
const COMBOS = { copiar: ['ctrl', 'c'], pegar: ['ctrl', 'v'], deshacer: ['ctrl', 'z'], 'seleccionar todo': ['ctrl', 'a'], 'nueva pestana': ['ctrl', 't'],
  'cerrar pestana': ['ctrl', 'w'], recargar: ['f5'], 'pantalla completa': ['f11'], zoom: ['ctrl', 'plus'], 'alejar': ['ctrl', 'minus'] };
async function pressKeys(keys) {
  if (!keys.length || keys.some((k) => !KEYS[k])) return { ok: false, say: 'Esa tecla no está permitida.' };
  if (has('ydotool')) {
    const seq = keys.map((k) => KEYS[k][0] + ':1').concat(keys.slice().reverse().map((k) => KEYS[k][0] + ':0'));
    const r = await run('ydotool', ['key'].concat(seq)); if (r.ok) return { ok: true };
  }
  if (has('wtype')) {
    const mods = keys.slice(0, -1), last = keys[keys.length - 1]; const a = [];
    mods.forEach((m) => a.push('-M', KEYS[m][1])); a.push('-k', KEYS[last][1]); mods.slice().reverse().forEach((m) => a.push('-m', KEYS[m][1]));
    const r = await run('wtype', a); if (r.ok) return { ok: true };
  }
  if (has('xdotool')) { const r = await run('xdotool', ['key', '--', keys.map((k) => KEYS[k][1]).join('+')]); if (r.ok) return { ok: true }; }
  return { ok: false, say: 'No pude presionar teclas: falta ydotool (con ydotoold), wtype o xdotool en la PC.' };
}
async function kwinShortcut(name) {
  if (!has('dbus-send')) return false;
  const r = await run('dbus-send', ['--session', '--dest=org.kde.kglobalaccel', '--type=method_call', '/component/kwin', 'org.kde.kglobalaccel.Component.invokeShortcut', 'string:' + name]);
  return r.ok;
}

// ── apps instaladas (.desktop) ──
const appCache = { t: 0, list: [] };
const APP_DIRS = ['/usr/share/applications', '/usr/local/share/applications', HOME + '/.local/share/applications', '/var/lib/flatpak/exports/share/applications',
  HOME + '/.local/share/flatpak/exports/share/applications'];
function listApps() {
  if (Date.now() - appCache.t < 300000 && appCache.list.length) return appCache.list;
  const out = []; const seen = new Set();
  for (const d of APP_DIRS) {
    let files = []; try { files = fs.readdirSync(d).filter((f) => f.endsWith('.desktop')); } catch (_) { continue; }
    for (const f of files) {
      if (seen.has(f)) continue;
      let txt = ''; try { txt = fs.readFileSync(path.join(d, f), 'utf8').split(/\n\[(?!Desktop Entry)/)[0]; } catch (_) { continue; }
      if (/^(NoDisplay|Hidden)=true/m.test(txt) || !/^Type=Application/m.test(txt)) continue;
      const g = (k) => { const m = txt.match(new RegExp('^' + k.replace(/[[\]]/g, '\\$&') + '=(.*)$', 'm')); return m ? m[1].trim() : ''; };
      const name = g('Name[es]') || g('Name'); const exec = g('Exec');
      if (!name || !exec) continue;
      seen.add(f);
      out.push({ id: f.replace(/\.desktop$/, ''), file: path.join(d, f), name, generic: g('GenericName[es]') || g('GenericName'), keywords: g('Keywords[es]') + ';' + g('Keywords'), exec });
    }
  }
  appCache.t = Date.now(); appCache.list = out.sort((a, b) => a.name.localeCompare(b.name)); return out;
}
const APP_ALIASES = { navegador: ['brave', 'firefox', 'chrome', 'chromium', 'zen'], internet: ['brave', 'firefox', 'chrome'], 'explorador de archivos': ['dolphin', 'nautilus', 'thunar'],
  archivos: ['dolphin', 'nautilus', 'thunar'], carpetas: ['dolphin', 'nautilus'], terminal: ['konsole', 'kitty', 'alacritty', 'gnome-terminal', 'foot'], consola: ['konsole', 'kitty'],
  calculadora: ['kcalc', 'calculator', 'qalculate'], editor: ['kate', 'code', 'gedit', 'kwrite'], 'editor de codigo': ['code', 'vscodium', 'kate'], musica: ['spotify', 'elisa'],
  ajustes: ['systemsettings', 'gnome-control-center'], configuracion: ['systemsettings'], 'tienda': ['discover', 'gnome-software'], monitor: ['plasma-systemmonitor', 'ksysguard'] };
function findApp(q) {
  const n = norm(q).replace(/^(el|la|los|las|un|una|app|aplicacion|programa)\s+/, '');
  if (!n) return null;
  const apps = listApps(); let best = null, bs = 0;
  const alias = APP_ALIASES[n] || [];
  for (const a of apps) {
    const an = norm(a.name), id = norm(a.id); let s = 0;
    if (an === n) s = 100; else if (an.startsWith(n)) s = 85; else if (id.split('.').pop() === n) s = 82; else if (an.includes(n)) s = 70; else if (id.includes(n)) s = 60;
    else if (norm(a.generic).includes(n)) s = 45; else if (norm(a.keywords).split(';').includes(n)) s = 40;
    alias.forEach((al, i) => { if (id.includes(al) || an.includes(al)) s = Math.max(s, 90 - i); });
    if (s > bs) { bs = s; best = a; }
  }
  return bs >= 40 ? best : null;
}
async function launchApp(a) {
  if (has('gtk-launch') && spawnDetached('gtk-launch', [a.id])) return true;
  for (const k of ['kioclient', 'kioclient5']) if (has(k) && spawnDetached(k, ['exec', a.file])) return true;
  if (has('gio') && spawnDetached('gio', ['launch', a.file])) return true;
  const parts = (a.exec.replace(/%[fFuUdDnNickvm]/g, '').match(/"[^"]*"|\S+/g) || []).map((s) => s.replace(/^"|"$/g, ''));
  return parts.length ? spawnDetached(parts[0], parts.slice(1)) : false;
}
function procNameOk(n) { return typeof n === 'string' && /^[\w.+-]{2,40}$/.test(n) && !PROTECTED_PROCS.includes(n); }

// ── sitios web conocidos ──
const SITES = { youtube: 'https://www.youtube.com', google: 'https://www.google.com', gmail: 'https://mail.google.com', correo: 'https://mail.google.com',
  whatsapp: 'https://web.whatsapp.com', facebook: 'https://www.facebook.com', instagram: 'https://www.instagram.com', tiktok: 'https://www.tiktok.com',
  netflix: 'https://www.netflix.com', github: 'https://github.com', twitch: 'https://www.twitch.tv', x: 'https://x.com', twitter: 'https://x.com',
  spotify: 'https://open.spotify.com', discord: 'https://discord.com/app', papubank: 'https://lospapusxdd.github.io/papubank/', 'mapas': 'https://maps.google.com',
  'google maps': 'https://maps.google.com', chatgpt: 'https://chatgpt.com', wikipedia: 'https://es.wikipedia.org', amazon: 'https://www.amazon.com', reddit: 'https://www.reddit.com' };
function siteUrl(q) {
  const n = norm(q).replace(/^(la |el )?(pagina|web|sitio)( de)? /, '').replace(/\s+(punto|\.)\s*com$/, '.com');
  if (SITES[n]) return SITES[n];
  if (/^https?:\/\/[^\s]{3,1900}$/i.test(q.trim())) return q.trim();
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(n)) return 'https://' + n;
  return null;
}
async function openUrl(url) {
  if (!/^https?:\/\//i.test(url) || url.length > 2000) return false;
  if (has('xdg-open') && spawnDetached('xdg-open', [url])) return true;
  if (has('kioclient') && spawnDetached('kioclient', ['exec', url])) return true;
  return has('gio') && spawnDetached('gio', ['open', url]);
}

// ── habilidades de información: hora, clima, fútbol ──
const geoCache = new Map();
async function geocode(place) {
  const k = norm(place); if (!k) return null;
  if (geoCache.has(k)) return geoCache.get(k);
  const j = await getJSON('https://geocoding-api.open-meteo.com/v1/search?count=1&language=es&format=json&name=' + encodeURIComponent(place.slice(0, 80)), 7000);
  const r = j && j.results && j.results[0];
  const v = r ? { name: r.name, country: r.country || '', admin: r.admin1 || '', lat: r.latitude, lon: r.longitude, tz: r.timezone } : null;
  geoCache.set(k, v); if (geoCache.size > 300) geoCache.clear();
  return v;
}
function fmtTime(tz, d) {
  d = d || new Date();
  const t = new Intl.DateTimeFormat('es-CO', { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true }).format(d);
  const day = new Intl.DateTimeFormat('es-CO', { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long' }).format(d);
  return { t, day };
}
const LOCAL_TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Bogota';
async function skillTime(place) {
  if (!place || /^(aqui|aca|colombia|bogota|mi casa)$/.test(norm(place))) {
    const f = fmtTime(LOCAL_TZ); return { ok: true, say: 'Son las ' + f.t + ', ' + f.day + '.', card: { type: 'time', place: 'Aquí (' + LOCAL_TZ + ')', time: f.t, day: f.day, tz: LOCAL_TZ } };
  }
  let g; try { g = await geocode(place); } catch (e) { return { ok: false, say: 'No pude buscar ese lugar ahora (sin conexión con el servicio de mapas).' }; }
  if (!g || !g.tz) return { ok: false, say: 'No encontré "' + place + '". Prueba con el nombre de la ciudad.' };
  const f = fmtTime(g.tz), here = fmtTime(LOCAL_TZ);
  const label = g.name + (g.country && g.country !== g.name ? ', ' + g.country : '');
  return { ok: true, say: 'En ' + label + ' son las ' + f.t + ' (' + f.day + '). Aquí son las ' + String(here.t).replace(/\.$/, '') + '.', card: { type: 'time', place: label, time: f.t, day: f.day, tz: g.tz } };
}
const WMO = { 0: 'despejado', 1: 'casi despejado', 2: 'parcialmente nublado', 3: 'nublado', 45: 'con niebla', 48: 'con niebla helada', 51: 'con llovizna débil', 53: 'con llovizna',
  55: 'con llovizna fuerte', 56: 'con llovizna helada', 57: 'con llovizna helada', 61: 'con lluvia débil', 63: 'con lluvia', 65: 'con lluvia fuerte', 66: 'con lluvia helada', 67: 'con lluvia helada',
  71: 'con nieve débil', 73: 'con nieve', 75: 'con nevada fuerte', 77: 'con granizo fino', 80: 'con chubascos', 81: 'con chubascos', 82: 'con chubascos fuertes', 85: 'con nieve', 86: 'con nieve fuerte',
  95: 'con tormenta', 96: 'con tormenta y granizo', 99: 'con tormenta fuerte y granizo' };
async function skillWeather(place) {
  let g;
  try { g = await geocode(place || 'Bogotá'); } catch (_) { return { ok: false, say: 'No pude consultar el clima ahora (el servicio no responde).' }; }
  if (!g) return { ok: false, say: 'No encontré "' + place + '".' };
  let j;
  try {
    j = await getJSON('https://api.open-meteo.com/v1/forecast?latitude=' + g.lat + '&longitude=' + g.lon +
      '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code&timezone=auto&forecast_days=2', 8000);
  } catch (_) { return { ok: false, say: 'El servicio del clima no respondió. Intenta en un rato.' }; }
  const c = j.current || {}, d = j.daily || {};
  const label = g.name + (g.country && g.country !== g.name ? ', ' + g.country : '');
  const desc = WMO[c.weather_code] || '';
  const say = 'En ' + label + ' hace ' + Math.round(c.temperature_2m) + ' grados, ' + desc + '. Sensación de ' + Math.round(c.apparent_temperature) + '. Hoy entre ' +
    Math.round(d.temperature_2m_min && d.temperature_2m_min[0]) + ' y ' + Math.round(d.temperature_2m_max && d.temperature_2m_max[0]) + ' grados' +
    (d.precipitation_probability_max && d.precipitation_probability_max[0] != null ? ', con ' + d.precipitation_probability_max[0] + '% de probabilidad de lluvia.' : '.');
  return { ok: true, say, card: { type: 'weather', place: label, temp: c.temperature_2m, feels: c.apparent_temperature, humidity: c.relative_humidity_2m, wind: c.wind_speed_10m,
    code: c.weather_code, desc, isDay: c.is_day, min: d.temperature_2m_min && d.temperature_2m_min[0], max: d.temperature_2m_max && d.temperature_2m_max[0],
    rain: d.precipitation_probability_max && d.precipitation_probability_max[0], tomorrow: d.temperature_2m_max ? { min: d.temperature_2m_min[1], max: d.temperature_2m_max[1], desc: WMO[d.weather_code && d.weather_code[1]] || '' } : null } };
}
// Fútbol: ESPN (marcadores en vivo/hoy, sin clave) + TheSportsDB (clave pública de prueba 123) para próximo/último partido.
const LEAGUES = ['col.1', 'eng.1', 'esp.1', 'ita.1', 'ger.1', 'fra.1', 'uefa.champions', 'conmebol.libertadores', 'conmebol.sudamericana', 'mex.1', 'arg.1', 'bra.1', 'usa.1', 'fifa.world', 'uefa.europa'];
const LEAGUE_ALIASES = { 'liga betplay': 'col.1', 'liga colombiana': 'col.1', colombia: 'col.1', premier: 'eng.1', 'premier league': 'eng.1', inglaterra: 'eng.1', laliga: 'esp.1', 'la liga': 'esp.1',
  espana: 'esp.1', 'serie a': 'ita.1', italia: 'ita.1', bundesliga: 'ger.1', alemania: 'ger.1', 'ligue 1': 'fra.1', francia: 'fra.1', champions: 'uefa.champions', 'champions league': 'uefa.champions',
  libertadores: 'conmebol.libertadores', sudamericana: 'conmebol.sudamericana', 'liga mx': 'mex.1', mexico: 'mex.1', argentina: 'arg.1', brasil: 'bra.1', mls: 'usa.1', mundial: 'fifa.world', 'europa league': 'uefa.europa' };
const sbCache = new Map();
async function scoreboard(lg) {
  const c = sbCache.get(lg); if (c && c.exp > Date.now()) return c.v;
  const j = await getJSON('https://site.api.espn.com/apis/site/v2/sports/soccer/' + lg + '/scoreboard', 7000);
  const v = (j.events || []).map((e) => {
    const comp = (e.competitions || [])[0] || {}; const cs = comp.competitors || [];
    const home = cs.find((x) => x.homeAway === 'home') || cs[0] || {}, away = cs.find((x) => x.homeAway === 'away') || cs[1] || {};
    const st = (e.status && e.status.type) || {};
    return { league: lg, leagueName: (j.leagues && j.leagues[0] && j.leagues[0].name) || lg, date: e.date, state: st.state, detail: st.shortDetail || st.detail || '',
      home: (home.team && home.team.displayName) || '?', away: (away.team && away.team.displayName) || '?', hs: home.score, as: away.score, clock: (e.status && e.status.displayClock) || '' };
  });
  sbCache.set(lg, { v, exp: Date.now() + 60000 }); if (sbCache.size > 40) sbCache.clear();
  return v;
}
function matchLine(m) {
  const when = new Intl.DateTimeFormat('es-CO', { timeZone: LOCAL_TZ, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(m.date));
  if (m.state === 'in') return m.home + ' ' + m.hs + ' - ' + m.as + ' ' + m.away + ' (en vivo, ' + m.detail + ')';
  if (m.state === 'post') return m.home + ' ' + m.hs + ' - ' + m.as + ' ' + m.away + ' (final)';
  return m.home + ' vs ' + m.away + ' (' + when + ')';
}
async function skillFootball(team, league) {
  const lgKey = league ? (LEAGUE_ALIASES[norm(league)] || (LEAGUES.includes(league) ? league : null)) : null;
  if (!team && lgKey) {
    try {
      const ms = await scoreboard(lgKey);
      if (!ms.length) return { ok: true, say: 'No hay partidos programados hoy en esa liga.', card: { type: 'football', title: lgKey, matches: [] } };
      return { ok: true, say: ms.slice(0, 4).map(matchLine).join('. ') + '.', card: { type: 'football', title: ms[0].leagueName, matches: ms.slice(0, 10) } };
    } catch (_) { return { ok: false, say: 'La fuente de resultados no responde ahora mismo. Intenta en un rato.' }; }
  }
  if (!team) return { ok: false, say: 'Dime de qué equipo o liga quieres saber. Por ejemplo: "partido de Millonarios" o "resultados de la Premier".' };
  const nt = norm(team);
  // 1) ¿está jugando hoy? (ESPN)
  let espnOk = false;
  try {
    const lists = await Promise.allSettled((lgKey ? [lgKey] : LEAGUES).map(scoreboard));
    const all = []; lists.forEach((r) => { if (r.status === 'fulfilled') { espnOk = true; all.push.apply(all, r.value); } });
    const hit = all.filter((m) => norm(m.home).includes(nt) || norm(m.away).includes(nt));
    const live = hit.find((m) => m.state === 'in') || hit.find((m) => m.state === 'pre') || hit.find((m) => m.state === 'post');
    if (live) return { ok: true, say: matchLine(live) + '.', card: { type: 'football', title: live.leagueName, matches: hit.slice(0, 5) } };
  } catch (_) {}
  // 2) próximo y último partido (TheSportsDB)
  try {
    const s = await getJSON('https://www.thesportsdb.com/api/v1/json/123/searchteams.php?t=' + encodeURIComponent(team.slice(0, 60)), 7000);
    const t = (s.teams || []).find((x) => x.strSport === 'Soccer') || (s.teams || [])[0];
    if (!t) return { ok: false, say: 'No encontré el equipo "' + team + '".' };
    const [nx, ls] = await Promise.allSettled([getJSON('https://www.thesportsdb.com/api/v1/json/123/eventsnext.php?id=' + t.idTeam, 7000),
      getJSON('https://www.thesportsdb.com/api/v1/json/123/eventslast.php?id=' + t.idTeam, 7000)]);
    const toM = (e, state) => ({ league: e.strLeague, leagueName: e.strLeague, date: (e.strTimestamp ? e.strTimestamp + (/Z|[+-]\d\d:?\d\d$/.test(e.strTimestamp) ? '' : 'Z') : e.dateEvent),
      state, detail: '', home: e.strHomeTeam, away: e.strAwayTeam, hs: e.intHomeScore, as: e.intAwayScore });
    const next = nx.status === 'fulfilled' && nx.value && nx.value.events ? nx.value.events.filter((e) => norm(e.strHomeTeam + ' ' + e.strAwayTeam).includes(norm(t.strTeam))).map((e) => toM(e, 'pre'))[0] : null;
    const last = ls.status === 'fulfilled' && ls.value && ls.value.results ? toM(ls.value.results[0], 'post') : null;
    const parts = [];
    if (last) parts.push('Último: ' + matchLine(last)); if (next) parts.push('Próximo: ' + matchLine(next));
    if (!parts.length) return { ok: false, say: 'No encontré partidos recientes de ' + t.strTeam + '.' };
    return { ok: true, say: t.strTeam + '. ' + parts.join('. ') + '.', card: { type: 'football', title: t.strTeam + (t.strLeague ? ' · ' + t.strLeague : ''), matches: [last, next].filter(Boolean) } };
  } catch (_) {
    return { ok: false, say: espnOk ? 'No encontré partidos de ese equipo hoy y la otra fuente no responde.' : 'Las fuentes de resultados no responden ahora mismo. Intenta en un rato.' };
  }
}

// ── estado del sistema / panel ──
async function diskInfo() {
  const r = await run('df', ['-P', '-k', '/', HOME], { readOnly: true, gui: false, timeout: 4000 });
  const seen = new Set();
  return r.stdout.split('\n').slice(1).filter(Boolean).map((l) => l.split(/\s+/)).filter((p) => p.length >= 6 && !seen.has(p[5]) && seen.add(p[5]))
    .map((p) => ({ mount: p[5], sizeGB: +(p[1] / 1048576).toFixed(1), usedGB: +(p[2] / 1048576).toFixed(1), freeGB: +(p[3] / 1048576).toFixed(1), pct: parseInt(p[4], 10) }));
}
function readNum(f) { try { return parseFloat(fs.readFileSync(f, 'utf8')); } catch (_) { return NaN; } }
function sysBasics() {
  let bat = null; try { const b = fs.readdirSync('/sys/class/power_supply').find((x) => /^BAT/.test(x)); if (b) bat = readNum('/sys/class/power_supply/' + b + '/capacity'); } catch (_) {}
  let temp = null; try { fs.readdirSync('/sys/class/thermal').filter((x) => /^thermal_zone/.test(x)).forEach((z) => { const v = readNum('/sys/class/thermal/' + z + '/temp') / 1000; if (v > 0 && v < 130 && (temp == null || v > temp)) temp = Math.round(v); }); } catch (_) {}
  const cpus = os.cpus().length || 1;
  return { host: os.hostname(), uptimeSec: Math.round(os.uptime()), load: os.loadavg().map((x) => +x.toFixed(2)), cpus, cpuPct: Math.min(100, Math.round(os.loadavg()[0] / cpus * 100)),
    mem: { totalGB: +(os.totalmem() / 1073741824).toFixed(1), usedGB: +((os.totalmem() - os.freemem()) / 1073741824).toFixed(1), pct: Math.round((1 - os.freemem() / os.totalmem()) * 100) },
    battery: isNaN(bat) ? null : bat, tempC: temp };
}
function procScan() {
  const found = { serveo: false, ngrok: false, cloudflared: false, tailscale: false };
  try {
    for (const pid of fs.readdirSync('/proc')) {
      if (!/^\d+$/.test(pid)) continue;
      let cmd = ''; try { cmd = fs.readFileSync('/proc/' + pid + '/cmdline', 'utf8').replace(/\0/g, ' '); } catch (_) { continue; }
      if (/serveo/.test(cmd)) found.serveo = true; if (/\bngrok\b/.test(cmd)) found.ngrok = true; if (/cloudflared/.test(cmd)) found.cloudflared = true; if (/tailscaled/.test(cmd)) found.tailscale = true;
    }
  } catch (_) {}
  try { if (fs.readdirSync('/sys/class/net').includes('serveo0')) found.serveo = true; } catch (_) {}
  return found;
}
function runMode() {
  if (process.env.pm_id !== undefined) return { mode: 'pm2', name: process.env.name || String(process.env.pm_id) };
  let cg = ''; try { cg = fs.readFileSync('/proc/self/cgroup', 'utf8'); } catch (_) {}
  const u = cg.match(/user@\d+\.service\/(?:.*\/)?([^/\n]+\.service)\s*$/m);
  if (u && process.env.INVOCATION_ID) return { mode: 'systemd-user', unit: u[1] };
  const s = cg.match(/system\.slice\/([^/\n]+\.service)\s*$/m);
  if (s && process.env.INVOCATION_ID) return { mode: 'systemd-system', unit: s[1] };
  return { mode: 'node' };
}
let ovCache = { t: 0, v: null };
async function overview() {
  if (ovCache.v && Date.now() - ovCache.t < 5000) return ovCache.v;
  const [disk, music, ngrokApi] = await Promise.all([diskInfo().catch(() => []), localGet({ path: '/api/v4/music/health' }, 2500), localGet({ port: 4040, path: '/api/tunnels' }, 1200)]);
  const pr = procScan();
  const ngrokUrl = ngrokApi.json && ngrokApi.json.tunnels && ngrokApi.json.tunnels[0] ? ngrokApi.json.tunnels[0].public_url : null;
  const mu = process.memoryUsage();
  const v = { time: new Date().toISOString(), sys: sysBasics(), disk,
    api: { pid: process.pid, procUptimeSec: Math.round(process.uptime()), rssMB: Math.round(mu.rss / 1048576), node: process.version, run: runMode() },
    tunnel: { serveo: pr.serveo, ngrok: pr.ngrok, ngrokUrl, cloudflared: pr.cloudflared, tailscale: pr.tailscale },
    music: music.status === 200 ? Object.assign({ ok: true }, music.json || {}) : { ok: false, status: music.status },
    tools: tools(), dry: DRY };
  ovCache = { t: Date.now(), v }; return v;
}

// ── reiniciar el API de la misma forma en que corre ──
function restartApi() {
  const m = runMode();
  const later = (fn) => setTimeout(fn, 1500);
  if (DRY) { dryLog.push('[restart] ' + m.mode); return { ok: true, mode: m.mode, message: 'Simulado (modo prueba)' }; }
  if (m.mode === 'pm2') { later(() => spawnDetached('pm2', ['restart', m.name])); return { ok: true, mode: 'pm2', message: 'Reiniciando con pm2 (' + m.name + ')' }; }
  if (m.mode === 'systemd-user') {
    if (has('systemd-run')) later(() => spawnDetached('systemd-run', ['--user', '--collect', '--on-active=1', 'systemctl', '--user', 'restart', m.unit]));
    else later(() => spawnDetached('systemctl', ['--user', 'restart', m.unit]));
    return { ok: true, mode: m.mode, message: 'Reiniciando el servicio ' + m.unit };
  }
  if (m.mode === 'systemd-system') { later(() => process.exit(1)); return { ok: true, mode: m.mode, message: 'Saliendo para que systemd lo vuelva a levantar (' + m.unit + ')' }; }
  // proceso node normal: un ayudante separado espera, lo detiene y lo vuelve a lanzar igual (mismo comando, carpeta y variables)
  const logf = path.join(LOG_DIR, 'server-restart.log');
  try { fs.mkdirSync(LOG_DIR, { recursive: true }); } catch (_) {}
  const script = 'sleep 1; kill "$1"; for i in $(seq 1 20); do kill -0 "$1" 2>/dev/null || break; sleep 0.5; done; kill -9 "$1" 2>/dev/null; sleep 1; cd "$2" || exit 1; shift 3; exec "$@"';
  try {
    const out = fs.openSync(logf, 'a');
    const c = cp.spawn('setsid', ['sh', '-c', script, 'sh', String(process.pid), process.cwd(), logf, process.execPath].concat(process.argv.slice(1)),
      { detached: true, stdio: ['ignore', out, out], env: process.env });
    c.on('error', () => {}); c.unref();
  } catch (e) { return { ok: false, mode: 'node', message: 'No pude programar el reinicio: ' + e.message }; }
  return { ok: true, mode: 'node', message: 'Reiniciando el proceso node (vuelve en unos segundos)' };
}

// ── acciones del asistente (lista blanca) ──
const pending = new Map();
let lastFiles = [];
const A = {};
function act(name, risk, desc, fn, summary) { A[name] = { risk, desc, run: fn, summary: summary || (() => desc) }; }

act('ayuda', 'safe', 'Explicar qué puede hacer el asistente', async () => ({ ok: true, say: 'Puedo: decirte la hora o el clima de cualquier ciudad, resultados de fútbol, abrir apps y páginas, subir o bajar el volumen, pausar o cambiar la música, escribir lo que me dictes, presionar teclas, cambiar de ventana, mostrar el escritorio, tomar capturas, bloquear la pantalla, buscar archivos y decirte cómo está la PC. Para cerrar programas, apagar o reiniciar, instalar o borrar algo te pido confirmación.' }));
act('hora', 'safe', 'Hora local o de cualquier ciudad', (a) => skillTime(a.lugar));
act('clima', 'safe', 'Clima/temperatura de cualquier ciudad', (a) => skillWeather(a.lugar));
act('futbol', 'safe', 'Partido o resultados de un equipo o liga', (a) => skillFootball(a.equipo, a.liga));
act('estado_pc', 'safe', 'CPU, RAM, disco, batería, temperatura', async () => {
  const s = sysBasics(), d = await diskInfo().catch(() => []); const root = d[0];
  return { ok: true, say: 'CPU al ' + s.cpuPct + '%, RAM ' + s.mem.usedGB + ' de ' + s.mem.totalGB + ' GB' + (root ? ', disco con ' + root.freeGB + ' GB libres (' + root.pct + '% usado)' : '') +
    (s.tempC ? ', temperatura ' + s.tempC + ' grados' : '') + (s.battery != null ? ', batería ' + s.battery + '%' : '') + '.', card: { type: 'system', sys: s, disk: d } };
});
act('estado_servidor', 'safe', 'Estado del API, túnel y música', async () => {
  const o = await overview();
  const t = o.tunnel; const tun = [t.serveo && 'Serveo', t.ngrok && 'ngrok', t.cloudflared && 'Cloudflare', t.tailscale && 'Tailscale'].filter(Boolean).join(', ') || 'ninguno';
  return { ok: true, say: 'El API lleva ' + Math.round(o.api.procUptimeSec / 60) + ' minutos encendido y usa ' + o.api.rssMB + ' MB. Túneles activos: ' + tun + '. Música: ' + (o.music.ok ? 'funcionando' : 'sin respuesta') + '.', card: { type: 'overview', o } };
});
act('abrir_app', 'safe', 'Abrir una aplicación instalada', async (a) => {
  const app = findApp(a.nombre || ''); if (!app) return { ok: false, say: 'No encontré una app llamada "' + (a.nombre || '') + '".' };
  return (await launchApp(app)) ? { ok: true, say: 'Abriendo ' + app.name + '.' } : { ok: false, say: 'No pude abrir ' + app.name + '.' };
});
act('abrir_web', 'safe', 'Abrir una página web', async (a) => {
  const u = siteUrl(a.sitio || a.url || ''); if (!u) return { ok: false, say: 'No reconocí esa página.' };
  return (await openUrl(u)) ? { ok: true, say: 'Abriendo ' + u.replace(/^https?:\/\/(www\.)?/, '') + '.' } : { ok: false, say: 'No pude abrir el navegador en la PC.' };
});
act('buscar_web', 'safe', 'Buscar en Google', async (a) => { const q = String(a.q || '').slice(0, 200); if (!q) return { ok: false, say: '¿Qué busco?' };
  return (await openUrl('https://www.google.com/search?q=' + encodeURIComponent(q))) ? { ok: true, say: 'Buscando "' + q + '" en Google.' } : { ok: false, say: 'No pude abrir el navegador.' }; });
act('youtube', 'safe', 'Buscar/poner algo en YouTube', async (a) => { const q = String(a.q || '').slice(0, 200); if (!q) return { ok: false, say: '¿Qué pongo en YouTube?' };
  return (await openUrl('https://www.youtube.com/results?search_query=' + encodeURIComponent(q))) ? { ok: true, say: 'Buscando "' + q + '" en YouTube.' } : { ok: false, say: 'No pude abrir el navegador.' }; });
act('volumen', 'safe', 'Subir, bajar, fijar o silenciar el volumen', async (a) => {
  const op = a.op; const n = Math.max(0, Math.min(150, parseInt(a.valor, 10) || 0));
  if (has('wpctl')) {
    const sink = '@DEFAULT_AUDIO_SINK@'; let r;
    if (op === 'set') r = await run('wpctl', ['set-volume', '-l', '1.5', sink, n + '%']);
    else if (op === 'up') r = await run('wpctl', ['set-volume', '-l', '1.5', sink, '10%+']);
    else if (op === 'down') r = await run('wpctl', ['set-volume', sink, '10%-']);
    else if (op === 'mute') r = await run('wpctl', ['set-mute', sink, '1']);
    else if (op === 'unmute') r = await run('wpctl', ['set-mute', sink, '0']);
    else return { ok: false, say: 'No entendí qué hacer con el volumen.' };
    if (r.ok) { const g = await run('wpctl', ['get-volume', sink], { readOnly: true, dryOut: 'Volume: 0.50' }); const m = g.stdout.match(/([\d.]+)/);
      return { ok: true, say: op === 'mute' ? 'Silenciado.' : op === 'unmute' ? 'Sonido activado.' : 'Volumen al ' + (m ? Math.round(parseFloat(m[1]) * 100) : n) + '%.' }; }
  }
  if (has('pactl')) {
    const s = '@DEFAULT_SINK@'; const args = op === 'set' ? ['set-sink-volume', s, n + '%'] : op === 'up' ? ['set-sink-volume', s, '+10%'] : op === 'down' ? ['set-sink-volume', s, '-10%'] :
      op === 'mute' ? ['set-sink-mute', s, '1'] : op === 'unmute' ? ['set-sink-mute', s, '0'] : null;
    if (args && (await run('pactl', args)).ok) return { ok: true, say: 'Listo, volumen ajustado.' };
  }
  return { ok: false, say: 'No pude cambiar el volumen (falta wpctl o pactl).' };
});
act('media', 'safe', 'Pausar, reanudar, siguiente o anterior canción', async (a) => {
  const map = { play: 'play', pause: 'pause', toggle: 'play-pause', next: 'next', prev: 'previous', stop: 'stop' }; const c = map[a.op];
  if (!c) return { ok: false, say: 'No entendí.' };
  if (!has('playerctl')) return { ok: false, say: 'Falta playerctl en la PC para controlar la música.' };
  const r = await run('playerctl', [c]); if (!r.ok) return { ok: false, say: 'No hay ningún reproductor abierto.' };
  const info = await run('playerctl', ['metadata', '--format', '{{artist}} - {{title}}'], { readOnly: true });
  return { ok: true, say: ({ play: 'Reproduciendo', pause: 'Pausado', 'play-pause': 'Listo', next: 'Siguiente canción', previous: 'Canción anterior', stop: 'Detenido' })[c] + (info.ok && info.stdout.trim() && c !== 'pause' ? ': ' + info.stdout.trim() : '') + '.' };
});
act('brillo', 'safe', 'Brillo de la pantalla', async (a) => { const n = Math.max(5, Math.min(100, parseInt(a.valor, 10) || 50));
  if (!has('brightnessctl')) return { ok: false, say: 'Falta brightnessctl para cambiar el brillo.' };
  return (await run('brightnessctl', ['set', n + '%'])).ok ? { ok: true, say: 'Brillo al ' + n + '%.' } : { ok: false, say: 'No pude cambiar el brillo.' }; });
act('escribir', 'safe', 'Escribir (dictar) texto en la ventana activa', async (a) => {
  const t = String(a.texto || '').replace(/[\r\n]+/g, ' ').slice(0, 600); if (!t.trim()) return { ok: false, say: '¿Qué escribo?' };
  if (blockedText(t)) return { ok: false, blocked: true, say: 'Eso parece un comando peligroso; no lo escribo.' };
  for (const [tool, args] of [['ydotool', ['type', '--', t]], ['wtype', ['--', t]], ['xdotool', ['type', '--delay', '8', '--', t]]]) if (has(tool) && (await run(tool, args, { timeout: 30000 })).ok) return { ok: true, say: 'Escrito.' };
  return { ok: false, say: 'No pude escribir: falta ydotool (con ydotoold), wtype o xdotool.' };
});
act('tecla', 'safe', 'Presionar una tecla o atajo permitido', async (a) => {
  let keys = Array.isArray(a.teclas) ? a.teclas.map((k) => KEY_ALIASES[norm(k)] || norm(k)) : [];
  if (!keys.length && a.atajo && COMBOS[norm(a.atajo)]) keys = COMBOS[norm(a.atajo)];
  if (keys.includes('f4') && keys.includes('alt')) return { ok: false, say: 'Para cerrar ventanas usa "cierra la ventana" (pide confirmación).' };
  const r = await pressKeys(keys); return r.ok ? { ok: true, say: 'Listo.' } : r;
});
act('cambiar_ventana', 'safe', 'Pasar a la siguiente ventana', async () => (await kwinShortcut('Walk Through Windows')) || (await pressKeys(['alt', 'tab'])).ok ? { ok: true, say: 'Cambié de ventana.' } : { ok: false, say: 'No pude cambiar de ventana.' });
act('escritorio', 'safe', 'Mostrar el escritorio', async () => (await kwinShortcut('Show Desktop')) || (await pressKeys(['super', 'd'])).ok ? { ok: true, say: 'Mostrando el escritorio.' } : { ok: false, say: 'No pude mostrar el escritorio.' });
act('vista_general', 'safe', 'Ver todas las ventanas', async () => (await kwinShortcut('Overview')) ? { ok: true, say: 'Mostrando todas las ventanas.' } : { ok: false, say: 'No pude abrir la vista general (solo KDE).' });
act('captura', 'safe', 'Tomar captura de pantalla', async () => {
  const dir = ['Imágenes', 'Pictures'].map((d) => path.join(HOME, d)).find((d) => fs.existsSync(d)) || HOME;
  const outDir = path.join(dir, 'PapuAdmin'); try { fs.mkdirSync(outDir, { recursive: true }); } catch (_) {}
  const name = 'pa-' + Date.now() + '.png'; const file = path.join(outDir, name);
  const opts = [['spectacle', ['-b', '-n', '-f', '-o', file]], ['grim', [file]], ['gnome-screenshot', ['-f', file]]];
  for (const [tool, args] of opts) if (has(tool) && (await run(tool, args, { timeout: 15000 })).ok && (DRY || fs.existsSync(file))) return { ok: true, say: 'Captura guardada en ' + path.relative(HOME, file) + '.', card: { type: 'image', src: 'shot/' + name, name } };
  return { ok: false, say: 'No pude tomar la captura (falta spectacle o grim).' };
});
act('bloquear', 'safe', 'Bloquear la pantalla', async () => (await run('loginctl', ['lock-session'])).ok || (has('dbus-send') && (await run('dbus-send', ['--session', '--dest=org.freedesktop.ScreenSaver', '--type=method_call', '/ScreenSaver', 'org.freedesktop.ScreenSaver.Lock'])).ok) ? { ok: true, say: 'Pantalla bloqueada.' } : { ok: false, say: 'No pude bloquear la pantalla.' });
act('buscar_archivos', 'safe', 'Buscar archivos por nombre en tu carpeta personal', async (a) => {
  const q = String(a.nombre || '').trim(); if (!/^[\p{L}\p{N} ._()-]{2,60}$/u.test(q)) return { ok: false, say: 'Dime un nombre de archivo (solo letras, números, espacios, punto o guion).' };
  const r = await run('find', [HOME, '-maxdepth', '6', '-not', '-path', '*/.*', '-not', '-path', '*/node_modules/*', '-iname', '*' + q + '*', '-print'], { readOnly: true, gui: false, timeout: 8000 });
  const files = r.stdout.split('\n').filter(Boolean).filter((f) => !SENSITIVE_PATH.some((x) => x.test(f))).slice(0, 15);
  lastFiles = files;
  if (!files.length) return { ok: true, say: 'No encontré archivos con "' + q + '".', card: { type: 'files', files: [] } };
  return { ok: true, say: 'Encontré ' + files.length + (files.length === 15 ? ' o más' : '') + ' resultados. El primero es ' + path.basename(files[0]) + '.', card: { type: 'files', files: files.map((f) => ({ path: f, name: path.basename(f), dir: path.dirname(path.relative(HOME, f)) })) } };
});
const RISKY_EXT = /\.(sh|bash|run|appimage|desktop|exe|bin|py|pl|jar|deb|rpm|msi|bat|cmd|ps1)$/i;
act('abrir_archivo', 'safe', 'Abrir un archivo o carpeta con su programa', async (a) => {
  const s = safeHomePath(a.ruta); if (!s.ok) return { ok: false, blocked: true, say: s.why };
  if (RISKY_EXT.test(s.path)) return { ok: false, blocked: true, say: 'Ese archivo es un programa o script; por seguridad no lo abro desde el asistente.' };
  return (has('xdg-open') && spawnDetached('xdg-open', [s.path])) ? { ok: true, say: 'Abriendo ' + path.basename(s.path) + '.' } : { ok: false, say: 'No pude abrirlo.' };
});
act('leer_notificaciones', 'safe', 'Leer las notificaciones del panel', async () => ({ ok: true, clientAction: 'notifs', say: '' }));
// —— requieren confirmación ——
act('cerrar_ventana', 'confirm', 'Cerrar la ventana activa', async () => (await kwinShortcut('Window Close')) || (await pressKeys(['alt', 'f4'])).ok ? { ok: true, say: 'Ventana cerrada.' } : { ok: false, say: 'No pude cerrar la ventana.' }, () => 'Cerrar la ventana que está al frente (si tiene algo sin guardar, se puede perder).');
act('cerrar_app', 'confirm', 'Cerrar un programa', async (a) => {
  const n = a._proc; if (!procNameOk(n)) return { ok: false, blocked: true, say: 'Ese proceso está protegido o no es válido.' };
  const r = await run('pkill', ['-TERM', '-x', n]); return r.ok ? { ok: true, say: 'Cerré ' + n + '.' } : { ok: false, say: 'No encontré ' + n + ' abierto.' };
}, (a) => 'Cerrar el programa "' + a._proc + '" (lo que no esté guardado se puede perder).');
act('matar_proceso', 'confirm', 'Terminar un proceso por PID', async (a) => {
  const pid = parseInt(a.pid, 10); if (!(pid > 1)) return { ok: false, say: 'PID inválido.' };
  let name = ''; try { name = fs.readFileSync('/proc/' + pid + '/comm', 'utf8').trim(); } catch (_) { return { ok: false, say: 'No existe ese proceso.' }; }
  if (!procNameOk(name) || pid === process.pid) return { ok: false, blocked: true, say: 'Ese proceso (' + name + ') está protegido.' };
  try { if (!DRY) process.kill(pid, 'SIGTERM'); else dryLog.push('kill ' + pid); return { ok: true, say: 'Terminé ' + name + ' (' + pid + ').' }; } catch (e) { return { ok: false, say: 'No pude: ' + e.code }; }
}, (a) => 'Terminar el proceso ' + a.pid + '.');
act('papelera', 'confirm', 'Mover un archivo a la papelera', async (a) => {
  const s = safeHomePath(a.ruta, true); if (!s.ok) return { ok: false, blocked: true, say: s.why };
  for (const [tool, args] of [['gio', ['trash', '--', s.path]], ['kioclient', ['move', s.path, 'trash:/']], ['kioclient5', ['move', s.path, 'trash:/']]]) if (has(tool) && (await run(tool, args)).ok) return { ok: true, say: 'Movido a la papelera: ' + path.basename(s.path) + '. Lo puedes recuperar desde ahí.' };
  return { ok: false, say: 'No pude moverlo a la papelera (falta gio o kioclient). No borré nada.' };
}, (a) => 'Mover a la papelera: ' + String(a.ruta || '').replace(HOME, '~'));
act('suspender', 'confirm', 'Suspender la PC', async () => { setTimeout(() => run('systemctl', ['suspend']), 1500); return { ok: true, say: 'Suspendiendo la PC. Ojo: el panel no responderá hasta que la despiertes.' }; }, () => 'Suspender la PC (el panel y la música dejan de responder hasta que la despiertes).');
act('apagar', 'confirm', 'Apagar la PC', async () => { setTimeout(() => run('systemctl', ['poweroff']), 2000); return { ok: true, say: 'Apagando la PC.' }; }, () => 'APAGAR la PC. El panel, la música y los bots quedan fuera de línea.');
act('reiniciar_pc', 'confirm', 'Reiniciar la PC', async () => { setTimeout(() => run('systemctl', ['reboot']), 2000); return { ok: true, say: 'Reiniciando la PC.' }; }, () => 'REINICIAR la PC. Todo queda fuera de línea unos minutos.');
act('reiniciar_api', 'confirm', 'Reiniciar el servidor de PapusBank', async () => { const r = restartApi(); return { ok: r.ok, say: r.message }; }, () => 'Reiniciar el servidor de PapusBank (unos segundos sin servicio).');
act('modo_energia', 'confirm', 'Cambiar perfil de energía', async (a) => {
  const p = { ahorro: 'power-saver', equilibrado: 'balanced', rendimiento: 'performance' }[a.perfil];
  if (!p || !has('powerprofilesctl')) return { ok: false, say: 'No puedo cambiar el perfil de energía en esta PC.' };
  return (await run('powerprofilesctl', ['set', p])).ok ? { ok: true, say: 'Perfil de energía: ' + a.perfil + '.' } : { ok: false, say: 'No pude cambiarlo.' };
}, (a) => 'Cambiar el perfil de energía a "' + a.perfil + '".');
act('instalar_app', 'confirm', 'Instalar una app de Flathub', async (a) => {
  const id = a._appId; if (!/^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+){2,}$/.test(id || '')) return { ok: false, say: 'Id de app inválido.' };
  spawnDetached('flatpak', ['install', '-y', '--noninteractive', '--user', 'flathub', id]);
  return { ok: true, say: 'Instalando ' + (a._appName || id) + ' en segundo plano. Puede tardar unos minutos.' };
}, (a) => 'Instalar "' + (a._appName || a._appId) + '" (' + a._appId + ') desde Flathub.');

// Prepara argumentos que necesitan resolverse antes de pedir confirmación
async function prepare(name, args) {
  if (name === 'cerrar_app') {
    const app = findApp(args.nombre || '');
    let proc = app ? (app.exec.match(/^"?([^\s"]+)/) || [])[1] : String(args.nombre || '').trim();
    if (proc === 'flatpak' && app) proc = (app.exec.match(/--command=(\S+)/) || [])[1] || app.id.split('.').pop();
    proc = path.basename(String(proc || '')).slice(0, 15);
    if (!procNameOk(proc)) return { error: 'No puedo cerrar "' + (args.nombre || '') + '": está protegido o no lo encontré.' };
    args._proc = proc;
  }
  if (name === 'papelera') {
    if (!args.ruta && args.nombre) {
      const r = await A.buscar_archivos.run({ nombre: args.nombre });
      const fl = (r.card && r.card.files) || [];
      if (fl.length !== 1) return { error: fl.length ? 'Encontré ' + fl.length + ' archivos con ese nombre; toca el que quieres en la lista y usa "Papelera".' : 'No encontré ese archivo.', result: r };
      args.ruta = fl[0].path;
    }
    const s = safeHomePath(args.ruta, true); if (!s.ok) return { error: s.why, blocked: true };
    args.ruta = s.path;
  }
  if (name === 'instalar_app') {
    if (!has('flatpak')) return { error: 'Flatpak no está instalado en la PC.' };
    const q = String(args.nombre || '').slice(0, 60); if (!q) return { error: '¿Qué app instalo?' };
    const r = await run('flatpak', ['search', '--columns=application,name', '--', q], { readOnly: true, gui: false, timeout: 20000 });
    const first = r.stdout.split('\n').map((l) => l.split('\t')).find((p) => p[0] && /\./.test(p[0]));
    if (!first) return { error: 'No encontré "' + q + '" en Flathub.' };
    args._appId = first[0].trim(); args._appName = (first[1] || '').trim();
  }
  if (name === 'modo_energia' && !['ahorro', 'equilibrado', 'rendimiento'].includes(args.perfil)) return { error: 'Los perfiles son: ahorro, equilibrado o rendimiento.' };
  return {};
}

// ── entender la orden: primero reglas locales (rápido y sin gastar IA), luego la IA ──
function parseLocal(raw) {
  const o = String(raw || '').trim();
  const t = norm(o).replace(/^(oye |hey |ey )?(papu( ia)?|asistente)[, ]*/, '').replace(/^(por favor|porfa|porfavor) /, '').replace(/ (por favor|porfa)$/, '').trim();
  let m;
  if (!t) return null;
  if (/^(ayuda|que (puedes|sabes) hacer|comandos|que haces)$/.test(t)) return ['ayuda', {}];
  if ((m = t.match(/^(?:que hora es|la hora|hora|dime la hora)(?: (?:en|de) (.+))?$/))) return ['hora', { lugar: m[1] || '' }];
  if ((m = t.match(/^(?:que hora es|hora) (?:alla )?(?:en|de) (.+)$/))) return ['hora', { lugar: m[1] }];
  if ((m = t.match(/^(?:(?:como esta|que tal) el )?(?:clima|tiempo|temperatura|grados)(?: hace)?(?: (?:en|de) (.+))?$/))) return ['clima', { lugar: m[1] || '' }];
  if ((m = t.match(/^(?:cuantos grados hace|que temperatura hace|va a llover|llueve)(?: (?:en|hoy en) (.+))?$/))) return ['clima', { lugar: m[1] || '' }];
  if ((m = t.match(/^(?:resultados?|partidos?|marcador(?:es)?|como va|como quedo|cuando juega|a que hora juega|juega hoy)(?: (?:el|la|de|del|de la))? ?(.*)$/))) {
    const x = (m[1] || '').replace(/^(partido|juego) (de|del) /, '').replace(/ hoy$/, '').trim();
    const lg = Object.keys(LEAGUE_ALIASES).find((k) => x === k || x === 'la ' + k);
    return ['futbol', lg ? { liga: lg } : { equipo: x }];
  }
  if (/^(como esta|estado de|uso de|como va) (la pc|el pc|el computador|la computadora|el sistema|la cpu|la ram|el disco)$|^(estado del sistema|espacio en disco|cuanto disco (queda|hay))$/.test(t)) return ['estado_pc', {}];
  if (/^(estado|como esta|como va) (del |el )?(servidor|api|panel|tunel|papusbank)$/.test(t)) return ['estado_servidor', {}];
  if ((m = t.match(/^(?:busca|buscar|pon|reproduce|ponme) (?:en youtube |algo de )?(.+?) en youtube$/)) || (m = t.match(/^(?:youtube|busca en youtube|pon en youtube) (.+)$/))) return ['youtube', { q: m[1] }];
  if ((m = t.match(/^(?:busca|buscar) (?:el |los |un )?archivos? (?:llamados? |que se llamen? |de )?(.+)$/))) return ['buscar_archivos', { nombre: m[1] }];
  if ((m = t.match(/^(?:busca|buscar|googlea|investiga) (?:en google )?(.+)$/))) return ['buscar_web', { q: m[1] }];
  if ((m = t.match(/^(?:abre|abrir|abreme|inicia|ejecuta|lanza|entra a|ve a|vamos a) (?:la |el )?(?:pagina|web|sitio)(?: de)? (.+)$/))) return ['abrir_web', { sitio: m[1] }];
  if ((m = t.match(/^(?:abre|abrir|abreme|inicia|ejecuta|lanza|entra a|ve a) (.+)$/))) return siteUrl(m[1]) && !findApp(m[1]) ? ['abrir_web', { sitio: m[1] }] : ['abrir_app', { nombre: m[1] }];
  if ((m = t.match(/^(?:sube|subir|aumenta|mas) (?:el )?(?:volumen|sonido)$/))) return ['volumen', { op: 'up' }];
  if ((m = t.match(/^(?:baja|bajar|disminuye|menos) (?:el )?(?:volumen|sonido)$/))) return ['volumen', { op: 'down' }];
  if ((m = t.match(/^(?:pon |ponle )?(?:el )?(?:volumen|sonido) (?:al|a|en) (\d{1,3})(?: ?%| por ciento)?$/))) return ['volumen', { op: 'set', valor: m[1] }];
  if (/^(silencio|silencia|mute|mutea|quita el sonido)$/.test(t)) return ['volumen', { op: 'mute' }];
  if (/^(quita el silencio|activa el sonido|desmutea|unmute)$/.test(t)) return ['volumen', { op: 'unmute' }];
  if (/^(pausa|pausar|pausa la musica|para la musica|deten la musica)$/.test(t)) return ['media', { op: 'pause' }];
  if (/^(play|reanuda|continua|dale play|sigue la musica|reproduce)$/.test(t)) return ['media', { op: 'play' }];
  if (/^(siguiente|siguiente cancion|proxima cancion|cambia la cancion|salta(la)?)$/.test(t)) return ['media', { op: 'next' }];
  if (/^(anterior|cancion anterior|la anterior|devuelve la cancion)$/.test(t)) return ['media', { op: 'prev' }];
  if ((m = t.match(/^(?:pon |sube |baja )?(?:el )?brillo (?:al|a|en) (\d{1,3})/))) return ['brillo', { valor: m[1] }];
  if ((m = o.match(/^\s*(?:(?:oye\s+)?papu[,\s]+)?(?:escribe|escribir|dicta|teclea|escribeme)\s*:?\s+([\s\S]+)$/i))) return ['escribir', { texto: m[1].trim() }];
  if ((m = t.match(/^(?:presiona|pulsa|oprime|dale a|tecla) (?:la tecla )?(.+)$/))) {
    const k = m[1].trim(); if (COMBOS[k]) return ['tecla', { atajo: k }];
    return ['tecla', { teclas: k.split(/ ?(?:\+| mas | y ) ?/).map((x) => x.trim()) }];
  }
  if (COMBOS[t]) return ['tecla', { atajo: t }];
  if (/^(cambia(r)? (de )?ventana|siguiente ventana|otra ventana)$/.test(t)) return ['cambiar_ventana', {}];
  if (/^((muestra|mostrar|ver|ir al?) (el )?escritorio|minimiza todo)$/.test(t)) return ['escritorio', {}];
  if (/^(muestra(me)? todas las ventanas|vista general)$/.test(t)) return ['vista_general', {}];
  if (/^(cierra|cerrar) (la |esta )?ventana$/.test(t)) return ['cerrar_ventana', {}];
  if ((m = t.match(/^(?:cierra|cerrar|mata|matar|termina) (?:el proceso |el programa |la app |la aplicacion )?(\d+)$/))) return ['matar_proceso', { pid: m[1] }];
  if ((m = t.match(/^(?:cierra|cerrar|mata|matar|termina) (?:el programa |la app |la aplicacion |el proceso )?(.+)$/))) return ['cerrar_app', { nombre: m[1] }];
  if (/(captura|pantallazo|screenshot|foto de la pantalla)/.test(t)) return ['captura', {}];
  if (/^bloquea(r)? (la )?(pantalla|pc|computador|computadora|sesion)$/.test(t)) return ['bloquear', {}];
  if (/^(apaga|apagar) (la |el )?(pc|computador|computadora|equipo|maquina)$/.test(t)) return ['apagar', {}];
  if (/^(reinicia|reiniciar) (la |el )?(pc|computador|computadora|equipo|maquina)$/.test(t)) return ['reiniciar_pc', {}];
  if (/^(suspende|suspender|duerme|pon a dormir) (la |el )?(pc|computador|computadora|equipo)$/.test(t)) return ['suspender', {}];
  if (/^(reinicia|reiniciar) (el |la )?(api|servidor|backend|papusbank|papubank)$/.test(t)) return ['reiniciar_api', {}];
  if ((m = t.match(/^(?:modo|perfil)(?: de energia)? (ahorro|equilibrado|rendimiento)$/))) return ['modo_energia', { perfil: m[1] }];
  if ((m = t.match(/^(?:instala|instalar|instalame) (?:la app |el programa )?(.+)$/))) return ['instalar_app', { nombre: m[1] }];
  if ((m = t.match(/^(?:borra|borrar|elimina|eliminar|manda a la papelera) (?:el archivo |la carpeta )?(.+)$/))) return ['papelera', { nombre: m[1] }];
  if (/notificaciones/.test(t)) return ['leer_notificaciones', {}];
  return null;
}

const MODELS = String(process.env.PA_ASSIST_MODELS || process.env.GROQ_MODELS || 'openai/gpt-oss-20b,llama-3.3-70b-versatile').split(',').map((s) => s.trim()).filter(Boolean);
function systemPrompt() {
  const now = fmtTime(LOCAL_TZ);
  return 'Eres "Papu IA", el asistente de voz de PapuAdmin, el panel con el que el dueño (Said, Colombia) controla su PC Linux (CachyOS, KDE) y su servidor PapusBank. ' +
    'Hablas español colombiano, cercano y MUY breve (máximo 2 frases, se leerá en voz alta). Ahora son las ' + now.t + ' del ' + now.day + ' en ' + LOCAL_TZ + '.\n' +
    'Responde SIEMPRE un JSON: {"reply":"texto corto","action":"nombre o null","args":{...}}. Si el usuario pide algo que una acción resuelve, ponla; si solo conversa, action null.\n' +
    'Acciones permitidas (no existen otras, NUNCA inventes comandos de terminal):\n' +
    Object.keys(A).map((k) => '- ' + k + (A[k].risk === 'confirm' ? ' [pide confirmación]' : '') + ': ' + A[k].desc).join('\n') + '\n' +
    'Argumentos: hora/clima {lugar}; futbol {equipo} o {liga}; abrir_app/cerrar_app/instalar_app {nombre}; abrir_web {sitio}; buscar_web/youtube {q}; volumen {op:"up|down|set|mute|unmute", valor}; ' +
    'media {op:"play|pause|toggle|next|prev|stop"}; brillo {valor}; escribir {texto}; tecla {teclas:["ctrl","c"]} o {atajo:"copiar|pegar|deshacer|seleccionar todo|nueva pestana|cerrar pestana|recargar|pantalla completa"}; ' +
    'buscar_archivos {nombre}; abrir_archivo/papelera {ruta} o {nombre}; matar_proceso {pid}; modo_energia {perfil:"ahorro|equilibrado|rendimiento"}.\n' +
    'Prohibido: sudo, comandos de terminal, borrar carpetas del sistema o personales, formatear discos, leer o enviar claves/contraseñas, enviar mensajes a otras personas. Si lo piden, action null y explica que está bloqueado.\n' +
    'Sobre el panel: Inicio (estado del servidor y accesos rápidos), Usuarios y Movimientos (PapusBank), Comunidad (chat, muro, PapuWhats), PC (terminal, procesos, archivos, apps), Cámara (cámara de la PC con detección IA en el navegador), Más (SQL, TikTok, ajustes). Si preguntan cómo usar algo, explícalo simple.';
}
async function askAI(text, history) {
  const key = process.env.GROQ_API_KEY; if (!key) return null;
  const msgs = [{ role: 'system', content: systemPrompt() }];
  (Array.isArray(history) ? history.slice(-8) : []).forEach((h) => { if (h && typeof h.content === 'string' && (h.role === 'user' || h.role === 'assistant')) msgs.push({ role: h.role, content: h.content.slice(0, 600) }); });
  msgs.push({ role: 'user', content: text });
  for (const model of MODELS) {
    for (const jsonMode of [true, false]) {
      try {
        const ctrl = new AbortController(); const tm = setTimeout(() => ctrl.abort(), 20000);
        const body = { model, messages: msgs, temperature: 0.2, max_tokens: 400 }; if (jsonMode) body.response_format = { type: 'json_object' };
        const r = await fetch('https://api.groq.com/openai/v1/chat/completions', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctrl.signal });
        clearTimeout(tm);
        const d = await r.json().catch(() => ({}));
        if (!r.ok) { if (jsonMode && r.status === 400) continue; break; }
        const c = String((d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content) || '').trim();
        const jm = c.match(/\{[\s\S]*\}/); let j = null; try { j = jm ? JSON.parse(jm[0]) : null; } catch (_) {}
        return j ? { reply: String(j.reply || '').slice(0, 800), action: j.action && A[j.action] ? j.action : null, args: j.args && typeof j.args === 'object' ? j.args : {}, model } : { reply: c.slice(0, 800), action: null, args: {}, model };
      } catch (_) { break; }
    }
  }
  return { error: true };
}

async function execute(name, args, meta) {
  const a = A[name];
  let res;
  try { res = await a.run(args || {}); } catch (e) { res = { ok: false, say: 'Falló: ' + e.message }; }
  logAction({ ip: meta.ip, text: meta.text, action: name, args: cleanArgs(args), risk: a.risk, ok: !!res.ok, blocked: !!res.blocked, via: meta.via, say: String(res.say || '').slice(0, 200), confirmed: !!meta.confirmed });
  return res;
}
function cleanArgs(a) { const o = {}; Object.keys(a || {}).forEach((k) => { o[k] = typeof a[k] === 'string' ? a[k].slice(0, 120) : a[k]; }); return o; }

// ── rutas ──
router.get('/ping', (req, res) => res.json({ ok: true, v: 2, dry: DRY }));
router.get('/overview', async (req, res) => { try { res.json(await overview()); } catch (e) { res.status(500).json({ error: e.message }); } });
router.get('/tools', (req, res) => res.json({ tools: tools(), run: runMode(), dry: DRY }));
router.get('/logs', async (req, res) => {
  const src = String(req.query.src || 'api'); const n = Math.max(20, Math.min(500, parseInt(req.query.n, 10) || 150));
  let lines = null, from = '';
  if (src === 'api') {
    const m = runMode();
    if (m.mode.startsWith('systemd') && has('journalctl')) {
      const r = await run('journalctl', (m.mode === 'systemd-user' ? ['--user'] : []).concat(['-u', m.unit, '-n', String(n), '--no-pager', '-o', 'short-iso']), { readOnly: true, gui: false, timeout: 6000 });
      if (r.ok && r.stdout.trim()) { lines = r.stdout.split('\n').filter(Boolean); from = 'journalctl ' + m.unit; }
    }
    if (!lines && m.mode === 'pm2') { const f = path.join(HOME, '.pm2', 'logs'); try { const cand = fs.readdirSync(f).filter((x) => x.startsWith(String(m.name).replace(/[^\w.-]/g, '')) && x.endsWith('.log')).map((x) => path.join(f, x)).sort((x, y) => fs.statSync(y).mtimeMs - fs.statSync(x).mtimeMs); if (cand[0]) { lines = tailFile(cand[0], n); from = cand[0]; } } catch (_) {} }
    if (!lines) { try { const cand = fs.readdirSync(LOG_DIR).filter((x) => x.endsWith('.log') && !/audit|assistant/.test(x)).map((x) => path.join(LOG_DIR, x)).sort((x, y) => fs.statSync(y).mtimeMs - fs.statSync(x).mtimeMs); if (cand[0]) { lines = tailFile(cand[0], n); from = cand[0]; } } catch (_) {} }
  } else if (src === 'audit') { const f = process.env.CONTROL_AUDIT_FILE || path.join(LOG_DIR, 'control-audit.log'); lines = tailFile(f, n); from = f; }
  else if (src === 'assistant') { lines = tailFile(ACTION_LOG, n); from = ACTION_LOG; }
  else return res.status(400).json({ error: 'Fuente inválida' });
  res.json({ src, from: from.replace(HOME, '~'), lines: (lines || []).map(redact), empty: !lines || !lines.length });
});
router.post('/restart-api', (req, res) => {
  if (!req.body || req.body.confirm !== true) return res.status(400).json({ error: 'Falta confirmación' });
  const r = restartApi(); logAction({ ip: ipOf(req), action: 'reiniciar_api', via: 'boton', ok: r.ok, confirmed: true });
  res.json(r);
});
router.get('/assist/log', (req, res) => { const l = (tailFile(ACTION_LOG, 60) || []).map((x) => { try { return JSON.parse(x); } catch (_) { return null; } }).filter(Boolean).reverse(); res.json({ items: l }); });
router.get('/assist/actions', (req, res) => res.json({ actions: Object.keys(A).map((k) => ({ name: k, risk: A[k].risk, desc: A[k].desc })), ai: !!process.env.GROQ_API_KEY }));
router.get('/shot/:name', (req, res) => {
  const n = String(req.params.name); if (!/^pa-\d{10,16}\.png$/.test(n)) return res.status(400).end();
  const dir = ['Imágenes', 'Pictures'].map((d) => path.join(HOME, d, 'PapuAdmin')).find((d) => fs.existsSync(path.join(d, n)));
  if (!dir) return res.status(404).end();
  res.setHeader('Cache-Control', 'private, max-age=3600'); res.sendFile(path.join(dir, n));
});
if (DRY) router.get('/_dry', (req, res) => res.json({ log: dryLog }));

router.post('/assist', async (req, res) => {
  if (limited(req, 40)) return res.status(429).json({ error: 'Muchas órdenes seguidas, espera un momento.' });
  const b = req.body || {}; const text = String(b.text || '').trim().slice(0, 500); const ip = ipOf(req);
  if (!text && !b.action) return res.status(400).json({ error: 'Orden vacía' });
  if (text && blockedText(text)) { logAction({ ip, text, action: null, blocked: true, via: 'regla' }); return res.json({ ok: false, blocked: true, reply: 'Eso está bloqueado por seguridad (sudo, borrar el sistema o formatear discos no se hacen desde el asistente).' }); }
  let name = null, args = {}, via = 'local', aiReply = '';
  if (b.action && A[b.action]) { name = b.action; args = b.args && typeof b.args === 'object' ? b.args : {}; via = 'boton'; }
  else { const p = parseLocal(text); if (p) { name = p[0]; args = p[1]; } }
  if (!name && b.mode !== 'local') {
    const ai = await askAI(text, b.history);
    if (!ai) return res.json({ ok: false, reply: 'No entendí esa orden y la IA no está configurada en el servidor (falta GROQ_API_KEY). Di "ayuda" para ver lo que puedo hacer.' });
    if (ai.error) return res.json({ ok: false, reply: 'La IA no respondió. Intenta otra vez o usa una orden directa (di "ayuda").' });
    via = 'ia:' + ai.model; aiReply = ai.reply; name = ai.action; args = ai.args;
    if (!name) { logAction({ ip, text, action: null, via, ok: true }); return res.json({ ok: true, reply: aiReply || 'Listo.', via }); }
  }
  if (!name) return res.json({ ok: false, reply: 'No entendí. Di "ayuda" para ver ejemplos.' });
  if (A[name].risk === 'confirm') {
    const prep = await prepare(name, args);
    if (prep.error) { logAction({ ip, text, action: name, ok: false, blocked: !!prep.blocked, via, say: prep.error }); return res.json(Object.assign({ ok: false, blocked: !!prep.blocked, reply: prep.error, action: name }, prep.result ? { card: prep.result.card } : {})); }
    const id = crypto.randomBytes(12).toString('hex');
    pending.set(id, { name, args, exp: Date.now() + 120000, ip, text, via });
    for (const [k, v] of pending) if (v.exp < Date.now()) pending.delete(k);
    const summary = A[name].summary(args);
    logAction({ ip, text, action: name, args: cleanArgs(args), via, pendingConfirm: true });
    return res.json({ ok: true, needsConfirm: true, confirmId: id, action: name, summary, reply: 'Necesito tu confirmación: ' + summary + ' Di "sí, confirmo" o toca el botón.', via });
  }
  const r = await execute(name, args, { ip, text, via });
  res.json({ ok: !!r.ok, blocked: !!r.blocked, action: name, reply: (aiReply && r.ok && !r.card ? aiReply + ' ' : '') + (r.say || ''), card: r.card || null, clientAction: r.clientAction || null, via });
});
router.post('/assist/confirm', async (req, res) => {
  const b = req.body || {}; const p = pending.get(String(b.confirmId || ''));
  if (!p || p.exp < Date.now()) { pending.delete(String(b.confirmId || '')); return res.status(410).json({ ok: false, reply: 'Esa confirmación ya venció. Vuelve a pedirlo.' }); }
  pending.delete(String(b.confirmId));
  if (b.ok !== true) { logAction({ ip: ipOf(req), text: p.text, action: p.name, cancelled: true, via: p.via }); return res.json({ ok: true, cancelled: true, reply: 'Cancelado, no hice nada.' }); }
  const r = await execute(p.name, p.args, { ip: ipOf(req), text: p.text, via: p.via, confirmed: true });
  res.json({ ok: !!r.ok, blocked: !!r.blocked, action: p.name, reply: r.say || '', card: r.card || null });
});

module.exports = router;
module.exports._test = { parseLocal, safeHomePath, blockedText, findApp, A, prepare, pending, skillTime, skillWeather, skillFootball };
