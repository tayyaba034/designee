import { ICONS } from './icons.js';
import * as inPage from './page.js';
import { startInspect, stopInspect } from './inspect.js';
import { joinCss, readFaces, readBreakpoints } from './css.js';
import { buildTokens, designMd, tailwindCss, cssVars } from './docs.js';
import { clean, nameOf, pool, fetchFile, saveAs } from './net.js';
import { makeZip } from './zip.js';

const $ = id => document.getElementById(id), view = $('view'), fixedTab = +new URLSearchParams(location.search).get('tab') || 0;
const ORIGINS = { origins: ['http://*/*', 'https://*/*'] };
const h = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (v == null || v === false) continue; if (k.startsWith('on')) e[k] = v; else if (k === 'style') Object.assign(e.style, v); else e.setAttribute(k === 'cls' ? 'class' : k, v === true ? '' : v); } e.append(...kids.flat().filter(x => x != null && x !== false)); return e; };
const icon = n => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'i'); s.setAttribute('aria-hidden', 'true'); for (const d of ICONS[n]) { const p = document.createElementNS(s.namespaceURI, 'path'); p.setAttribute('d', d); s.append(p); } return s; };
let toastTimer; const toast = t => { $('toast').textContent = t; $('toast').className = 'on'; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').className = ''; }, 1800); };
const copy = async (text, label) => { try { await navigator.clipboard.writeText(text); toast(label || `Copied ${text.slice(0, 40)}`); } catch { toast('Copy did not work. Click inside the panel and try again.'); } };
const head = (i, title, ...right) => h('div', { cls: 'head' }, icon(i), h('h2', {}, title), right);
const codeRow = (text, tag) => h('button', { cls: 'code', title: 'Copy', onclick: () => copy(text, 'Copied') }, h('span', {}, text), h('span', {}, tag));
const empty = (i, title, text, ...more) => h('div', { cls: 'empty' }, icon(i), h('h2', {}, title), h('p', {}, text), more);

let tab, data, scanNo = 0, current = 'styles', picked = null, filter = 'all', chosen = null, format = 'DESIGN.md', made = false, inspecting = false, saving = null;
const exec = async (func) => { const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func }); if (r?.result === undefined || r.result === null) throw new Error('no result'); return r.result; };
const site = () => { try { return clean(new URL(tab.url).hostname.replace(/^www\./, '')); } catch { return 'page'; } };

for (const [id, i] of [['t-inspect', 'pointer'], ['t-pick', 'color-picker'], ['t-refresh', 'refresh']]) $(id).append(icon(i));

