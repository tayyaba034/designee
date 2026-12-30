// Functions that run inside the page (in an isolated world). Each one must be self-contained.

export async function preparePage() {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const root = document.scrollingElement || document.documentElement;
  document.querySelectorAll('img[loading=lazy]').forEach(i => { i.loading = 'eager'; });
  const started = Date.now();
  for (let y = 0; y < root.scrollHeight && y < 40000 && Date.now() - started < 20000; y += innerHeight * 0.8) {
    root.scrollTo({ top: y, behavior: 'instant' }); await wait(130);
  }
  const pending = [...document.images].filter(i => !i.complete);
  await Promise.race([Promise.all(pending.map(i => new Promise(r => { i.onload = i.onerror = r; }))), wait(8000)]);
  await Promise.race([document.fonts.ready, wait(4000)]);
  root.scrollTo({ top: 0, behavior: 'instant' }); await wait(700);
  return { height: root.scrollHeight };
}

export function readStyles() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1;
  const cx = cv.getContext('2d', { willReadFrequently: true }), seen = new Map();
  const hex = c => {
    if (!c) return null;
    if (seen.has(c)) return seen.get(c);
    cx.clearRect(0, 0, 1, 1); cx.fillStyle = 'rgba(0,0,0,0)'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = cx.getImageData(0, 0, 1, 1).data;
    const v = a < 3 ? null : '#' + [r, g, b, ...(a < 252 ? [a] : [])].map(x => x.toString(16).padStart(2, '0')).join('');
    seen.set(c, v); return v;
  };
  const maps = {}; const add = (m, k, n = 1) => { if (k) { (maps[m] ||= new Map()).set(k, (maps[m].get(k) || 0) + n); } };
  const top = (m, n) => [...(maps[m] || [])].sort((a, b) => b[1] - a[1]).slice(0, n).map(([value, count]) => ({ value, count: Math.round(count) }));
  const type = new Map(), buttons = new Map(), inputs = new Map();
  const round = v => v.replace(/[\d.]+(e\+\d+)?px/g, x => parseFloat(x) > 9999 ? '9999px' : x);
  const box = s => ({ background: hex(s.backgroundColor), backgroundImage: s.backgroundImage.includes('gradient') ? s.backgroundImage : null, color: hex(s.color),
    border: parseFloat(s.borderTopWidth) && s.borderTopStyle !== 'none' ? `${s.borderTopWidth} ${s.borderTopStyle} ${hex(s.borderTopColor) || 'transparent'}` : null,
    radius: round(s.borderRadius), padding: s.padding, shadow: s.boxShadow === 'none' ? null : s.boxShadow, fontSize: s.fontSize, fontWeight: s.fontWeight });
  let n = 0; const all = document.body.querySelectorAll('*');
  for (const e of all) {
    if (n >= 8000) break;
    if (!(e instanceof HTMLElement)) continue;
    const r = e.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue;
    const s = getComputedStyle(e); if (s.visibility === 'hidden' || +s.opacity === 0) continue;
    n++;
    add('backgrounds', hex(s.backgroundColor), r.width * r.height);
    if (parseFloat(s.borderTopWidth) && s.borderTopStyle !== 'none') add('borders', hex(s.borderTopColor));
    if (s.backgroundImage.includes('gradient(')) add('gradients', s.backgroundImage);
    if (s.boxShadow !== 'none' && !/^(rgba\(0, 0, 0, 0\) 0px 0px 0px 0px(, )?)+$/.test(s.boxShadow)) add('shadows', s.boxShadow.replace(/rgba\(0, 0, 0, 0\) 0px 0px 0px 0px(, )?/g, '').replace(/, $/, ''));
    if (s.borderRadius !== '0px') add('radii', round(s.borderRadius));
    for (const p of ['paddingTop', 'paddingLeft', 'marginTop', 'marginBottom', 'rowGap', 'columnGap']) if (/^[\d.]+px$/.test(s[p]) && parseFloat(s[p]) > 0) add('spacing', s[p]);
    if (s.maxWidth.endsWith('px') && r.width > innerWidth * 0.4) add('widths', s.maxWidth);
    const text = [...e.childNodes].filter(c => c.nodeType === 3).map(c => c.data.trim()).join('');
    if (text) {
      add('textColors', hex(s.color), text.length);
      const heading = e.closest('h1,h2,h3,h4,h5,h6'), role = heading ? heading.tagName.toLowerCase() : e.closest('button,[role=button]') ? 'button' : e.closest('a') ? 'link' : 'body';
      const key = [role, s.fontFamily, s.fontSize, s.fontWeight, s.lineHeight, s.letterSpacing, hex(s.color)].join('|');
      const t = type.get(key) || { role, stack: s.fontFamily, size: s.fontSize, weight: s.fontWeight, lineHeight: s.lineHeight, letterSpacing: s.letterSpacing, color: hex(s.color), chars: 0 };
      t.chars += text.length; type.set(key, t);
    }
    const isButton = e.matches('button,[role=button],input[type=submit]') || (e.tagName === 'A' && (hex(s.backgroundColor) || s.backgroundImage.includes('gradient')) && r.height > 24 && r.height < 90);
    const looksPressable = hex(s.backgroundColor) || s.backgroundImage.includes('gradient') || (parseFloat(s.borderTopWidth) && s.borderTopStyle !== 'none');
    const store = isButton ? (looksPressable && r.height <= 90 && r.width <= 640 && (e.innerText || '').trim().length <= 40 ? buttons : null) : e.matches('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=submit]),textarea,select') ? inputs : null;
    if (store) { const b = box(s), k = JSON.stringify(b), o = store.get(k) || { ...b, count: 0, example: isButton ? (e.innerText || '').trim().slice(0, 40) : e.type }; o.count++; store.set(k, o); }
  }
  const vars = {}, rs = getComputedStyle(document.documentElement);
  const walk = rules => { for (const r of rules) {
    if (r.selectorText && /(^|,)\s*(:root|html|:host|body)\s*(,|$)/.test(r.selectorText)) for (const p of r.style) if (p.startsWith('--') && !p.startsWith('--tw-')) { const v = rs.getPropertyValue(p).trim(); if (v) vars[p] = v; }
    if (r.cssRules) try { walk(r.cssRules); } catch {}
  } };
  for (const sh of document.styleSheets) try { walk(sh.cssRules); } catch {}
  const colorVars = {};
  for (const [k, v] of Object.entries(vars)) {
    if (/^-?[\d.]+(px|rem|em|%|ms|s)?$/.test(v)) continue;
    if (CSS.supports('color', v)) { colorVars[k] = hex(v); continue; }
    const triple = v.match(/^([\d.]+)(?:deg)?[ ,]+([\d.]+)%[ ,]+([\d.]+)%$/); // "262 83% 58%", as shadcn stores colours
    if (triple) colorVars[k] = hex(`hsl(${triple[1]} ${triple[2]}% ${triple[3]}%)`);
  }
  const stops = new Map(); for (const [g, c] of maps.gradients || []) for (const m of g.matchAll(/(?:rgba?|oklch|oklab|lab|lch|color)\([^()]*\)/g)) { const v = hex(m[0]); if (v) stops.set(v, (stops.get(v) || 0) + c); }
  const pick = m => [...m.values()].sort((a, b) => b.count - a.count);
  return { width: innerWidth, scanned: n, total: all.length,
    pageBackground: hex(getComputedStyle(document.body).backgroundColor) || hex(rs.backgroundColor),
    backgrounds: top('backgrounds', 16), textColors: top('textColors', 12), borders: top('borders', 8), gradients: top('gradients', 8), gradientColors: [...stops].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([value, count]) => ({ value, count })), shadows: top('shadows', 6),
    radii: top('radii', 8), spacing: top('spacing', 16), widths: top('widths', 5), type: [...type.values()].sort((a, b) => b.chars - a.chars),
    buttons: pick(buttons).slice(0, 6), inputs: pick(inputs).slice(0, 3), vars, colorVars };
}

