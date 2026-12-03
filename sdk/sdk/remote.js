// emberkit SDK — the phone side. Handles joining, the callsign screen, the top bar, the settings drawer, the
// Start/Pause row, rotation to landscape, toasts and overlays; you supply the controls (RemoteKit makes that quick).
//
//   const remote = Console.remote({ title: 'My Game' });
//   remote.input('left', true)          a held control (the host sees player.input.left === true until you release it)
//   remote.action('jump')               a one-shot tap
//   remote.on('state', (s) => ...)      per-player HUD state from host.setState()
//   remote.on('event', (name, data) => ...)   one-off events from host.event()
//
// Put your controls in <div id="controls"> using data-slot="hud" | "actions" | "move" (see remote.css).
// Requires identity.js loaded first. Full reference: AGENTS.md.
(function (root) {
  const C = root.Console = root.Console || {};
  const ID = C.identity;
  const esc = ID.esc;
  const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  const icon = (i) => (!i ? '' : /^</.test(i) ? i : `<i class="${/\bfa-/.test(i) ? esc(i) : 'fas fa-' + esc(i)}"></i>`);
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  };

  C.remote = function (opts = {}) {
    const cfg = Object.assign({
      title: '',               // shown above the room-code field
      root: 'controls',        // id (or element) of your controls container
      identity: true,          // ask for a callsign + glyph after joining
      rotate: true,            // the rotate-to-landscape button
      hand: true,              // the left/right-handed switch (landscape)
      startButton: true,       // the Start / Pause row
      leaderboardButton: true, // the trophy that appears while paused / over
      sounds: true,            // a little "clink" on join
      haptics: true,           // RemoteKit controls vibrate on press (Android) / tick (iOS 18+)
      demo: null,              // what ?demo=1 shows (the big screen's Rules → Remote tab): { state, phase, name, glyph }
    }, opts);
    const listeners = new Map();
    const on = (type, fn) => { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); return () => listeners.get(type).delete(fn); };
    const emit = (type, ...a) => { const s = listeners.get(type); if (s) for (const fn of [...s]) { try { fn(...a); } catch (e) { console.error(e); } } };

    const params = new URLSearchParams(location.search);
    const DEMO = params.has('demo');
    const urlRoom = (params.get('room') || '').toUpperCase();
    document.body.classList.add('remote-body');

    /* ═════════════ chrome ═════════════ */
    const topbar = el(`<div class="r-topbar hidden">
      <button class="r-pilot" aria-label="Change callsign" data-guide="Callsign" data-guide-text="Your name and glyph on the big screen. Tap to change"${cfg.identity ? '' : ' hidden'}>
        <span class="r-pilot-icon"></span><span class="r-pilot-name"></span>
      </button>
      <div class="r-topbar-right">
        <div class="r-room-badge" data-guide="Room code" data-guide-text="The dot is green while you're connected"><span class="r-status-dot"></span><span class="r-room-label">—</span></div>
        ${cfg.hand ? '<button class="r-topbar-config r-hand" aria-label="Switch to left-handed controls" data-guide="Hand" data-guide-text="Left- or right-handed layout"><i class="fas fa-hand"></i><span>R</span></button>' : ''}
        ${cfg.rotate ? '<button class="r-topbar-config r-rotate" aria-label="Rotate to landscape" data-guide="Rotate" data-guide-text="Switch between portrait and landscape"><i class="fas fa-mobile-screen-button"></i></button>' : ''}
        <button class="r-topbar-config r-conn" aria-label="Settings" data-guide="Settings" data-guide-text="Room, ping and options"><i class="fas fa-toolbox"></i></button>
      </div>
    </div>`);
    const joinScreen = el(`<div class="r-join-screen r-intro">
      ${cfg.title ? `<h1 class="r-join-title">${esc(cfg.title)}</h1>` : ''}
      <i class="fas fa-gamepad r-join-icon"></i>
      <input class="r-room-input" placeholder="XXXXX" maxlength="8" inputmode="text" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" aria-label="Room code" />
      <button class="r-join-btn r-intro"><i class="fas fa-arrow-right"></i> Join</button>
    </div>`);
    const csEl = el(`<div class="r-cs hidden" role="dialog" aria-labelledby="rCsTitle">
      <div class="r-cs-main">
        <h1 class="r-cs-title" id="rCsTitle">Enter Callsign</h1>
        <div class="r-cs-field">
          <input class="r-room-input r-cs-input" maxlength="${ID.MAX_LEN}" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" enterkeyhint="done" aria-labelledby="rCsTitle" />
          <button class="r-cs-dice" type="button" aria-label="Suggest a callsign"><span class="die" aria-hidden="true"><i class="f1"></i><i class="f2"></i><i class="f3"></i><i class="f4"></i><i class="f5"></i><i class="f6"></i></span></button>
        </div>
      </div>
      <div class="r-cs-side">
        <div class="r-cs-label">Glyph<span></span></div>
        <div class="r-cs-symbols" role="radiogroup" aria-label="Glyph"></div>
      </div>
      <button class="r-join-btn r-cs-go" type="button"><i class="fas fa-arrow-right"></i> <span>Continue</span></button>
    </div>`);
    const overlayEl = el('<div class="r-overlay hidden" aria-live="assertive"></div>');
    const drawerOverlay = el('<div class="drawer-overlay"></div>');
    const drawer = el(`<div class="remote-drawer" role="dialog" aria-label="Settings">
      <div class="drawer-handle"></div>
      <div class="popover-inner">
        <div class="r-drawer-join"><input class="r-room-input r-room-input-sm" placeholder="Room" maxlength="8" inputmode="text" autocomplete="off" autocorrect="off" spellcheck="false" aria-label="Switch room" /></div>
        <div class="c-divider"></div>
        <div class="kv-row"><span class="kv-key">Room</span><span class="kv-dash"></span><span class="kv-val" data-k="room">—</span></div>
        <div class="kv-row"><span class="kv-key">Player</span><span class="kv-dash"></span><span class="kv-val" data-k="player">—</span></div>
        <div class="kv-row"><span class="kv-key">Ping</span><span class="kv-dash"></span><span class="kv-val" data-k="ping">—</span></div>
        <div class="r-drawer-extra"></div>
      </div>
    </div>`);

    let controlsEl = typeof cfg.root === 'string' ? document.getElementById(cfg.root) : cfg.root;
    if (!controlsEl) { controlsEl = document.createElement('div'); controlsEl.id = 'controls'; document.body.appendChild(controlsEl); }
    controlsEl.classList.add('r-controls', 'hidden');
    let startRow = null, startBtn = null, lbBtn = null, toastEl = null;
    if (cfg.startButton) {
      startRow = el(`<div class="r-start-row">
        <div class="r-toast" role="status" aria-live="polite"></div>
        <button class="r-start-btn" data-mode="start" data-guide="Start / Pause" data-guide-text="For every player at once"><i class="fas fa-bolt"></i> Start</button>
        ${cfg.leaderboardButton ? '<button class="r-lb-btn" aria-label="Show the leaderboard on the big screen" data-guide="Leaderboard" data-guide-text="While paused or over: standings on the big screen"><i class="fas fa-trophy"></i></button>' : ''}
      </div>`);
      controlsEl.appendChild(startRow);
      startBtn = startRow.querySelector('.r-start-btn'); lbBtn = startRow.querySelector('.r-lb-btn'); toastEl = startRow.querySelector('.r-toast');
    } else {
      toastEl = el('<div class="r-toast" role="status" aria-live="polite" style="position:fixed;inset:auto 14px 14px;height:56px"></div>');
      document.body.appendChild(toastEl);
    }
    document.body.prepend(topbar, joinScreen);
    document.body.append(csEl, overlayEl, drawerOverlay, drawer);

    const q = (root, s) => root.querySelector(s);
    const roomInput = q(joinScreen, 'input'), joinBtn = q(joinScreen, 'button');
    const roomLabel = q(topbar, '.r-room-label'), statusDot = q(topbar, '.r-status-dot');
    const pilotBtn = q(topbar, '.r-pilot'), pilotIcon = q(topbar, '.r-pilot-icon'), pilotName = q(topbar, '.r-pilot-name');
    const handBtn = q(topbar, '.r-hand'), rotBtn = q(topbar, '.r-rotate'), connBtn = q(topbar, '.r-conn');
    const csInput = q(csEl, '.r-cs-input'), csDice = q(csEl, '.r-cs-dice'), csDie = q(csEl, '.die'), csSymbols = q(csEl, '.r-cs-symbols');
    const csSymName = q(csEl, '.r-cs-label span'), csGo = q(csEl, '.r-cs-go'), csGoLabel = q(csEl, '.r-cs-go span');
    const drawerRoomInput = q(drawer, 'input'), drawerExtra = q(drawer, '.r-drawer-extra');
    const kv = (k) => q(drawer, `[data-k="${k}"]`);
    if (urlRoom) roomInput.value = urlRoom;

    /* ═════════════ feedback ═════════════ */
    let audioCtx;
    function clink() {
      if (!cfg.sounds) return;
      try {
        if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const t = audioCtx.currentTime, osc = audioCtx.createOscillator(), gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(1200, t);
        osc.frequency.exponentialRampToValueAtTime(2400, t + 0.06);
        osc.frequency.exponentialRampToValueAtTime(800, t + 0.15);
        gain.gain.setValueAtTime(0.25, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
        osc.connect(gain).connect(audioCtx.destination);
        osc.start(); osc.stop(t + 0.2);
      } catch {}
    }
    // Android: the Vibration API. iOS has none, but Safari 18+ plays a system tick when an <input switch> is toggled
    // from a user gesture, so a hidden one stands in (one tick per call; patterns collapse to a single tap there).
    let iosSwitch = null;
    function buzz(pattern) {
      if (!pattern) return;
      try {
        if (navigator.vibrate) { navigator.vibrate(pattern); return; }
        if (!iosSwitch) {
          iosSwitch = document.createElement('label');
          iosSwitch.setAttribute('aria-hidden', 'true');
          iosSwitch.style.cssText = 'position:fixed;left:-200px;top:0;width:1px;height:1px;opacity:0;pointer-events:none';
          iosSwitch.innerHTML = '<input type="checkbox" switch tabindex="-1">';
          document.body.appendChild(iosSwitch);
        }
        iosSwitch.click();
      } catch {}
    }
    let toastTimer = 0;
    function toast(text, color, ms = 1300) {
      if (!toastEl) return;
      if (typeof text === 'string') toastEl.textContent = text; else toastEl.replaceChildren(...[].concat(text));
      toastEl.style.color = color || '';
      toastEl.classList.add('show');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms);
    }
    const restart = (x, cls) => { x.classList.remove(cls); void x.offsetWidth; x.classList.add(cls); };

    /* ═════════════ overlays ═════════════ */
    // { tone: 'danger'|'gold'|'info', icon, title, text, countdown (ms; "{s}" in text counts down), stats: [{label, value}],
    //   actions: [{ label, icon, start: true | leaderboard: true | action: 'name' }], passive (taps pass through) }
    let overlayTimer = 0, overlayData = null;
    function overlay(o) {
      cancelAnimationFrame(overlayTimer);
      overlayData = o;
      if (!o) { overlayEl.classList.add('hidden'); return; }
      releaseControls();
      overlayEl.dataset.tone = o.tone || 'info';
      overlayEl.classList.toggle('passive', !!o.passive || !(o.actions && o.actions.length));
      overlayEl.innerHTML = `${o.icon ? icon(o.icon) : ''}${o.title ? `<b>${esc(o.title)}</b>` : ''}<small></small>
        ${o.stats && o.stats.length ? `<div class="r-overlay-stats">${o.stats.map((s) => `<span><small>${esc(s.label)}</small><em>${esc(s.value)}</em></span>`).join('')}</div>` : ''}
        ${o.actions && o.actions.length ? `<div class="r-overlay-actions">${o.actions.map((a, i) => a.leaderboard
          ? `<button class="r-lb-btn" data-i="${i}" aria-label="${esc(a.label || 'Leaderboard')}">${icon(a.icon || 'trophy')}</button>`
          : `<button class="r-start-btn" data-i="${i}">${icon(a.icon)} ${esc(a.label || '')}</button>`).join('')}</div>` : ''}`;
      overlayEl.classList.remove('hidden');
      const small = overlayEl.querySelector(':scope > small');
      const endAt = o.countdown ? performance.now() + o.countdown : 0;
      const tick = () => {
        const left = endAt ? Math.max(0, endAt - performance.now()) : 0;
        small.textContent = String(o.text || '').replace('{s}', (left / 1000).toFixed(1));
        if (endAt && left > 0) overlayTimer = requestAnimationFrame(tick);
        else if (endAt && o.autoClose !== false) overlay(null);
      };
      tick();
    }
    overlayEl.addEventListener('click', (e) => {
      const b = e.target.closest('[data-i]');
      if (!b || !overlayData) return;
      const a = overlayData.actions[+b.dataset.i];
      buzz(15);
      if (a.start) sendRaw({ type: 'sdk:start' });
      else if (a.leaderboard) sendRaw({ type: 'sdk:leaderboard' });
      else if (a.action) api.action(a.action, a.data);
      if (a.close) overlay(null);
    });

    /* ═════════════ connection ═════════════ */
    let ws = null, myId = null, joinedRoom = '', gameReady = false, isConnected = false, suppressClose = false;
    let phase = 'lobby', slot = -1, rtt = null;
    const state = {};
    const sendRaw = (obj) => { if (ws && ws.readyState === WebSocket.OPEN) { ws.send(JSON.stringify(obj)); return true; } return false; };
    function setStatus(c) { isConnected = c; statusDot.classList.toggle('connected', c); statusDot.classList.toggle('disconnected', !c); }

    function connect(room) {
      room = (room || '').trim().toUpperCase();
      clearJoinError();
      if (!room) return;
      if (room !== joinedRoom) myId = null;   // a new room starts fresh; the same room resumes our player id
      joinedRoom = room;
      if (ws) { suppressClose = true; try { ws.close(); } catch {} }
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const sock = ws = new WebSocket(`${proto}://${location.host}`);
      sock.addEventListener('open', () => sock.send(JSON.stringify({ type: 'join', room, role: 'remote', playerId: myId, name: callsign, glyph })));
      sock.addEventListener('message', (ev) => { let m; try { m = JSON.parse(ev.data); } catch { return; } onMessage(m); });
      sock.addEventListener('close', () => {
        if (sock !== ws) return;
        setStatus(false);
        emit('disconnect');
        if (suppressClose) { suppressClose = false; return; }
        // a dropped connection to a room we were playing in: try to get back in quietly, then give up to the join screen
        if (myId != null && retries < 4) { retries++; setTimeout(() => connect(joinedRoom), 600 * retries); return; }
        showJoinScreen();
      });
    }
    let retries = 0;

    function onMessage(m) {
      switch (m.type) {
        case 'joined':
          retries = 0;
          myId = m.playerId;
          roomLabel.textContent = m.room;
          kv('room').textContent = m.room;
          setStatus(true);
          clink();
          renderPilot();
          emit('connect', m.room, myId);
          if (cfg.identity && !profileReady) showCallsign('join');
          else { profileReady = true; sendProfile(); if (gameReady) showControls(); }
          return;
        case 'status':
          gameReady = !!m.ready;
          if (gameReady && profileReady && myId != null) showControls();
          return;
        case 'pong': rtt = performance.now() - m.t; kv('ping').textContent = Math.round(rtt) + 'ms'; return;
        case 'error':
          if (m.code === 'room-not-found' || m.code === 'room-full') showJoinError(m.code === 'room-full' ? 'Room full' : 'Room not found');
          return;
        case 'sdk:welcome':
          setSlot(m.slot, m.color);
          setPhase(m.phase);
          if (m.state) { Object.assign(state, m.state); emit('state', state, m.state); }
          (m.carousels || []).forEach(upsertCarousel);
          emit('welcome', m);
          return;
        case 'sdk:phase': setPhase(m.phase); return;
        case 'sdk:state': Object.assign(state, m.state); emit('state', state, m.state); return;
        case 'sdk:event': emit('event', m.name, m.data); emit('event:' + m.name, m.data); return;
        case 'sdk:toast': toast(m.text, m.color); return;
        case 'sdk:buzz': buzz(m.pattern); return;
        case 'sdk:overlay': overlay(m.overlay); return;
        case 'sdk:over':
          buzz([40, 60, 40, 60, 120]);
          overlay({ tone: 'gold', icon: 'flag-checkered', title: m.title || 'Game over', text: m.rank ? `You placed #${m.rank} of ${m.of}` : '',
            stats: m.stats, actions: [{ label: 'Play again', icon: 'rotate-right', start: true }, ...(cfg.leaderboardButton ? [{ leaderboard: true }] : [])] });
          return;
        case 'sdk:carousel': upsertCarousel(m); return;
        case 'sdk:pick': { const c = carousels.get(m.id); if (c) c.show(m.value); return; }
        default: emit('message', m); emit('message:' + m.type, m);
      }
    }

    /* ═════════════ phase + Start button ═════════════ */
    const START = {
      start: '<i class="fas fa-bolt"></i> Start',
      pause: '<i class="fas fa-pause"></i> Pause',
      resume: '<i class="fas fa-play"></i> Resume',
      again: '<i class="fas fa-rotate-right"></i> Play again',
    };
    function setPhase(p) {
      if (!p) return;
      const prev = phase;
      phase = p;
      if (startBtn) {
        const mode = p === 'running' ? 'pause' : p === 'paused' ? 'resume' : p === 'over' ? 'again' : 'start';
        if (startBtn.dataset.mode !== mode) { startBtn.dataset.mode = mode; startBtn.innerHTML = START[mode]; }
      }
      if (lbBtn) lbBtn.classList.toggle('show', p === 'paused' || p === 'over');
      if (p !== 'over' && overlayData && overlayData.tone === 'gold') overlay(null);
      if (p !== 'running') releaseControls();
      if (prev !== p) emit('phase', p, prev);
    }
    if (startBtn) startBtn.addEventListener('click', () => { buzz(12); sendRaw({ type: 'sdk:start' }); });
    if (lbBtn) lbBtn.addEventListener('click', () => { buzz(15); sendRaw({ type: 'sdk:leaderboard' }); });

    /* ═════════════ screens ═════════════ */
    function showControls() {
      if (!csEl.classList.contains('hidden')) return;
      joinScreen.classList.add('slide-out');
      topbar.classList.remove('hidden');
      setTimeout(() => {
        joinScreen.classList.add('hidden');
        if (!controlsEl.classList.contains('hidden')) return;
        controlsEl.classList.remove('hidden');
        restart(controlsEl, 'fade-in');
        applyOrientation();
        emit('ready');
      }, 350);
    }
    function showJoinScreen() {
      csEl.classList.add('hidden');
      csMode = null;
      releaseControls();
      overlay(null);
      controlsEl.classList.add('hidden');
      joinScreen.classList.remove('hidden', 'slide-out');
      joinScreen.classList.add('r-intro'); joinBtn.classList.add('r-intro');
      topbar.classList.add('hidden');
      setPhase('lobby');
      applyOrientation();
    }
    let joinErrorTimer = 0;
    function showJoinError(text) {
      clearTimeout(joinErrorTimer);
      joinBtn.classList.add('r-join-btn-error');
      joinBtn.innerHTML = '<i class="fas fa-xmark"></i> ' + esc(text);
      roomInput.classList.add('r-room-input-error');
      joinScreen.querySelector('.r-join-icon').classList.add('r-join-icon-error');
      restart(joinBtn, 'r-shake');
      restart(joinScreen, 'r-page-shake');
      joinErrorTimer = setTimeout(clearJoinError, 2600);
      myId = null;
      suppressClose = true;
      if (ws) { try { ws.close(); } catch {} }
      if (joinScreen.classList.contains('hidden')) showJoinScreen();
    }
    function clearJoinError() {
      clearTimeout(joinErrorTimer);
      if (!joinBtn.classList.contains('r-join-btn-error')) return;
      joinBtn.classList.remove('r-join-btn-error', 'r-shake');
      joinBtn.innerHTML = '<i class="fas fa-arrow-right"></i> Join';
      roomInput.classList.remove('r-room-input-error');
      joinScreen.classList.remove('r-page-shake');
      joinScreen.querySelector('.r-join-icon').classList.remove('r-join-icon-error');
    }
    roomInput.addEventListener('input', clearJoinError);
    for (const x of [joinScreen, joinBtn]) x.addEventListener('animationend', (e) => { if (e.animationName === 'rFadeIn') x.classList.remove('r-intro'); });
    joinBtn.addEventListener('click', () => connect(roomInput.value));
    roomInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') connect(roomInput.value); });
    drawerRoomInput.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const room = drawerRoomInput.value.trim().toUpperCase();
      if (room) { connect(room); closeDrawer(); }
    });
    // the Join / Continue buttons ride up above the soft keyboard
    if (window.visualViewport) {
      const vv = window.visualViewport;
      const onResize = () => { const off = Math.max(0, window.innerHeight - vv.height) + 'px'; joinBtn.style.bottom = off; csGo.style.bottom = off; };
      vv.addEventListener('resize', onResize);
      vv.addEventListener('scroll', onResize);
    }

    /* ═════════════ identity: callsign + glyph ═════════════ */
    let callsign = ID.clean(store.get('console.callsign') || '').trim();
    let glyph = ID.BY_KEY[store.get('console.glyph')] ? store.get('console.glyph') : ID.GLYPHS[0].key;
    let profileReady = !cfg.identity, csMode = null;
    function setSlot(s, color) {
      slot = s;
      document.body.style.setProperty('--acc', color || ID.colorOf(s).color);
      renderPilot();
    }
    const accent = () => (slot >= 0 ? ID.colorOf(slot).color : '#2fd8ff');
    function renderPilot() {
      const name = callsign || (myId != null ? `P${myId}` : '—');
      pilotName.textContent = name;
      pilotIcon.innerHTML = ID.svg(glyph);
      kv('player').innerHTML = ID.badgeHTML(name, glyph, accent());
    }
    csSymbols.innerHTML = ID.GLYPHS.map((s) => `<button type="button" class="r-cs-sym" role="radio" data-sym="${s.key}" aria-label="${esc(s.name)}">${ID.svg(s.key)}</button>`).join('');
    function renderCallsign() {
      for (const b of csSymbols.children) b.setAttribute('aria-checked', String(b.dataset.sym === glyph));
      csSymName.textContent = ID.BY_KEY[glyph].name;
    }
    csSymbols.addEventListener('click', (e) => {
      const b = e.target.closest('[data-sym]');
      if (!b || b.dataset.sym === glyph) return;
      glyph = b.dataset.sym;
      buzz(8);
      renderCallsign();
      restart(b, 'pick');
    });
    csInput.addEventListener('input', () => clearTimeout(morphT));
    csInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') submitCallsign(); });
    // the die: a real cube that tumbles forward in 3D and lands on a different face each roll
    const DIE_FACE = { 1: [0, 0], 2: [0, -90], 3: [0, -180], 4: [0, 90], 5: [-90, 0], 6: [90, 0] };
    let dieX = 0, dieY = 0, dieFace = 1;
    function rollDie() {
      let f;
      do f = 1 + Math.floor(Math.random() * 6); while (f === dieFace);
      dieFace = f;
      const [fx, fy] = DIE_FACE[f];
      dieX = (Math.floor(dieX / 360) + 2) * 360 + fx;
      dieY = (Math.floor(dieY / 360) + 1) * 360 + fy;
      csDie.style.transform = `rotateX(${dieX}deg) rotateY(${dieY}deg)`;
    }
    // the new callsign unscrambles in from the front, a couple of letters still scrambling ahead of it
    const SCRAMBLE = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#%&?!';
    let morphT = 0;
    function morphTo(next) {
      clearTimeout(morphT);
      const from = ID.clean(csInput.value);
      let k = 0, tick = 0;
      const step = () => {
        const rnd = () => SCRAMBLE[Math.floor(Math.random() * SCRAMBLE.length)];
        if (k <= next.length) {
          const n = Math.min(2, next.length - k);
          csInput.value = next.slice(0, k) + Array.from({ length: n }, rnd).join('') + from.slice(k + n);
          if (++tick % 2 === 0) k++;
        } else if (csInput.value.length > next.length) {
          csInput.value = csInput.value.slice(0, -1);
        } else { csInput.value = next; return; }
        morphT = setTimeout(step, 38);
      };
      step();
    }
    csDice.addEventListener('click', () => { buzz(10); rollDie(); morphTo(ID.suggest(ID.clean(csInput.value).trim() || csInput.placeholder)); });
    csGo.addEventListener('click', submitCallsign);
    pilotBtn.addEventListener('click', () => { if (!cfg.identity || DEMO) return; buzz(8); showCallsign('edit'); });
    function showCallsign(mode) {
      csMode = mode;
      csInput.value = callsign;
      csInput.placeholder = ID.suggest();
      csGoLabel.textContent = mode === 'edit' ? 'Save' : 'Continue';
      releaseControls();
      renderCallsign();
      const reveal = () => { csEl.classList.remove('hidden'); applyOrientation(); };
      if (mode === 'join') {
        topbar.classList.add('hidden'); controlsEl.classList.add('hidden');
        if (!joinScreen.classList.contains('hidden')) {
          roomInput.blur();
          joinScreen.classList.add('slide-out');
          setTimeout(() => { joinScreen.classList.add('hidden'); if (csMode === 'join') reveal(); }, 350);
          return;
        }
      }
      reveal();
    }
    const sendProfile = () => sendRaw({ type: 'profile', name: callsign, glyph });
    function submitCallsign() {
      clearTimeout(morphT);
      callsign = ID.clean(csInput.value).trim() || csInput.placeholder;
      store.set('console.callsign', callsign);
      store.set('console.glyph', glyph);
      profileReady = true;
      sendProfile();
      renderPilot();
      csInput.blur();
      buzz([12, 30, 18]);
      clink();
      const wasJoin = csMode === 'join';
      csMode = null;
      csEl.classList.add('hidden');
      if (wasJoin && gameReady) showControls();
      else if (wasJoin) topbar.classList.remove('hidden');
      applyOrientation();
    }

    /* ═════════════ drawer (settings sheet) ═════════════ */
    function openDrawer() { drawer.classList.add('open'); drawerOverlay.classList.add('open'); if (joinedRoom) drawerRoomInput.value = joinedRoom; }
    function closeDrawer() { drawer.classList.remove('open'); drawerOverlay.classList.remove('open'); }
    connBtn.addEventListener('click', () => { buzz(8); openDrawer(); });
    drawerOverlay.addEventListener('click', closeDrawer);
    /* drag the sheet off to close it: it follows the finger, then closes past a third of its size or on a flick */
    {
      let drag = null;
      const side = () => document.body.classList.contains('r-land');
      const place = (d) => { drawer.style.transform = side() ? `translateX(${d}px)` : `translateX(-50%) translateY(${d}px)`; };
      const begin = (x, y, target) => {
        if (!drawer.classList.contains('open') || target.closest('input, .carousel')) return;
        drag = { x0: x, y0: y, d: 0, on: false, samples: [] };
      };
      const move = (x, y, e) => {
        if (!drag) return;
        const sheet = side();
        const along = sheet ? x - drag.x0 : y - drag.y0, across = sheet ? y - drag.y0 : x - drag.x0;
        if (!drag.on) {
          if (Math.abs(across) > 10 && Math.abs(across) > Math.abs(along)) { drag = null; return; }
          if (along < 6 || (!sheet && drawer.scrollTop > 0)) { if (along < -6) drag = null; return; }
          drag.on = true;
          drag.a0 = sheet ? x : y;
          drawer.style.transition = 'none';
          drawerOverlay.style.transition = 'none';
        }
        if (e.cancelable) e.preventDefault();
        const a = sheet ? x : y;
        drag.d = Math.max(0, a - drag.a0);
        drag.samples.push([performance.now(), a]);
        if (drag.samples.length > 6) drag.samples.shift();
        place(drag.d);
        drawerOverlay.style.opacity = String(Math.max(0, 1 - drag.d / (sheet ? drawer.offsetWidth : drawer.offsetHeight)));
      };
      const end = () => {
        if (!drag) return;
        const d = drag;
        drag = null;
        if (!d.on) return;
        const now = performance.now(), recent = d.samples.filter(([t]) => now - t < 120);
        const v = recent.length > 1 ? (recent[recent.length - 1][1] - recent[0][1]) / Math.max(1, recent[recent.length - 1][0] - recent[0][0]) : 0;
        drawer.style.transition = ''; drawer.style.transform = '';
        drawerOverlay.style.transition = ''; drawerOverlay.style.opacity = '';
        if (d.d > (side() ? drawer.offsetWidth : drawer.offsetHeight) / 3 || v > 0.45) closeDrawer();
      };
      drawer.addEventListener('touchstart', (e) => { const t = e.touches[0]; if (e.touches.length === 1) begin(...toLocal(t.clientX, t.clientY), e.target); }, { passive: true });
      drawer.addEventListener('touchmove', (e) => { const t = e.touches[0]; move(...toLocal(t.clientX, t.clientY), e); }, { passive: false });
      drawer.addEventListener('touchend', end);
      drawer.addEventListener('touchcancel', end);
      drawer.addEventListener('mousedown', (e) => begin(...toLocal(e.clientX, e.clientY), e.target));
      window.addEventListener('mousemove', (e) => move(...toLocal(e.clientX, e.clientY), e));
      window.addEventListener('mouseup', end);
    }
    // carousels the host shares (host.addCarousel): picking one here changes it on the big screen
    const carousels = new Map();
    function upsertCarousel(snap) {
      let c = carousels.get(snap.id);
      if (!c) {
        const box = el(`<div><div class="c-divider"></div>${snap.label ? `<div class="kv-row"><span class="kv-key">${esc(snap.label)}</span><span class="kv-dash"></span></div>` : ''}
          <div class="carousel-label" aria-live="polite"></div>
          <div class="carousel"><button class="carousel-nav" data-dir="-1" aria-label="Previous"><i class="fas fa-chevron-left"></i></button>
          <div class="carousel-window"><div class="carousel-track"></div></div>
          <button class="carousel-nav" data-dir="1" aria-label="Next"><i class="fas fa-chevron-right"></i></button></div></div>`);
        drawerExtra.appendChild(box);
        const track = q(box, '.carousel-track'), head = q(box, '.carousel-label');
        c = { items: [], cur: -1, track, head,
          show(i) {
            if (i === c.cur || !c.items[i]) return;
            const n = c.items.length, fwd = c.cur < 0 || (i - c.cur + n) % n <= n / 2;
            c.cur = i;
            track.style.transform = `translateX(-${i * 100}%)`;
            track.querySelectorAll('.carousel-item').forEach((x, k) => x.classList.toggle('active', k === i));
            head.textContent = c.items[i].name;
            head.style.setProperty('--dir', fwd ? 1 : -1);
            restart(head, 'swap');
          } };
        box.addEventListener('click', (e) => {
          const nav = e.target.closest('.carousel-nav'), item = e.target.closest('.carousel-item');
          const n = c.items.length;
          if (!n) return;
          const next = nav ? (((c.cur + +nav.dataset.dir) % n) + n) % n : item ? +item.dataset.i : null;
          if (next == null) return;
          buzz(8);
          c.show(next);
          sendRaw({ type: 'sdk:pick', id: snap.id, value: next });
        });
        carousels.set(snap.id, c);
      }
      c.items = snap.items;
      c.track.innerHTML = snap.items.map((it, i) => `<div class="carousel-item${snap.pixelated ? ' pixelated' : ''}" data-i="${i}">${it.image ? `<img src="${esc(it.image)}" alt="${esc(it.name)}" />` : `<div class="carousel-swatch" style="background:${esc(it.color || '#1b2440')}"></div>`}<span class="carousel-name">${esc(it.name)}</span></div>`).join('');
      c.cur = -1;
      c.show(snap.value);
    }

    /* ═════════════ orientation: portrait ⇄ landscape, and left / right hand ═════════════ */
    const nativeLand = () => innerWidth > innerHeight;
    let wantLand = nativeLand(), lastNative = wantLand;
    function applyOrientation() {
      const nat = nativeLand();
      // only the controller rotates: typing a callsign or a room code happens the way the phone is held
      const ctl = !controlsEl.classList.contains('hidden') && csEl.classList.contains('hidden');
      const land = ctl && cfg.rotate ? wantLand : nat;
      const rot = land === nat ? 0 : land ? 90 : -90;
      const rootEl = document.documentElement;
      if (rot) rootEl.dataset.rot = rot; else delete rootEl.dataset.rot;
      rootEl.style.setProperty('--app-w', (rot ? innerHeight : innerWidth) + 'px');
      rootEl.style.setProperty('--app-h', (rot ? innerWidth : innerHeight) + 'px');
      if (document.body.classList.contains('r-land') !== land) {
        document.body.classList.toggle('r-land', land);
        releaseControls();
        emit('orientation', land ? 'landscape' : 'portrait');
      }
      if (rotBtn) {
        rotBtn.classList.toggle('on', land);
        rotBtn.setAttribute('aria-label', land ? 'Rotate to portrait' : 'Rotate to landscape');
      }
    }
    // client (screen) coordinates → coordinates in the page's own, possibly rotated, frame. Use it for any
    // pointer maths in your own controls (RemoteKit already does).
    function toLocal(x, y) {
      const rot = document.documentElement.dataset.rot;
      if (rot === '90') return [y, innerWidth - x];
      if (rot === '-90') return [innerHeight - y, x];
      return [x, y];
    }
    window.addEventListener('resize', () => {
      const nat = nativeLand();
      if (nat !== lastNative && !(document.activeElement && document.activeElement.tagName === 'INPUT')) { lastNative = nat; wantLand = nat; }
      applyOrientation();
    });
    let lefty = store.get('console.lefty') === '1';
    function applyHand() {
      document.body.classList.toggle('r-lefty', lefty);
      if (!handBtn) return;
      handBtn.classList.toggle('on', lefty);
      handBtn.querySelector('span').textContent = lefty ? 'L' : 'R';
      handBtn.setAttribute('aria-label', lefty ? 'Switch to right-handed controls' : 'Switch to left-handed controls');
    }
    if (handBtn) handBtn.addEventListener('click', () => {
      lefty = !lefty;
      store.set('console.lefty', lefty ? '1' : '0');
      buzz(10);
      releaseControls();
      applyHand();
      restart(controlsEl, 'fade-in');
    });
    applyHand();
    if (rotBtn) rotBtn.addEventListener('click', async () => {
      wantLand = !document.body.classList.contains('r-land');
      buzz(12);
      applyOrientation();
      if (!matchMedia('(pointer: coarse)').matches) return;
      try {
        if (screen.orientation && screen.orientation.lock && document.documentElement.requestFullscreen) {
          if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
          await screen.orientation.lock(wantLand ? 'landscape' : 'portrait');
        }
      } catch {}
    });

    /* ═════════════ input ═════════════ */
    // held controls live in `input` and are sent whole on every change (and re-sent now and then, so a lost
    // packet can't leave a button stuck); one-shot taps go as actions
    const input = {};
    let sendQueued = false, lastInputSent = 0;
    function flushInput() {
      sendQueued = false;
      lastInputSent = performance.now();
      sendRaw({ type: 'input', input });
    }
    function queueInput() { if (!sendQueued) { sendQueued = true; queueMicrotask(flushInput); } }
    const releasers = new Set();
    function releaseControls() {
      for (const fn of releasers) { try { fn(); } catch {} }
      let changed = false;
      for (const k of Object.keys(input)) {
        const z = typeof input[k] === 'number' ? 0 : typeof input[k] === 'boolean' ? false : input[k] && typeof input[k] === 'object' ? { x: 0, y: 0 } : null;
        if (JSON.stringify(input[k]) !== JSON.stringify(z)) { input[k] = z; changed = true; }
      }
      if (changed) queueInput();
    }
    setInterval(() => {
      if (performance.now() - lastInputSent > 400 && Object.values(input).some((v) => v && (v === true || typeof v === 'number' || v.x || v.y))) flushInput();
      if (ws && ws.readyState === WebSocket.OPEN) sendRaw({ type: 'ping', t: performance.now() });
    }, 1000);
    document.addEventListener('visibilitychange', () => { if (document.hidden) releaseControls(); });

    const api = {
      on,
      input(key, value) {
        if (key && typeof key === 'object') { Object.assign(input, key); queueInput(); return; }
        if (input[key] === value) return;
        input[key] = value;
        queueInput();
      },
      action(name, data) { if (!DEMO) sendRaw({ type: 'action', action: name, data: data ?? null }); },
      send(type, data) { sendRaw({ ...(data || {}), type }); },
      release: releaseControls,
      onRelease(fn) { releasers.add(fn); return () => releasers.delete(fn); },
      toast, buzz, clink, overlay, toLocal,
      get state() { return state; },
      get inputs() { return input; },
      get phase() { return phase; },
      get playerId() { return myId; },
      get slot() { return slot; },
      get color() { return accent(); },
      get name() { return callsign || (myId != null ? `P${myId}` : ''); },
      get glyph() { return glyph; },
      get connected() { return isConnected; },
      get landscape() { return document.body.classList.contains('r-land'); },
      get ping() { return rtt; },
      demo: DEMO,
      controls: controlsEl,
      config: cfg,
    };

    renderPilot();
    applyOrientation();

    if (DEMO) {
      // a static, connected-looking remote for the big screen's Rules → Remote tab
      const d = cfg.demo || {};
      document.body.classList.add('r-demo');
      joinScreen.classList.add('hidden');
      topbar.classList.remove('hidden');
      controlsEl.classList.remove('hidden');
      roomLabel.textContent = 'ABCDE';
      myId = 1; callsign = d.name || 'MAVERICK'; glyph = d.glyph || ID.GLYPHS[0].key; profileReady = true;
      setSlot(0);
      setStatus(true);
      setPhase(d.phase || 'paused');
      // let RemoteKit (and your code) bind first, then deliver the sample state
      setTimeout(() => { Object.assign(state, d.state || {}); emit('state', state, d.state || {}); applyOrientation(); }, 0);
    } else if (urlRoom) {
      setTimeout(() => connect(urlRoom), 300);
    }

    C.remoteInstance = api;
    return api;
  };
})(window);