// ---- reading the page
const GENERIC = /^(system-ui|sans-serif|serif|monospace|ui-[a-z-]+|-apple-system|BlinkMacSystemFont|cursive|fantasy|inherit)$/i;
const families = stack => stack.split(',').map(x => x.trim().replace(/^["']|["']$/g, ''));
function fontName(stack, hit) { // "__playfairLatin_956261, "Playfair Display Fallback"" is Playfair Display
  const tagged = families(stack).find(f => / fallback$/i.test(f)); if (tagged && /^__/.test(hit || '')) return tagged.replace(/ fallback$/i, '');
  const n = (hit || families(stack)[0]).replace(/^__/, '').replace(/_[0-9a-f]{6}$/i, '').replace(/(LatinExt|Latin|CyrillicExt|Cyrillic|GreekExt|Greek|Vietnamese)$/, '').replace(/_/g, ' '); return n.charAt(0).toUpperCase() + n.slice(1);
}
function groupFonts(styles, loaded, faces) {
  const out = new Map(), live = new Set(loaded.map(f => f.family));
  for (const t of styles.type) {
    const hits = families(t.stack).filter(f => live.has(f)), face = hits.map(f => faces.find(x => x.family === f && x.english && x.url && x.style === 'normal')).find(Boolean), hit = face?.family || hits[0], name = fontName(t.stack, hit);
    const g = out.get(name) || { name, cssName: hit || families(t.stack)[0], url: face?.url, generic: families(t.stack).reverse().find(f => /^(sans-serif|serif|monospace)$/.test(f)) || 'sans-serif', roles: new Set(), weights: new Set(), sizes: new Set(), chars: 0, system: !hit };
    g.roles.add(/^h\d/.test(t.role) ? 'Headings' : t.role === 'body' ? 'Body' : t.role === 'button' ? 'Buttons' : 'Links'); g.weights.add(t.weight); g.sizes.add(t.size); g.chars += t.chars; out.set(name, g);
  }
  return [...out.values()].sort((a, b) => b.chars - a.chars);
}
function palette(s) {
  const score = new Map(); for (const list of [s.backgrounds, s.textColors, s.borders, s.gradientColors]) { const sum = list.reduce((n, x) => n + Math.sqrt(x.count), 0) || 1; for (const x of list) score.set(x.value, (score.get(x.value) || 0) + Math.sqrt(x.count) / sum); }
  const all = [...score].sort((a, b) => b[1] - a[1]).map(x => x[0]), solid = all.filter(c => c.length === 7);
  return { main: solid.slice(0, 10), rest: [...solid.slice(10), ...all.filter(c => c.length > 7)].slice(0, 24) };
}
async function scan() {
  const my = ++scanNo; data = null; picked = null; chosen = null; made = false; filter = 'all'; setInspect(false); $('count').hidden = true; $('elements').textContent = ''; $('host').textContent = '';
  try { tab = fixedTab ? await chrome.tabs.get(fixedTab) : (await chrome.tabs.query({ active: true, currentWindow: true }))[0]; } catch { tab = null; }
  const allowed = await chrome.permissions.contains(ORIGINS); if (my !== scanNo) return;
  if (!allowed) return state('allow');
  if (!/^https?:/.test(tab?.url || '') || /^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)/.test(tab.url)) return state('blocked');
  $('host').textContent = new URL(tab.url).hostname; state('loading');
  try {
    const styles = await exec(inPage.readStyles), meta = await exec(inPage.readMeta), fonts = await exec(inPage.readFonts), assets = await exec(inPage.listAssets);
    if (my !== scanNo) return;
    data = { styles, meta, assets, fonts: groupFonts(styles, fonts.loaded, []), css: '', palette: palette(styles) };
    $('elements').textContent = `${styles.scanned.toLocaleString()} elements`; const n = assets.files.length + assets.svgs.length; $('count').textContent = n; $('count').hidden = false; ready = 'ok'; show();
    const css = await joinCss(meta.sheets, async u => { const r = await fetchFile(u); return r && new TextDecoder().decode(r.data); }, () => {});
    if (my !== scanNo) return; data.css = css; data.faces = readFaces(css); data.fonts = groupFonts(styles, fonts.loaded, data.faces); data.loaded = fonts.loaded; if (current === 'styles') { const y = view.scrollTop; show(); view.scrollTop = y; }
    document.body.dataset.ready = my;
  } catch (e) { if (my === scanNo) { console.warn(e); state('failed'); } }
}
let ready = 'loading'; const state = s => { ready = s; show(); };

// ---- views
const views = {
  styles() {
    const { palette: p, fonts, meta } = data, sw = c => h('button', { style: { background: c }, title: c, 'aria-label': `Copy ${c}`, onclick: () => copy(c) });
    const field = (name, v, chip) => v && h('button', { cls: 'code', title: 'Copy', onclick: () => copy(v, `Copied ${name.toLowerCase()}`) }, h('span', {}, chip ? h('i', { style: { display: 'inline-block', width: '12px', height: '12px', background: v, border: '1px solid #0003', marginRight: '6px', verticalAlign: '-2px' } }) : null, v), h('span', {}, name));
    return [
      h('section', {}, head('palette', 'Colours'), p.main.length ? h('div', { cls: 'sw' }, p.main.map(sw)) : h('p', {}, 'No colours found.'), p.rest.length ? h('div', { cls: 'sw small' }, p.rest.map(sw)) : null,
        h('div', { cls: 'two' }, h('button', { cls: 'plain', onclick: pickColour }, icon('color-picker'), 'Pick colour'), h('button', { cls: 'plain', onclick: () => { saveAs(`:root {\n${[...p.main, ...p.rest].map((c, i) => `  --colour-${i + 1}: ${c};`).join('\n')}\n}\n`, `${site()}-palette.css`); toast('Palette saved'); } }, icon('download'), 'Export palette'))),
      h('section', {}, head('typography', 'Typography'), fonts.map(f => h('div', { cls: 'card' }, h('div', { cls: 'row' }, h('div', {}, h('h3', {}, f.name), h('p', {}, [...f.roles].join(', ') + (f.system ? ' (font on your computer)' : ''))),
        f.url && h('button', { cls: 'icon', title: `Download ${f.name}`, 'aria-label': `Download ${f.name}`, onclick: () => saveFont(f) }, icon('download')), h('button', { cls: 'icon', title: 'Find on Google Fonts', 'aria-label': `Find ${f.name} on Google Fonts`, onclick: () => open('https://fonts.google.com/?query=' + encodeURIComponent(f.name), '_blank', 'noopener') }, icon('world'))),
        codeRow(`font-family: '${f.name}', ${f.generic};`, 'CSS'), codeRow(`font-['${f.name.replace(/ /g, '_')}']`, 'TW'), h('div', { cls: 'chips' }, [...f.weights].sort((a, b) => a - b).map(w => h('span', {}, w)), [...f.sizes].sort((a, b) => parseFloat(a) - parseFloat(b)).slice(0, 10).map(s => h('span', {}, s)))))),
      h('section', {}, head('world', 'Page details'), h('div', { cls: 'card meta' }, meta.image && h('img', { src: meta.image, alt: 'Share picture of this page', onerror: e => e.target.remove() }), h('h3', {}, meta.title || 'No title'), h('p', {}, meta.description || 'No description'), field('Title', meta.title), field('Address', meta.canonical || meta.url), field('Language', meta.lang), field('Theme', meta.theme, true)))];
  },
  assets() {
    const { files, svgs } = data.assets, list = [...files.map((f, i) => ({ ...f, id: 'f' + i, group: f.kind === 'icon' ? 'icons' : f.kind + 's' })), ...svgs.map((s, i) => ({ ...s, id: 's' + i, svg: true, group: s.small ? 'icons' : 'svgs' }))];
    const groups = [['images', 'Images', 'photo'], ['svgs', 'SVGs', 'vector'], ['icons', 'Icons', 'icons'], ['videos', 'Videos', 'video'], ['lotties', 'Lottie', 'wand']].map(g => [...g, list.filter(x => x.group === g[0])]).filter(g => g[3].length);
    const shown = groups.filter(g => filter === 'all' || g[0] === filter), items = shown.flatMap(g => g[3]);
    if (!list.length) return [empty('photo', 'No assets found', 'Scroll the page so its images load, then press refresh.')];
    const tile = x => {
      const type = x.svg ? 'SVG' : nameOf(x.url).ext === 'bin' ? 'IMG' : nameOf(x.url).ext.toUpperCase(), src = x.svg ? 'data:image/svg+xml,' + encodeURIComponent(x.text.replace(/currentColor/g, x.color)) : x.url;
      const cap = h('em', {}, type + (x.w ? ` ${x.w}×${x.h}` : '')), name = x.svg ? x.name : nameOf(x.url).base;
      return h('button', { cls: 'tile' + (x.svg || x.kind === 'icon' ? ' fit' : '') + (x.svg && pale(x) ? ' pale' : ''), title: chosen ? `Choose ${name}` : `Download ${name}`, 'aria-label': chosen ? `Choose ${name}` : `Download ${name}`, 'aria-pressed': chosen ? String(chosen.has(x.id)) : null, onclick: () => { if (!chosen) return download([x]); chosen.has(x.id) ? chosen.delete(x.id) : chosen.add(x.id); const y = view.scrollTop; show(); view.scrollTop = y; } },
        x.kind === 'video' ? h('video', { src, muted: true, preload: 'metadata' }) : x.kind === 'lottie' ? icon('wand') : h('img', { src, alt: '', loading: 'lazy', onerror: e => e.target.replaceWith(h('span', { cls: 'nopic' }, 'No preview')) }), cap);
    };
    const pickN = chosen?.size || 0;
    return [h('div', { cls: 'top' }, h('div', { cls: 'filters' }, [['all', 'All', '', list], ...groups].map(g => h('button', { 'aria-pressed': String(filter === g[0]), onclick: () => { filter = g[0]; show(); } }, g[1] + ' ', h('small', {}, g[3].length)))),
      h('button', { cls: 'icon', 'aria-pressed': String(!!chosen), title: 'Choose several', 'aria-label': 'Choose several', onclick: () => { chosen = chosen ? null : new Set(); show(); } }, icon('checkbox')), h('button', { cls: 'icon', id: 'dl-all', title: chosen ? `Download ${pickN} chosen` : `Download ${items.length} as a ZIP`, 'aria-label': chosen ? `Download ${pickN} chosen` : `Download ${items.length} as a ZIP`, disabled: chosen && !pickN, onclick: () => download(chosen ? list.filter(x => chosen.has(x.id)) : items, true) }, icon('download'))),
      chosen && h('p', {}, `${pickN} chosen. Click pictures to choose, then press download.`),
      ...shown.map(g => h('section', {}, head(g[2], `${g[1]} ${g[3].length}`), h('div', { cls: 'grid' + (g[0] === 'icons' ? ' icons' : '') }, g[3].map(tile))))];
  },
  inspect() {
    const button = h('button', { cls: 'main', onclick: toggleInspect }, icon('pointer'), inspecting ? 'Stop inspecting' : picked ? 'Pick another element' : 'Start inspecting');
    if (!picked) return [empty('zoom-scan', inspecting ? 'Move over the page' : 'Inspect an element', inspecting ? 'Click the element you want.' : 'Pick anything on the page to see its styles.', button), h('ul', { cls: 'keys' }, [['Pick an element', 'Click'], ['Move to parent or child', 'Up / Down'], ['Stop', 'Esc']].map(([a, b]) => h('li', {}, a, h('kbd', {}, b))))];
    const d = picked, css = cssText(d), c = d.contrast;
    return [h('div', { cls: 'head' }, h('div', { style: { flex: 1, minWidth: 0 } }, h('h3', { style: { margin: 0, fontSize: '15px', overflowWrap: 'anywhere' } }, d.label), h('p', { style: { margin: 0 } }, `${d.w} × ${d.h}px`))), button,
      h('div', { cls: 'two' }, [['CSS', css], ['Tailwind', tailwindOf(d)], ['HTML', d.html], ['AI prompt', promptOf(d)]].map(([n, t]) => h('button', { cls: 'plain', onclick: () => copy(t, `${n} copied`) }, icon('copy'), 'Copy ' + n))),
      h('section', {}, head('brush', 'Styles'), h('dl', { cls: 'props' }, Object.entries(d.css).flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, /color$/.test(k) && v.startsWith('#') ? h('i', { style: { display: 'inline-block', width: '12px', height: '12px', background: v, border: '1px solid #0003', marginRight: '6px', verticalAlign: '-2px' } }) : null, k === 'font-family' ? cleanFamily(v) : v)]))),
      c && h('section', {}, head('check', 'Contrast'), h('p', {}, c.over ? 'This text sits over a picture or gradient, so check it by eye.' : `${c.ratio} to 1. AA ${c.ratio >= 4.5 ? 'passes' : 'fails'}, AAA ${c.ratio >= 7 ? 'passes' : 'fails'} for normal text.`)),
      h('section', {}, head('vector', 'HTML'), d.cut && h('p', {}, 'Long element: only the first 20,000 characters are kept.'), h('pre', {}, d.html.slice(0, 3000)))].filter(Boolean);
  },
  design() {
    if (!made) return [empty('wand', 'Design system', "Turn this page's colours, type and spacing into files you can build with.", h('button', { cls: 'main', id: 'make', onclick: () => { made = true; show(); } }, icon('wand'), 'Generate system')), h('ul', { cls: 'keys' }, [['Colours', 'Palette'], ['Fonts and sizes', 'Type'], ['Export', 'MD / CSS / JSON']].map(([a, b]) => h('li', {}, a, h('kbd', {}, b))))];
    const s = data.styles, names = {}; for (const t of s.type) for (const f of families(t.stack)) if (!GENERIC.test(f)) names[f] ||= data.fonts.find(x => x.cssName === f)?.name || fontName(t.stack, f);
    const t = buildTokens(s, null, { names, files: [] }, readBreakpoints(data.css), data.meta), outputs = { 'DESIGN.md': () => designMd(t, data.meta, null), 'Tailwind v4': () => tailwindCss(t, data.meta), 'CSS variables': () => cssVars(t), JSON: () => JSON.stringify(t, null, 2) }, file = { 'DESIGN.md': 'DESIGN.md', 'Tailwind v4': 'tailwind.css', 'CSS variables': 'variables.css', JSON: 'tokens.json' }[format], text = outputs[format]();
    const named = Object.entries(t.colors.named).filter(x => x[1]);
    return [h('section', {}, head('palette', 'Colours in use'), h('dl', { cls: 'props' }, named.flatMap(([k, v]) => [h('dt', {}, k.replace('-', ' ')), h('dd', {}, h('button', { cls: 'code', style: { margin: 0 }, onclick: () => copy(v) }, h('span', {}, v), h('i', { style: { width: '34px', height: '14px', background: v, border: '1px solid #0003', borderRadius: '2px' } })))]))),
      h('section', {}, head('typography', 'Type'), Object.entries(t.type).map(([r, x]) => h('div', { cls: 'card' }, h('div', { cls: 'sample', style: { fontSize: Math.min(parseFloat(x.desktop.size), 34) + 'px', fontWeight: x.desktop.weight } }, `${r}: ${x.font}`), h('p', {}, `${x.desktop.size}, weight ${x.desktop.weight}, line height ${x.desktop.lineHeight}`)))),
      h('section', {}, head('download', 'Export'), h('div', { cls: 'kind' }, Object.keys(outputs).map(k => h('button', { 'aria-pressed': String(format === k), onclick: () => { format = k; const y = view.scrollTop; show(); view.scrollTop = y; } }, k))), h('pre', { id: 'out' }, text), h('div', { cls: 'two' }, h('button', { cls: 'plain', onclick: () => copy(text, `${format} copied`) }, icon('copy'), 'Copy'), h('button', { cls: 'plain', onclick: () => { saveAs(text, `${site()}-${file}`); toast(`${file} saved`); } }, icon('download'), `Download ${file}`)),
        h('p', { style: { marginTop: '12px' } }, `Read at the current width, ${s.width}px. The Save tab also reads desktop and phone widths.`))];
  },
};
const messages = { loading: () => empty('refresh', 'Reading this page…', 'This takes a few seconds on long pages.'), blocked: () => empty('world', 'Open a normal website', 'The browser does not allow extensions to read this page.'), failed: () => empty('refresh', 'This page could not be read', 'Refresh the website, then read it again.', h('button', { cls: 'main', onclick: scan }, icon('refresh'), 'Read again')),
  allow: () => empty('world', 'Allow Designee to read websites', 'It needs this once. Everything stays on this computer.', h('button', { cls: 'main', onclick: async () => { if (await chrome.permissions.request(ORIGINS)) scan(); else toast('Not allowed yet'); } }, 'Allow access')) };
