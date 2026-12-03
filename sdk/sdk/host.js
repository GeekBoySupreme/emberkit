// emberkit SDK — the big-screen side. Turns any web game into a couch-multiplayer game driven by phones.
//
//   const host = Console.host({ title, rules, leaderboard, settings, theme });
//   host.on('input', (player, input) => ...)      every change of a phone's held controls (player.input is always current)
//   host.on('action', (player, name, data) => ...) one-shot taps (jump, dash, use item)
//   host.setState(player.id, { hp: 80 })          per-player HUD state, pushed to that phone (RemoteKit binds to it)
//   host.stats(player.id, { score: 120 })         leaderboard numbers
//   host.end()                                    game over: phones show their result, the board shows standings
//
// The SDK builds its own chrome (top-right buttons, QR + rules cards, settings popover, leaderboard) and injects it
// into <body>; your game owns everything underneath. Requires identity.js (and optionally foley.js) loaded first.
// Full reference: AGENTS.md.
(function (root) {
  const C = root.Console = root.Console || {};
  const ID = C.identity;
  const FOLEY = C.foley || { play() {}, enabled: false };
  const esc = ID.esc;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  const icon = (i) => (!i ? '' : /^</.test(i) ? i : /^(https?:|\/|data:)/.test(i) ? `<img src="${esc(i)}" alt="" />` : `<i class="${/\bfa-/.test(i) ? esc(i) : 'fas fa-' + esc(i)}"></i>`);

  function emitter() {
    const map = new Map();
    return {
      on(type, fn) { if (!map.has(type)) map.set(type, new Set()); map.get(type).add(fn); return () => map.get(type).delete(fn); },
      emit(type, ...args) { const s = map.get(type); if (s) for (const fn of [...s]) { try { fn(...args); } catch (e) { console.error(e); } } },
    };
  }
  function makeCode(len = 5) {
    const a = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    let o = '';
    for (let i = 0; i < len; i++) o += a[Math.floor(Math.random() * a.length)];
    return o;
  }

  C.host = function (opts = {}) {
    const cfg = Object.assign({
      title: 'Game',
      room: null,                 // fixed room code (else ?room= or random)
      remotePath: '/remote',      // where phones go
      qrOrigin: '',               // force the origin in the QR (e.g. 'http://192.168.1.20:3000'); default asks the server
      rules: null,                // { goal, scoring: [], do: [], dont: [], note } or { html }
      remoteGuide: true,          // the Rules card's "Remote" tab: the live remote with labelled controls
      leaderboard: {},            // { title, columns: [{ key, label, format }], sort, empty }
      settings: [],               // extra rows: { type: 'toggle'|'carousel'|'row', ... } (see addToggle / addCarousel / addRow)
      uiSounds: true,             // foley on the chrome's buttons, with an on/off row in settings
      theme: null,                // { start, end, shadow, fg, qrBanner, accent, gold, qrDark, qrLight }
      introCards: true,           // open the QR + rules cards on load (until the first start)
      stateRate: 100,             // ms between per-player state pushes
    }, opts);
    const bus = emitter();
    const api = {};

    /* ═════════════ room + connection ═════════════ */
    const ROOM = (cfg.room || new URLSearchParams(location.search).get('room') || makeCode()).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    let ws = null, rtt = null, retry = 0, connected = false;
    function connect() {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      ws = new WebSocket(`${proto}://${location.host}`);
      ws.addEventListener('open', () => { retry = 0; ws.send(JSON.stringify({ type: 'join', room: ROOM, role: 'game' })); });
      ws.addEventListener('message', (ev) => { let m; try { m = JSON.parse(ev.data); } catch { return; } onMessage(m); });
      ws.addEventListener('close', () => {
        connected = false; bus.emit('disconnect');
        // every phone will rejoin under the same ids once we're back
        for (const p of players.values()) markLeft(p);
        setTimeout(connect, Math.min(5000, 500 * 2 ** retry++));
      });
    }
    const raw = (obj) => { if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj)); };
    setInterval(() => raw({ type: 'ping', t: performance.now() }), 1000);

    /* ═════════════ players ═════════════ */
    // id → player: { id, slot, color, colorName, name, glyph, input, state, stats, connected, data }
    const players = new Map();
    const departed = new Map();   // left mid-game: kept for the leaderboard (and restored if the phone comes back)
    const freeSlot = () => { const used = new Set([...players.values()].map((p) => p.slot)); let s = 0; while (used.has(s)) s++; return s; };
    const display = (p) => p.name || `P${p.id}`;

    function addPlayer(id, name, glyph) {
      let p = players.get(id) || departed.get(id);
      departed.delete(id);
      if (!p) {
        const slot = freeSlot(), c = ID.colorOf(slot);
        p = { id, slot, color: c.color, colorName: c.name, name: '', glyph: ID.GLYPHS[0].key, input: {}, state: {}, stats: {}, connected: true, data: {} };
        for (const col of lbColumns()) if (col.key && p.stats[col.key] == null) p.stats[col.key] = 0;
      }
      if (name) p.name = name;
      if (glyph && ID.BY_KEY[glyph]) p.glyph = glyph;
      const fresh = !players.has(id);
      p.connected = true; p.left = false;
      players.set(id, p);
      send(id, { type: 'sdk:welcome', slot: p.slot, color: p.color, phase, state: p.state, title: cfg.title, carousels: carouselSnapshot() });
      if (fresh) bus.emit('join', p);
      refreshPlayersUI();
      return p;
    }
    function markLeft(p) {
      if (!players.has(p.id)) return;
      players.delete(p.id);
      p.connected = false; p.left = true; p.input = {};
      departed.set(p.id, p);
      bus.emit('leave', p);
      refreshPlayersUI();
    }

    /* ═════════════ phase: lobby → running ⇄ paused → over → (restart) running ═════════════ */
    let phase = 'lobby', everStarted = false;
    function setPhase(next) {
      if (next === phase) return;
      phase = next;
      raw({ type: 'to', data: { type: 'sdk:phase', phase } });
      if (lbOpen()) renderLeaderboard();
      bus.emit('phase', phase);
    }
    api.start = () => {
      if (phase === 'running') return;
      if (phase === 'paused') { setPhase('running'); bus.emit('resume'); return; }
      if (phase === 'over') {
        departed.clear();
        for (const p of players.values()) { for (const k of Object.keys(p.stats)) p.stats[k] = 0; p.state = {}; }
        bus.emit('reset');
      }
      everStarted = true;
      closePanel(qrCard); closePanel(rulesCard); closePanel(lbCard); hideSettings();
      setPhase('running');
      bus.emit('start');
    };
    api.pause = () => { if (phase === 'running') { setPhase('paused'); bus.emit('pause'); } };
    api.toggle = () => (phase === 'running' ? api.pause() : api.start());
    api.end = (summary) => {
      if (phase === 'over') return;
      setPhase('over');
      // each phone gets its own result card: rank + the leaderboard columns
      const rows = rankedRows(), map = {};
      rows.forEach((p, i) => {
        if (!p.connected) return;
        map[p.id] = { type: 'sdk:over', rank: i + 1, of: rows.length, title: summary?.title, stats: lbColumns().slice(0, 3).map((c) => ({ label: c.label, value: fmt(c, p) })) };
      });
      raw({ type: 'to-each', map });
      bus.emit('end', rows);
    };

    /* ═════════════ messages ═════════════ */
    function onMessage(m) {
      switch (m.type) {
        case 'joined': connected = true; bus.emit('connect', ROOM); return;
        case 'pong': if (typeof m.t === 'number') rtt = performance.now() - m.t; updatePing(); return;
        case 'player-join': addPlayer(m.playerId, m.name, m.glyph); FOLEY.play('select'); return;
        case 'player-leave': { const p = players.get(m.playerId); if (p) markLeft(p); return; }
        case 'profile': {
          const p = players.get(m.playerId) || addPlayer(m.playerId);
          p.name = m.name || p.name;
          if (ID.BY_KEY[m.glyph]) p.glyph = m.glyph;
          refreshPlayersUI();
          if (lbOpen()) renderLeaderboard();
          bus.emit('profile', p);
          return;
        }
      }
      const p = players.get(m.playerId);
      if (!p) return;
      switch (m.type) {
        case 'input': {
          const prev = p.input;
          p.input = m.input && typeof m.input === 'object' ? m.input : {};
          bus.emit('input', p, p.input, prev);
          return;
        }
        case 'action': bus.emit('action', p, String(m.action || ''), m.data); bus.emit('action:' + m.action, p, m.data); return;
        case 'sdk:start': api.toggle(); return;
        case 'sdk:leaderboard': toggleLeaderboard(); FOLEY.play('flap'); return;
        case 'sdk:pick': { const c = carousels.get(m.id); if (c) c.set(m.value, p); return; }
        default: bus.emit('message', p, m); bus.emit('message:' + m.type, p, m);
      }
    }

    /* ═════════════ talking to phones ═════════════ */
    function send(playerId, data) { raw({ type: 'to', playerId, data }); }
    api.send = (playerId, type, data) => send(playerId, { ...(data || {}), type });
    api.broadcast = (type, data) => raw({ type: 'to', data: { ...(data || {}), type } });
    api.event = (playerId, name, data) => send(playerId, { type: 'sdk:event', name, data: data ?? null });
    api.toast = (playerId, text, color) => send(playerId, { type: 'sdk:toast', text: String(text), color });
    api.buzz = (playerId, pattern) => send(playerId, { type: 'sdk:buzz', pattern });
    // a full-screen card over one phone (e.g. "Knocked out, back in 3s"); pass null to clear
    api.overlay = (playerId, o) => send(playerId, { type: 'sdk:overlay', overlay: o || null });

    // per-player state, merged and pushed at cfg.stateRate (only what changed since the last push)
    const pending = new Map();
    api.setState = (playerId, partial) => {
      const p = players.get(playerId);
      if (!p || !partial) return;
      Object.assign(p.state, partial);
      pending.set(playerId, Object.assign(pending.get(playerId) || {}, partial));
    };
    function flushState() {
      if (!pending.size) return;
      const map = {};
      for (const [id, s] of pending) map[id] = { type: 'sdk:state', state: s };
      pending.clear();
      raw({ type: 'to-each', map });
    }
    setInterval(flushState, cfg.stateRate);
    api.flush = flushState;

    /* ═════════════ leaderboard numbers ═════════════ */
    const lbColumns = () => (cfg.leaderboard.columns && cfg.leaderboard.columns.length ? cfg.leaderboard.columns : [{ key: 'score', label: 'Score' }]);
    const fmt = (c, p) => (c.format ? c.format(p.stats[c.key], p) : typeof p.stats[c.key] === 'number' ? p.stats[c.key].toLocaleString() : (p.stats[c.key] ?? '—'));
    api.stats = (playerId, obj) => { const p = players.get(playerId) || departed.get(playerId); if (p) Object.assign(p.stats, obj); };
    api.addStat = (playerId, key, delta = 1) => { const p = players.get(playerId) || departed.get(playerId); if (p) p.stats[key] = (p.stats[key] || 0) + delta; };
    function rankedRows() {
      const key = lbColumns()[0].key;
      const sort = cfg.leaderboard.sort || ((a, b) => (b.stats[key] || 0) - (a.stats[key] || 0));
      return [...players.values(), ...departed.values()].sort(sort);
    }

    /* ═════════════ chrome ═════════════ */
    const hasRules = !!(cfg.rules || cfg.remoteGuide);
    const top = el(`<div class="top-btns">
      ${hasRules ? '<button id="cShowRules" class="top-icon-btn" aria-label="How to play" title="How to play"><i class="fas fa-scroll"></i></button>' : ''}
      <button id="cShowQR" class="top-icon-btn" aria-label="Join with your phone" title="Join with your phone"><i class="fas fa-qrcode"></i></button>
      <button id="cShowSettings" class="top-icon-btn" aria-label="Settings" title="Settings"><i class="fas fa-screwdriver-wrench"></i></button>
    </div>`);
    const settingsPopover = el(`<div id="cSettings" class="popover hidden" role="dialog" aria-label="Settings"><div class="popover-inner">
      <div class="kv-row"><span class="kv-key">Room</span><span class="kv-dash"></span><span class="kv-val" id="cRoom">${esc(ROOM)}</span></div>
      <div class="kv-row"><span class="kv-key">Players</span><span class="kv-dash"></span><span class="kv-val"><span class="avatar-stack" id="cAvatars"></span><span class="avatar-fallback" id="cCount">0</span></span></div>
      <div class="kv-row"><span class="kv-key">Ping</span><span class="kv-dash"></span><span class="kv-val" id="cPing">—</span></div>
    </div></div>`);
    const settingsInner = settingsPopover.firstElementChild;

    const introStack = el('<div class="intro-stack" id="cIntro"></div>');
    const qrCard = el(`<div class="qr-card hidden" role="dialog" aria-label="Join with your phone">
      <button class="qr-close" aria-label="Close"><i class="fas fa-times"></i></button>
      <h3>Scan to open Remote</h3>
      <div class="qr-img-container"><img alt="QR code to open the remote" /></div>
      <div class="qr-link-callout"><i class="fas fa-link"></i><span></span></div>
    </div>`);
    introStack.appendChild(qrCard);

    let rulesCard = null;
    if (hasRules) {
      const tabs = [cfg.rules && ['rules', 'fa-scroll', 'Rules'], cfg.remoteGuide && ['remote', 'fa-mobile-screen-button', 'Remote']].filter(Boolean);
      rulesCard = el(`<div class="rules-card hidden" role="dialog" aria-label="How to play" data-tab="${tabs[0][0]}">
        <button class="qr-close" aria-label="Close"><i class="fas fa-times"></i></button>
        <div class="rules-head">
          <div class="rules-tabs" role="tablist">
            <span class="rules-tab-thumb" aria-hidden="true"></span>
            ${tabs.map(([k, i, l], n) => `<button class="rules-tab${n ? '' : ' active'}" data-tab="${k}" role="tab"><i class="fas ${i}"></i> ${l}</button>`).join('')}
          </div>
          ${cfg.remoteGuide ? '<button class="rg-rotate" type="button" aria-pressed="false" aria-label="Show the landscape layout" tabindex="-1"><i class="fas fa-rotate"></i></button>' : ''}
        </div>
        ${cfg.rules ? `<div class="rules-body" data-panel="rules">${rulesHTML(cfg.rules)}</div>` : ''}
        ${cfg.remoteGuide ? `<div class="rules-body${cfg.rules ? ' hidden' : ''}" data-panel="remote">
          <div class="remote-guide">
            <div class="rg-skeleton" aria-hidden="true"><div class="rg-sk-col"><i></i><i></i><i></i><i></i><i></i><i></i></div><div class="rg-sk-col"><i></i><i></i><i></i><i></i><i></i><i></i></div></div>
            <div class="rg-phone"><div class="rg-screen"><div class="rg-loading"><span class="rg-spinner"></span>Loading remote</div><iframe data-src="${esc(cfg.remotePath)}?demo=1" title="Phone remote preview" tabindex="-1" aria-hidden="true"></iframe></div></div>
            <svg class="rg-lines" aria-hidden="true"></svg>
            <ul class="rg-labels"></ul>
          </div></div>` : ''}
      </div>`);
      introStack.appendChild(rulesCard);
    }

    const lbBtn = el('<button class="top-icon-btn lb-btn" aria-label="Leaderboard" title="Leaderboard"><i class="fas fa-trophy"></i></button>');
    const lbCard = el(`<div class="lb-card hidden" role="dialog" aria-labelledby="cLbTitle">
      <button class="qr-close" aria-label="Close"><i class="fas fa-times"></i></button>
      <div class="lb-head"><h3 id="cLbTitle">${esc(cfg.leaderboard.title || 'Leaderboard')}</h3><span class="lb-status"></span></div>
      <div class="lb-table" role="table"><div class="lb-row lb-th" role="row"></div><div class="lb-rows"></div></div>
    </div>`);
    const lbRows = lbCard.querySelector('.lb-rows'), lbStatus = lbCard.querySelector('.lb-status');

    document.body.append(top, settingsPopover, introStack, lbBtn, lbCard);

    function rulesHTML(r) {
      if (r.html) return r.html;
      const li = (x) => (typeof x === 'string' ? { text: x } : x);
      const list = (items, cls) => `<ul class="rules-list ${cls}">${items.map(li).map((x) =>
        `<li><span class="rules-node"${x.color ? ` style="color:${esc(x.color)}"` : ''}>${icon(x.icon || (cls === 'do' ? 'check' : 'xmark'))}</span><span>${x.text}</span></li>`).join('')}</ul>`;
      return `${r.goal ? `<p class="rules-goal">${icon(r.goalIcon || 'trophy')}<span>${r.goal}</span></p>` : ''}
        ${r.scoring && r.scoring.length ? `<div class="rules-scoring">${r.scoring.map((s) => `<span>${s}</span>`).join('')}</div>` : ''}
        ${r.do && r.do.length ? `<h4 class="rules-do"><i class="fas fa-circle-check"></i> Do</h4>${list(r.do, 'do')}` : ''}
        ${r.dont && r.dont.length ? `<h4 class="rules-dont"><i class="fas fa-circle-xmark"></i> Don't</h4>${list(r.dont, 'dont')}` : ''}
        ${r.note ? `<p class="rules-note"><i class="fas fa-circle-info"></i> <span>${r.note}</span></p>` : ''}`;
    }

    /* ── QR ── */
    let remoteURL = `${location.origin}${cfg.remotePath}?room=${ROOM}`;
    // QR colours: themeable with { qrDark, qrLight } (hex, alpha allowed: '#000000e6'); the server renders them
    const qrColors = { dark: '', light: '' };
    const qrHex = (c) => (/^#?([0-9a-f]{6}|[0-9a-f]{8})$/i.test(String(c || '')) ? String(c).replace('#', '') : '');
    function setupQR() {
      const q = (qrColors.dark ? `&dark=${qrColors.dark}` : '') + (qrColors.light ? `&light=${qrColors.light}` : '');
      qrCard.querySelector('img').src = `/qr?text=${encodeURIComponent(remoteURL)}${q}`;
      qrCard.querySelector('.qr-link-callout span').textContent = remoteURL;
    }
    setupQR();
    (cfg.qrOrigin ? Promise.resolve(cfg.qrOrigin) : fetch('/host').then((r) => r.json()).then((j) => j.origin).catch(() => location.origin))
      .then((origin) => { remoteURL = `${origin || location.origin}${cfg.remotePath}?room=${ROOM}`; setupQR(); });

    /* ── players in the popover ── */
    function refreshPlayersUI() {
      const stack = settingsPopover.querySelector('#cAvatars');
      stack.innerHTML = [...players.values()].map((p) => `<span class="avatar-chip" style="color:${p.color}" title="${esc(display(p))}">${ID.svg(p.glyph)}</span>`).join('');
      settingsPopover.querySelector('#cCount').textContent = players.size;
    }
    function updatePing() { settingsPopover.querySelector('#cPing').textContent = rtt == null ? '—' : Math.round(rtt) + ' ms'; }

    /* ── settings rows ── */
    const row = (key, valueNode) => {
      const r = el(`<div class="kv-row"><span class="kv-key">${esc(key)}</span><span class="kv-dash"></span><span class="kv-val"></span></div>`);
      r.lastElementChild.append(valueNode);
      settingsInner.appendChild(r);
      return r;
    };
    api.addRow = (key, value) => {
      const span = document.createElement('span');
      const r = row(key, span);
      const set = (v) => { if (v instanceof Node) span.replaceChildren(v); else span.textContent = String(v); };
      set(value ?? '—');
      return { el: r, set };
    };
    api.addToggle = ({ key, label, value = true, onChange } = {}) => {
      const b = el(`<button class="px-toggle" role="switch" aria-label="${esc(label)}"><span class="px-toggle-label" aria-hidden="true"></span><span class="px-toggle-knob"></span></button>`);
      let on = !!value;
      const set = (v, silent) => { on = !!v; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); if (!silent) { onChange && onChange(on); bus.emit('setting', key || label, on); } };
      set(on, true);
      b.addEventListener('click', () => { set(!on); FOLEY.play(on ? 'toggleOn' : 'toggleOff', { force: true }); });
      const r = row(label, b);
      return { el: r, get value() { return on; }, set };
    };
    // a picker with image cards; mirrored into every phone's settings drawer unless remote: false
    const carousels = new Map();
    function carouselSnapshot() { return [...carousels.values()].filter((c) => c.remote).map((c) => c.snapshot()); }
    api.addCarousel = ({ id, label, items = [], value = 0, onChange, remote = true, pixelated = false } = {}) => {
      id = id || 'c' + carousels.size;
      settingsInner.appendChild(el('<div class="c-divider"></div>'));
      const head = el(`<div class="carousel-label" aria-live="polite"></div>`);
      const wrap = el(`<div class="carousel"><button class="carousel-nav" data-dir="-1" aria-label="Previous"><i class="fas fa-chevron-left"></i></button>
        <div class="carousel-window"><div class="carousel-track"></div></div>
        <button class="carousel-nav" data-dir="1" aria-label="Next"><i class="fas fa-chevron-right"></i></button></div>`);
      const track = wrap.querySelector('.carousel-track');
      settingsInner.append(...(label ? [el(`<div class="kv-row"><span class="kv-key">${esc(label)}</span><span class="kv-dash"></span></div>`)] : []), head, wrap);
      let cur = -1;
      const render = () => {
        track.innerHTML = items.map((it, i) => `<div class="carousel-item${pixelated ? ' pixelated' : ''}" data-i="${i}">${it.image ? `<img src="${esc(it.image)}" alt="${esc(it.name)}" />` : `<div class="carousel-swatch" style="background:${esc(it.color || '#1b2440')}"></div>`}<span class="carousel-name">${esc(it.name)}</span></div>`).join('');
      };
      const c = {
        id, remote, get value() { return cur; },
        snapshot: () => ({ id, label, value: cur, pixelated, items: items.map((it) => ({ name: it.name, image: it.image || '', color: it.color || '' })) }),
        set(i, by) {
          const n = items.length;
          if (!n) return;
          const next = ((i % n) + n) % n;
          const fwd = cur < 0 || (next - cur + n) % n <= n / 2;
          if (next === cur) return;
          cur = next;
          track.style.transform = `translateX(-${cur * 100}%)`;
          track.querySelectorAll('.carousel-item').forEach((x, k) => x.classList.toggle('active', k === cur));
          head.textContent = items[cur].name;
          head.style.setProperty('--dir', fwd ? 1 : -1);
          head.classList.remove('swap'); void head.offsetWidth; head.classList.add('swap');
          if (remote) api.broadcast('sdk:pick', { id, value: cur });
          if (by !== undefined) { onChange && onChange(cur, items[cur], by); bus.emit('pick', id, cur, items[cur], by); }
        },
        setItems(list) { items = list; render(); const v = cur; cur = -1; c.set(Math.min(v, items.length - 1)); if (remote) api.broadcast('sdk:carousel', c.snapshot()); },
      };
      render();
      c.set(value);
      wrap.addEventListener('click', (e) => {
        const nav = e.target.closest('.carousel-nav'), item = e.target.closest('.carousel-item');
        if (nav) { c.set(cur + +nav.dataset.dir, null); FOLEY.play(+nav.dataset.dir > 0 ? 'dialUp' : 'dialDown'); }
        else if (item) { c.set(+item.dataset.i, null); FOLEY.play('select'); }
      });
      carousels.set(id, c);
      if (remote) api.broadcast('sdk:carousel', c.snapshot());
      return c;
    };
    if (cfg.uiSounds && C.foley) api.addToggle({ key: 'uiSounds', label: 'UI Sounds', value: C.foley.enabled, onChange: (v) => { C.foley.enabled = v; } });
    for (const s of cfg.settings || []) {
      if (s.type === 'toggle') api.addToggle(s);
      else if (s.type === 'carousel') api.addCarousel(s);
      else api.addRow(s.label, s.value);
    }

    /* ── panels: animate in when un-hidden (CSS), animate out before hiding; siblings in the intro stack slide
         to their new spot (FLIP on the `translate` property) ── */
    function isOpen(x) { return !!x && !x.classList.contains('hidden') && !x.classList.contains('leaving'); }
    function flipIntro(mutate) {
      const kids = [...introStack.children].filter((k) => !k.classList.contains('hidden'));
      const before = new Map(kids.map((k) => [k, k.getBoundingClientRect()]));
      mutate();
      for (const [k, r] of before) {
        if (k.classList.contains('hidden')) continue;
        const n = k.getBoundingClientRect(), dx = r.left - n.left, dy = r.top - n.top;
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
        k.style.transition = 'none';
        k.style.translate = `${dx}px ${dy}px`;
        k.getBoundingClientRect();
        k.style.transition = 'translate 0.45s cubic-bezier(.2,.8,.2,1)';
        k.style.translate = '0px 0px';
        const end = (e) => { if (e.target !== k || e.propertyName !== 'translate') return; k.style.transition = ''; k.style.translate = ''; k.removeEventListener('transitionend', end); };
        k.addEventListener('transitionend', end);
      }
    }
    const inStack = (x) => x.parentElement === introStack;
    function openPanel(x) {
      if (!x || isOpen(x)) return;
      const show = () => x.classList.remove('hidden', 'leaving');
      inStack(x) ? flipIntro(show) : show();
      if (x === rulesCard) requestAnimationFrame(() => moveThumb(true));
    }
    function closePanel(x) {
      if (!isOpen(x)) return;
      x.classList.add('leaving');
      const done = () => {
        if (!x.classList.contains('leaving')) return;   // re-opened mid-exit
        const hide = () => { x.classList.add('hidden'); x.classList.remove('leaving'); };
        inStack(x) ? flipIntro(hide) : hide();
      };
      const onEnd = (e) => { if (e.target !== x) return; x.removeEventListener('animationend', onEnd); done(); };
      x.addEventListener('animationend', onEnd);
      setTimeout(done, 320);   // fallback if animations are disabled
    }
    const hideSettings = () => settingsPopover.classList.add('hidden');
    function toggleIntroCard(card) {
      if (!card) return;
      hideSettings(); closePanel(lbCard);
      isOpen(card) ? closePanel(card) : openPanel(card);
    }
    const qrBtn = top.querySelector('#cShowQR'), rulesBtn = top.querySelector('#cShowRules'), setBtn = top.querySelector('#cShowSettings');
    qrBtn.addEventListener('click', (e) => { e.stopPropagation(); FOLEY.play('shutter'); toggleIntroCard(qrCard); });
    if (rulesBtn) rulesBtn.addEventListener('click', (e) => { e.stopPropagation(); FOLEY.play('paper'); toggleIntroCard(rulesCard); });
    setBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      FOLEY.play('ratchet');
      const wasOpen = !settingsPopover.classList.contains('hidden');
      closePanel(qrCard); closePanel(rulesCard); closePanel(lbCard); hideSettings();
      if (!wasOpen) settingsPopover.classList.remove('hidden');
    });
    for (const card of [qrCard, rulesCard, lbCard]) if (card) card.querySelector('.qr-close').addEventListener('click', () => { FOLEY.play('eject'); closePanel(card); });
    document.addEventListener('click', (e) => {
      const onIntroBtn = [qrBtn, rulesBtn].some((b) => b && b.contains(e.target));
      if (!introStack.contains(e.target) && !onIntroBtn) { closePanel(qrCard); closePanel(rulesCard); }
      if (!lbCard.contains(e.target) && !lbBtn.contains(e.target)) closePanel(lbCard);
      if (!settingsPopover.contains(e.target) && !setBtn.contains(e.target)) hideSettings();
    });
    api.showQR = () => openPanel(qrCard);
    api.showRules = () => openPanel(rulesCard);
    api.closePanels = () => { closePanel(qrCard); closePanel(rulesCard); closePanel(lbCard); hideSettings(); };

    /* ── leaderboard ── */
    const lbOpen = () => isOpen(lbCard);
    let lbKey = '';
    function toggleLeaderboard(force) {
      if (lbOpen() && force !== true) { closePanel(lbCard); return; }
      closePanel(qrCard); closePanel(rulesCard); hideSettings();
      lbKey = '';
      lbRows.classList.remove('static');
      renderLeaderboard();
      openPanel(lbCard);
      setTimeout(() => lbRows.classList.add('static'), 900);   // rows only stagger in on open
    }
    const PHASE_LABEL = { lobby: 'Not started', running: 'Live', paused: 'Paused', over: 'Game over' };
    function renderLeaderboard() {
      const cols = lbColumns();
      lbStatus.className = 'lb-status ' + phase;
      lbStatus.textContent = PHASE_LABEL[phase];
      lbCard.style.setProperty('--lb-n', cols.length);
      const head = `<span>#</span><span>Player</span>${cols.map((c) => `<span>${esc(c.label)}</span>`).join('')}`;
      const th = lbCard.querySelector('.lb-th');
      if (th.innerHTML !== head) th.innerHTML = head;
      const rows = rankedRows();
      const key = phase + '|' + rows.map((p) => [p.id, p.name, p.glyph, p.left ? 1 : 0, ...cols.map((c) => fmt(c, p))].join(',')).join(';');
      if (key === lbKey) return;
      lbKey = key;
      if (!rows.length) { lbRows.innerHTML = `<div class="lb-empty">${esc(cfg.leaderboard.empty || 'No players yet. Scan the QR code to join.')}</div>`; return; }
      const lead = (p) => (p.stats[cols[0].key] || 0) > 0;
      lbRows.innerHTML = rows.map((p, i) => `<div class="lb-row${i === 0 && lead(p) ? ' first' : ''}${p.left ? ' left' : ''}" role="row" style="--i:${i}">
        <span class="lb-rank">${i === 0 && lead(p) ? '<i class="fas fa-crown"></i>' : i + 1}</span>
        <span class="lb-pilot"><span class="lb-avatar" style="color:${p.color}">${ID.svg(p.glyph)}</span><span><b>${esc(display(p))}</b><small>${esc(p.colorName)}${p.left ? ' · left' : ''}</small></span></span>
        ${cols.map((c, k) => `<span${k === 0 ? ' class="lb-primary"' : ''}>${esc(fmt(c, p))}</span>`).join('')}
      </div>`).join('');
    }
    setInterval(() => { if (lbOpen()) renderLeaderboard(); }, 400);
    lbBtn.addEventListener('click', (e) => { e.stopPropagation(); FOLEY.play('flap'); toggleLeaderboard(); });
    api.leaderboard = { open: () => toggleLeaderboard(true), close: () => closePanel(lbCard), toggle: () => toggleLeaderboard(), render: renderLeaderboard };

    /* ── rules card: tabs, scroll fade, the remote guide ── */
    let moveThumb = () => {};
    if (rulesCard) {
      const tabs = [...rulesCard.querySelectorAll('.rules-tab')];
      const thumb = rulesCard.querySelector('.rules-tab-thumb');
      const rgRotate = rulesCard.querySelector('.rg-rotate');
      // the pill behind the active tab slides (and stretches) between tabs
      moveThumb = (instant) => {
        const tab = tabs.find((t) => t.classList.contains('active'));
        if (!thumb || !tab || !tab.offsetWidth) return;
        if (instant) thumb.style.transition = 'none';
        thumb.style.width = tab.offsetWidth + 'px';
        thumb.style.transform = `translateX(${tab.offsetLeft}px)`;
        if (instant) { thumb.getBoundingClientRect(); thumb.style.transition = ''; }
        thumb.classList.add('ready');
      };
      if (document.fonts) document.fonts.ready.then(() => moveThumb(true));
      if (rulesCard.dataset.tab === 'remote') setTimeout(layoutRemoteGuide, 0);
      let switchT = 0;
      tabs.forEach((tab) => tab.addEventListener('click', () => {
        if (tab.classList.contains('active')) return;
        FOLEY.play('tab');
        const dir = tabs.indexOf(tab) > tabs.findIndex((t) => t.classList.contains('active')) ? 1 : -1;
        tabs.forEach((t) => t.classList.toggle('active', t === tab));
        rulesCard.dataset.tab = tab.dataset.tab;
        if (rgRotate) rgRotate.tabIndex = tab.dataset.tab === 'remote' ? 0 : -1;
        rulesCard.style.setProperty('--dir', dir);
        moveThumb();
        if (thumb) { thumb.classList.remove('stretch'); void thumb.offsetWidth; thumb.classList.add('stretch'); }
        // the current panel slides out the way we're heading, then the next one slides in from the other side
        const cur = rulesCard.querySelector('.rules-body:not(.hidden)');
        if (cur) { cur.classList.remove('panel-in'); cur.classList.add('panel-out'); }
        clearTimeout(switchT);
        switchT = setTimeout(() => {
          const from = rulesCard.getBoundingClientRect().height;
          rulesCard.style.height = '';
          rulesCard.querySelectorAll('.rules-body').forEach((p) => {
            const on = p.dataset.panel === tab.dataset.tab;
            p.classList.toggle('hidden', !on);
            p.classList.remove('panel-in', 'panel-out');
            if (on) { void p.offsetWidth; p.classList.add('panel-in'); }
          });
          if (tab.dataset.tab === 'remote') layoutRemoteGuide();
          // interpolate the card between the two panels' heights
          const to = rulesCard.getBoundingClientRect().height;
          if (Math.abs(to - from) < 1) return;
          rulesCard.style.transition = 'none';
          rulesCard.style.height = from + 'px';
          rulesCard.getBoundingClientRect();
          rulesCard.style.transition = 'height 0.42s cubic-bezier(.2,.8,.2,1)';
          rulesCard.style.height = to + 'px';
          clearTimeout(rulesCard._hT);
          rulesCard._hT = setTimeout(() => { rulesCard.style.height = ''; rulesCard.style.transition = ''; }, 460);
        }, 140);
      }));
      window.addEventListener('resize', () => { moveThumb(true); requestAnimationFrame(layoutRemoteGuide); });
      rulesCard.querySelectorAll('.rules-body').forEach((body) => body.addEventListener('scroll', () => {
        body.classList.toggle('scrolled', body.scrollTop > 2);
      }, { passive: true }));
      if (rgRotate) rgRotate.addEventListener('click', () => {
        const guide = rulesCard.querySelector('.remote-guide');
        if (guide._turning || !guide.classList.contains('ready')) return;
        const land = !guide.classList.contains('land');
        guide._turning = true;
        FOLEY.play('tab');
        rgRotate.setAttribute('aria-pressed', String(land));
        rgRotate.setAttribute('aria-label', land ? 'Show the portrait layout' : 'Show the landscape layout');
        guide.classList.add('turning');   // labels, lines and the remote fade out while the phone turns
        turnRemoteGuide(guide, land);
        setTimeout(() => { guide.classList.toggle('land', land); layoutRemoteGuide(); }, 200);
      });
    }

    // the remote's scale in the guide: landscape spans the panel, portrait leaves room for a label column either side
    function remoteGuideFit(CW, land) {
      const compact = CW < 470;
      const GAP = compact ? 12 : 22, MIN_LABEL = compact ? 80 : 132;
      const VW = land ? 844 : 390, VH = land ? 390 : 844;
      const s = land ? clamp((CW - 14) / VW, 0.3, 0.72) : clamp((CW - 2 * (MIN_LABEL + GAP) - 14) / VW, 0.34, 0.56);
      return { compact, GAP, MIN_LABEL, VW, VH, s, SW: Math.round(VW * s), SH: Math.round(VH * s) };
    }
    /* A quarter turn of the guide's phone into the other orientation. While it turns, the screen grows or shrinks to
       the new size on its side, so when the turn ends it drops the rotation and takes the upright size in one frame. */
    function turnRemoteGuide(guide, land) {
      const phone = guide.querySelector('.rg-phone'), screen = guide.querySelector('.rg-screen');
      const { SW, SH } = remoteGuideFit(guide.clientWidth, land);
      const fit = (guide._fit || {})[land ? 'land' : 'port'] || (land ? { top: 42, H: 42 + SH + 14 + 42 } : { top: 0, H: SH + 14 });
      guide._spin = { top: fit.top, done: null };
      guide.classList.add('spin');
      phone.style.rotate = (land ? 90 : -90) + 'deg';
      phone.style.top = (fit.top + (SH - SW) / 2) + 'px';
      screen.style.width = SH + 'px'; screen.style.height = SW + 'px';
      guide.style.height = fit.H + 'px';
      clearTimeout(guide._spinT);
      guide._spinT = setTimeout(() => {
        phone.style.transition = screen.style.transition = 'none';
        phone.style.rotate = '';
        phone.style.top = fit.top + 'px';
        screen.style.width = SW + 'px'; screen.style.height = SH + 'px';
        phone.getBoundingClientRect();
        phone.style.transition = screen.style.transition = '';
        guide.classList.remove('spin');
        const { top: t, done } = guide._spin;
        guide._spin = null;
        phone.style.top = t + 'px';
        if (done) done();
      }, 620);
    }
    /* The remote guide: the real remote (remote.html?demo=1) shrunk into a phone frame, with textbook-style labels
       whose leader lines point at the live elements inside it. Labels come from the remote itself: every element
       with data-guide="Title" (and optionally data-guide-text="what it does") gets one. RemoteKit sets these from
       each control's label + guide option; the SDK's own chrome (callsign, room, start…) has them too. */
    function layoutRemoteGuide() {
      const guide = rulesCard && rulesCard.querySelector('.remote-guide');
      if (!guide || guide.closest('.hidden')) return;
      const frame = guide.querySelector('iframe');
      if (!frame.dataset.loading) {
        // load lazily on first view, once the tab's height animation has played
        frame.dataset.loading = '1';
        setTimeout(() => {
          frame.addEventListener('load', () => {
            const d = frame.contentDocument;
            ((d && d.fonts) ? d.fonts.ready : Promise.resolve()).then(() => setTimeout(layoutRemoteGuide, 120));
          }, { once: true });
          frame.src = frame.dataset.src;
        }, 450);
        return;
      }
      const doc = frame.contentDocument;
      const CW = guide.clientWidth;
      if (!doc || !doc.body || !doc.body.classList.contains('r-demo') || !CW) return;

      const land = guide.classList.contains('land');
      const { compact, GAP, VW, VH, s, SW, SH } = remoteGuideFit(CW, land);
      if (frame.style.width !== VW + 'px') {
        frame.style.width = VW + 'px'; frame.style.height = VH + 'px';
        if (guide.classList.contains('ready')) guide.classList.add('turning');
        clearTimeout(guide._settle);
        guide._settle = setTimeout(layoutRemoteGuide, 160);
        return;
      }
      guide.classList.toggle('compact', compact);
      const phone = guide.querySelector('.rg-phone'), screen = guide.querySelector('.rg-screen');
      if (!guide._spin) { screen.style.width = SW + 'px'; screen.style.height = SH + 'px'; }
      frame.style.transform = `scale(${s})`;
      const PW = SW + 14;

      // one label per [data-guide] element in the remote; sync the list, then keep those on screen
      const ul = guide.querySelector('.rg-labels');
      const targets = [...doc.querySelectorAll('[data-guide]')];
      targets.forEach((t, i) => { if (!t.dataset.guideId) t.dataset.guideId = 'g' + i + Math.random().toString(36).slice(2, 6); });
      const have = new Map([...ul.children].map((li) => [li.dataset.for, li]));
      for (const t of targets) {
        if (have.has(t.dataset.guideId)) continue;
        const li = el(`<li data-for="${t.dataset.guideId}"><b>${esc(t.dataset.guide)}</b>${t.dataset.guideText ? `<span>${esc(t.dataset.guideText)}</span>` : ''}</li>`);
        ul.appendChild(li); have.set(t.dataset.guideId, li);
      }
      const items = [];
      for (const li of ul.children) {
        const t = doc.querySelector(`[data-guide-id="${li.dataset.for}"]`), r = t && t.getBoundingClientRect();
        const on = !!r && r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < VH;
        li.classList.toggle('off', !on);
        if (on) {
          if (!land) li.dataset.side = t.dataset.guideSide || (r.left + r.width / 2 < VW / 2 ? 'left' : 'right');
          items.push({ li, r });
        }
      }

      const first = !guide.classList.contains('ready');
      guide.classList.toggle('no-move', first);
      const lines = [];
      const line = (L, x0, y0) => {
        const d = `style="--d:${120 + lines.length * 45}ms"`;
        L.li.style.setProperty('--i', lines.length);
        lines.push(`<line pathLength="1" ${d} x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${L.ax.toFixed(1)}" y2="${L.ay.toFixed(1)}"/><circle ${d} cx="${L.ax.toFixed(1)}" cy="${L.ay.toFixed(1)}" r="2.5"/>`);
      };
      let H, phoneTop = 0;
      if (!land) {
        /* portrait: a column of labels either side of the phone */
        const ox = (CW - PW) / 2 + 7, oy = 7;
        const labelW = Math.floor((CW - PW) / 2 - GAP);
        const placed = { left: [], right: [] };
        for (const { li, r } of items) {
          const side = li.dataset.side === 'right' ? 'right' : 'left';
          const inset = Math.min(14, r.width * 0.2);
          const ax = ox + (side === 'left' ? r.left + inset : r.right - inset) * s;
          const ay = oy + (r.top + r.height / 2) * s;
          li.style.width = labelW + 'px';
          li.style.left = (side === 'left' ? 0 : CW - labelW) + 'px';
          const name = li.querySelector('b');
          const under = name.offsetTop + name.offsetHeight;
          placed[side].push({ li, ax, ay, under, h: li.offsetHeight, top: ay - under });
        }
        H = SH + 14;
        for (const side of ['left', 'right']) {
          const col = placed[side].sort((a, b) => a.ay - b.ay);
          let floor = 0;
          for (const L of col) { L.top = Math.max(L.top, floor); floor = L.top + L.h + 10; }
          let ceil = Math.max(H, SH + 14);
          for (let i = col.length - 1; i >= 0; i--) { const L = col[i]; L.top = Math.min(L.top, ceil - L.h); ceil = L.top - 10; }
          for (const L of col) {
            L.top = Math.max(0, Math.round(L.top));
            L.li.style.top = L.top + 'px';
            H = Math.max(H, L.top + L.h);
            line(L, side === 'left' ? labelW : CW - labelW, L.top + L.under - 0.5);
          }
        }
      } else {
        /* landscape: names only, in tiers above and below the phone, leader lines dropping to each control */
        const TIER_GAP = 8, LEAD = 18;
        const sides = { top: [], bottom: [] };
        for (const { li, r } of items) {
          li.style.width = 'max-content';
          const w = Math.ceil(li.offsetWidth), h = li.offsetHeight;
          const cy = r.top + r.height / 2;
          sides[cy < VH / 2 ? 'top' : 'bottom'].push({ li, w, h, cx: (r.left + r.width / 2) * s, cy, under: li.querySelector('b').offsetHeight });
        }
        const tierCount = {};
        for (const side of ['top', 'bottom']) {
          const ends = [];
          for (const L of sides[side].sort((a, b) => a.cx - b.cx)) {
            const want = clamp(L.cx + (CW - PW) / 2 + 7 - L.w / 2, 0, CW - L.w);
            let t = 0;
            while (t < ends.length && want < ends[t] + 10 && ends[t] + 10 - want > 36) t++;
            const x = Math.min(CW - L.w, Math.max(want, t < ends.length ? ends[t] + 10 : 0));
            ends[t] = x + L.w;
            Object.assign(L, { t, x });
          }
          tierCount[side] = ends.length;
        }
        const lh = Math.max(16, ...items.map(({ li }) => li.offsetHeight));
        const topH = tierCount.top ? tierCount.top * (lh + TIER_GAP) + LEAD : 0;
        const ox = (CW - PW) / 2 + 7, oy = topH + 7;
        phoneTop = topH;
        const below = topH + SH + 14 + LEAD;
        for (const side of ['top', 'bottom']) for (const L of sides[side]) {
          L.ax = ox + L.cx; L.ay = oy + L.cy * s;
          const t = side === 'top' ? topH - LEAD - (L.t + 1) * (lh + TIER_GAP) + TIER_GAP : below + L.t * (lh + TIER_GAP);
          L.li.style.left = Math.round(L.x) + 'px';
          L.li.style.top = Math.round(t) + 'px';
          line(L, clamp(L.ax, L.x + 4, L.x + L.w - 4), side === 'top' ? t + L.under - 0.5 : t);
        }
        H = below + (tierCount.bottom ? tierCount.bottom * (lh + TIER_GAP) : 0);
      }
      H = Math.ceil(H);
      guide.style.height = H + 'px';
      (guide._fit = guide._fit || {})[land ? 'land' : 'port'] = { top: phoneTop, H };
      const svg = guide.querySelector('.rg-lines');
      svg.innerHTML = lines.join('');
      svg.classList.remove('draw');
      const draw = first || guide._land !== land;
      guide._land = land;
      const reveal = () => {
        if (draw) { svg.getBoundingClientRect(); svg.classList.add('draw'); }
        guide.classList.remove('turning'); guide._turning = false;
      };
      clearTimeout(guide._reveal);
      if (guide._spin) { guide._spin.top = phoneTop; guide._spin.done = reveal; }
      else { phone.style.top = phoneTop + 'px'; guide._reveal = setTimeout(reveal, 0); }
      if (first) {
        guide.getBoundingClientRect();
        requestAnimationFrame(() => { guide.classList.add('ready'); setTimeout(() => guide.classList.remove('no-move'), 900); });
      }
    }

    /* ═════════════ theme ═════════════ */
    // { start, end, shadow, fg } colour the round buttons and every "selected" thumb; qrBanner, accent, gold too;
    // qrDark / qrLight recolour the QR code itself (hex, e.g. '#000000e6' on '#ff3ca8')
    api.setTheme = (t = {}) => {
      const r = document.documentElement.style;
      if (t.qrDark !== undefined || t.qrLight !== undefined) {
        if (t.qrDark !== undefined) qrColors.dark = qrHex(t.qrDark);
        if (t.qrLight !== undefined) qrColors.light = qrHex(t.qrLight);
        const custom = !!(qrColors.dark || qrColors.light);
        r.setProperty('--qr-light', qrColors.light ? '#' + qrColors.light : '#ffffff');
        if (custom) r.setProperty('--qr-filter', 'none');    // the default tint is only for the default black-on-white
        else r.removeProperty('--qr-filter');
        setupQR();
      }
      const set = (k, v) => { if (v) r.setProperty(k, v); };
      set('--top-icon-start', t.start); set('--top-icon-end', t.end); set('--top-icon-shadow', t.shadow); set('--top-icon-fg', t.fg);
      set('--qr-banner-bg', t.qrBanner); set('--accent', t.accent); set('--gold', t.gold);
      // the segmented switch's thumb: lifted toward white just enough (if at all) for dark ink to read on it
      const cs = getComputedStyle(document.documentElement);
      const start = (t.start || cs.getPropertyValue('--top-icon-start')).trim(), end = (t.end || cs.getPropertyValue('--top-icon-end')).trim();
      const shadow = (t.shadow || cs.getPropertyValue('--top-icon-shadow')).trim();
      if (![start, end, shadow].every((c) => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c))) return;   // only hex can be mixed
      const ink = ID.mix(shadow, '#000000', 0.55);
      let k = 0;
      while (k < 0.6 && ID.contrast(ID.lum(ID.rgb(ink)), ID.lum(ID.rgb(ID.mix(end, '#ffffff', k)))) < 4.5) k += 0.05;
      r.setProperty('--seg-start', ID.mix(start, '#ffffff', k));
      r.setProperty('--seg-end', ID.mix(end, '#ffffff', k));
      r.setProperty('--seg-fg', ink);
    };
    if (cfg.theme) api.setTheme(cfg.theme);

    /* ═════════════ public surface ═════════════ */
    // defineProperties, not Object.assign: assign would read the getters once and freeze their values
    Object.defineProperties(api, Object.getOwnPropertyDescriptors({
      on: bus.on,
      room: ROOM,
      get remoteURL() { return remoteURL; },
      get phase() { return phase; },
      get running() { return phase === 'running'; },
      get connected() { return connected; },
      get ping() { return rtt; },
      players,
      player: (id) => players.get(id),
      config: cfg,
    }));

    // open the QR code + rules side by side on load (call host.showQR() yourself after a splash screen instead)
    if (cfg.introCards) requestAnimationFrame(() => { if (everStarted) return; openPanel(qrCard); if (rulesCard) openPanel(rulesCard); });
    connect();
    C.hostInstance = api;
    return api;
  };

  /* ── Keyboard bridge: drive an existing keyboard-controlled game from phones without touching its input code.
       host.on('input') / ('action') become synthetic KeyboardEvents on window (and document).
         Console.keyboardBridge(host, { left: 'ArrowLeft', right: 'ArrowRight', fire: ' ' }, { actions: { jump: 'ArrowUp' } })
       Holds map input keys (truthy = key down); actions are tapped (down, then up ~60ms later).
       Options: player: id | 'first' (default: any player — inputs are OR-ed together), target: EventTarget. ── */
  const KEYCODES = { ' ': 32, Enter: 13, Escape: 27, Shift: 16, Control: 17, Tab: 9, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 };
  const codeOf = (k) => (k === ' ' ? 'Space' : k.length === 1 ? (/\d/.test(k) ? 'Digit' + k : 'Key' + k.toUpperCase()) : k);
  function fire(target, type, key) {
    const kc = KEYCODES[key] || (key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0);
    const ev = new KeyboardEvent(type, { key, code: codeOf(key), bubbles: true, cancelable: true });
    for (const [k, v] of [['keyCode', kc], ['which', kc]]) try { Object.defineProperty(ev, k, { get: () => v }); } catch {}
    target.dispatchEvent(ev);
  }
  C.synthKey = fire;   // (target, 'keydown' | 'keyup', key): what the bridges dispatch
  C.keyboardBridge = function (host, holds = {}, opts = {}) {
    const target = opts.target || document;   // keydown on document bubbles to window too
    const down = new Set();
    const wanted = () => {
      const want = new Set();
      const list = [...host.players.values()].filter((p) => opts.player == null || (opts.player === 'first' ? p === [...host.players.values()][0] : p.id === opts.player));
      for (const p of list) for (const [inKey, key] of Object.entries(holds)) {
        const v = p.input[inKey];
        if (v === true || (typeof v === 'number' && Math.abs(v) > 0.3)) want.add(key);
      }
      return want;
    };
    const sync = () => {
      const want = wanted();
      for (const k of [...down]) if (!want.has(k)) { down.delete(k); fire(target, 'keyup', k); }
      for (const k of want) if (!down.has(k)) { down.add(k); fire(target, 'keydown', k); }
    };
    host.on('input', sync);
    host.on('leave', sync);
    host.on('action', (p, name) => {
      const key = opts.actions && opts.actions[name];
      if (!key) return;
      if (opts.player != null && opts.player !== 'first' && p.id !== opts.player) return;
      fire(target, 'keydown', key);
      setTimeout(() => fire(target, 'keyup', key), opts.tapMs || 60);
    });
    return { release() { for (const k of down) fire(target, 'keyup', k); down.clear(); } };
  };
})(window);