// Finds the main sections and stores them for the copy and the pictures.
export function findSections() {
  const vis = e => { const r = e.getBoundingClientRect(); return r.width > 40 && r.height > 20 && getComputedStyle(e).visibility !== 'hidden'; };
  const first = s => [...document.querySelectorAll(s)].find(vis), found = {};
  found.header = first('body header, [role=banner]') || first('nav');
  if (!found.header) found.header = [...document.querySelectorAll('body *')].find(e => { const r = e.getBoundingClientRect(); return r.top <= 60 && r.height >= 40 && r.height <= 160 && r.width > innerWidth * 0.8 && /^(fixed|sticky)$/.test(getComputedStyle(e).position) && e.querySelector('a'); });
  const h1 = first('h1');
  if (h1) { let e = h1; while (e.parentElement && e.parentElement !== document.body && !e.matches('section') && e.parentElement.getBoundingClientRect().height <= innerHeight * 1.35 && !(found.header && e.parentElement.contains(found.header)) && e.parentElement.tagName !== 'MAIN') e = e.parentElement; found.hero = e; }
  found.footer = [...document.querySelectorAll('footer, [role=contentinfo]')].filter(vis).pop();
  let best = 0;
  for (const p of document.querySelectorAll('body *')) {
    if (p.children.length < 3 || p.closest('header,footer,nav,svg')) continue;
    const kids = [...p.children].filter(vis); if (kids.length < 3) continue;
    const a = kids[0].getBoundingClientRect(); if (a.width < 140 || a.height < 110 || a.width > innerWidth * 0.6) continue;
    const same = kids.filter(k => { const r = k.getBoundingClientRect(); return k.tagName === kids[0].tagName && Math.abs(r.width - a.width) < 8 && k.textContent.trim().length > 10; });
    if (same.length < 3) continue;
    const score = Math.min(same.length, 6) * Math.min(a.width * a.height, 160000) * (kids[0].querySelector('img,svg') ? 1.4 : 1);
    if (score > best) { best = score; found.cards = p; }
  }
  const forms = [...document.querySelectorAll('form')].filter(vis).sort((a, b) => b.querySelectorAll('input:not([type=hidden]),select,textarea').length - a.querySelectorAll('input:not([type=hidden]),select,textarea').length);
  found.form = forms[0];
  globalThis.__designee = found;
  return Object.fromEntries(Object.entries(found).filter(([, e]) => e).map(([k, e]) => { const r = e.getBoundingClientRect(); return [k, { x: Math.max(0, r.x + scrollX), y: Math.max(0, r.y + scrollY), width: r.width, height: r.height }]; }));
}