// White drawings need a darker tile to be seen.
const pale = x => { const [r, g, b] = (x.color.match(/[\d.]+/g) || []).map(Number); return /currentColor/i.test(x.text) ? r + g + b > 600 : /(?:fill|stroke)="(?:#fff(?:fff)?|white)"/i.test(x.text) && !/#(?!f{3})[0-9a-f]{3}/i.test(x.text); };
function saveView() {
  if (saving) return;
  $('save').replaceChildren(...(ready === 'ok' ? [h('div', { style: { padding: '18px 16px' } }, empty('file-download', 'Save the whole design', 'One ZIP with screenshots, colours, fonts, images and a still copy. Close any cookie banner first.', h('button', { cls: 'main', id: 'save-go', onclick: () => { saving = h('iframe', { src: `run.html?tab=${tab.id}`, title: 'Saving the design' }); $('save').replaceChildren(saving); } }, icon('file-download'), "Download this site's design")),
    h('ul', { cls: 'keys' }, [['Desktop and phone pictures', 'PNG'], ['Page copy with images', 'HTML / CSS'], ['Fonts, icons and videos', 'Files'], ['Notes and prompt for Claude Code', 'MD']].map(([a, b]) => h('li', {}, a, h('kbd', {}, b)))))] : [messages[ready]()]));
}
function show() {
  for (const t of ['styles', 'assets', 'inspect', 'design', 'save']) { const b = $('tab-' + t); b.setAttribute('aria-selected', String(t === current)); b.tabIndex = t === current ? 0 : -1; }
  view.hidden = current === 'save'; $('save').hidden = current !== 'save';
  if (current === 'save') return saveView();
  view.setAttribute('aria-labelledby', 'tab-' + current); view.replaceChildren(...(ready === 'ok' && data ? views[current]() : [messages[ready]()]).filter(Boolean));
}
const go = t => { if (current !== t) { current = t; view.scrollTop = 0; } show(); };
document.querySelectorAll('[role=tab]').forEach((b, i, all) => { b.onclick = () => go(b.id.slice(4)); b.onkeydown = e => { const n = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (n) { const x = all[(i + n + all.length) % all.length]; x.click(); x.focus(); } }; });

// ---- actions
async function pickColour() { try { const { sRGBHex } = await new EyeDropper().open(); copy(sRGBHex); } catch { /* closed with Esc */ } }
async function saveFont(f) { const r = await fetchFile(f.url); if (!r) return toast('The site did not give this font file'); saveAs(r.data, `${clean(f.name)}.${nameOf(f.url, r.type).ext}`); toast(`${f.name} saved`); }
async function download(items, zip) {
  const files = new Map(); let missed = 0, n = 0;
  await pool(items, async x => {
    if (items.length > 1) toast(`Saving ${++n} of ${items.length}…`);
    const r = x.svg ? { data: new TextEncoder().encode(x.text.replace(/currentColor/g, x.color)), type: 'image/svg+xml' } : await fetchFile(x.url); if (!r) { missed++; return; }
    const { base, ext } = x.svg ? { base: clean(x.name) || 'icon', ext: 'svg' } : nameOf(x.url, r.type); let p = `${x.group}/${base}.${ext}`, i = 2; while (files.has(p)) p = `${x.group}/${base}-${i++}.${ext}`; files.set(p, r.data);
  });
  if (!files.size) return toast('The site did not give this file');
  if (zip) saveAs(makeZip(files), `${site()}-assets.zip`); else { const [[p, d]] = files; saveAs(d, p.split('/').pop()); }
  toast(missed ? `${files.size} saved, ${missed} not available` : `${files.size} saved`);
}
function setInspect(on) { inspecting = on; $('t-inspect').setAttribute('aria-pressed', String(on)); }
async function toggleInspect() {
  if (ready !== 'ok') return; const on = !inspecting; if (on) picked = null; setInspect(on); go('inspect');
  try { await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: on ? startInspect : stopInspect }); } catch { setInspect(false); toast('Refresh the website and try again'); show(); }
}
chrome.runtime.onMessage.addListener((m, from) => { if (from.tab?.id !== tab?.id) return; if (m.type === 'designee-picked') { picked = m.details; setInspect(false); go('inspect'); } if (m.type === 'designee-inspect-off' && inspecting) { setInspect(false); if (current === 'inspect') show(); } });
$('t-inspect').onclick = toggleInspect; $('t-pick').onclick = pickColour; $('t-refresh').onclick = () => { if (!savingNow()) saving = null; scan(); };

