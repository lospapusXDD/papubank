/* ═══════════════════════════════════════════════════════════════════
   PapusBank · Verificación de 2 pasos (UI v2)  — js/core/twofa.js
   Rediseño de TODA la experiencia 2FA en vanilla JS:
     · Entrada de código segmentada (OTP): auto-avance, pegar, autocompletar
       del teléfono/SMS, borrar hacia atrás, flechas, envío automático.
     · Diálogo de login (2FA) con cuenta atrás de sesión, reenvío con
       cooldown (correo), modo "código de respaldo" y errores claros.
     · Asistente de activación por pasos (app autenticadora o correo).
     · Códigos de respaldo: copiar, descargar .txt y confirmación.
     · Tarjeta de estado para la página Verificación.
   NO cambia el contrato del backend: usa exactamente los mismos endpoints
   (/auth/2fa/setup|verify|confirm|backup-codes|disable|resend|email/*).
   Se carga después de app.js y reemplaza window.resolveTwofaLogin,
   setupTwofa, confirmTwofaSetup, closeTwofaSetup, showBackupCodes,
   regenerateTwofaCodes y disableTwofa.
   ═══════════════════════════════════════════════════════════════════ */
(function () {
    'use strict';

    const CODE_LEN = 6;
    const NET_ERR = 'Sin conexión al servidor';

    const esc = (s) => (typeof escHTML === 'function')
        ? escHTML(String(s == null ? '' : s))
        : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const toast = (msg, color) => { try { showToast(msg, color); } catch (e) {} };
    const fmtClock = (s) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    const reduced = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    async function copyText(text) {
        try { await navigator.clipboard.writeText(text); return true; }
        catch (e) {
            try {
                const ta = document.createElement('textarea');
                ta.value = text; ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0;';
                document.body.appendChild(ta); ta.select();
                const ok = document.execCommand('copy'); ta.remove(); return ok;
            } catch (e2) { return false; }
        }
    }

    /* ───────────────────────── OTP segmentado ───────────────────────── */
    function createOtp(host, opts) {
        opts = Object.assign({ length: CODE_LEN, label: 'Código de verificación', onComplete: null, onChange: null, onEnter: null }, opts || {});
        const n = opts.length;
        host.className = (host.className.replace(/\btf-otp\b/g, '') + ' tf-otp').trim();
        host.setAttribute('role', 'group');
        host.setAttribute('aria-label', opts.label);
        host.innerHTML = '';
        const cells = [];
        for (let i = 0; i < n; i++) {
            const c = document.createElement('input');
            c.type = 'text';
            c.className = 'tf-cell';
            c.inputMode = 'numeric';
            c.pattern = '[0-9]*';
            c.maxLength = n;                       // el 1.º admite el código completo (autocompletar SMS/OTP)
            c.autocomplete = i === 0 ? 'one-time-code' : 'off';
            c.setAttribute('aria-label', 'Dígito ' + (i + 1) + ' de ' + n);
            c.setAttribute('autocapitalize', 'off');
            c.setAttribute('autocorrect', 'off');
            c.spellcheck = false;
            host.appendChild(c);
            cells.push(c);
        }
        const value = () => cells.map(c => c.value).join('');
        const emit = () => {
            const v = value();
            host.classList.remove('is-error');
            if (opts.onChange) opts.onChange(v);
            if (v.length === n && opts.onComplete) opts.onComplete(v);
        };
        const fill = (start, digits) => {
            let i = start;
            for (const d of digits) { if (i >= n) break; cells[i].value = d; cells[i].classList.add('is-filled'); i++; }
            for (let k = start; k < n; k++) cells[k].classList.toggle('is-filled', !!cells[k].value);
            const f = Math.min(i, n - 1);
            cells[f].focus(); cells[f].select();
            emit();
        };
        cells.forEach((c, i) => {
            c.addEventListener('input', () => {
                const raw = c.value.replace(/\D/g, '');
                c.value = '';
                if (!raw) { c.classList.remove('is-filled'); emit(); return; }
                fill(i, raw);
            });
            c.addEventListener('keydown', (e) => {
                if (e.key === 'Backspace') {
                    if (c.value) { c.value = ''; c.classList.remove('is-filled'); emit(); e.preventDefault(); return; }
                    if (i > 0) { cells[i - 1].value = ''; cells[i - 1].classList.remove('is-filled'); cells[i - 1].focus(); emit(); e.preventDefault(); }
                } else if (e.key === 'Delete') {
                    c.value = ''; c.classList.remove('is-filled'); emit(); e.preventDefault();
                } else if (e.key === 'ArrowLeft' && i > 0) { cells[i - 1].focus(); e.preventDefault(); }
                else if (e.key === 'ArrowRight' && i < n - 1) { cells[i + 1].focus(); e.preventDefault(); }
                else if (e.key === 'Home') { cells[0].focus(); e.preventDefault(); }
                else if (e.key === 'End') { cells[n - 1].focus(); e.preventDefault(); }
                else if (e.key === 'Enter') { if (opts.onEnter) { e.preventDefault(); opts.onEnter(value()); } }
                else if (e.key.length === 1 && !/\d/.test(e.key) && !e.ctrlKey && !e.metaKey) { e.preventDefault(); }
            });
            c.addEventListener('focus', () => { try { c.select(); } catch (e) {} });
            c.addEventListener('paste', (e) => {
                const txt = ((e.clipboardData || window.clipboardData).getData('text') || '').replace(/\D/g, '');
                e.preventDefault();
                if (!txt) return;
                // un código completo siempre se pega desde el principio
                fill(txt.length >= n ? 0 : i, txt.slice(0, n));
            });
        });
        return {
            host, cells, value,
            focus() { const k = cells.findIndex(c => !c.value); (cells[k < 0 ? n - 1 : k]).focus(); },
            clear(focus) { cells.forEach(c => { c.value = ''; c.classList.remove('is-filled'); }); host.classList.remove('is-error', 'is-ok'); if (focus !== false) cells[0].focus(); },
            disable(on) { cells.forEach(c => { c.disabled = !!on; }); host.classList.toggle('is-busy', !!on); },
            error() { host.classList.remove('is-error'); void host.offsetWidth; host.classList.add('is-error'); },
            ok() { host.classList.remove('is-error'); host.classList.add('is-ok'); }
        };
    }
    window.pbCreateOtp = createOtp;

    /* ───────────── Diálogo genérico de código (login / desactivar / regenerar) ───────────── */
    function codeDialog(o) {
        o = Object.assign({
            icon: 'fa-shield-halved', title: 'Verificación de 2 pasos', subtitle: '', confirmLabel: 'Verificar',
            danger: false, submit: async (c) => c, resend: null, resendCooldown: 45, expiresIn: 0,
            maxAttempts: 0, allowBackup: true, cancelLabel: 'Cancelar'
        }, o || {});

        return new Promise((resolve) => {
            const prevFocus = document.activeElement;
            const wrap = document.createElement('div');
            wrap.className = 'modal-backdrop tf-overlay' + (o.danger ? ' tf-danger' : '');
            wrap.setAttribute('role', 'dialog');
            wrap.setAttribute('aria-modal', 'true');
            wrap.setAttribute('aria-labelledby', 'tf-dlg-title');
            wrap.innerHTML = `
              <div class="modal-card tf-card">
                <button type="button" class="tf-close" aria-label="Cerrar"><i class="fa-solid fa-xmark"></i></button>
                <div class="tf-hero"><div class="tf-shield"><i class="fa-solid ${esc(o.icon)}"></i></div></div>
                <h3 class="tf-title" id="tf-dlg-title">${esc(o.title)}</h3>
                <p class="tf-sub">${o.subtitle}</p>
                <div class="tf-mode" data-mode="code"><div class="tf-otp-host"></div></div>
                <div class="tf-mode" data-mode="backup" hidden>
                  <input type="text" class="tf-backup" placeholder="BACKUP-XXXX-XXXX" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="Código de respaldo">
                </div>
                <div class="tf-msg" role="alert" aria-live="polite"></div>
                <button type="button" class="btn-submit tf-submit"><i class="fa-solid fa-check"></i> ${esc(o.confirmLabel)}</button>
                <div class="tf-links">
                  ${o.resend ? '<button type="button" class="tf-link tf-resend"><i class="fa-solid fa-paper-plane"></i> <span>Reenviar código</span></button>' : ''}
                  ${o.allowBackup ? '<button type="button" class="tf-link tf-toggle"><i class="fa-solid fa-life-ring"></i> <span>Usar un código de respaldo</span></button>' : ''}
                  <button type="button" class="tf-link tf-cancel">${esc(o.cancelLabel)}</button>
                </div>
                <div class="tf-meta">
                  ${o.expiresIn ? '<span class="tf-timer"><i class="fa-regular fa-clock"></i> <span>--:--</span></span>' : '<span></span>'}
                  ${o.maxAttempts ? '<span class="tf-attempts"></span>' : '<span></span>'}
                </div>
              </div>`;
            document.body.appendChild(wrap);

            const $ = (s) => wrap.querySelector(s);
            const msg = $('.tf-msg'), submitBtn = $('.tf-submit'), backupIn = $('.tf-backup');
            const toggleBtn = $('.tf-toggle'), resendBtn = $('.tf-resend');
            let mode = 'code', busy = false, attempts = 0, done = false;
            const timers = [];

            const otp = createOtp($('.tf-otp-host'), {
                label: 'Código de ' + CODE_LEN + ' dígitos',
                onChange: (v) => { setMsg(''); submitBtn.disabled = v.length !== CODE_LEN; },
                onComplete: () => submit(),
                onEnter: () => submit()
            });
            submitBtn.disabled = true;

            function setMsg(text, kind) {
                msg.textContent = text || '';
                msg.className = 'tf-msg' + (text ? ' is-' + (kind || 'error') : '');
            }
            function updAttempts() {
                const a = $('.tf-attempts');
                if (a && o.maxAttempts) a.textContent = 'Intento ' + Math.min(attempts + 1, o.maxAttempts) + ' de ' + o.maxAttempts;
            }
            updAttempts();

            function close(result, delay) {
                if (done) return; done = true;
                timers.forEach(clearInterval);
                document.removeEventListener('keydown', onKey, true);
                setTimeout(() => {
                    wrap.classList.remove('active');
                    setTimeout(() => wrap.remove(), reduced() ? 0 : 360);
                    try { if (prevFocus && prevFocus.focus) prevFocus.focus(); } catch (e) {}
                    resolve(result);
                }, delay || 0);
            }
            function onKey(e) {
                if (e.key === 'Escape') { e.stopPropagation(); if (!busy) close(null); return; }
                if (e.key === 'Tab') {
                    const f = Array.from(wrap.querySelectorAll('button:not([disabled]):not([hidden]), input:not([disabled]):not([hidden])')).filter(x => x.offsetParent !== null);
                    if (!f.length) return;
                    const first = f[0], last = f[f.length - 1];
                    if (e.shiftKey && document.activeElement === first) { last.focus(); e.preventDefault(); }
                    else if (!e.shiftKey && document.activeElement === last) { first.focus(); e.preventDefault(); }
                }
            }
            document.addEventListener('keydown', onKey, true);

            function setMode(m) {
                mode = m;
                wrap.querySelectorAll('.tf-mode').forEach(el => { el.hidden = el.dataset.mode !== m; });
                setMsg('');
                if (m === 'backup') {
                    toggleBtn.querySelector('span').textContent = 'Usar el código de mi app';
                    toggleBtn.querySelector('i').className = 'fa-solid fa-mobile-screen-button';
                    submitBtn.disabled = !backupIn.value.trim();
                    backupIn.focus();
                } else {
                    if (toggleBtn) {
                        toggleBtn.querySelector('span').textContent = 'Usar un código de respaldo';
                        toggleBtn.querySelector('i').className = 'fa-solid fa-life-ring';
                    }
                    submitBtn.disabled = otp.value().length !== CODE_LEN;
                    otp.focus();
                }
            }
            if (toggleBtn) toggleBtn.onclick = () => setMode(mode === 'code' ? 'backup' : 'code');
            backupIn.addEventListener('input', () => {
                const p = backupIn.selectionStart;
                backupIn.value = backupIn.value.toUpperCase().replace(/[^A-Z0-9-]/g, '');
                try { backupIn.setSelectionRange(p, p); } catch (e) {}
                setMsg(''); submitBtn.disabled = !backupIn.value.trim();
            });
            backupIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });

            function setBusy(on) {
                busy = on; otp.disable(on); backupIn.disabled = on;
                wrap.classList.toggle('is-busy', on);
                submitBtn.disabled = on || (mode === 'code' ? otp.value().length !== CODE_LEN : !backupIn.value.trim());
                submitBtn.innerHTML = on
                    ? '<i class="fa-solid fa-circle-notch fa-spin"></i> Verificando...'
                    : '<i class="fa-solid fa-check"></i> ' + esc(o.confirmLabel);
            }

            async function submit() {
                if (busy || done) return;
                const code = mode === 'code' ? otp.value() : backupIn.value.trim();
                if (mode === 'code' && code.length !== CODE_LEN) { setMsg('Ingresa los ' + CODE_LEN + ' dígitos del código.'); otp.error(); return; }
                if (!code) { setMsg('Ingresa tu código de respaldo.'); return; }
                setBusy(true); setMsg('');
                try {
                    const res = await o.submit(String(code).trim());
                    otp.ok(); wrap.classList.add('is-ok');
                    submitBtn.innerHTML = '<i class="fa-solid fa-circle-check"></i> ¡Verificado!';
                    busy = true;
                    close(res == null ? true : res, reduced() ? 150 : 650);
                } catch (e) {
                    const text = (e && e.message) || 'Código inválido';
                    setBusy(false);
                    if (/token temporal/i.test(text)) {
                        setMsg('La verificación expiró. Vuelve a iniciar sesión.');
                        setBusy(true); close(null, 1800); return;
                    }
                    if (text !== NET_ERR) attempts++;
                    if (o.maxAttempts && attempts >= o.maxAttempts) {
                        setMsg('Demasiados intentos. Vuelve a iniciar sesión.');
                        otp.error(); setBusy(true); close(null, 1800); return;
                    }
                    setMsg(text === NET_ERR ? 'No hay conexión con el servidor. Inténtalo de nuevo.' : (text === 'Código inválido' ? 'Código incorrecto. Revisa tu app e inténtalo otra vez.' : text));
                    otp.error(); updAttempts();
                    if (mode === 'code') { const bad = otp.value(); otp.focus(); setTimeout(() => { if (!done && otp.value() === bad) otp.clear(true); }, 700); }
                    else { backupIn.select(); }
                    submitBtn.disabled = true;
                }
            }
            submitBtn.onclick = submit;
            $('.tf-close').onclick = () => { if (!busy) close(null); };
            $('.tf-cancel').onclick = () => { if (!busy) close(null); };

            // cuenta atrás de la sesión temporal
            if (o.expiresIn) {
                let left = o.expiresIn; const t = $('.tf-timer'), tt = t.querySelector('span');
                const tick = () => {
                    tt.textContent = 'La sesión expira en ' + fmtClock(Math.max(left, 0));
                    t.classList.toggle('is-warn', left <= 60);
                    if (left <= 0) { setMsg('La verificación expiró. Vuelve a iniciar sesión.'); otp.disable(true); submitBtn.disabled = true; close(null, 1600); }
                    left--;
                };
                tick(); timers.push(setInterval(tick, 1000));
            }
            // reenviar con cooldown
            if (resendBtn) {
                let cd = o.resendCooldown; const lab = resendBtn.querySelector('span');
                const upd = () => {
                    resendBtn.disabled = cd > 0;
                    lab.textContent = cd > 0 ? 'Reenviar código en ' + cd + 's' : 'Reenviar código';
                };
                upd();
                timers.push(setInterval(() => { if (cd > 0) { cd--; upd(); } }, 1000));
                resendBtn.onclick = async () => {
                    if (cd > 0 || busy) return;
                    resendBtn.disabled = true; lab.textContent = 'Enviando...';
                    try {
                        await o.resend();
                        toast('Código reenviado', 'var(--secondary)');
                        setMsg('Te enviamos un código nuevo.', 'info');
                        cd = o.resendCooldown; if (mode === 'code') { otp.clear(true); }
                    } catch (e) { setMsg((e && e.message) || 'No se pudo reenviar el código.'); cd = 5; }
                    upd();
                };
            }

            requestAnimationFrame(() => { wrap.classList.add('active'); setTimeout(() => otp.focus(), reduced() ? 0 : 120); });
        });
    }
    window.pbCodeDialog = codeDialog;

    /* ───────────────────────── LOGIN (2.º paso) ───────────────────────── */
    window.resolveTwofaLogin = async function (nick, tempToken, meta) {
        meta = meta || {};
        const masked = meta.email || '';
        const byMail = !!masked || meta.twofaType === 'email';
        const subtitle = byMail
            ? 'Te enviamos un código de 6 dígitos a <b>' + esc(masked || 'tu correo') + '</b>. Si usas una app autenticadora, también sirve su código.'
            : 'Abre tu app autenticadora (Google Authenticator) e ingresa el código de 6 dígitos de <b>PapusBank</b>.';
        const res = await codeDialog({
            icon: byMail ? 'fa-envelope-circle-check' : 'fa-mobile-screen-button',
            title: 'Verificación de 2 pasos',
            subtitle,
            confirmLabel: 'Verificar y entrar',
            expiresIn: 600,                 // el tempToken vive 10 min en el backend
            maxAttempts: 3,
            resend: masked ? () => apiFetch('POST', '/auth/2fa/resend', { tempToken }) : null,
            submit: async (code) => {
                const conf = await apiFetch('POST', '/auth/2fa/confirm', { tempToken, code: String(code).trim() });
                if (!conf || !conf.accessToken) throw new Error('Código inválido');
                return conf;
            }
        });
        return res && res.accessToken ? res : null;
    };

    /* ───────────────────── Desactivar / regenerar respaldo ───────────────────── */
    window.regenerateTwofaCodes = async function () {
        const res = await codeDialog({
            icon: 'fa-rotate', title: 'Regenerar códigos de respaldo',
            subtitle: 'Ingresa el código actual de tu app. Los códigos anteriores dejarán de funcionar.',
            confirmLabel: 'Generar códigos nuevos', allowBackup: false,
            submit: (code) => apiFetch('POST', '/auth/2fa/backup-codes', { code: String(code).trim() })
        });
        if (!res) return;
        const codes = res.backupCodes || res.backup_codes || res.codes || [];
        if (codes.length) showBackupCodes(codes);
        toast('Códigos regenerados', 'var(--secondary)');
    };

    window.disableTwofa = async function () {
        const ok = await showConfirm('Desactivar 2FA', 'Al desactivar la verificación, tu cuenta solo estará protegida con contraseña. ¿Continuar?', 'Desactivar');
        if (!ok) return;
        const res = await codeDialog({
            icon: 'fa-lock-open', danger: true, title: 'Desactivar verificación',
            subtitle: 'Confirma con tu código actual (o un código de respaldo) para quitar la protección de 2 pasos.',
            confirmLabel: 'Desactivar 2FA',
            submit: (code) => apiFetch('POST', '/auth/2fa/disable', { code: String(code).trim() })
        });
        if (!res) return;
        toast('2FA desactivada', '#ff4466');
        if (window.currentUser) { try { currentUser.twofa_enabled = false; currentUser.twofaEnabled = false; } catch (e) {} }
        if (typeof loadVerificacionPage === 'function') loadVerificacionPage();
    };

    /* ───────────────────────── Asistente de activación ───────────────────────── */
    const W = { method: null, step: 'method', email: '', password: '', secret: '', otpauth: '', codes: [], timers: [], lock: false };
    const STEP_LABELS = { app: ['Método', 'Escanear', 'Verificar', 'Respaldo'], email: ['Método', 'Correo', 'Verificar', 'Respaldo'] };
    const STEP_IDX = { method: 0, scan: 1, mail: 1, verify: 2, backup: 3 };

    const mEl = () => document.getElementById('twofa-setup-modal');
    const body = () => document.getElementById('twofa-setup-body');
    const foot = () => document.getElementById('twofa-setup-footer');
    const clearW = () => { W.timers.forEach(clearInterval); W.timers = []; };

    function stepper() {
        const labels = STEP_LABELS[W.method || 'app'];
        const cur = STEP_IDX[W.step] || 0;
        return '<ol class="tf-steps" aria-label="Progreso">' + labels.map((l, i) =>
            '<li class="' + (i < cur ? 'is-done' : i === cur ? 'is-current' : '') + '"' + (i === cur ? ' aria-current="step"' : '') + '><span class="tf-step-dot">' +
            (i < cur ? '<i class="fa-solid fa-check"></i>' : (i + 1)) + '</span><span class="tf-step-label">' + l + '</span></li>').join('') + '</ol>';
    }
    function render(html, footer) {
        const m = mEl(); m.classList.add('tf-wizard');
        body().innerHTML = stepper() + '<div class="tf-pane" data-step="' + W.step + '">' + html + '</div>';
        foot().innerHTML = footer || '';
        const x = m.querySelector('.modal-header .btn-icon');
        if (x) x.style.visibility = W.step === 'backup' ? 'hidden' : '';
    }
    function setErr(text) { const e = document.getElementById('tf-setup-err'); if (e) { e.textContent = text || ''; e.className = 'tf-msg' + (text ? ' is-error' : ''); } }
    function groupKey(k) { return String(k || '').replace(/\s+/g, '').replace(/(.{4})/g, '$1 ').trim(); }

    window.setupTwofa = function () {
        clearW();
        Object.assign(W, { method: null, step: 'method', email: '', password: '', secret: '', otpauth: '', codes: [], lock: false });
        const m = mEl(); m.classList.add('active', 'tf-wizard');
        const hd = m.querySelector('.modal-header h3'); if (hd) hd.innerHTML = '<i class="fa-solid fa-shield-halved"></i> Activar verificación de 2 pasos';
        stepMethod();
    };

    function stepMethod() {
        clearW(); W.step = 'method'; W.method = null;
        render(`
          <h4 class="tf-h">Elige cómo quieres verificarte</h4>
          <p class="tf-p">Cada vez que inicies sesión te pediremos un código además de tu contraseña.</p>
          <div class="tf-choices">
            <button type="button" class="tf-choice" id="tf-pick-app">
              <span class="tf-choice-ico"><i class="fa-solid fa-mobile-screen-button"></i></span>
              <span class="tf-choice-txt"><b>App autenticadora</b><small>Google Authenticator, Authy, 2FAS… Funciona sin internet.</small></span>
              <span class="tf-badge">Recomendado</span>
            </button>
            <button type="button" class="tf-choice" id="tf-pick-mail">
              <span class="tf-choice-ico"><i class="fa-solid fa-envelope"></i></span>
              <span class="tf-choice-txt"><b>Correo electrónico</b><small>Te enviamos un código a tu correo en cada inicio de sesión.</small></span>
            </button>
          </div>`,
          '<button class="btn btn-secondary" onclick="closeTwofaSetup()"><i class="fa-solid fa-xmark"></i> Cancelar</button>');
        document.getElementById('tf-pick-app').onclick = () => { W.method = 'app'; stepScanLoad(); };
        document.getElementById('tf-pick-mail').onclick = () => { W.method = 'email'; stepMail(); };
    }

    async function stepScanLoad() {
        W.step = 'scan';
        render('<div class="tf-loading"><i class="fa-solid fa-circle-notch fa-spin"></i><span>Generando tu clave secreta...</span></div>', '');
        try {
            const res = await apiFetch('POST', '/auth/2fa/setup', {});
            window._pendingTwofa = res;
            let otpauth = res.otpauthUrl || res.otpauth || res.qrData || '';
            if (otpauth && !otpauth.includes('algorithm=')) {
                otpauth += (otpauth.includes('?') ? '&' : '?') + 'algorithm=SHA1&digits=6&period=30';
            }
            W.secret = res.secret || ''; W.otpauth = otpauth;
            stepScan();
        } catch (e) {
            render('<div class="tf-msg is-error" style="margin:18px 0;">' + esc(e.message || 'No se pudo generar la clave') + '</div>',
                '<button class="btn btn-secondary" onclick="closeTwofaSetup()">Cerrar</button><button class="btn btn-primary" id="tf-retry"><i class="fa-solid fa-rotate"></i> Reintentar</button>');
            document.getElementById('tf-retry').onclick = stepScanLoad;
        }
    }

    function stepScan() {
        W.step = 'scan';
        render(`
          <h4 class="tf-h">Escanea el código QR</h4>
          <p class="tf-p">Abre tu app autenticadora, toca <b>Añadir cuenta</b> y apunta la cámara al QR.</p>
          <div class="tf-qr-wrap"><div class="tf-qr" id="twofa-qr"><i class="fa-solid fa-circle-notch fa-spin"></i></div></div>
          <div class="tf-manual">
            <span>¿No puedes escanear? Escribe esta clave:</span>
            <button type="button" class="tf-key" id="tf-copy-key" title="Copiar clave" aria-label="Copiar clave secreta">
              <code>${groupKey(W.secret).split(' ').map(g => '<span>' + esc(g) + '</span>').join('')}</code><i class="fa-regular fa-copy"></i>
            </button>
          </div>`,
          '<button class="btn btn-secondary" id="tf-back"><i class="fa-solid fa-arrow-left"></i> Atrás</button><button class="btn btn-primary" id="tf-next">Ya la añadí <i class="fa-solid fa-arrow-right"></i></button>');
        const qr = document.getElementById('twofa-qr');
        if (typeof QRCode !== 'undefined' && W.otpauth) {
            qr.innerHTML = '';
            new QRCode(qr, { text: W.otpauth, width: 184, height: 184, colorDark: '#050b18', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel ? QRCode.CorrectLevel.M : undefined });
        } else if (W.otpauth) {
            qr.innerHTML = '<a href="https://chart.googleapis.com/chart?chs=200x200&cht=qr&chl=' + encodeURIComponent(W.otpauth) + '" target="_blank" rel="noopener" class="tf-qr-fallback"><i class="fa-solid fa-qrcode"></i><span>Ver QR en una pestaña nueva</span></a>';
        } else { qr.innerHTML = '<span class="tf-qr-fallback"><i class="fa-solid fa-key"></i><span>Usa la clave manual</span></span>'; }
        document.getElementById('tf-copy-key').onclick = async function () {
            const ok = await copyText(W.secret);
            this.classList.toggle('is-copied', ok);
            this.querySelector('i').className = ok ? 'fa-solid fa-check' : 'fa-regular fa-copy';
            toast(ok ? 'Clave copiada' : 'No se pudo copiar', ok ? 'var(--secondary)' : '#ff4466');
            setTimeout(() => { this.classList.remove('is-copied'); this.querySelector('i').className = 'fa-regular fa-copy'; }, 1800);
        };
        document.getElementById('tf-back').onclick = stepMethod;
        document.getElementById('tf-next').onclick = stepVerify;
    }

    function stepMail() {
        W.step = 'mail';
        render(`
          <h4 class="tf-h">¿A qué correo enviamos el código?</h4>
          <p class="tf-p">Te mandaremos un código de 6 dígitos para confirmar que el correo es tuyo.</p>
          <label class="tf-field"><span><i class="fa-solid fa-envelope"></i> Correo electrónico</span>
            <input id="tf-email" type="email" inputmode="email" autocomplete="email" placeholder="tu@correo.com" value="${esc(W.email)}"></label>
          <label class="tf-field"><span><i class="fa-solid fa-lock"></i> Tu contraseña actual</span>
            <input id="tf-pass" type="password" autocomplete="current-password" placeholder="Por seguridad, confirma que eres tú"></label>
          <div id="tf-setup-err" class="tf-msg" role="alert" aria-live="polite"></div>`,
          '<button class="btn btn-secondary" id="tf-back"><i class="fa-solid fa-arrow-left"></i> Atrás</button><button class="btn btn-primary" id="tf-send"><i class="fa-solid fa-paper-plane"></i> Enviar código</button>');
        const inp = document.getElementById('tf-email'); inp.focus();
        const go = async () => {
            const v = inp.value.trim();
            const pw = document.getElementById('tf-pass').value;
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) { setErr('Escribe un correo válido.'); return; }
            if (!pw) { setErr('Escribe tu contraseña actual para cambiar el correo.'); return; }
            const b = document.getElementById('tf-send'); b.disabled = true; b.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Enviando...'; setErr('');
            try { await apiFetch('POST', '/auth/2fa/email/setup', { email: v, password: pw }); W.email = v; W.password = pw; stepVerify(); }
            catch (e) { setErr(e.message || 'No se pudo enviar el correo.'); b.disabled = false; b.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Enviar código'; }
        };
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
        document.getElementById('tf-pass').addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
        document.getElementById('tf-send').onclick = go;
        document.getElementById('tf-back').onclick = stepMethod;
    }

    function stepVerify() {
        clearW(); W.step = 'verify';
        const mail = W.method === 'email';
        render(`
          <div class="tf-verify-ico"><i class="fa-solid ${mail ? 'fa-envelope-circle-check' : 'fa-mobile-screen-button'}"></i></div>
          <h4 class="tf-h" style="text-align:center;">Ingresa el código de 6 dígitos</h4>
          <p class="tf-p" style="text-align:center;">${mail ? 'Lo enviamos a <b>' + esc(W.email) + '</b>.' : 'Es el que muestra tu app para <b>PapusBank</b>. Cambia cada 30 segundos.'}</p>
          <div id="tf-setup-otp"></div>
          <div id="tf-setup-err" class="tf-msg" role="alert" aria-live="polite"></div>
          ${mail ? '<div class="tf-links" style="margin-top:4px;"><button type="button" class="tf-link" id="tf-resend"><i class="fa-solid fa-paper-plane"></i> <span>Reenviar código</span></button></div>' : ''}`,
          '<button class="btn btn-secondary" id="tf-back"><i class="fa-solid fa-arrow-left"></i> Atrás</button><button class="btn btn-primary" id="twofa-setup-ok" disabled><i class="fa-solid fa-shield-halved"></i> Activar</button>');
        const okBtn = document.getElementById('twofa-setup-ok');
        const otp = createOtp(document.getElementById('tf-setup-otp'), {
            onChange: (v) => { setErr(''); okBtn.disabled = v.length !== CODE_LEN; },
            onComplete: () => confirmTwofaSetup(),
            onEnter: () => confirmTwofaSetup()
        });
        W.otp = otp; otp.focus();
        okBtn.onclick = () => confirmTwofaSetup();
        document.getElementById('tf-back').onclick = () => (mail ? stepMail() : stepScan());
        const rs = document.getElementById('tf-resend');
        if (rs) {
            let cd = 45; const lab = rs.querySelector('span');
            const upd = () => { rs.disabled = cd > 0; lab.textContent = cd > 0 ? 'Reenviar código en ' + cd + 's' : 'Reenviar código'; };
            upd(); W.timers.push(setInterval(() => { if (cd > 0) { cd--; upd(); } }, 1000));
            rs.onclick = async () => {
                if (cd > 0) return; rs.disabled = true; lab.textContent = 'Enviando...';
                try { await apiFetch('POST', '/auth/2fa/email/setup', { email: W.email, password: W.password }); toast('Código reenviado', 'var(--secondary)'); cd = 45; otp.clear(true); }
                catch (e) { setErr(e.message || 'No se pudo reenviar.'); cd = 5; }
                upd();
            };
        }
    }

    window.confirmTwofaSetup = async function () {
        if (W.lock || !W.otp) return;
        const code = W.otp.value();
        if (!/^\d{6}$/.test(code)) { setErr('Ingresa los 6 dígitos'); W.otp.error(); return; }
        const btn = document.getElementById('twofa-setup-ok');
        W.lock = true; W.otp.disable(true);
        if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Verificando...'; }
        try {
            const res = await apiFetch('POST', W.method === 'email' ? '/auth/2fa/email/verify' : '/auth/2fa/verify', { code });
            W.otp.ok();
            W.codes = res.backupCodes || res.backup_codes || res.codes || [];
            toast('2FA activada correctamente', 'var(--secondary)');
            if (window.currentUser) { try { currentUser.twofa_enabled = true; currentUser.twofaEnabled = true; } catch (e) {} }
            setTimeout(() => { W.lock = false; stepBackup(); }, reduced() ? 100 : 550);
        } catch (e) {
            W.lock = false; W.otp.disable(false);
            setErr(e.message === 'Código inválido' ? 'Código incorrecto. Revisa tu app e inténtalo otra vez.' : (e.message || 'Código inválido'));
            W.otp.error(); { const bad = W.otp.value(), o2 = W.otp; o2.focus(); setTimeout(() => { if (W.otp === o2 && o2.value() === bad) o2.clear(true); }, 700); }
            if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-shield-halved"></i> Activar'; }
        }
    };

    function stepBackup() {
        clearW(); W.step = 'backup';
        const codes = W.codes || [];
        const list = codes.length
            ? '<div class="tf-codes">' + codes.map((c, i) => '<div class="tf-code"><em>' + String(i + 1).padStart(2, '0') + '</em><code>' + esc(c) + '</code></div>').join('') + '</div>'
            : '<div class="tf-msg is-info" style="margin:14px 0;">Tu 2FA ya está activa. Puedes generar códigos de respaldo desde la página Verificación.</div>';
        render(`
          <div class="tf-success"><i class="fa-solid fa-circle-check"></i></div>
          <h4 class="tf-h" style="text-align:center;">¡Verificación activada!</h4>
          <div class="tf-warn"><i class="fa-solid fa-triangle-exclamation"></i><span>Guarda estos códigos en un lugar seguro. Cada uno sirve <b>una sola vez</b> y es tu salida si pierdes tu teléfono.</span></div>
          ${list}
          ${codes.length ? '<div class="tf-actions"><button type="button" class="btn btn-secondary" id="tf-copy-codes"><i class="fa-regular fa-copy"></i> Copiar</button><button type="button" class="btn btn-secondary" id="tf-dl-codes"><i class="fa-solid fa-download"></i> Descargar</button></div>' +
            '<label class="tf-check"><input type="checkbox" id="tf-saved"><span>Ya guardé mis códigos de respaldo</span></label>' : ''}`,
          '<button class="btn btn-primary btn-full" id="tf-done"' + (codes.length ? ' disabled' : '') + '><i class="fa-solid fa-check"></i> Listo</button>');
        const done = document.getElementById('tf-done');
        const saved = document.getElementById('tf-saved');
        if (saved) saved.onchange = () => { done.disabled = !saved.checked; };
        const cc = document.getElementById('tf-copy-codes');
        if (cc) cc.onclick = async () => { const ok = await copyText(codes.join('\n')); toast(ok ? 'Códigos copiados' : 'No se pudo copiar', ok ? 'var(--secondary)' : '#ff4466'); };
        const dl = document.getElementById('tf-dl-codes');
        if (dl) dl.onclick = () => {
            const txt = 'PapusBank — Códigos de respaldo 2FA\nGenerados: ' + new Date().toLocaleString('es') + '\nCada código sirve una sola vez.\n\n' + codes.join('\n') + '\n';
            const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/plain' }));
            a.download = 'papusbank-codigos-respaldo.txt'; document.body.appendChild(a); a.click();
            setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
        };
        done.onclick = () => { closeTwofaSetup(true); };
    }

    // Mostrar códigos de respaldo (regenerar) reutiliza el mismo panel
    window.showBackupCodes = function (codes) {
        clearW(); Object.assign(W, { method: 'app', codes: codes || [], lock: false });
        const m = mEl(); m.classList.add('active', 'tf-wizard');
        const hd = m.querySelector('.modal-header h3'); if (hd) hd.innerHTML = '<i class="fa-solid fa-life-ring"></i> Códigos de respaldo';
        stepBackup();
    };

    window.closeTwofaSetup = function (refresh) {
        if (W.step === 'backup' && refresh !== true && (W.codes || []).length) {
            toast('Marca que guardaste tus códigos antes de cerrar', '#ffd700'); return;
        }
        clearW();
        const m = mEl(); m.classList.remove('active');
        if (refresh === true && typeof loadVerificacionPage === 'function') loadVerificacionPage();
    };
    document.addEventListener('keydown', (e) => {
        const m = mEl();
        if (e.key === 'Escape' && m && m.classList.contains('active') && !document.querySelector('.tf-overlay.active')) closeTwofaSetup();
    });

    /* ───────────────────────── Tarjeta de estado ───────────────────────── */
    window.tfStatusCard = function (on) {
        const items = [
            ['fa-mobile-screen-button', 'Código de tu app en cada inicio de sesión'],
            ['fa-life-ring', '10 códigos de respaldo por si pierdes el teléfono'],
            ['fa-user-shield', 'Protege tu saldo, bóvedas y rangos']
        ].map(([i, t]) => '<li><i class="fa-solid ' + i + '"></i><span>' + t + '</span></li>').join('');
        return `
          <section class="tf-security ${on ? 'is-on' : 'is-off'}" aria-labelledby="tf-sec-title">
            <div class="tf-sec-top">
              <div class="tf-sec-ico"><i class="fa-solid ${on ? 'fa-shield-halved' : 'fa-shield'}"></i></div>
              <div>
                <h3 id="tf-sec-title">Verificación de 2 pasos</h3>
                <span class="tf-chip"><span class="tf-dot"></span>${on ? 'Activada' : 'Desactivada'}</span>
              </div>
            </div>
            <p class="tf-sec-desc">${on
                ? 'Tu cuenta está protegida: además de tu contraseña, pedimos un código temporal al iniciar sesión.'
                : 'Añade una capa extra de seguridad. Necesitarás un código temporal además de tu contraseña.'}</p>
            <ul class="tf-sec-list">${items}</ul>
            <div class="tf-sec-actions">
              ${on
                ? '<button class="btn btn-secondary btn-full" onclick="regenerateTwofaCodes()"><i class="fa-solid fa-rotate"></i> Regenerar respaldo</button>' +
                  '<button class="btn btn-secondary btn-full tf-btn-danger" onclick="disableTwofa()"><i class="fa-solid fa-lock-open"></i> Desactivar 2FA</button>'
                : '<button class="btn btn-primary btn-full" onclick="setupTwofa()"><i class="fa-solid fa-qrcode"></i> Activar verificación</button>'}
            </div>
          </section>`;
    };
})();
