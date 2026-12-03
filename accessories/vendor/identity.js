// Player identity, shared by the host and the remote: callsign rules, the glyph set, the player colour palette,
// and the colour maths that keeps a tinted glyph readable on a light or a dark surface.
//   window.Console.identity
(function (root) {
  const C = root.Console = root.Console || {};
  const MAX_LEN = 10;

  /* ── glyphs: pop-culture symbols as solid, single-colour SVGs on a 24-unit grid (holes are cut with evenodd,
     never drawn in a second tone). To add one, append { key, name, svg }: the key is what's stored and sent,
     so keep it short, lowercase and unique. ── */
  const SVG = (body, attrs = 'fill="currentColor"') => `<svg viewBox="0 0 24 24" ${attrs} aria-hidden="true">${body}</svg>`;
  // a bitmap (rows of "X" and ".") as one path of merged pixel runs, for the 8-bit glyphs
  function pixels(rows, cell, ox, oy) {
    let d = '';
    rows.forEach((row, y) => row.replace(/X+/g, (run, x) => { d += `M${ox + x * cell} ${oy + y * cell}h${run.length * cell}v${cell}h-${run.length * cell}z`; return run; }));
    return `<path d="${d}"/>`;
  }
  const GLYPHS = [
    { key: 'saber', name: 'Saber', svg: SVG('<path d="M9.6 14.4 19.6 4.4" stroke-width="2.8"/><path d="M4 20l4.4-4.4" stroke-width="4"/><path d="M6.6 13.4l4 4" stroke-width="2.4"/>', 'fill="none" stroke="currentColor" stroke-linecap="round"') },
    { key: 'triforce', name: 'Triforce', svg: SVG('<path d="M12 2.5 16.6 11h-9.2zM7.1 11.6 11.7 20H2.5zM16.9 11.6 21.5 20h-9.2z"/>') },
    { key: 'reactor', name: 'Arc Reactor', svg: SVG('<path fill-rule="evenodd" d="M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0zM5.2 12a6.8 6.8 0 1 0 13.6 0a6.8 6.8 0 1 0-13.6 0z"/><path fill-rule="evenodd" d="M6.8 12a5.2 5.2 0 1 0 10.4 0a5.2 5.2 0 1 0-10.4 0zM12 8.4l3.3 5.7H8.7z"/>') },
    { key: 'flux', name: 'Flux Capacitor', svg: SVG('<path d="M7 7l5 5.4L17 7M12 12.4V18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="6.6" cy="6.6" r="2.8"/><circle cx="17.4" cy="6.6" r="2.8"/><circle cx="12" cy="18.6" r="2.8"/>') },
    { key: 'pokeball', name: 'Pokéball', svg: SVG('<path d="M3 11a9 9 0 0 1 18 0h-5.2a3.9 3.9 0 0 0-7.6 0z"/><path d="M3 13h5.2a3.9 3.9 0 0 0 7.6 0H21a9 9 0 0 1-18 0z"/><circle cx="12" cy="12" r="2.3"/>') },
    { key: 'ghost', name: 'Ghost', svg: SVG('<path fill-rule="evenodd" d="M5 20.5V11a7 7 0 0 1 14 0v9.5l-2.33-2-2.33 2-2.34-2-2.33 2-2.34-2zM7.6 11a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0-3.6 0zM12.8 11a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0-3.6 0z"/>') },
    { key: 'pacman', name: 'Pac-Man', svg: SVG('<path fill-rule="evenodd" d="M12 12 19.8 6.5A9.5 9.5 0 1 0 19.8 17.5zM9.8 7.4a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0-2.6 0z"/><circle cx="21" cy="12" r="1.4"/>') },
    { key: 'invader', name: 'Invader', svg: SVG(pixels(['..X.....X..', '...X...X...', '..XXXXXXX..', '.XX.XXX.XX.', 'XXXXXXXXXXX', 'X.XXXXXXX.X', 'X.X.....X.X', '...XX.XX...'], 2, 1, 4)) },
    { key: 'oneup', name: '1-Up', svg: SVG('<path fill-rule="evenodd" d="M3.5 12.6a8.5 8.5 0 0 1 17 0zM10.1 7.6a1.9 1.9 0 1 0 3.8 0a1.9 1.9 0 1 0-3.8 0zM5.9 10.6a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0-2.8 0zM15.3 10.6a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0-2.8 0zM8.3 13.8h7.4v2.7a3.7 3.7 0 0 1-7.4 0zM10.2 15h1v2h-1zM12.8 15h1v2h-1z"/>') },
    { key: 'star', name: 'Super Star', svg: SVG('<path fill-rule="evenodd" d="M12 2.6l2.47 6.6 7.04.31-5.52 4.39 1.89 6.79L12 16.8l-5.88 3.89 1.89-6.79-5.52-4.39 7.04-.31zM10 10.6h1.4v3.4H10zM12.6 10.6H14v3.4h-1.4z"/>') },
    { key: 'heart', name: 'Heart Container', svg: SVG('<path d="M12 20.6l-1.3-1.2C5.8 14.9 2.6 12 2.6 8.4A4.9 4.9 0 0 1 7.5 3.5c1.8 0 3.4.8 4.5 2.1 1.1-1.3 2.7-2.1 4.5-2.1a4.9 4.9 0 0 1 4.9 4.9c0 3.6-3.2 6.5-8.1 11z"/>') },
    { key: 'bolt', name: 'Lightning', svg: SVG('<path d="M13.8 1.8 4.6 13.4h6.1l-1.5 8.8 9.6-12.1h-6.3z"/>') },
    { key: 'bat', name: 'Bat Signal', svg: SVG('<path transform="translate(0 0.6)" d="M12 9.2l-1.1-2-.6 2.3C8.3 9 5.6 8.2 3 6.5c1 2 1.1 4.2-.2 6 2-.6 3.6 0 4.6 1.6.8-1.4 2.2-1.8 3.2-.8.6.8 1 1.8 1.4 3.2.4-1.4.8-2.4 1.4-3.2 1-1 2.4-.6 3.2.8 1-1.6 2.6-2.2 4.6-1.6-1.3-1.8-1.2-4-.2-6-2.6 1.7-5.3 2.5-7.3 3l-.6-2.3z"/>') },
    { key: 'hammer', name: 'Mjölnir', svg: SVG('<rect x="3" y="3" width="18" height="8.5" rx="2.4"/><rect x="10.6" y="12.5" width="2.8" height="8" rx="1.2"/><circle cx="12" cy="21.3" r="1.5"/>') },
    { key: 'shield', name: 'Star Shield', svg: SVG('<path fill-rule="evenodd" d="M2.5 12a9.5 9.5 0 1 0 19 0a9.5 9.5 0 1 0-19 0zM4.9 12a7.1 7.1 0 1 0 14.2 0a7.1 7.1 0 1 0-14.2 0z"/><path fill-rule="evenodd" d="M6.6 12a5.4 5.4 0 1 0 10.8 0a5.4 5.4 0 1 0-10.8 0zM12 8.2l.91 2.55 2.7.08-2.14 1.65.76 2.59L12 13.55l-2.23 1.52.76-2.59-2.14-1.65 2.7-.08z"/>') },
    { key: 'deathstar', name: 'Death Star', svg: SVG('<path fill-rule="evenodd" d="M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0zM3.4 12.4h17.2v1.1H3.4zM12.6 8.4a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0-5.2 0z"/><circle cx="15.2" cy="8.4" r="1"/>') },
    { key: 'ring', name: 'The One Ring', svg: SVG('<path fill-rule="evenodd" d="M3 14a8 6 0 1 0 16 0a8 6 0 1 0-16 0zM6 14a5 3.2 0 1 0 10 0a5 3.2 0 1 0-10 0z"/><path d="M19.6 2.4l1 1.9 1.9 1-1.9 1-1 1.9-1-1.9-1.9-1 1.9-1z"/>') },
    { key: 'eye', name: 'Eye of Sauron', svg: SVG('<path fill-rule="evenodd" d="M1.5 12C5 5.4 19 5.4 22.5 12 19 18.6 5 18.6 1.5 12zM12 8.4c1.1 1.9 1.1 5.3 0 7.2-1.1-1.9-1.1-5.3 0-7.2z"/>') },
    { key: 'snitch', name: 'Golden Snitch', svg: SVG('<path d="M9.2 12C7.4 8.6 4 7.3 1 7.8c1.5 1.4 2.1 3 2.4 4.8 1.9 1 3.9 1 5.8-.6zM14.8 12c1.8-3.4 5.2-4.7 8.2-4.2-1.5 1.4-2.1 3-2.4 4.8-1.9 1-3.9 1-5.8-.6z"/><circle cx="12" cy="12.4" r="3.4"/>') },
    { key: 'tardis', name: 'TARDIS', svg: SVG('<path fill-rule="evenodd" d="M11 2h2v2.8h-2zM5.5 4.8h13V7h-13zM6.5 7.6h11V22h-11zM8.2 9.3h3.1v2.6H8.2zM12.7 9.3h3.1v2.6h-3.1zM8.2 13.3h3.1v3.2H8.2zM12.7 13.3h3.1v3.2h-3.1zM8.2 17.8h3.1v2.6H8.2zM12.7 17.8h3.1v2.6h-3.1z"/>') },
    { key: 'ufo', name: 'UFO', svg: SVG('<path fill-rule="evenodd" d="M12 4.5a4.2 4.2 0 0 1 4.2 4.2v.9c2.9.6 4.8 1.8 4.8 3.2 0 2-4 3.6-9 3.6s-9-1.6-9-3.6c0-1.4 1.9-2.6 4.8-3.2v-.9A4.2 4.2 0 0 1 12 4.5zM6.2 12.9a1 1 0 1 0 2 0a1 1 0 1 0-2 0zM11 13.6a1 1 0 1 0 2 0a1 1 0 1 0-2 0zM15.8 12.9a1 1 0 1 0 2 0a1 1 0 1 0-2 0z"/><path d="M10 17.6h4l2 4.2H8z"/>') },
    { key: 'crewmate', name: 'Crewmate', svg: SVG('<path fill-rule="evenodd" d="M11 3.5c3.3 0 6 2.4 6 5.6v9.9a1.5 1.5 0 0 1-1.5 1.5h-1.8a1 1 0 0 1-1-1v-2.2H9.3v2.2a1 1 0 0 1-1 1H6.5A1.5 1.5 0 0 1 5 19V9.1c0-3.2 2.7-5.6 6-5.6zM8.5 7.4h4a2 2 0 0 1 0 4h-4a2 2 0 0 1 0-4zM17.8 9.5h1.2a1.5 1.5 0 0 1 1.5 1.5v4.5a1.5 1.5 0 0 1-1.5 1.5h-1.2z"/>') },
    { key: 'cube', name: 'Companion Cube', svg: SVG('<path fill-rule="evenodd" d="M5.2 3h13.6A2.2 2.2 0 0 1 21 5.2v13.6a2.2 2.2 0 0 1-2.2 2.2H5.2A2.2 2.2 0 0 1 3 18.8V5.2A2.2 2.2 0 0 1 5.2 3zM12 16.4l-.6-.55C9.3 14 8 12.8 8 11.3a2.1 2.1 0 0 1 2.1-2.1c.7 0 1.4.35 1.9.9.5-.55 1.2-.9 1.9-.9a2.1 2.1 0 0 1 2.1 2.1c0 1.5-1.3 2.7-3.4 4.55z"/>') },
    { key: 'skull', name: 'Jolly Roger', svg: SVG('<path fill-rule="evenodd" d="M12 2.5c-4.7 0-8.5 3.4-8.5 7.9 0 2.6 1.3 4.8 3.3 6.2v2.4c0 .8.7 1.5 1.5 1.5h7.4c.8 0 1.5-.7 1.5-1.5v-2.4c2-1.4 3.3-3.6 3.3-6.2 0-4.5-3.8-7.9-8.5-7.9zM6.6 11a2.1 2.1 0 1 0 4.2 0a2.1 2.1 0 1 0-4.2 0zM13.2 11a2.1 2.1 0 1 0 4.2 0a2.1 2.1 0 1 0-4.2 0zM12 13.6l1.3 2.3h-2.6zM10.4 17.8h1v2.7h-1zM12.6 17.8h1v2.7h-1z"/>') },
  ];
  const BY_KEY = Object.fromEntries(GLYPHS.map((g) => [g.key, g]));
  const glyphOf = (key) => BY_KEY[key] || GLYPHS[0];
  // the glyph's markup, optionally with a class on its <svg>
  const svg = (key, cls = '') => (cls ? glyphOf(key).svg.replace('<svg ', `<svg class="${cls}" `) : glyphOf(key).svg);
  // the glyph as a standalone image in one colour (for drawing on a canvas: new Image().src = dataURL(key, color))
  const dataURL = (key, color) => 'data:image/svg+xml,' + encodeURIComponent(
    glyphOf(key).svg.replace('<svg ', `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" style="color:${color}" `).replace(/currentColor/g, color));

  /* ── player colours: slot n (0-based, assigned by the host as players join) gets PALETTE[n % length] ── */
  const PALETTE = [
    { name: 'Cyan', color: '#2fd8ff' },
    { name: 'Magenta', color: '#ff3ca8' },
    { name: 'Gold', color: '#ffd23a' },
    { name: 'Mint', color: '#4ce8a0' },
    { name: 'Tangerine', color: '#ff8a2a' },
    { name: 'Violet', color: '#a78bff' },
    { name: 'Crimson', color: '#ff4d5e' },
    { name: 'Lime', color: '#b6ff3a' },
  ];
  const colorOf = (slot) => PALETTE[((slot | 0) % PALETTE.length + PALETTE.length) % PALETTE.length];

  /* ── callsigns ── */
  const SUGGESTIONS = ['MAVERICK', 'GOOSE', 'ICEMAN', 'STARBUCK', 'APOLLO', 'RED FIVE', 'ROGUE ONE', 'NEO', 'TRINITY', 'RIPLEY',
    'DECKARD', 'SOLO', 'KITT', 'MCFLY', 'SAMUS', 'FALCO', 'CORTANA', 'GROOT', 'ROCKET', 'WALL-E', 'TARS', 'HAL 9000', 'VIPER', 'ZERO COOL'];
  function clean(name) {
    return String(name || '').toUpperCase().replace(/[^A-Z0-9 .\-_!?']/g, '').replace(/\s+/g, ' ').trimStart().slice(0, MAX_LEN);
  }
  const suggest = (not) => { let s; do s = SUGGESTIONS[Math.floor(Math.random() * SUGGESTIONS.length)]; while (s === not); return s; };

  /* ── colour: WCAG luminance + contrast, and an accent nudged until it reads on a given surface ── */
  function rgb(hex) {
    const h = hex.replace('#', '');
    const n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function lum([r, g, b]) {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  }
  const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  const hex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  const mix = (a, b, t) => hex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t));
  // Mix the accent toward black (light surface) or white (dark surface) just far enough to reach the target contrast
  function accentOn(accent, surface, target = 3.2) {
    const a = rgb(accent), s = lum(rgb(surface)), to = s > 0.4 ? [0, 0, 0] : [255, 255, 255];
    for (let t = 0; t <= 1.001; t += 0.05) {
      const c = a.map((v, i) => v + (to[i] - v) * t);
      if (contrast(lum(c), s) >= target) return hex(c);
    }
    return hex(to);
  }
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // a player's glyph + callsign as inline HTML, the glyph tinted with their colour
  const badgeHTML = (name, glyph, color) => `<span class="pilot-glyph" style="color:${color}">${svg(glyph)}</span>${esc(name)}`;

  C.identity = { GLYPHS, BY_KEY, PALETTE, colorOf, svg, dataURL, clean, suggest, MAX_LEN, rgb, lum, contrast, mix, accentOn, esc, badgeHTML };
})(window);