const cleanFamily = v => { const hit = data.fonts.find(f => families(v).includes(f.cssName)); return hit ? `'${hit.name}', ${hit.generic}` : v; };
const cssText = d => `/* ${d.label} */\n` + Object.entries(d.css).map(([k, v]) => `${k}: ${k === 'font-family' ? cleanFamily(v) : v};`).join('\n');
function tailwindOf(d) {
  const a = v => v.replace(/, /g, ',').replace(/ /g, '_'), map = { 'font-size': v => `text-[${v}]`, 'font-weight': v => `font-[${v}]`, 'line-height': v => `leading-[${v}]`, 'letter-spacing': v => `tracking-[${v}]`, color: v => `text-[${v}]`, 'background-color': v => `bg-[${v}]`, 'border-radius': v => `rounded-[${a(v)}]`, 'max-width': v => `max-w-[${v}]`, gap: v => `gap-[${v.split(' ')[0]}]`, opacity: v => `opacity-[${v}]`, 'box-shadow': v => `shadow-[${a(v)}]`, 'grid-template-columns': v => `grid-cols-[${a(v)}]`, display: v => ({ flex: 'flex', grid: 'grid', 'inline-flex': 'inline-flex', 'inline-block': 'inline-block' }[v] || `[display:${v}]`), position: v => v };
  return Object.entries(d.css).map(([k, v]) => k === 'font-family' ? `font-[${a(cleanFamily(v))}]` : map[k] ? map[k](v) : `[${k}:${a(v)}]`).join(' ');
}
const promptOf = d => `Build this element to match the reference from ${data.meta.url}.\n\nElement: ${d.label}, ${d.w} × ${d.h}px at a ${data.styles.width}px wide page.\n\nStyles read from the page:\n\n${cssText(d)}\n\nStructure:\n\n${d.html.slice(0, 6000)}\n\nUse my own text and pictures, not the site's.\n`;

// ---- follow the tab in front
const savingNow = () => { try { return saving && !saving.contentDocument.body.dataset.state; } catch { return false; } };
const follow = () => { if (savingNow()) return; saving = null; scan(); };
if (!fixedTab) { chrome.tabs.onActivated.addListener(async i => { const w = await chrome.windows.getCurrent(); if (i.windowId === w.id) follow(); }); }
chrome.tabs.onUpdated.addListener((id, c) => { if (id === tab?.id && c.status === 'complete') follow(); else if (id === tab?.id && c.url && !savingNow()) tab.url = c.url; });
show(); scan();
