/* ═══════════════════════════════════════════════════════════════════
   PAPUSBANK MOTION  (js/core/motion.js)
   Capa de animación no invasiva. Se carga después de app.js.
   - No toca el API Bridge ni la lógica: solo observa el DOM y decora.
   - Respeta prefers-reduced-motion (y se adapta si cambia en vivo).
   - Todo en transform/opacity + requestAnimationFrame.
   ═══════════════════════════════════════════════════════════════════ */
(function () {
    'use strict';
    if (window.__pbMotion) return;

    const mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    const motion = {
        reduced: !!(mq && mq.matches),
        lite: document.documentElement.classList.contains('pb-lite'),
        navAt: 0
    };
    window.__pbMotion = motion;
    if (mq) {
        const onChange = e => { motion.reduced = e.matches; };
        if (mq.addEventListener) mq.addEventListener('change', onChange);
        else if (mq.addListener) mq.addListener(onChange);
    }

    const ready = fn => (document.readyState === 'loading')
        ? document.addEventListener('DOMContentLoaded', fn, { once: true })
        : fn();

    const restartClass = (el, cls) => {
        if (!el) return;
        el.classList.remove(cls);
        void el.offsetWidth; // reflow para reiniciar la animación
        el.classList.add(cls);
    };

    /* ─────────────── 1. Navegación: barra de progreso + título ─────────────── */
    let progressEl = null;
    function runProgress() {
        if (motion.reduced) return;
        if (!progressEl) {
            progressEl = document.createElement('div');
            progressEl.id = 'pb-progress';
            progressEl.setAttribute('aria-hidden', 'true');
            document.body.appendChild(progressEl);
        }
        restartClass(progressEl, 'pb-run');
    }

    function wrapShowPage() {
        const orig = window.showPage;
        if (typeof orig !== 'function' || orig.__pbWrapped) return;
        const wrapped = function (pageId) {
            const prev = document.querySelector('.page.active');
            const result = orig.apply(this, arguments);
            const next = document.getElementById('page-' + pageId);
            if (next && next !== prev) {
                motion.navAt = performance.now();
                runProgress();
                if (!motion.reduced) {
                    restartClass(document.getElementById('page-header-title'), 'pb-title-anim');
                    // Scroll suave al inicio de la nueva sección
                    try { window.scrollTo({ top: 0, behavior: 'auto' }); } catch (e) {}
                }
            }
            return result;
        };
        wrapped.__pbWrapped = true;
        window.showPage = wrapped;
    }

    /* ─────────────── 2. Ripple en botones ─────────────── */
    const RIPPLE_SEL = '.btn, .btn-submit, .btn-ghost, .quick-action-btn, .sidebar-link';
    function onPointerDown(e) {
        if (motion.reduced || e.button > 0) return;
        const host = e.target.closest && e.target.closest(RIPPLE_SEL);
        if (!host || host.disabled) return;
        const cs = getComputedStyle(host);
        if (cs.position === 'static') host.classList.add('pb-rh');
        let wrap = host.querySelector(':scope > .pb-ripple-wrap');
        if (!wrap) {
            wrap = document.createElement('span');
            wrap.className = 'pb-ripple-wrap';
            wrap.setAttribute('aria-hidden', 'true');
            host.appendChild(wrap);
        }
        const r = host.getBoundingClientRect();
        const size = Math.max(r.width, r.height) * 2.2;
        const dot = document.createElement('span');
        dot.className = 'pb-ripple';
        dot.style.width = dot.style.height = size + 'px';
        dot.style.left = (e.clientX - r.left) + 'px';
        dot.style.top = (e.clientY - r.top) + 'px';
        wrap.appendChild(dot);
        setTimeout(() => {
            dot.remove();
            if (wrap.isConnected && !wrap.childElementCount) wrap.remove();
        }, 620);
    }

    /* ─────────────── 3. Spotlight en tarjetas + tilt de la tarjeta bancaria ─────────────── */
    let rafPending = false, lastMove = null;
    function onPointerMove(e) {
        // En modo rendimiento no hay spotlight/tilt: cada movimiento del mouse repintaba tarjetas
        if (motion.reduced || motion.lite || e.pointerType === 'touch' || window.__pbScrolling) return;
        lastMove = e;
        if (rafPending) return;
        rafPending = true;
        requestAnimationFrame(applyPointer);
    }
    let tiltCard = null;
    function applyPointer() {
        rafPending = false;
        const e = lastMove;
        if (!e || !e.target || !e.target.closest) return;
        const card = e.target.closest('.glass-card, .stat-card, .bank-card');
        if (card) {
            const r = card.getBoundingClientRect();
            const x = e.clientX - r.left, y = e.clientY - r.top;
            card.style.setProperty('--pb-mx', x + 'px');
            card.style.setProperty('--pb-my', y + 'px');
            if (!card.classList.contains('bank-card') && !card.classList.contains('pb-spot') &&
                getComputedStyle(card).position !== 'static') {
                card.classList.add('pb-spot');
            }
            if (card.classList.contains('bank-card')) {
                const px = x / r.width - 0.5, py = y / r.height - 0.5;
                card.style.setProperty('--pb-ry', (px * 10).toFixed(2) + 'deg');
                card.style.setProperty('--pb-rx', (-py * 10).toFixed(2) + 'deg');
                card.classList.add('pb-tilting');
                tiltCard = card;
            }
        }
        if (tiltCard && tiltCard !== card) resetTilt();
    }
    function resetTilt() {
        if (!tiltCard) return;
        tiltCard.classList.remove('pb-tilting');
        tiltCard.style.setProperty('--pb-rx', '0deg');
        tiltCard.style.setProperty('--pb-ry', '0deg');
        tiltCard = null;
    }

    /* ─────────────── 4. Modales: animación de salida ─────────────── */
    const MODAL_SEL = '.modal-backdrop, .modal-overlay';
    const closingTimers = new WeakMap();
    function handleModalClass(el, oldClass) {
        const wasActive = /(^|\s)active(\s|$)/.test(oldClass || '');
        const isActive = el.classList.contains('active');
        if (isActive && el.classList.contains('pb-closing')) {
            el.classList.remove('pb-closing');
            clearTimeout(closingTimers.get(el));
            return;
        }
        if (wasActive && !isActive && !motion.reduced) {
            el.classList.add('pb-closing');
            clearTimeout(closingTimers.get(el));
            closingTimers.set(el, setTimeout(() => el.classList.remove('pb-closing'), 290));
        }
    }

    /* ─────────────── 5. Entrada escalonada de contenido dinámico ─────────────── */
    // Solo justo después de navegar (ventana de 1.5 s) para no re-animar polling/chat.
    const ENTER_WINDOW = 1500, ENTER_MAX = 24;
    const SKIP_ENTER = '#page-admin, #toast-container, .modal-backdrop, .modal-overlay, #mini-player, #sidebar';
    let enterQueue = [], enterScheduled = false;
    function queueEnter(nodes) {
        enterQueue.push(...nodes);
        if (enterScheduled) return;
        enterScheduled = true;
        requestAnimationFrame(flushEnter);
    }
    function flushEnter() {
        enterScheduled = false;
        const list = [];
        enterQueue.forEach(n => {
            if (!n.isConnected || n.nodeType !== 1) return;
            if (n.closest(SKIP_ENTER)) return;
            if (!n.closest('.page.active')) return;
            if (/^(SCRIPT|STYLE|BR|OPTION|AUDIO|VIDEO|CANVAS|I|SPAN|B|STRONG|IMG|INPUT|SELECT|TEXTAREA)$/.test(n.tagName)) return;
            // Wrapper con varias tarjetas/filas: animar sus hijos
            const kids = n.children;
            if (kids.length >= 3 && kids.length <= 80 && !n.classList.contains('glass-card') && n.tagName !== 'TR') {
                for (let i = 0; i < kids.length; i++) list.push(kids[i]);
            } else {
                list.push(n);
            }
        });
        enterQueue = [];
        let i = 0;
        for (const el of list) {
            if (i >= ENTER_MAX) break;
            if (el.classList.contains('empty-msg') || el.offsetParent === null) continue;
            el.style.setProperty('--pb-d', Math.min(i * 35, 420) + 'ms');
            el.classList.add('pb-enter');
            el.addEventListener('animationend', function done(ev) {
                if (ev.target !== el) return;
                el.classList.remove('pb-enter');
                el.style.removeProperty('--pb-d');
                el.removeEventListener('animationend', done);
            });
            i++;
        }
    }

    /* ─────────────── 6. Contadores de saldo animados ─────────────── */
    const COUNTER_SEL = '[data-balance], [data-pusd], #header-user-balance, #bank-card-balance, #stat-total-in, #stat-total-out, #stat-tx-count';
    const SUFFIX = { K: 1e3, M: 1e6, B: 1e9, T: 1e12, Cu: 1e15, Qn: 1e18, Sx: 1e21, Sp: 1e24, Oc: 1e27, No: 1e30, Dc: 1e33 };
    const counterState = new WeakMap(); // el -> { raf, mine }
    const NUM_RE = /^(\D*?)(-?\d[\d,]*(?:\.\d+)?)(Cu|Qn|Sx|Sp|Oc|No|Dc|[KMBT])?(\s*\D*)$/;

    function parseAmount(text) {
        const m = NUM_RE.exec((text || '').trim());
        if (!m) return null;
        const hasComma = m[2].indexOf(',') !== -1;
        const base = parseFloat(m[2].replace(/,/g, ''));
        if (!isFinite(base)) return null;
        return { prefix: m[1], suffix: m[4], value: base * (m[3] ? SUFFIX[m[3]] : 1), compact: !!m[3], comma: hasComma };
    }
    function formatLike(v, p) {
        v = Math.round(v);
        let core;
        if (typeof window.formatCompact === 'function' && (p.compact || Math.abs(v) < 1000) && !p.comma) core = window.formatCompact(v);
        else if (p.comma) core = v.toLocaleString();
        else core = String(v);
        return p.prefix + core + p.suffix;
    }
    function animateCounter(el, oldText, newText) {
        const st = counterState.get(el) || {};
        counterState.set(el, st);
        if (st.raf) cancelAnimationFrame(st.raf);
        const a = parseAmount(oldText), b = parseAmount(newText);
        if (!a || !b || a.value === b.value) return;
        const up = b.value > a.value;
        el.classList.remove('pb-num-up', 'pb-num-down');
        void el.offsetWidth;
        el.classList.add(up ? 'pb-num-up' : 'pb-num-down');
        setTimeout(() => el.classList.remove('pb-num-up', 'pb-num-down'), 950);
        if (motion.reduced || !document.contains(el) || el.offsetParent === null) return;
        const from = a.value, to = b.value, dur = 750, t0 = performance.now();
        const write = txt => { st.mine = txt; el.textContent = txt; };
        const step = now => {
            const t = Math.min(1, (now - t0) / dur);
            const k = 1 - Math.pow(1 - t, 3); // easeOutCubic
            if (t < 1) {
                write(formatLike(from + (to - from) * k, b));
                st.raf = requestAnimationFrame(step);
            } else {
                st.raf = 0;
                write(newText); // texto final exacto que puso la app
            }
        };
        write(formatLike(from, b));
        st.raf = requestAnimationFrame(step);
    }

    /* ─────────────── 7. Entrada de la app tras login ─────────────── */
    function handleAuthStyle(el) {
        if (el.style.display === 'none' && !motion.reduced) {
            restartClass(document.body, 'pb-app-enter');
            setTimeout(() => document.body.classList.remove('pb-app-enter'), 800);
        }
    }

    /* ─────────────── Observer único ─────────────── */
    function startObserver() {
        const obs = new MutationObserver(records => {
            const added = [];
            const recent = (performance.now() - motion.navAt) < ENTER_WINDOW;
            for (const r of records) {
                const t = r.target;
                if (r.type === 'attributes') {
                    if (r.attributeName === 'class' && t.matches && t.matches(MODAL_SEL)) handleModalClass(t, r.oldValue);
                    else if (r.attributeName === 'style' && t.id === 'auth-overlay') handleAuthStyle(t);
                    continue;
                }
                // childList / characterData: contadores
                const host = r.type === 'characterData' ? t.parentElement : t;
                if (host && host.matches && host.matches(COUNTER_SEL)) {
                    const oldText = r.type === 'characterData'
                        ? r.oldValue
                        : Array.from(r.removedNodes).map(n => n.textContent).join('');
                    const st = counterState.get(host);
                    const now = host.textContent;
                    if (st && st.mine === now) continue; // escritura propia del tween
                    if (oldText !== undefined && oldText !== now) {
                        animateCounter(host, oldText, now);
                    }
                    continue;
                }
                if (r.type === 'childList' && recent && !motion.reduced && r.addedNodes.length) {
                    r.addedNodes.forEach(n => { if (n.nodeType === 1) added.push(n); });
                }
            }
            if (added.length) queueEnter(added);
        });
        obs.observe(document.body, {
            subtree: true,
            childList: true,
            characterData: true,
            characterDataOldValue: true,
            attributes: true,
            attributeOldValue: true,
            attributeFilter: ['class', 'style']
        });
        motion.observer = obs;
    }

    ready(function () {
        wrapShowPage();
        document.addEventListener('pointerdown', onPointerDown, { passive: true });
        document.addEventListener('pointermove', onPointerMove, { passive: true });
        document.addEventListener('pointerleave', resetTilt, { passive: true });
        document.addEventListener('mouseout', e => { if (!e.relatedTarget) resetTilt(); }, { passive: true });
        startObserver();
    });
})();
