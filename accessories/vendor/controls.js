// emberkit SDK — the control hook. Describe the game's controls ONCE, in a file both pages load
// (public/controls.js), and both ends wire themselves from it:
//
//   window.CONTROLS = Console.defineControls({
//     move:  { type: 'dpad', axes: 'x', keys: { left: 'ArrowLeft', right: 'ArrowRight' }, guide: 'Steer' },
//     fire:  { type: 'hold', key: ' ', label: 'Fire', icon: 'crosshairs', tone: 'red' },
//     jump:  { type: 'tap', key: 'ArrowUp', label: 'Jump', icon: 'arrow-up', tone: 'green' },
//     boost: { type: 'tap', key: 'Shift', label: 'Boost', icon: 'angles-up', tone: 'rainbow', cooldown: 6000 },
//   });
//
//   big screen:  Console.controlHook(host, CONTROLS)                       → presses the game's own keys
//                Console.controlHook(host, CONTROLS, { mode: 'player', jump: (player) => … })   → per player
//   phone:       RemoteKit(remote).auto(CONTROLS)                         → builds the remote
//
// Types (and what the phone shows):
//   hold      a button held down            input[id] = true/false       key: the keyboard key it stands for
//   toggle    a latching button             input[id] = true/false       key
//   tap       a one-shot button             action(id)                   key (tapped), cooldown: ms → an ability tile
//   dpad      arrows (axes 'x' | 'y' | 'xy') input[id_left] …             keys: { left, right, up, down }
//   joystick  analog stick                  input[id] = { x, y }         keys: { left, right, up, down } (pressed past threshold),
//                                                                         shape: 'circle' (default) | 'square' (rounded corners)
//   trackpad  one-axis elastic slider       input[id] = -1…1             keys: { left, right } (or { up, down } with axis: 'y')
//   slider    fader                         input[id] = 0…1              (no key equivalent; use mode 'player')
//   tilt      tilt-to-steer switch          input[id] = -1…1             keys: { left, right }
// Every entry also takes the RemoteKit look: label, icon, tone, size, guide, slot ('actions' | 'move' | 'hud').
(function (root) {
  const C = root.Console = root.Console || {};
  const DIRS = ['left', 'right', 'up', 'down'];

  C.defineControls = (defs) => (Array.isArray(defs) ? defs : Object.entries(defs).map(([id, d]) => ({ id, ...d })));

  // what each control means as boolean "virtual buttons" (for keyboard mode and hold edges)
  function virtualButtons(c, v, threshold) {
    const out = {};
    if (c.type === 'hold' || c.type === 'toggle') out[c.id] = !!v[c.id];
    else if (c.type === 'dpad') for (const d of DIRS) out[`${c.id}_${d}`] = !!v[`${c.id}_${d}`];
    else if (c.type === 'joystick') {
      const s = v[c.id] || { x: 0, y: 0 };
      Object.assign(out, { [`${c.id}_left`]: s.x < -threshold, [`${c.id}_right`]: s.x > threshold, [`${c.id}_up`]: s.y < -threshold, [`${c.id}_down`]: s.y > threshold });
    } else if (c.type === 'trackpad' || c.type === 'tilt') {
      const n = +v[c.id] || 0, [neg, pos] = c.axis === 'y' ? ['up', 'down'] : ['left', 'right'];
      Object.assign(out, { [`${c.id}_${neg}`]: n < -threshold, [`${c.id}_${pos}`]: n > threshold });
    }
    return out;
  }
  const keyFor = (c, vb) => (vb === c.id ? c.key : (c.keys || {})[vb.slice(c.id.length + 1)]);

  /* ── big screen ──
     mode 'keyboard' (default): remote input presses the keys listed in CONTROLS, so a keyboard game needs no
       changes. Inputs from every phone are OR-ed together (good for co-op / one shared avatar), unless
       { player: id | 'first' } picks one phone.
     mode 'player': no keys; per-player callbacks instead, for real multiplayer:
       [controlId]: (player, value) → hold/toggle: value = down (edge), tap: called on tap, analog: value on change,
                    dpad: value = { dir, down } per edge
       onHold(player, id, down, dir), onTap(player, id, data), onAxis(player, id, value)   (catch-alls)
     Options: threshold (0.35) for analog → key, target (document). Returns { release() }. */
  C.controlHook = function (host, defs, opts = {}) {
    const list = C.defineControls(defs), byId = Object.fromEntries(list.map((c) => [c.id, c]));
    const threshold = opts.threshold ?? 0.35;
    const mode = opts.mode || 'keyboard';
    const target = opts.target || document;
    const synth = C.synthKey || ((t, type, key) => t.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true })));

    if (mode === 'keyboard') {
      const down = new Set();
      const pick = () => {
        const all = [...host.players.values()];
        if (opts.player == null) return all;
        return opts.player === 'first' ? all.slice(0, 1) : all.filter((p) => p.id === opts.player);
      };
      const sync = () => {
        const want = new Set();
        for (const p of pick()) for (const c of list) {
          for (const [vb, on] of Object.entries(virtualButtons(c, p.input, threshold))) {
            const k = on && keyFor(c, vb);
            if (k) want.add(k);
          }
        }
        for (const k of [...down]) if (!want.has(k)) { down.delete(k); synth(target, 'keyup', k); }
        for (const k of want) if (!down.has(k)) { down.add(k); synth(target, 'keydown', k); }
      };
      host.on('input', sync);
      host.on('leave', sync);
      host.on('pause', sync);
      host.on('action', (p, name) => {
        const c = byId[name];
        if (!c || !c.key) return;
        if (opts.player != null && !pick().includes(p)) return;
        synth(target, 'keydown', c.key);
        setTimeout(() => synth(target, 'keyup', c.key), opts.tapMs || 60);
      });
      return { release() { for (const k of down) synth(target, 'keyup', k); down.clear(); } };
    }

    // per-player mode: edges for buttons, values for analog
    const call = (id, ...a) => { const f = opts[id]; if (typeof f === 'function') f(...a); };
    host.on('input', (p, input, prev) => {
      for (const c of list) {
        if (c.type === 'tap') continue;
        if (['joystick', 'trackpad', 'slider', 'tilt'].includes(c.type)) {
          if (JSON.stringify(input[c.id]) !== JSON.stringify((prev || {})[c.id])) {
            call(c.id, p, input[c.id]);
            opts.onAxis && opts.onAxis(p, c.id, input[c.id]);
          }
          continue;
        }
        const now = virtualButtons(c, input, threshold), was = virtualButtons(c, prev || {}, threshold);
        for (const vb of Object.keys(now)) {
          if (now[vb] === was[vb]) continue;
          const dir = vb === c.id ? null : vb.slice(c.id.length + 1);
          call(c.id, p, dir ? { dir, down: now[vb] } : now[vb]);
          opts.onHold && opts.onHold(p, c.id, now[vb], dir);
        }
      }
    });
    host.on('action', (p, name, data) => {
      if (!byId[name]) return;
      call(name, p, data);
      opts.onTap && opts.onTap(p, name, data);
    });
    return { release() {} };
  };

  /* ── phone: rk.auto(CONTROLS, { hud: [...] }) — RemoteKit calls this; see remotekit.js ── */
  C.controlsToRemote = function (rk, defs, extra = {}) {
    const list = C.defineControls(defs);
    const slots = { hud: [].concat(extra.hud || []), actions: [], move: [] };
    const look = (c) => ({ label: c.label, icon: c.icon, tone: c.tone, size: c.size, guide: c.guide, guideTitle: c.guideTitle });
    const buttons = [];
    for (const c of list) {
      let node = null, slot = c.slot;
      switch (c.type) {
        case 'dpad': {
          const keys = {};
          for (const d of DIRS) keys[d] = `${c.id}_${d}`;
          node = rk.dpad({ axes: c.axes || 'x', keys, ...look(c) });
          slot = slot || 'move';
          break;
        }
        case 'joystick': node = rk.joystick({ key: c.id, shape: c.shape, ...look(c) }); slot = slot || 'move'; break;
        case 'trackpad': node = rk.stick({ key: c.id, axis: c.axis || 'x', ...look(c) }); slot = slot || 'move'; break;
        case 'slider': node = rk.slider({ key: c.id, orient: c.orient, spring: c.spring, rest: c.rest, ...look(c) }); slot = slot || 'actions'; break;
        case 'tilt': node = rk.tilt({ key: c.id, ...look(c) }); slot = slot || 'hud'; break;
        case 'hold': node = rk.button({ hold: c.id, ...look(c), label: c.label ?? c.id }); break;
        case 'toggle': node = rk.button({ toggle: c.id, iconOn: c.iconOn, toneOn: c.toneOn, ...look(c), label: c.label ?? c.id }); break;
        case 'tap':
          node = c.cooldown || c.bind
            ? rk.ability({ action: c.id, ...look(c), label: c.label ?? c.id, bind: c.bind || { cooldown: `${c.id}Cd`, cooldownTotal: c.cooldown } })
            : rk.button({ tap: c.id, ...look(c), label: c.label ?? c.id });
          break;
        default: continue;
      }
      if (slot) slots[slot].push(node); else buttons.push(node);
    }
    // buttons pair up into rows: the first row fills a landscape column
    for (let i = 0; i < buttons.length; i += 2) {
      const row = rk.row(...buttons.slice(i, i + 2));
      slots.actions.push(i === 0 ? rk.fill(row) : row);
    }
    return rk.layout(slots);
  };
})(window);
