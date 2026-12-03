// emberkit accessories — behaviour shared by the site's pages: highlighted code blocks with a copy button, section
// headings with rune bookends, a QR code rendered in the browser, placeholders for images that fail to load, the haptics
// indicator, the navigation stagger.
//   window.Site
(function (root) {
  const esc = (t) => String(t).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

  /* ── a tiny highlighter: comments, strings, numbers, keys, calls, punctuation (js); tags and comments (html) ── */
  function highlight(src, lang = 'js') {
    if (lang === 'html') {
      // one pass over the raw source: comments, tags (name, attributes, values), and the text between them;
      // the body of an inline <script> is highlighted as js
      const re = /(<!--[\s\S]*?-->)|(<\/?)([a-zA-Z][\w-]*)([^>]*?)(\/?>)/g;
      let out = '', last = 0, inScript = false, m;
      const text = (t) => (inScript ? highlight(t, 'js') : esc(t));
      while ((m = re.exec(src))) {
        out += text(src.slice(last, m.index));
        last = re.lastIndex;
        if (m[1]) { out += `<span class="t-c">${esc(m[1])}</span>`; continue; }
        const attrs = m[4].replace(/([\w-]+)(?:(=)("[^"]*"|'[^']*'|[^\s"']+))?|([^\w-]+)/g, (a, name, eq, val, other) =>
          other !== undefined ? esc(other) : `<span class="t-k">${esc(name)}</span>${eq ? `<span class="t-p">=</span><span class="t-s">${esc(val)}</span>` : ''}`);
        out += `<span class="t-t">${esc(m[2] + m[3])}</span>${attrs}<span class="t-t">${esc(m[5])}</span>`;
        if (m[3].toLowerCase() === 'script') inScript = m[2] === '<' && !/\bsrc=/.test(m[4]);
      }
      return out + text(src.slice(last));
    }
    if (lang === 'sh') return esc(src).replace(/(#[^\n]*)/g, '<span class="t-c">$1</span>').replace(/^(\$?\s*)(npm|node|cd|npx|python3)\b/gm, '$1<span class="t-f">$2</span>');
    const re = /(\/\/[^\n]*)|('[^'\n]*'|"[^"\n]*"|`[^`]*`)|(-?\b\d[\d.…]*\b)|(\b[A-Za-z_$][\w$]*(?=\s*:(?!:)))|(\b(?:rk|Console|remote|host|RemoteKit|Game)(?:\.[A-Za-z_$][\w$]*)*(?=\s*\())|([{}()\[\],;])/g;
    let out = '', last = 0, m;
    while ((m = re.exec(src))) {
      out += esc(src.slice(last, m.index));
      const cls = m[1] ? 't-c' : m[2] ? 't-s' : m[3] ? 't-n' : m[4] ? 't-k' : m[5] ? 't-f' : 't-p';
      // a comment keeps its // glued to the first word; the rest may wrap
      const body = m[1] ? esc(m[0]).replace(/^(\/\/\s*\S*)/, '<span class="nb">$1</span>') : esc(m[0]);
      out += `<span class="${cls}">${body}</span>`;
      last = re.lastIndex;
    }
    return out + esc(src.slice(last));
  }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch {}
    // http on a LAN address isn't a secure context: fall back to a hidden textarea
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;left:-9999px;top:0';
    document.body.append(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch {}
    ta.remove();
    return ok;
  }

  const COPY = '<i class="fa-regular fa-copy"></i>';
  function codeBlock(src, opts = {}) {
    const pre = document.createElement('pre');
    const code = document.createElement('code');
    code.innerHTML = highlight(src, opts.lang);
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'copy'; btn.innerHTML = COPY; btn.title = 'Copy'; btn.setAttribute('aria-label', 'Copy code');
    let t = 0;
    btn.addEventListener('click', async () => {
      const ok = await copyText(src);
      btn.innerHTML = ok ? '<i class="fa-solid fa-check"></i>' : '<i class="fa-regular fa-keyboard"></i>';
      btn.title = ok ? 'Copied' : 'Press ⌘C to copy';
      btn.classList.toggle('done', ok);
      if (opts.onCopy) opts.onCopy(ok);
      clearTimeout(t); t = setTimeout(() => { btn.innerHTML = COPY; btn.title = 'Copy'; btn.classList.remove('done'); }, 1600);
    });
    pre.append(code, btn);
    return pre;
  }
  // turn every <pre data-code="js|html|sh"> (or <textarea data-code>, for samples full of tags: its text is raw) into a
  // highlighted block with a copy button; common indentation is stripped
  function upgradeCode(scope = document) {
    scope.querySelectorAll('pre[data-code], textarea[data-code]').forEach((p) => {
      const lines = (p.tagName === 'TEXTAREA' ? p.value : p.textContent).replace(/^\n/, '').replace(/\n\s*$/, '').split('\n');
      const indent = Math.min(...lines.filter((l) => l.trim()).map((l) => l.match(/^ */)[0].length));
      const src = lines.map((l) => l.slice(indent)).join('\n');
      p.replaceWith(codeBlock(src, { lang: p.dataset.code }));
    });
  }

  /* ── section headings: <h2> + the API tag between rune bookends (ᚱᛟᚲ — tag — ᚲᛟᚱ) ── */
  const RUNES = ['ᚱᛟᚲ', 'ᚠᛖᚺ', 'ᛞᚨᚷ', 'ᛉᛁᚾ', 'ᛏᛃᚢ', 'ᛒᛗᛚ', 'ᚦᚨᛋ', 'ᛇᛈᛜ'];
  let runeN = 0;
  function runic(tag) {
    const runes = RUNES[runeN++ % RUNES.length], back = [...runes].reverse().join('');
    return `<div class="runic"><span class="r">${runes}</span><span class="d">—</span><span>${esc(tag)}</span><span class="d">—</span><span class="r">${back}</span></div>`;
  }
  // <section data-tag="rk.button"><h2>…</h2> gets its rune line under the heading
  function upgradeSections(scope = document) {
    scope.querySelectorAll('section[data-tag]').forEach((s) => {
      const h = s.querySelector('h2');
      if (h && !s.querySelector('.runic')) h.insertAdjacentHTML('afterend', runic(s.dataset.tag));
    });
  }

  /* ── QR in the browser (qrcode-generator from the CDN): 90% black modules on hot pink ── */
  function qr(host, text, { dark = 'rgba(0,0,0,0.9)', light = '#ff3ca8', margin = 2 } = {}) {
    if (typeof root.qrcode !== 'function') { host.textContent = text; return; }
    const q = root.qrcode(0, 'M');
    q.addData(text); q.make();
    const n = q.getModuleCount(), size = n + margin * 2;
    let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + margin} ${y + margin}h1v1h-1z`;
    host.innerHTML = `<svg viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="${size}" height="${size}" fill="${light}"/><path fill="${dark}" d="${d}"/></svg>`;
  }

  /* ── screenshots come from emberkit.shuvam.xyz: one that fails to load becomes a placeholder showing its alt text ── */
  function imageFallbacks(scope = document) {
    const swap = (img) => {
      if (img.dataset.missing) return;
      img.dataset.missing = '1';
      const ph = document.createElement('div');
      ph.className = 'img-missing'; ph.setAttribute('role', 'img'); ph.setAttribute('aria-label', img.alt || 'Image unavailable');
      ph.innerHTML = `<i class="fa-regular fa-image"></i><span>${esc(img.alt || 'Image unavailable')}</span>`;
      img.replaceWith(ph);
    };
    scope.querySelectorAll('img').forEach((img) => {
      if (img.complete && img.naturalWidth === 0 && img.getAttribute('src')) swap(img);   // failed before this ran
      else img.addEventListener('error', () => swap(img), { once: true });
    });
  }

  /* ── haptics indicator: shows each buzz on screens that can't vibrate ── */
  function buzzIndicator() {
    const el = document.createElement('div');
    el.className = 'buzz'; el.setAttribute('aria-hidden', 'true');
    el.innerHTML = '<i>〰</i><span></span>';
    document.body.append(el);
    let t = 0;
    return (p) => {
      el.lastChild.textContent = 'buzz ' + (Array.isArray(p) ? p.join(' · ') + ' ms' : p + ' ms');
      el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
      clearTimeout(t); t = setTimeout(() => el.classList.remove('on'), 900);
    };
  }

  // navigation.js builds its list on DOMContentLoaded: give each label a stagger index for the slide-in
  addEventListener('DOMContentLoaded', () => requestAnimationFrame(() =>
    document.querySelectorAll('.page-nav__item').forEach((el, i) => el.style.setProperty('--i', i))));

  root.Site = { esc, highlight, copyText, codeBlock, upgradeCode, runic, upgradeSections, qr, imageFallbacks, buzzIndicator };
})(window);