export function readFonts() {
  const loaded = [...document.fonts].filter(f => f.status === 'loaded').map(f => ({ family: f.family.replace(/^["']|["']$/g, ''), weight: f.weight, style: f.style, range: f.unicodeRange }));
  // One element per loaded family, so its real name can be looked up.
  const samples = [], open = new Set(loaded.map(f => f.family));
  for (const e of document.body.querySelectorAll('*')) {
    if (!open.size || samples.length > 60) break;
    if (![...e.childNodes].some(c => c.nodeType === 3 && /[a-z0-9]/i.test(c.data))) continue;
    const list = getComputedStyle(e).fontFamily.split(',').map(x => x.trim().replace(/^["']|["']$/g, '')), hit = list.filter(f => open.has(f));
    if (hit.length) { hit.forEach(f => open.delete(f)); samples.push(e); }
  }
  globalThis.__designeeFonts = samples;
  return { loaded, samples: samples.length };
}

export function backgroundUrls() {
  const out = new Set();
  const take = v => { for (const m of (v || '').matchAll(/url\("((?:[^"\\]|\\.)*)"\)/g)) if (/^https?:/.test(m[1])) out.add(m[1]); };
  for (const e of document.querySelectorAll('*')) for (const p of [null, '::before', '::after']) { const s = getComputedStyle(e, p); if (p && s.content === 'none') continue; take(s.backgroundImage); take(s.maskImage); take(s.listStyleImage); if (p) take(s.content); }
  return [...out];
}

// Builds a still copy: no scripts, full addresses, and typed or hidden form values left out.
export function snapshot() {
  const doc = document.implementation.createHTMLDocument(''), sections = globalThis.__designee || {}, assets = [], notes = new Set();
  const abs = u => { try { return new URL(u, document.baseURI).href; } catch { return u; } };
  const want = (url, kind) => { if (/^https?:/.test(url)) assets.push({ url, kind }); };
  const css = t => t.replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"'\s]+))\s*\)/g, (m, a, b, c) => { const u = a ?? b ?? c; return /^(data:|#|blob:)/.test(u) ? m : `url("${abs(u)}")`; });
  const sheetText = s => { let t = s.ownerNode?.tagName === 'STYLE' ? s.ownerNode.textContent : ''; if (!t.trim()) try { t = [...s.cssRules].map(r => r.cssText).join('\n'); } catch {} return t; };
  const best = i => { const list = (i.getAttribute('srcset') || '').split(/,\s+/).map(x => x.trim().split(/\s+/)).filter(x => x[0]).map(([u, d]) => ({ u: abs(u), n: parseFloat(d) || 1 })).sort((a, b) => b.n - a.n); return list[0]?.u; };
  const svgs = [];
  const clone = node => {
    if (node.nodeType === 3) return doc.createTextNode(node.data);
    if (node.nodeType !== 1) return null;
    const tag = node.localName;
    if (['script', 'noscript', 'base', 'template'].includes(tag)) return null;
    if (tag === 'style' && node.getRootNode() === document) return null;
    if (tag === 'link') { const rel = (node.rel || '').toLowerCase();
      if (node.getRootNode() !== document && rel.includes('stylesheet')) { const st = doc.createElement('style'); st.setAttribute('data-designee-href', node.href); return st; }
      if (!rel.includes('icon')) return null; want(node.href, 'icons'); const l = doc.importNode(node, false); l.setAttribute('href', node.href); return l; }
    if (tag === 'meta' && (node.httpEquiv || node.name === 'csrf-token')) return null;
    if (tag === 'canvas') { const i = doc.createElement('img'); for (const a of ['class', 'style', 'id']) if (node.hasAttribute(a)) i.setAttribute(a, node.getAttribute(a)); i.setAttribute('alt', '');
      try { i.setAttribute('src', node.toDataURL()); } catch { notes.add('A canvas drawing could not be copied; see the screenshot.'); } return i; }
    const c = doc.importNode(node, false);
    for (const a of [...c.attributes]) if (/^on/i.test(a.name) || ['nonce', 'integrity', 'crossorigin', 'ping'].includes(a.name)) c.removeAttribute(a.name);
    const names = Object.keys(sections).filter(k => sections[k] === node); if (names.length) c.setAttribute('data-designee', names.join(' '));
    if (c.hasAttribute('style')) c.setAttribute('style', css(c.getAttribute('style')));
    if (tag === 'img') {
      const now = node.currentSrc || node.src, pic = node.parentElement?.localName === 'picture', u = (!pic && best(node)) || (now && abs(now));
      if (u) { c.setAttribute('src', u); want(u, 'images'); }
      if (node.hasAttribute('srcset') && !node.hasAttribute('width') && !node.hasAttribute('height') && node.naturalWidth) c.setAttribute('width', node.naturalWidth);
      for (const a of ['srcset', 'sizes', 'loading', 'data-src', 'data-srcset']) c.removeAttribute(a);
    }
    if (tag === 'source' && node.parentElement?.localName === 'picture') return null;
    if (tag === 'video' || tag === 'audio' || (tag === 'source' && node.parentElement?.matches('video,audio'))) {
      const u = node.getAttribute('src');
      if (u) { const full = abs(u); if (/^blob:|\.m3u8|\.mpd/.test(full)) notes.add('A streamed video could not be saved: ' + location.href); else { c.setAttribute('src', full); want(full, 'videos'); } }
      if (node.poster) { c.setAttribute('poster', abs(node.poster)); want(abs(node.poster), 'images'); }
    }
    if (tag === 'image' || tag === 'use') { const h = node.getAttribute('href') || node.getAttribute('xlink:href'); if (h && !/^(#|data:)/.test(h)) { c.removeAttribute('xlink:href'); c.setAttribute('href', abs(h)); if (tag === 'image') want(abs(h), 'images'); else notes.add('An icon stays linked to the live site: ' + abs(h)); } }
    if (/^(lottie-player|dotlottie-player|dotlottie-wc)$/.test(tag) && node.getAttribute('src')) { want(abs(node.getAttribute('src')), 'lottie'); notes.add('A Lottie animation was saved as a file but does not play in the copy.'); }
    if (tag === 'iframe') { if (node.src) { c.setAttribute('src', node.src); notes.add('An embedded frame stays linked to the live site: ' + node.src.split('?')[0]); } c.removeAttribute('srcdoc'); }
    if (tag === 'a' && node.hasAttribute('href')) { const h = node.getAttribute('href'); c.setAttribute('href', /^javascript:/i.test(h) ? '#' : h.startsWith('#') ? h : abs(h)); }
    if (tag === 'form') { c.setAttribute('action', '#'); c.removeAttribute('method'); }
    if (tag === 'input' && /^(hidden|password)$/.test(node.type)) c.removeAttribute('value');
    if (tag === 'svg' && !node.parentElement?.closest('svg')) { const r = node.getBoundingClientRect(); if (r.width >= 8 && r.height >= 8) { const s = node.cloneNode(true); s.querySelectorAll('script').forEach(x => x.remove()); s.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); if (!s.hasAttribute('viewBox')) s.setAttribute('viewBox', `0 0 ${Math.round(r.width)} ${Math.round(r.height)}`);
      svgs.push({ name: node.getAttribute('aria-label') || node.querySelector('title')?.textContent || (node.getAttribute('class') || '').match(/(?:lucide|icon|fa)-([a-z0-9-]+)/)?.[1] || 'icon', small: r.width <= 48 && r.height <= 48, color: getComputedStyle(node).color, text: new XMLSerializer().serializeToString(s) }); } }
    if (node.shadowRoot) { const t = doc.createElement('template'); t.setAttribute('shadowrootmode', 'open');
      for (const s of node.shadowRoot.adoptedStyleSheets || []) { const st = doc.createElement('style'); st.textContent = css(sheetText(s)); t.content.append(st); }
      for (const k of node.shadowRoot.childNodes) { const x = clone(k); if (x) { if (x.localName === 'style') x.textContent = css(x.textContent); t.content.append(x); } } c.append(t); }
    for (const k of node.childNodes) { const x = clone(k); if (x) c.append(x); }
    return c;
  };
  const html = clone(document.documentElement).outerHTML;
  const sheets = [...document.styleSheets, ...(document.adoptedStyleSheets || [])].filter(s => !s.disabled).map(s => ({ href: s.href, media: s.media?.mediaText || '', base: document.baseURI, text: s.href ? '' : sheetText(s) }));
  const og = document.querySelector('meta[property="og:image"]')?.content; if (og) want(abs(og), 'images');
  return { html, sheets, assets, svgs, notes: [...notes], url: location.href, title: document.title, lang: document.documentElement.lang || '', description: document.querySelector('meta[name=description]')?.content || '' };
}

// ---- used by the side panel
export function readMeta() {
  const m = s => document.querySelector(s)?.content || '', abs = u => { try { return u ? new URL(u, document.baseURI).href : ''; } catch { return ''; } };
  return { url: location.href, title: document.title || m('meta[property="og:title"]'), description: m('meta[name=description]') || m('meta[property="og:description"]'), image: abs(m('meta[property="og:image"]') || m('meta[name="twitter:image"]')),
    canonical: abs(document.querySelector('link[rel=canonical]')?.getAttribute('href')), lang: document.documentElement.lang, theme: m('meta[name="theme-color"]'), base: document.baseURI,
    sheets: [...document.styleSheets].filter(s => !s.disabled).map(s => { let text = ''; if (!s.href) { text = s.ownerNode?.textContent || ''; if (!text.trim()) try { text = [...s.cssRules].map(r => r.cssText).join('\n'); } catch {} } return { href: s.href, media: s.media?.mediaText || '', base: document.baseURI, text }; }) };
}

export function listAssets() {
  const out = new Map(), svgs = new Map(), abs = u => { try { return new URL(u, document.baseURI).href; } catch { return ''; } };
  const add = (u, kind, w, h, alt) => { u = u && abs(u); if (/^https?:/.test(u) && !out.has(u)) out.set(u, { url: u, kind, w: Math.round(w || 0), h: Math.round(h || 0), alt: alt || '' }); };
  const isVideo = u => !/^blob:|\.m3u8|\.mpd/.test(u);
  for (const i of document.images) {
    const list = i.closest('picture') ? [] : (i.getAttribute('srcset') || '').split(/,\s+/).map(x => x.trim().split(/\s+/)).filter(x => x[0]).sort((a, b) => (parseFloat(b[1]) || 1) - (parseFloat(a[1]) || 1));
    add(list[0]?.[0] || i.currentSrc || i.src, 'image', i.naturalWidth || i.width, i.naturalHeight || i.height, i.alt);
  }
  for (const v of document.querySelectorAll('video')) { for (const s of [v, ...v.querySelectorAll('source')]) { const u = s.getAttribute('src'); if (u && isVideo(u)) add(u, 'video', v.videoWidth, v.videoHeight); } add(v.poster, 'image'); }
  for (const l of document.querySelectorAll('lottie-player[src],dotlottie-player[src],dotlottie-wc[src]')) add(l.getAttribute('src'), 'lottie');
  for (const e of document.querySelectorAll('*')) for (const p of [null, '::before', '::after']) { const s = getComputedStyle(e, p); if (p && s.content === 'none') continue; for (const m of (s.backgroundImage + ' ' + (s.maskImage || '')).matchAll(/url\("((?:[^"\\]|\\.)*)"\)/g)) add(m[1], 'image', e.offsetWidth, e.offsetHeight); }
  add(document.querySelector('meta[property="og:image"]')?.content, 'image');
  for (const l of document.querySelectorAll('link[rel~=icon],link[rel=apple-touch-icon]')) add(l.href, 'icon');
  for (const e of document.querySelectorAll('svg')) {
    if (e.parentElement?.closest('svg')) continue; const r = e.getBoundingClientRect(); if (r.width < 8 || r.height < 8) continue;
    const c = e.cloneNode(true); c.querySelectorAll('script').forEach(x => x.remove()); c.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); if (!c.hasAttribute('viewBox')) c.setAttribute('viewBox', `0 0 ${Math.round(r.width)} ${Math.round(r.height)}`);
    const text = new XMLSerializer().serializeToString(c), key = c.innerHTML; if (!svgs.has(key)) svgs.set(key, { text, color: getComputedStyle(e).color, small: r.width <= 48 && r.height <= 48, w: Math.round(r.width), h: Math.round(r.height), name: e.getAttribute('aria-label') || e.querySelector('title')?.textContent || (e.getAttribute('class') || '').match(/(?:lucide|icon|fa)-([a-z0-9-]+)/)?.[1] || 'icon' });
  }
  return { files: [...out.values()], svgs: [...svgs.values()] };
}
