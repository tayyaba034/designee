// Runs inside the page: outlines the element under the mouse and shows its styles. Self-contained.
export function startInspect() {
  globalThis.__designeeStop?.();
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true });
  const rgba = c => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = 'rgba(0,0,0,0)'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); return [...cx.getImageData(0, 0, 1, 1).data]; };
  const hex = c => { const [r, g, b, a] = rgba(c); return a < 3 ? 'none' : '#' + [r, g, b, ...(a < 252 ? [a] : [])].map(x => x.toString(16).padStart(2, '0')).join(''); };
  const lum = c => { const f = c.map(v => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
  const over = (f, b) => { const a = f[3] / 255; return [0, 1, 2].map(i => f[i] * a + b[i] * (1 - a)); };
  function contrast(e) { // null when the text sits on a picture or gradient, where one number would be wrong
    if (![...e.childNodes].some(c => c.nodeType === 3 && c.data.trim())) return null;
    const layers = []; let solid = [255, 255, 255]; const q = e.getBoundingClientRect(), mx = q.x + q.width / 2, my = q.y + q.height / 2;
    const behind = p => [...p.querySelectorAll('img,video,canvas')].some(m => { const r = m.getBoundingClientRect(); return !e.contains(m) && r.width > 0 && r.left <= mx && r.right >= mx && r.top <= my && r.bottom >= my; });
    for (let p = e; p; p = p.parentElement) { const s = getComputedStyle(p); if (s.backgroundImage !== 'none' || (p !== e && behind(p))) return { over: 'picture' }; const c = rgba(s.backgroundColor); if (c[3] > 250) { solid = c.slice(0, 3); break; } if (c[3] > 2) layers.push(c); }
    for (const l of layers.reverse()) solid = over(l, solid);
    const a = lum(over(rgba(getComputedStyle(e).color), solid)), b = lum(solid); return { ratio: Math.floor((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) * 10) / 10 };
  }
  const host = document.createElement('div'); host.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647'; const root = host.attachShadow({ mode: 'closed' });
  const css = document.createElement('style'); css.textContent = `*{box-sizing:border-box}.box{position:fixed;border:2px solid #0b6b4f;background:#0b6b4f1f}.h,.v{position:fixed;border:0 dashed #c2410c99}.h{left:0;right:0;border-top-width:1px}.v{top:0;bottom:0;border-left-width:1px}
.tag{position:fixed;background:#0b6b4f;color:#fff;font:600 12px/1 "Segoe UI",sans-serif;padding:5px 7px;border-radius:3px;white-space:nowrap}
.tip{position:fixed;width:290px;background:#fff;color:#1d2321;border:1px solid #d5dbd8;border-radius:8px;box-shadow:0 8px 28px #12241d2e;font:13px/1.4 "Segoe UI",sans-serif;overflow:hidden}
.top{display:flex;justify-content:space-between;gap:10px;padding:10px 14px;background:#f5f7f6;border-bottom:1px solid #e4e9e6;font-weight:600}.top span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.top b{font-weight:500;color:#56605c;white-space:nowrap}
dl{display:grid;grid-template-columns:88px 1fr;gap:5px 8px;margin:0;padding:11px 14px}dt{color:#56605c}dd{margin:0;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sw{display:inline-block;width:11px;height:11px;border:1px solid #0003;border-radius:2px;margin-right:6px;vertical-align:-1px}.acc{padding:9px 14px;border-top:1px solid #e4e9e6}.foot{padding:7px 14px;border-top:1px solid #e4e9e6;color:#56605c;font-size:12px}`;
  root.append(css); const mk = c => { const d = document.createElement('div'); d.className = c; root.append(d); return d; };
  const box = mk('box'), h1 = mk('h'), h2 = mk('h'), v1 = mk('v'), v2 = mk('v'), tag = mk('tag'), tip = mk('tip'); document.documentElement.append(host);
  const label = e => e.localName + (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/)[0] : '');
  const el = (t, txt, c) => { const x = document.createElement(t); if (txt != null) x.textContent = txt; if (c) x.className = c; return x; };
  let now, frame;
  function draw() {
    if (!now?.isConnected) return; const r = now.getBoundingClientRect(), s = getComputedStyle(now), size = `${Math.round(r.width)} × ${Math.round(r.height)}`;
    Object.assign(box.style, { left: r.x + 'px', top: r.y + 'px', width: r.width + 'px', height: r.height + 'px' }); h1.style.top = r.top + 'px'; h2.style.top = r.bottom + 'px'; v1.style.left = r.left + 'px'; v2.style.left = r.right + 'px';
    tag.textContent = `${label(now)} ${size}`; tag.style.left = Math.max(2, Math.min(r.left, innerWidth - tag.offsetWidth - 4)) + 'px'; tag.style.top = Math.max(2, r.top > 26 ? r.top - 25 : Math.min(r.bottom + 3, innerHeight - 24)) + 'px';
    tip.replaceChildren(); const top = el('div', null, 'top'); top.append(el('span', label(now)), el('b', size)); const dl = el('dl');
    const row = (k, v, sw) => { const dd = el('dd'); if (sw && v !== 'none') { const i = el('i', null, 'sw'); i.style.background = v; dd.append(i); } dd.append(v); dl.append(el('dt', k), dd); };
    const lh = parseFloat(s.lineHeight) / parseFloat(s.fontSize);
    const fam = s.fontFamily.replace(/["']/g, '').split(/,\s*/); row('Font', /^__/.test(fam[0]) ? (fam.find(f => / fallback$/i.test(f)) || fam[0]).replace(/ fallback$/i, '') : fam[0]); row('Weight', s.fontWeight); row('Size', s.fontSize); row('Line height', s.lineHeight + (lh ? ` (${lh.toFixed(2)})` : '')); row('Lettering', s.letterSpacing); row('Colour', hex(s.color), 1); row('Background', s.backgroundImage.includes('gradient') ? 'gradient' : hex(s.backgroundColor), !s.backgroundImage.includes('gradient')); row('Padding', s.padding); if (s.borderRadius !== '0px') row('Corners', s.borderRadius);
    tip.append(top, dl); const c = contrast(now); if (c) tip.append(el('div', c.over ? 'Contrast: text is over a picture, so check by eye' : `Contrast ${c.ratio}: AA ${c.ratio >= 4.5 ? 'pass' : 'fail'}, AAA ${c.ratio >= 7 ? 'pass' : 'fail'}`, 'acc')); tip.append(el('div', 'Click to pick. Arrow keys move. Esc stops.', 'foot'));
    const th = tip.offsetHeight; let x = r.right + 12, y = r.top; if (x + 300 > innerWidth) x = r.left - 302; if (x < 4) { x = Math.min(Math.max(4, r.left), innerWidth - 298); y = r.bottom + 10; } tip.style.left = x + 'px'; tip.style.top = Math.max(4, Math.min(y, innerHeight - th - 4)) + 'px';
  }
  const PROPS = ['display', 'position', 'flex-direction', 'flex-wrap', 'justify-content', 'align-items', 'gap', 'grid-template-columns', 'max-width', 'padding', 'margin', 'font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'text-transform', 'text-align', 'text-decoration-line', 'color', 'background-color', 'background-image', 'border-width', 'border-style', 'border-color', 'border-radius', 'box-shadow', 'opacity', 'transform', 'transition'];
  const DULL = { display: /^(block|inline)$/, position: /^static$/, 'flex-direction': /^row$/, 'flex-wrap': /^nowrap$/, 'justify-content': /^normal$/, 'align-items': /^normal$/, 'text-align': /^start$/, 'background-color': /, 0\)$/, opacity: /^1$/, transition: /^(all|all 0s.*|none.*)$/, 'line-height': /^normal$/ };
  function details(e) {
    const s = getComputedStyle(e), r = e.getBoundingClientRect(), css = {}, border = parseFloat(s.borderTopWidth) + parseFloat(s.borderBottomWidth) + parseFloat(s.borderLeftWidth) + parseFloat(s.borderRightWidth) > 0 && s.borderStyle !== 'none';
    for (const p of PROPS) { let v = s.getPropertyValue(p); if (!v || /^(none|normal|0px|auto|normal normal)$/.test(v) || DULL[p]?.test(v) || (p.startsWith('border-') && p !== 'border-radius' && !border)) continue; if (p === 'color' || p === 'background-color') v = hex(v); if (p === 'grid-template-columns' && !/grid/.test(s.display)) continue; css[p] = v; }
    const c = e.cloneNode(true); c.querySelectorAll('script,noscript').forEach(x => x.remove()); c.querySelectorAll('input').forEach(x => x.removeAttribute('value')); if (c.localName === 'input') c.removeAttribute('value');
    return { label: label(e), w: Math.round(r.width), h: Math.round(r.height), text: (e.innerText || '').trim().slice(0, 80), css, contrast: contrast(e), html: c.outerHTML.slice(0, 20000), cut: c.outerHTML.length > 20000 };
  }
  const pick = e => { now = e; draw(); };
  const at = ev => { const e = document.elementFromPoint(ev.clientX, ev.clientY); if (e && e !== now) pick(e); };
  const move = ev => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => at(ev)); };
  const stopEv = ev => { ev.preventDefault(); ev.stopImmediatePropagation(); };
  const click = ev => { stopEv(ev); if (!now) at(ev); if (now) { chrome.runtime.sendMessage({ type: 'designee-picked', details: details(now) }); stop(); } };
  const key = ev => { if (ev.key === 'Escape') { stopEv(ev); stop(); return; } const n = { ArrowUp: now?.parentElement, ArrowDown: now?.firstElementChild, ArrowLeft: now?.previousElementSibling, ArrowRight: now?.nextElementSibling }[ev.key]; if (/^Arrow/.test(ev.key)) { stopEv(ev); if (n && n !== host) pick(n); } if (ev.key === 'Enter' && now) { stopEv(ev); chrome.runtime.sendMessage({ type: 'designee-picked', details: details(now) }); stop(); } };
  const on = [['mousemove', move], ['mousedown', stopEv], ['mouseup', stopEv], ['pointerdown', stopEv], ['pointerup', stopEv], ['click', click], ['keydown', key]]; on.forEach(([t, f]) => addEventListener(t, f, true)); addEventListener('scroll', draw, true);
  function stop() { on.forEach(([t, f]) => removeEventListener(t, f, true)); removeEventListener('scroll', draw, true); cancelAnimationFrame(frame); host.remove(); globalThis.__designeeStop = null; try { chrome.runtime.sendMessage({ type: 'designee-inspect-off' }); } catch {} }
  globalThis.__designeeStop = stop; focus();
}
export const stopInspect = () => globalThis.__designeeStop?.();
