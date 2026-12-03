// UI foley: analog switchgear, synthesised live with Web Audio (no audio files). Every control has its own
// mechanism: paper, camera shutter, ratchet, split-flap board, cassette eject, toggle-and-relay, TV channel knob,
// slide switch. A little random wobble in pitch, level, timing and pan keeps clicks from repeating.
//   Console.foley.play('shutter')       kinds: paper shutter ratchet flap eject toggleOn toggleOff dialUp dialDown select tab
//   Console.foley.enabled = false       mute (play(kind, { force: true }) still plays)
//   Console.foley.context()             the shared AudioContext, if your game wants to reuse it
(function (root) {
  const C = root.Console = root.Console || {};
  let audioCtx = null, noiseBuf = null, enabled = true;
  function ac() {
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      return audioCtx;
    } catch { return null; }
  }
  function getNoise(a) {
    if (!noiseBuf) {
      noiseBuf = a.createBuffer(1, a.sampleRate, a.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    return noiseBuf;
  }
  function uiSound(kind, opt = {}) {
    if (!opt.force && !enabled) return;
    const a = ac();
    if (!a) return;
    const out = opt.out || a.destination;
    const T = a.currentTime + 0.004, w = (amt = 0.08) => 1 + (Math.random() - 0.5) * amt;
    let dest = out;
    if (a.createStereoPanner) { const p = a.createStereoPanner(); p.pan.value = (Math.random() - 0.5) * 0.35; p.connect(out); dest = p; }
    // a filtered noise burst: the tick of plastic, the snap of metal, a rustle or a swish (with f1)
    const tick = (t, dur, f, q, vol, f1) => {
      const s = a.createBufferSource(), fl = a.createBiquadFilter(), g = a.createGain();
      s.buffer = getNoise(a); fl.type = 'bandpass'; fl.Q.value = q;
      fl.frequency.setValueAtTime(f, t);
      if (f1) fl.frequency.exponentialRampToValueAtTime(f1, t + dur);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vol * w(0.2), t + 0.0015);
      g.gain.setTargetAtTime(0, t + 0.0015, dur / 3);
      s.connect(fl).connect(g).connect(dest);
      s.start(t, Math.random() * 0.5); s.stop(t + dur * 2.5 + 0.05);
    };
    // a pitched body: the thunk of a housing, the ping of a spring
    const body = (t, type, f0, f1, dur, vol) => {
      const o = a.createOscillator(), g = a.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.002);
      g.gain.setTargetAtTime(0, t + 0.002, dur / 4);
      o.connect(g).connect(dest);
      o.start(t); o.stop(t + dur * 1.6 + 0.05);
    };
    // a swelling tone: a valve warming up or powering down
    const hum = (t, f0, f1, dur, vol) => {
      const o = a.createOscillator(), g = a.createGain(), lp = a.createBiquadFilter();
      o.type = 'triangle'; lp.type = 'lowpass'; lp.frequency.value = 900;
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f1, t + dur);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vol, t + dur * 0.35);
      g.gain.linearRampToValueAtTime(0, t + dur);
      o.connect(lp).connect(g).connect(dest);
      o.start(t); o.stop(t + dur + 0.05);
    };
    switch (kind) {
      case 'paper':     // rules: a page lifted off a clipboard
        tick(T, 0.006, 3200, 1.5, 0.3); body(T, 'sine', 190 * w(), 120, 0.04, 0.12);
        for (let k = 0; k < 4; k++) tick(T + 0.02 + k * 0.032 * w(0.4), 0.05 * w(0.4), 2400 + Math.random() * 2400, 0.6, 0.09);
        break;
      case 'shutter':   // QR: a camera shutter, both curtains
        tick(T, 0.004, 2200, 1, 0.45); body(T, 'square', 1400 * w(), 900, 0.012, 0.05); body(T + 0.004, 'sine', 3200, 3000, 0.06, 0.015);
        tick(T + 0.072 * w(0.2), 0.005, 1800, 1, 0.32); body(T + 0.072, 'triangle', 620 * w(), 300, 0.03, 0.12);
        break;
      case 'ratchet':   // settings: a socket wrench, four teeth and a seat
        for (let k = 0; k < 4; k++) { const t = T + k * 0.028 * w(0.25); tick(t, 0.003, 4200 * w(), 4, 0.32 - k * 0.04); body(t, 'triangle', 900 * w(), 700, 0.015, 0.05); }
        tick(T + 0.125, 0.005, 2400, 2, 0.38); body(T + 0.125, 'sine', 170 * w(), 90, 0.05, 0.2);
        break;
      case 'flap': {    // leaderboard: a split-flap board settling
        let t = T;
        for (let k = 0; k < 7; k++) { tick(t, 0.003, 3600 * w(0.15), 3, 0.3 * (1 - k * 0.08)); body(t, 'square', 1100 * w(0.1), 900, 0.008, 0.02); t += 0.016 + k * 0.006; }
        body(t, 'sine', 210 * w(), 120, 0.05, 0.16);
        break;
      }
      case 'eject':     // close: a cassette door popping open
        tick(T, 0.045, 4200, 0.8, 0.14, 1400); tick(T + 0.03, 0.004, 2600, 1.5, 0.38);
        body(T + 0.03, 'sine', 150 * w(), 70, 0.06, 0.28); body(T + 0.05, 'triangle', 1800 * w(), 1700, 0.08, 0.02);
        break;
      case 'toggleOn':  // a bat-handle toggle, the relay pulling in, a valve warming up
        tick(T, 0.003, 4800, 2, 0.55); body(T, 'triangle', 520 * w(), 470, 0.02, 0.12);
        tick(T + 0.055, 0.006, 1800, 4, 0.3); body(T + 0.055, 'sine', 230, 180, 0.05, 0.18);
        hum(T + 0.07, 140, 420, 0.24, 0.04);
        break;
      case 'toggleOff': // the toggle thrown back, the relay dropping out, the valve cooling
        tick(T, 0.003, 3800, 2, 0.5); body(T, 'triangle', 380 * w(), 320, 0.025, 0.12);
        tick(T + 0.05, 0.006, 1500, 4, 0.26); body(T + 0.05, 'sine', 180, 130, 0.05, 0.15);
        hum(T + 0.05, 400, 90, 0.26, 0.035);
        break;
      case 'dialUp': case 'dialDown': {   // carousel arrows: a TV channel knob, two detents, static, a CRT thump
        const k = kind === 'dialUp' ? 1.12 : 0.88;
        tick(T, 0.002, 6000 * k, 5, 0.36); tick(T + 0.024 * w(0.3), 0.002, 5400 * k, 5, 0.22);
        tick(T + 0.03, 0.09, 1500 + Math.random() * 1500, 0.7, 0.11);
        body(T + 0.03, 'sine', 95 * k, 50, 0.12, 0.14);
        break;
      }
      case 'select':    // carousel item: a chunky rotary selector landing on a channel
        tick(T, 0.005, 2400, 1.2, 0.45); body(T, 'sine', 130 * w(), 70, 0.07, 0.3);
        tick(T + 0.06, 0.004, 3600, 2, 0.3); tick(T + 0.07, 0.16, 1800, 0.6, 0.09); body(T + 0.08, 'sine', 60, 40, 0.2, 0.1);
        break;
      case 'tab':       // rules / remote: a slide switch running along its track
        tick(T, 0.07, 900, 1.2, 0.12, 2600); tick(T + 0.06, 0.003, 4200, 2.5, 0.36); body(T + 0.06, 'triangle', 760 * w(), 700, 0.02, 0.07);
        break;
    }
  }

  C.foley = {
    play: (kind, opt) => { try { uiSound(kind, opt); } catch {} },
    get enabled() { return enabled; },
    set enabled(v) { enabled = !!v; },
    context: ac,
  };
})(window);
