// RemoteKit — ready-made, slightly skeuomorphic phone controls for emberkit remotes.
//
//   const remote = Console.remote({ title: 'My Game' });
//   const rk = RemoteKit(remote);
//   rk.layout({
//     hud:     [rk.meter({ label: 'Health', bind: 'hp' }), rk.stats([{ label: 'Score', bind: 'score' }])],
//     actions: [rk.group(rk.button({ label: 'Fire', icon: 'crosshairs', tone: 'red', hold: 'fire' }),
//                        rk.button({ icon: 'lock', tone: 'pink', toggle: 'lock', iconOn: 'lock-open' }))],
//     move:    [rk.dpad({ axes: 'x' })],
//   });
//
// Every control writes to remote.input (held state) or remote.action (taps); everything with `bind` reads the
// per-player state the host pushes with host.setState(). `guide: 'what it does'` labels the control in the big
// screen's Rules → Remote tab. See sdk/remotekit/README.md for every control with screenshots.
(function (root) {
  const C = root.Console = root.Console || {};
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = (i, cls = '') => (!i ? '' : /^</.test(i) ? i : /^(https?:|\/|data:)/.test(i) ? `<img class="${cls}" src="${esc(i)}" alt="" />` : `<i class="${/\bfa-/.test(i) ? esc(i) : 'fas fa-' + esc(i)} ${cls}"></i>`);
  const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const pick = (s, path) => (typeof path === 'function' ? path(s) : path == null ? undefined : String(path).split('.').reduce((o, k) => (o == null ? o : o[k]), s));
  const secs = (ms) => (ms / 1000).toFixed(1) + 's';
  const TONES = ['blue', 'red', 'pink', 'green', 'orange', 'gold', 'cyan', 'violet', 'slate', 'rainbow', 'white'];

  function RemoteKit(remote) {
    if (!remote) throw new Error('RemoteKit(remote): pass the object Console.remote() returned');
    const syncs = new Set();
    const bindState = (fn) => { syncs.add(fn); fn(remote.state); return fn; };
    remote.on('state', (s) => { for (const fn of syncs) fn(s); });
    const guide = (node, title, text) => {
      if (!title && !text) return node;
      node.dataset.guide = title || '';
      if (text) node.dataset.guideText = text;
      return node;
    };
    const toneCls = (t) => (t && /^[a-z0-9-]+$/i.test(t) ? 'rk-tone-' + t : '');   // built-in or your own .rk-tone-<name>
    // haptics: every control buzzes on press (and most on release / at limits). HAPTIC holds the house style.
    const HAPTIC = { press: 12, light: 8, tick: 5, release: 4, toggleOn: [14, 40, 22], toggleOff: 10, deny: [6, 30, 6], ability: 20, stop: 18 };
    const buzz = (p) => { if (p && remote.config.haptics !== false) remote.buzz(p); };
    // juice: a quick flash + squash replayed on each press (CSS .rk-pop)
    const pop = (n) => { n.classList.remove('rk-pop'); void n.offsetWidth; n.classList.add('rk-pop'); clearTimeout(n._popT); n._popT = setTimeout(() => n.classList.remove('rk-pop'), 420); };
    const noMenu = (n) => n.addEventListener('contextmenu', (e) => e.preventDefault());

    // press handling shared by every pressable: pointer events, multi-touch safe, releases on lift / cancel / leave
    function pressable(node, { down, up }) {
      const ids = new Set();
      const start = (e) => {
        if (node.disabled || node.classList.contains('rk-disabled')) return;
        e.preventDefault();
        if (ids.has(e.pointerId)) return;
        ids.add(e.pointerId);
        if (ids.size === 1) { node.classList.add('is-down'); pop(node); down && down(e); }
      };
      const end = (e) => {
        if (!ids.delete(e.pointerId)) return;
        if (ids.size === 0) { node.classList.remove('is-down'); up && up(e); }
      };
      node.addEventListener('pointerdown', start);
      for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) node.addEventListener(ev, end);
      node.addEventListener('click', (e) => e.preventDefault());
      noMenu(node);
      remote.onRelease(() => { if (ids.size) { ids.clear(); node.classList.remove('is-down'); up && up(); } });
    }

    const kit = {};

    /* ── layout: drop controls into #controls' slots (hud / actions / move), before the SDK's Start row ── */
    kit.layout = (slots) => {
      const host = remote.controls, before = host.querySelector('.r-start-row');
      for (const name of ['hud', 'actions', 'move']) {
        if (!slots[name]) continue;
        let slot = host.querySelector(`:scope > [data-slot="${name}"]`);
        if (!slot) { slot = document.createElement('div'); slot.dataset.slot = name; host.insertBefore(slot, before); }
        slot.append(...[].concat(slots[name]).filter(Boolean));
      }
      return host;
    };
    // a horizontal row / vertical column; rk.fill() makes a control (or row) stretch to fill a landscape column
    kit.row = (...kids) => { const n = el('<div class="rk-row"></div>'); n.append(...kids.flat().filter(Boolean)); return n; };
    kit.col = (...kids) => { const n = el('<div class="rk-col"></div>'); n.append(...kids.flat().filter(Boolean)); return n; };
    kit.fill = (node) => { node.classList.add('rk-fill'); return node; };
    kit.only = (orientation, node) => { node.dataset.only = orientation; return node; };
    // buttons touching edge to edge, inner corners trimmed (like Left|Right or Fire|Lock)
    kit.group = (...kids) => { const n = el('<div class="rk-group"></div>'); n.append(...kids.flat().filter(Boolean)); return n; };

    /* ── button ──
       { label, icon, tone, size: 'sm'|'md'|'lg'|'xl', flex,
         hold: 'inputKey'   → input[key] = true while pressed
         tap: 'actionName'  → remote.action(name) on press
         toggle: 'inputKey' → input[key] flips on each press; iconOn / labelOn / toneOn for the on state
         onDown, onUp, buzz (ms or pattern on press), repeatBuzz (ms between ticks while held), guide, title } */
    kit.button = (o = {}) => {
      const n = el(`<button type="button" class="rk-btn ${toneCls(o.tone || 'blue')} rk-size-${o.size || 'md'}"${o.label ? '' : ` aria-label="${esc(o.title || o.hold || o.tap || o.toggle || 'button')}"`}></button>`);
      if (o.flex) n.style.flex = o.flex;
      const render = (on) => { n.innerHTML = `<span class="rk-btn-face">${icon(on && o.iconOn ? o.iconOn : o.icon)}${(on && o.labelOn) || o.label ? `<span>${esc((on && o.labelOn) || o.label)}</span>` : ''}</span>`; };
      render(false);
      let repeat = 0, on = false;
      const setOn = (v) => {
        on = !!v;
        n.classList.toggle('is-on', on);
        n.setAttribute('aria-pressed', String(on));
        if (o.toneOn) { n.classList.remove(toneCls(on ? o.tone || 'blue' : o.toneOn)); n.classList.add(toneCls(on ? o.toneOn : o.tone || 'blue')); }
        render(on);
      };
      pressable(n, {
        down: () => {
          if (o.toggle) { setOn(!on); remote.input(o.toggle, on); buzz(o.buzz ?? (on ? HAPTIC.toggleOn : HAPTIC.toggleOff)); }
          else buzz(o.buzz ?? HAPTIC.press);
          if (o.hold) { remote.input(o.hold, true); n.classList.add('held'); }
          if (o.tap) remote.action(o.tap, o.data);
          if (o.repeatBuzz) { clearInterval(repeat); repeat = setInterval(() => buzz(7), o.repeatBuzz); }
          o.onDown && o.onDown();
        },
        up: (e) => {
          if (o.hold) { remote.input(o.hold, false); n.classList.remove('held'); if (e) buzz(HAPTIC.release); }
          clearInterval(repeat);
          o.onUp && o.onUp();
        },
      });
      if (o.toggle) { setOn(false); remote.onRelease(() => { if (on) { setOn(false); remote.input(o.toggle, false); } }); }
      if (o.bind && o.bind.enabled != null) bindState((s) => { const v = pick(s, o.bind.enabled); if (v !== undefined) n.disabled = !v; });
      n.setOn = setOn;
      return guide(n, o.guideTitle || o.label || o.title, o.guide);
    };

    /* ── d-pad ──
       { axes: 'x' (Left | Right, big), 'y' (Up / Down), 'xy' (a cross), keys: { left, right, up, down } input keys,
         tone, size, guide }  input[left] etc. are booleans; input.x / input.y are -1 | 0 | 1 under `axisKey` if set */
    kit.dpad = (o = {}) => {
      const axes = o.axes || 'x';
      const keys = Object.assign({ left: 'left', right: 'right', up: 'up', down: 'down' }, o.keys);
      const held = { left: false, right: false, up: false, down: false };
      const pushAxis = () => { if (o.axisKey) remote.input(o.axisKey, { x: (held.right ? 1 : 0) - (held.left ? 1 : 0), y: (held.down ? 1 : 0) - (held.up ? 1 : 0) }); };
      const ARROW = { left: 'arrow-left', right: 'arrow-right', up: 'arrow-up', down: 'arrow-down' };
      const dirBtn = (d) => {
        const b = el(`<button type="button" class="rk-btn rk-dir ${toneCls(o.tone || 'blue')} rk-size-${o.size || (axes === 'xy' ? 'md' : 'xl')}" data-dir="${d}" aria-label="${d}">${icon(ARROW[d])}</button>`);
        pressable(b, {
          down: () => { buzz(o.buzz ?? HAPTIC.light); held[d] = true; remote.input(keys[d], true); pushAxis(); },
          up: (e) => { held[d] = false; remote.input(keys[d], false); pushAxis(); if (e) buzz(HAPTIC.release); },
        });
        return b;
      };
      let n;
      if (axes === 'xy') {
        n = el('<div class="rk-cross"><span class="rk-cross-hub"></span></div>');
        n.append(...['up', 'left', 'right', 'down'].map(dirBtn));
      } else {
        n = kit.group(...(axes === 'y' ? ['up', 'down'] : ['left', 'right']).map(dirBtn));
        n.classList.add('rk-dpad', 'rk-dpad-' + axes);
      }
      return guide(n, o.guideTitle || o.label || 'Move', o.guide || (axes === 'xy' ? 'Hold a direction' : 'Hold left or right'));
    };

    /* ── stick: an elastic thumb tied to the centre ──
       { key, axis: 'xy' (joystick → input[key] = { x, y }) | 'x' | 'y' (trackpad → input[key] = -1…1),
         shape: 'circle' | 'square' (joystick only: a round well, or a square one with rounded corners),
         deadzone: 0.08, hint: 'Drag to move', guide }
       Drag anywhere on it: the thumb follows with growing resistance (further = stronger), springs back on release. */
    kit.stick = (o = {}) => {
      const axis = o.axis || 'xy', key = o.key || (axis === 'xy' ? 'stick' : 'steer'), DZ = o.deadzone ?? 0.08;
      const square = axis === 'xy' && o.shape === 'square';
      const hintId = 'rkHint' + Math.random().toString(36).slice(2, 8);
      const n = el(`<div class="rk-stick rk-stick-${axis}${square ? ' rk-stick-square' : ''}" role="slider" aria-label="${esc(o.label || 'Stick')}" aria-valuemin="-1" aria-valuemax="1" aria-valuenow="0">
        <svg class="rk-stick-hint" aria-hidden="true"><path id="${hintId}" fill="none"/><text text-anchor="middle"><textPath href="#${hintId}" startOffset="50%">${esc(String(o.hint ?? (axis === 'xy' ? 'Drag to move' : 'Drag to steer')).toUpperCase())}</textPath></text></svg>
        <span class="rk-stick-band" aria-hidden="true"></span><span class="rk-stick-anchor" aria-hidden="true"></span><span class="rk-stick-knob" aria-hidden="true"></span>
      </div>`);
      noMenu(n);
      // the hint is set on a curve 4px inside the edge: the lower arc of the joystick's circle, along the bottom edge of
      // a square joystick, or (trackpad) down the left side, around the bottom-left corner and along the bottom,
      // centred on the corner
      const hintPath = n.querySelector('.rk-stick-hint path'), hintSvg = n.querySelector('.rk-stick-hint');
      function layoutHint() {
        const w = n.clientWidth, h = n.clientHeight;
        if (!w || !h) return;
        hintSvg.setAttribute('viewBox', `0 0 ${w} ${h}`);
        const o = 4 + 1.5;   // 4px gap to the edge, plus the space below the caps' baseline
        if (square) {
          hintPath.setAttribute('d', `M ${o} ${h - o} L ${w - o} ${h - o}`);
        } else if (axis === 'xy') {
          const r = Math.min(w, h) / 2 - o, cx = w / 2, cy = h / 2;
          hintPath.setAttribute('d', `M ${cx - r} ${cy} A ${r} ${r} 0 0 0 ${cx + r} ${cy}`);
        } else {
          const R = parseFloat(getComputedStyle(n).borderBottomLeftRadius) || 26, ri = Math.max(2, R - o), L = 160;
          hintPath.setAttribute('d', `M ${o} ${h - R - L} L ${o} ${h - R} A ${ri} ${ri} 0 0 0 ${R} ${h - o} L ${R + L} ${h - o}`);
        }
      }
      if (typeof ResizeObserver !== 'undefined') new ResizeObserver(layoutHint).observe(n);
      requestAnimationFrame(layoutHint);
      let pid = null, x0 = 0, y0 = 0, ox = 0, oy = 0, vx = 0, vy = 0, anim = 0, dir = '', sentAt = 0, sent = null;
      const reach = () => Math.max(40, (axis === 'y' ? n.offsetHeight : axis === 'x' ? n.offsetWidth : Math.min(n.offsetWidth, n.offsetHeight)) * (axis === 'xy' ? 0.38 : 0.36));
      const local = (e) => {
        const [x, y] = remote.toLocal(e.clientX, e.clientY);
        let lx = 0, ly = 0;
        for (let p = n; p; p = p.offsetParent) { lx += p.offsetLeft; ly += p.offsetTop; }   // same (rotated) frame as toLocal
        return [x - lx, y - ly];
      };
      const value = () => {
        const R = reach(), m = Math.hypot(ox, oy) / R;
        const k = m < DZ ? 0 : Math.min(1, (m - DZ) / (0.85 - DZ)) / (m || 1);
        return axis === 'xy' ? { x: +(ox / R * k).toFixed(3), y: +(oy / R * k).toFixed(3) } : +((axis === 'x' ? ox : oy) / R * k).toFixed(3);
      };
      function emitValue(force) {
        const v = value();
        const d = axis === 'xy' ? (Math.abs(v.x) + Math.abs(v.y) ? `${Math.sign(v.x)},${Math.sign(v.y)}` : '') : String(Math.sign(v));
        if (d !== dir) { dir = d; n.dataset.dir = axis === 'xy' ? (d ? '1' : '') : d; if (d && d !== '0') buzz(HAPTIC.light); }
        n.setAttribute('aria-valuenow', axis === 'xy' ? `${v.x},${v.y}` : String(v));
        const now = performance.now();
        const zero = (w) => (axis === 'xy' ? !w.x && !w.y : !w);
        const moved = sent == null || (axis === 'xy' ? Math.hypot(v.x - sent.x, v.y - sent.y) : Math.abs(v - sent)) > 0.04;
        // small moves are throttled; crossing into or out of the dead zone always goes out
        if (force || moved || zero(v) !== zero(sent) || now - sentAt > 80) { sent = v; sentAt = now; remote.input(key, v); }
      }
      function render() {
        const R = reach(), m = Math.min(1, Math.hypot(ox, oy) / R);
        n.style.setProperty('--ox', ox.toFixed(1) + 'px');
        n.style.setProperty('--oy', oy.toFixed(1) + 'px');
        n.style.setProperty('--bl', Math.hypot(ox, oy).toFixed(1) + 'px');
        n.style.setProperty('--ba', Math.atan2(oy, ox).toFixed(4) + 'rad');
        n.style.setProperty('--bt', (1 - m * 0.6).toFixed(3));
      }
      function track(x, y) {
        const R = reach();
        let dx = axis === 'y' ? 0 : x - x0, dy = axis === 'x' ? 0 : y - y0;
        const d = Math.hypot(dx, dy), e = d ? R * Math.tanh(d / R) / d : 0;   // elastic: easy at first, stiffer further out
        ox = dx * e; oy = dy * e;
        emitValue();
        render();
      }
      function springBack() {
        cancelAnimationFrame(anim);
        let last = performance.now();
        const step = (t) => {
          const dt = Math.min(32, t - last) / 16.67;
          last = t;
          vx += -0.22 * ox * dt; vy += -0.22 * oy * dt;
          vx *= Math.pow(0.78, dt); vy *= Math.pow(0.78, dt);
          ox += vx * dt; oy += vy * dt;
          if (Math.hypot(ox, oy) < 0.3 && Math.hypot(vx, vy) < 0.3) { ox = oy = vx = vy = 0; render(); return; }
          render();
          anim = requestAnimationFrame(step);
        };
        anim = requestAnimationFrame(step);
      }
      function release() {
        pid = null;
        buzz(HAPTIC.release);
        n.classList.remove('on');
        const R = reach();
        ox = clamp(ox, -R, R); oy = clamp(oy, -R, R);
        dir = ''; n.dataset.dir = '';
        sent = axis === 'xy' ? { x: 0, y: 0 } : 0;
        remote.input(key, sent);
        springBack();
      }
      n.addEventListener('pointerdown', (e) => {
        if (pid !== null) return;
        e.preventDefault();
        pid = e.pointerId;
        try { n.setPointerCapture(e.pointerId); } catch {}
        cancelAnimationFrame(anim);
        vx = vy = 0;
        // pick the band up where it is (it may still be springing back)
        const R = reach(), [x, y] = local(e), d = Math.hypot(ox, oy);
        const back = d ? (R * Math.atanh(clamp(d / R, 0, 0.99))) / d : 0;
        x0 = x - ox * back; y0 = y - oy * back;
        n.classList.add('on');
        pop(n);
        buzz(HAPTIC.light);
        track(x, y);
      });
      n.addEventListener('pointermove', (e) => { if (e.pointerId === pid) track(...local(e)); });
      for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) n.addEventListener(ev, (e) => { if (e.pointerId === pid) release(); });
      remote.onRelease(() => { if (pid !== null) release(); });
      remote.input(key, axis === 'xy' ? { x: 0, y: 0 } : 0);
      return guide(n, o.guideTitle || o.label || (axis === 'xy' ? 'Stick' : 'Steer'), o.guide || 'Drag the thumb: further means faster. It springs back');
    };
    kit.joystick = (o = {}) => kit.stick({ axis: 'xy', ...o });
    kit.trackpad = (o = {}) => kit.stick({ axis: 'x', ...o });

    /* ── ability: a tile with an icon, name and a count / timer, that recharges ──
       { label, icon, action, tone, glow (pulse while ready),
         bind: { cooldown: 'stateKey' (ms left), cooldownTotal: 'key' | ms,
                 active: 'key' (ms left of a running effect: the tile sinks in and drains), activeTotal: 'key' | ms,
                 count: 'key' (charges: ×n, empty at 0), meta: 'key' (any text), enabled: 'key' (false greys it) },
         guide }  Methods: .cooldown(ms, total), .activate(ms, total), .setCount(n), .setMeta(text), .setEnabled(b) */
    kit.ability = (o = {}) => {
      const n = el(`<button type="button" class="rk-ability ${toneCls(o.tone || 'cyan')}${o.glow ? ' rk-glow' : ''}">
        <span class="rk-drain"></span>${icon(o.icon, 'rk-ab-icon')}
        <span class="rk-ab-text"><span class="rk-ab-label">${esc(o.label || '')}</span><span class="rk-ab-meta">${esc(o.meta ?? 'GO')}</span></span>
      </button>`);
      const meta = n.querySelector('.rk-ab-meta');
      let cdEnd = 0, cdTotal = 1, actEnd = 0, actTotal = 1, count = null, enabled = true, text = o.meta ?? 'GO', frozen = 0;
      const now = () => frozen || performance.now();
      const put = (t) => { t = String(t); if (meta.textContent !== t) meta.textContent = t; };
      function tick() {
        const t = now(), cd = Math.max(0, cdEnd - t), act = Math.max(0, actEnd - t);
        const empty = count != null && count <= 0 && !act;
        const ready = enabled && !cd && !act && !empty;
        n.classList.toggle('active', act > 0);
        n.classList.toggle('ending', act > 0 && act < 1500);
        n.classList.toggle('cooling', cd > 0);
        n.classList.toggle('empty', empty || !enabled);
        n.classList.toggle('ready', ready);
        n.classList.toggle('off', !ready);
        n.style.setProperty('--p', act ? (act / actTotal).toFixed(3) : cd ? (1 - cd / cdTotal).toFixed(3) : 0);
        put(act ? secs(act) : cd ? secs(cd) : count != null ? '×' + Math.max(0, count) : text);
        if (act || cd) requestAnimationFrame(tick);
      }
      // the host's clock stops while paused: hold the timers instead of letting them run down between updates
      remote.on('phase', (p) => { frozen = p === 'running' ? 0 : performance.now(); if (!frozen) tick(); });
      if (remote.phase !== 'running') frozen = performance.now();
      Object.assign(n, {
        cooldown(ms, total) { const t = performance.now(); cdEnd = t + Math.max(0, ms || 0); if (total) cdTotal = total; if (frozen) frozen = t; tick(); },
        activate(ms, total) { const t = performance.now(); actEnd = t + Math.max(0, ms || 0); if (total) actTotal = total; if (frozen) frozen = t; tick(); },
        setCount(v) { count = v; tick(); },
        setMeta(v) { text = v; tick(); },
        setEnabled(v) { enabled = !!v; tick(); },
      });
      pressable(n, {
        down: () => {
          if (!n.classList.contains('ready')) { buzz(o.denyBuzz ?? HAPTIC.deny); n.classList.remove('deny'); void n.offsetWidth; n.classList.add('deny'); return; }
          buzz(o.buzz ?? HAPTIC.ability);
          if (o.action) remote.action(o.action, o.data);
          o.onPress && o.onPress();
        },
      });
      const b = o.bind || {};
      if (Object.keys(b).length) bindState((s) => {
        const num = (k, d) => (typeof k === 'number' ? k : pick(s, k) ?? d);
        if (b.cooldown != null && pick(s, b.cooldown) !== undefined) n.cooldown(pick(s, b.cooldown), num(b.cooldownTotal, cdTotal));
        if (b.active != null && pick(s, b.active) !== undefined) n.activate(pick(s, b.active), num(b.activeTotal, actTotal));
        if (b.count != null && pick(s, b.count) !== undefined) n.setCount(pick(s, b.count));
        if (b.meta != null && pick(s, b.meta) !== undefined) n.setMeta(pick(s, b.meta));
        if (b.enabled != null && pick(s, b.enabled) !== undefined) n.setEnabled(pick(s, b.enabled));
      });
      tick();
      return guide(n, o.guideTitle || o.label, o.guide);
    };

    /* ── meter: a striped bar with a label and %, that flashes when it drops and shimmers when it rises ──
       { label, icon, bind: 'stateKey', max: 100, warn: 0.5, crit: 0.1 (fractions), unit: '%' | '' | 'raw', color, guide }
       Method: .set(value, max) */
    kit.meter = (o = {}) => {
      const n = el(`<div class="rk-meter">
        <div class="rk-meter-row"><span class="rk-meter-label">${icon(o.icon)}${esc(o.label || '')}</span><span class="rk-meter-val"></span></div>
        <div class="rk-meter-track"><div class="rk-meter-bar"></div></div>
      </div>`);
      const bar = n.querySelector('.rk-meter-bar'), val = n.querySelector('.rk-meter-val');
      if (o.color) bar.style.backgroundColor = o.color;
      let max = o.max || 100, cur = null;
      n.set = (v, m) => {
        if (m) max = m;
        v = clamp(+v || 0, 0, max);
        const f = v / max;
        if (cur != null && v < cur) { n.classList.remove('hit'); void n.offsetWidth; n.classList.add('hit'); }
        if (cur != null && v > cur) { bar.classList.add('rise'); clearTimeout(n._rt); n._rt = setTimeout(() => bar.classList.remove('rise'), 1200); }
        cur = v;
        bar.style.width = f * 100 + '%';
        bar.classList.toggle('warn', f < (o.warn ?? 0.5) && f >= (o.crit ?? 0.1));
        bar.classList.toggle('crit', f < (o.crit ?? 0.1));
        val.classList.toggle('low', f < (o.crit ?? 0.1));
        val.textContent = o.unit === 'raw' ? `${Math.round(v)}/${max}` : o.unit === '' ? String(Math.round(v)) : Math.round(f * 100) + '%';
      };
      n.set(o.value ?? max);
      if (o.bind) bindState((s) => { const v = pick(s, o.bind); if (v !== undefined) n.set(v, o.bindMax ? pick(s, o.bindMax) : undefined); });
      return guide(n, o.guideTitle || o.label, o.guide);
    };

    /* ── stats: a card of small readouts side by side ──
       [{ key, label, bind, kind: 'number' (big gold, bumps on change) | 'pips' (max, filled n) | 'text', max, guide }]
       Method: .set(key, value) */
    kit.stats = (cells = [], o = {}) => {
      const n = el('<div class="rk-stats"></div>');
      n.style.setProperty('--n', cells.length);
      const map = {};
      cells.forEach((c, i) => {
        const key = c.key || c.bind || 'c' + i;
        const cell = el(`<div class="rk-stat" data-stat="${esc(key)}"><span class="rk-stat-label">${esc(c.label || '')}</span><span class="rk-stat-val rk-kind-${c.kind || 'number'}"></span></div>`);
        guide(cell, c.guideTitle || c.label, c.guide);
        const v = cell.lastElementChild;
        let last;
        const set = (x) => {
          if (x === last) return;
          if ((c.kind || 'number') === 'pips') {
            const max = c.max || 5, prev = last ?? x;
            v.innerHTML = Array.from({ length: max }, (_, k) => `<i class="${k < x ? 'on' : ''}${k < x && k >= prev ? ' pop' : ''}"></i>`).join('');
          } else {
            v.textContent = typeof x === 'number' ? x.toLocaleString() : String(x ?? '—');
            if (last !== undefined && c.kind !== 'text') { v.classList.remove('bump'); void v.offsetWidth; v.classList.add('bump'); }
          }
          last = x;
        };
        set(c.value ?? ((c.kind || 'number') === 'pips' ? 0 : (c.kind === 'text' ? '—' : 0)));
        map[key] = set;
        if (c.bind) bindState((s) => { const x = pick(s, c.bind); if (x !== undefined) set(x); });
        n.appendChild(cell);
      });
      n.set = (key, value) => map[key] && map[key](value);
      return guide(n, o.guideTitle, o.guide);
    };

    /* ── slider: a flat fader ──
       { key, label, orient: 'vertical' | 'horizontal', spring: false (true: snaps back to `rest` on release),
         rest: 0, steps: 0 (snap to n detents), tone, guide }  input[key] = 0…1 */
    kit.slider = (o = {}) => {
      const vert = (o.orient || 'vertical') === 'vertical', key = o.key || 'throttle', rest = o.rest ?? 0;
      const n = el(`<div class="rk-slider ${vert ? 'rk-vert' : 'rk-horz'} ${toneCls(o.tone || 'gold')}" role="slider" aria-label="${esc(o.label || key)}" aria-valuemin="0" aria-valuemax="1">
        ${o.label ? `<span class="rk-slider-label">${esc(o.label)}</span>` : ''}
        <div class="rk-slider-track"><span class="rk-slider-fill"></span><span class="rk-slider-ticks"></span><span class="rk-slider-cap"></span></div>
      </div>`);
      noMenu(n);
      const track = n.querySelector('.rk-slider-track');
      let v = rest, pid = null, lastDetent = -1;
      const set = (x, send = true) => {
        x = clamp(x, 0, 1);
        if (o.steps) x = Math.round(x * o.steps) / o.steps;
        const det = Math.round(x * 10);
        if (det !== lastDetent) { lastDetent = det; if (pid !== null) buzz(det === 0 || det === 10 ? HAPTIC.stop : HAPTIC.tick); }
        v = x;
        n.style.setProperty('--v', x.toFixed(3));
        n.setAttribute('aria-valuenow', x.toFixed(2));
        if (send) remote.input(key, +x.toFixed(3));
      };
      const at = (e) => {
        const [x, y] = remote.toLocal(e.clientX, e.clientY);
        let lx = 0, ly = 0;
        for (let p = track; p; p = p.offsetParent) { lx += p.offsetLeft; ly += p.offsetTop; }
        return vert ? 1 - (y - ly) / track.offsetHeight : (x - lx) / track.offsetWidth;
      };
      n.addEventListener('pointerdown', (e) => { e.preventDefault(); pid = e.pointerId; try { n.setPointerCapture(pid); } catch {} n.classList.add('on'); pop(n); buzz(HAPTIC.light); set(at(e)); });
      n.addEventListener('pointermove', (e) => { if (e.pointerId === pid) set(at(e)); });
      const up = (e) => { if (e && e.pointerId !== pid) return; pid = null; n.classList.remove('on'); buzz(HAPTIC.release); if (o.spring) set(rest); };
      for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) n.addEventListener(ev, up);
      remote.onRelease(() => { if (pid !== null) up(); });
      n.set = (x) => set(x, true);
      set(rest, false);
      return guide(n, o.guideTitle || o.label || 'Slider', o.guide || (vert ? 'Slide up and down' : 'Slide left and right'));
    };

    /* ── face buttons: four round buttons in a diamond (A / B / X / Y) ──
       { buttons: [{ label, icon, tone, hold | tap }] in the order top, left, right, bottom, guide } */
    kit.face = (o = {}) => {
      const defs = o.buttons || [
        { label: 'Y', tone: 'gold', tap: 'y' }, { label: 'X', tone: 'blue', tap: 'x' },
        { label: 'B', tone: 'red', tap: 'b' }, { label: 'A', tone: 'green', tap: 'a' }];
      const n = el('<div class="rk-face"></div>');
      ['top', 'left', 'right', 'bottom'].forEach((pos, i) => {
        if (!defs[i]) return;
        const b = kit.button({ size: 'round', ...defs[i] });
        b.classList.add('rk-round');
        b.dataset.pos = pos;
        n.appendChild(b);
      });
      return guide(n, o.guideTitle || 'Buttons', o.guide);
    };

    /* ── tilt: steer by tilting the phone. A small switch that asks for motion permission (iOS) when turned on.
       { key: 'tilt', range: 30 (degrees for full lock), label, guide }  input[key] = -1…1 while on ── */
    kit.tilt = (o = {}) => {
      const key = o.key || 'tilt', range = o.range || 30;
      const b = kit.button({ label: o.label || 'Tilt', icon: 'mobile-screen', tone: 'slate', toneOn: 'violet', size: 'sm', title: 'Tilt to steer' });
      let on = false;
      const onMotion = (e) => {
        // the axis that runs across the phone as it's held (landscape uses beta)
        const a = remote.landscape ? e.beta : e.gamma;
        if (a == null) return;
        remote.input(key, +clamp(a / range, -1, 1).toFixed(3));
      };
      b.addEventListener('pointerdown', async () => {
        on = !on;
        if (on && typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) {
          try { if ((await DeviceOrientationEvent.requestPermission()) !== 'granted') on = false; } catch { on = false; }
        }
        b.setOn(on);
        if (on) window.addEventListener('deviceorientation', onMotion);
        else { window.removeEventListener('deviceorientation', onMotion); remote.input(key, 0); }
      });
      return guide(b, o.guideTitle || 'Tilt', o.guide || 'Turn on to steer by tilting the phone');
    };

    /* ── bind anything else to the host's state: rk.bind(s => el.textContent = s.ammo) ── */
    // build the whole remote from a shared controls table (sdk/controls.js): rk.auto(CONTROLS, { hud: [rk.meter(...)] })
    kit.auto = (defs, extra) => {
      if (!C.controlsToRemote) throw new Error('rk.auto needs /sdk/controls.js loaded before remotekit.js');
      return C.controlsToRemote(kit, defs, extra);
    };
    kit.bind = bindState;
    kit.HAPTIC = HAPTIC;
    kit.TONES = TONES;
    return kit;
  }

  root.RemoteKit = RemoteKit;
  C.RemoteKit = RemoteKit;
})(window);
