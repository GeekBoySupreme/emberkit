// Orb Dash — the example game. Each phone steers an orb with a joystick and dashes into coins (and rivals)
// for 60 seconds. It's here to show the whole SDK surface in one small file; replace it with your own game.
(() => {
  const ROUND_MS = 60000, DASH_CD = 2500, DASH_MS = 220, COINS = 14;
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  /* ── 1. Plug into the SDK: rules, leaderboard columns, settings ── */
  const host = Console.host({
    title: 'Orb Dash',
    rules: {
      goal: 'Steer your orb, scoop up coins and finish the round with the <b>most points</b>. Up to 8 players, one phone each.',
      scoring: ['<b>+10</b> per coin', '<b>+25</b> for dashing into a rival'],
      do: [
        { icon: 'circle-dot', color: '#2fd8ff', text: '<b>Drag the joystick</b> to roll. Further means faster.' },
        { icon: 'bolt', color: '#ffd23a', text: '<b>Dash</b> for a burst of speed. It recharges in 2.5 seconds.' },
        { icon: 'burst', color: '#ff3ca8', text: '<b>Dash into a rival</b> to knock them back and steal 25 points.' },
      ],
      dont: [{ icon: 'hourglass-half', text: "<b>Don't dawdle.</b> The round is 60 seconds." }],
      note: 'Press Start on any phone. Anyone can pause.',
    },
    leaderboard: {
      columns: [
        { key: 'score', label: 'Score' },
        { key: 'coins', label: 'Coins' },
        { key: 'bumps', label: 'Bumps' },
      ],
    },
    theme: { start: '#7a85ff', end: '#5865f2', shadow: '#2c3160' },
  });
  const arena = host.addCarousel({
    id: 'arena', label: 'Arena', value: 0,
    items: [{ name: 'Midnight', color: '#0c1522' }, { name: 'Ember', color: '#2a0f12' }, { name: 'Moss', color: '#0d1f14' }],
  });
  const showGrid = host.addToggle({ label: 'Grid', value: true });

  /* ── 2. Game state ── */
  const orbs = new Map();   // player id → { x, y, vx, vy, dashUntil, dashReady }
  let coins = [], roundLeft = ROUND_MS, W = 0, H = 0;
  const R = () => Math.max(14, Math.min(W, H) * 0.022);
  const rand = (a, b) => a + Math.random() * (b - a);
  const spawnCoin = () => ({ x: rand(0.08, 0.92) * W, y: rand(0.15, 0.92) * H, t: Math.random() * 6 });
  function resize() { W = canvas.width = innerWidth * devicePixelRatio; H = canvas.height = innerHeight * devicePixelRatio; }
  addEventListener('resize', resize); resize();
  function placeOrb(p) {
    const n = Math.max(1, host.players.size), a = (p.slot / n) * Math.PI * 2;
    orbs.set(p.id, { x: W / 2 + Math.cos(a) * W * 0.25, y: H * 0.55 + Math.sin(a) * H * 0.25, vx: 0, vy: 0, dashUntil: 0, dashReady: 0 });
  }
  function resetRound() {
    coins = Array.from({ length: COINS }, spawnCoin);
    roundLeft = ROUND_MS;
    for (const p of host.players.values()) placeOrb(p);
  }
  resetRound();

  /* ── 3. Players come and go ── */
  host.on('join', (p) => { placeOrb(p); host.stats(p.id, { score: 0, coins: 0, bumps: 0 }); });
  host.on('leave', (p) => orbs.delete(p.id));

  /* ── 4. Remote triggers: held input is read every frame from p.input; taps arrive as actions ── */
  host.on('action:dash', (p) => {
    const o = orbs.get(p.id), now = performance.now();
    if (!o || !host.running || now < o.dashReady) return;
    o.dashUntil = now + DASH_MS;
    o.dashReady = now + DASH_CD;
    const m = p.input.move || { x: 0, y: 0 }, len = Math.hypot(m.x, m.y) || 1;
    const dx = len > 0.1 ? m.x / len : Math.sign(o.vx) || 1, dy = len > 0.1 ? m.y / len : 0;
    o.vx += dx * R() * 1.6; o.vy += dy * R() * 1.6;
    host.setState(p.id, { dashCd: DASH_CD });
    host.buzz(p.id, [20, 30, 40]);
  });
  host.on('action:honk', (p) => { const o = orbs.get(p.id); if (o) o.honk = performance.now(); });

  /* ── 5. Phases: the SDK runs lobby → running ⇄ paused → over; the game reacts ── */
  host.on('reset', resetRound);
  addEventListener('keydown', (e) => { if (e.key === 'Enter') host.toggle(); });

  /* ── 6. The loop ── */
  let last = performance.now(), hudAt = 0;
  function loop(now) {
    const dt = Math.min(50, now - last); last = now;
    if (host.running) update(dt, now);
    draw(now);
    // per-player HUD for the phones (the SDK batches and only sends what changed)
    if (now - hudAt > 200) {
      hudAt = now;
      const ranked = [...host.players.values()].sort((a, b) => (b.stats.score || 0) - (a.stats.score || 0));
      for (const p of host.players.values()) {
        const o = orbs.get(p.id);
        host.setState(p.id, { score: p.stats.score || 0, rank: `${ranked.indexOf(p) + 1}/${ranked.length}`, time: Math.ceil(roundLeft / 1000) + 's',
          dashCd: o ? Math.max(0, Math.round(o.dashReady - now)) : 0 });
      }
    }
    requestAnimationFrame(loop);
  }
  function update(dt, now) {
    roundLeft -= dt;
    if (roundLeft <= 0) { roundLeft = 0; host.end(); return; }
    const r = R(), k = dt / 16.67;
    for (const p of host.players.values()) {
      const o = orbs.get(p.id);
      if (!o) continue;
      const m = p.input.move || { x: 0, y: 0 };
      o.vx = (o.vx + m.x * r * 0.09 * k) * Math.pow(0.9, k);
      o.vy = (o.vy + m.y * r * 0.09 * k) * Math.pow(0.9, k);
      o.x = Math.max(r, Math.min(W - r, o.x + o.vx * k));
      o.y = Math.max(r, Math.min(H - r, o.y + o.vy * k));
      coins = coins.filter((c) => {
        if (Math.hypot(c.x - o.x, c.y - o.y) > r * 1.4) return true;
        host.addStat(p.id, 'score', 10); host.addStat(p.id, 'coins', 1);
        host.event(p.id, 'coin');
        return false;
      });
    }
    while (coins.length < COINS) coins.push(spawnCoin());
    // dash collisions: the dasher knocks the other orb back and takes points
    for (const a of host.players.values()) for (const b of host.players.values()) {
      const A = orbs.get(a.id), B = orbs.get(b.id);
      if (a === b || !A || !B || now > A.dashUntil || (B.hitAt && now - B.hitAt < 600)) continue;
      if (Math.hypot(A.x - B.x, A.y - B.y) > r * 2) continue;
      B.hitAt = now;
      B.vx += A.vx * 1.2; B.vy += A.vy * 1.2;
      const steal = Math.min(25, b.stats.score || 0);
      host.addStat(a.id, 'score', 25); host.addStat(a.id, 'bumps', 1); host.addStat(b.id, 'score', -steal);
      host.toast(a.id, `Bumped ${b.name || 'P' + b.id}! +25`, '#ffd23a');
      host.toast(b.id, `Bumped by ${a.name || 'P' + a.id}`, '#ff4d5e');
      host.buzz(b.id, [60, 30, 90]);
    }
  }
  function draw(now) {
    const BG = ['#0c1522', '#1d0b0e', '#0a1a10'];
    ctx.fillStyle = BG[arena.value] || BG[0];
    ctx.fillRect(0, 0, W, H);
    if (showGrid.value) {
      ctx.strokeStyle = 'rgba(255,255,255,0.05)'; ctx.lineWidth = 1;
      const g = R() * 4;
      for (let x = 0; x < W; x += g) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
      for (let y = 0; y < H; y += g) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    }
    const r = R();
    for (const c of coins) {
      const s = 0.6 + 0.4 * Math.abs(Math.sin(now / 300 + c.t));
      ctx.fillStyle = '#ffd23a';
      ctx.beginPath(); ctx.ellipse(c.x, c.y, r * 0.55 * s, r * 0.55, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.textAlign = 'center'; ctx.font = `${Math.round(r * 0.8)}px Bungee, sans-serif`;
    for (const p of host.players.values()) {
      const o = orbs.get(p.id);
      if (!o) continue;
      if (o.honk && now - o.honk < 500) {
        ctx.strokeStyle = p.color; ctx.globalAlpha = 1 - (now - o.honk) / 500; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(o.x, o.y, r * (1.2 + (now - o.honk) / 120), 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
      }
      ctx.shadowColor = p.color; ctx.shadowBlur = now < o.dashUntil ? 40 : 14;
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(o.x, o.y, r, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#e8f1ff';
      ctx.fillText(p.name || 'P' + p.id, o.x, o.y - r * 1.5);
    }
    // round clock + a nudge while nobody has joined / started
    ctx.font = `${Math.round(r * 1.4)}px Bungee, sans-serif`;
    ctx.fillStyle = 'rgba(232,241,255,0.85)';
    ctx.textAlign = 'left';
    ctx.fillText(Math.ceil(roundLeft / 1000) + 's', r * 1.5, r * 2.6);
    if (host.phase !== 'running') {
      ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(232,241,255,0.55)';
      ctx.font = `${Math.round(r * 1.1)}px Bungee, sans-serif`;
      const msg = !host.players.size ? 'Scan the QR code to join' : host.phase === 'paused' ? 'Paused' : host.phase === 'over' ? 'Game over' : 'Press Start on a phone';
      ctx.fillText(msg, W / 2, H - r * 3);
    }
  }
  requestAnimationFrame(loop);
})();
