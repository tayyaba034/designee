import * as inPage from './page.js';
import { makeZip } from './zip.js';
import { clean, nameOf, pool } from './net.js';
import { joinCss, mapCssUrls, readFaces, readBreakpoints } from './css.js';
import { buildTokens, designMd, tailwindCss, promptMd } from './docs.js';

const $ = id => document.getElementById(id), tabId = +new URLSearchParams(location.search).get('tab'), target = { tabId };
if (parent !== window) document.body.classList.add('inside');
const STEPS = ['Load the whole page', 'Read the desktop design', 'Read the phone design', 'Save images, fonts and videos', 'Build the ZIP'];
STEPS.forEach(s => { const li = document.createElement('li'); li.textContent = s; $('steps').append(li); });
const step = n => [...$('steps').children].forEach((li, i) => { li.textContent = STEPS[i] + (i < n ? ' (done)' : ''); i === n ? li.setAttribute('aria-current', 'step') : li.removeAttribute('aria-current'); });
const say = t => { $('now').textContent = t; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const files = new Map(), problems = [], notes = new Set();
const fail = (url, why) => problems.push(`${why}: ${url}`);

let stopped = false, attached = false;
chrome.debugger.onDetach.addListener(s => { if (s.tabId === tabId) { stopped = true; attached = false; } });
const cdp = (method, params = {}, ms = 60000) => {
  if (stopped) throw new Error('Stopped, because the tab was closed or the debugging bar was cancelled.');
  return Promise.race([chrome.debugger.sendCommand(target, method, params), wait(ms).then(() => { throw new Error('The page stopped answering. Keep its tab open in front, then try again.'); })]);
};
let frameId;
async function runIn(fn) {
  const { executionContextId } = await cdp('Page.createIsolatedWorld', { frameId, worldName: 'designee' });
  const r = await cdp('Runtime.evaluate', { expression: `(${fn})()`, contextId: executionContextId, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error('The page could not be read: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text).split('\n')[0]);
  return r.result.value;
}
const bytes = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
async function shoot(clip) { return bytes((await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { ...clip, scale: 1 } })).data); }
async function shootPage(name, width, scale) {
  const { cssContentSize } = await cdp('Page.getLayoutMetrics'), full = Math.ceil(cssContentSize.height), part = Math.floor(14000 / scale), end = Math.min(full, 60000);
  for (let y = 0, i = 1; y < end; y += part, i++) files.set(`screenshots/${name}${end > part ? '-part-' + i : ''}.png`, await shoot({ x: 0, y, width, height: Math.min(part, end - y) }));
  if (full > end) notes.add(`The ${name} screenshot stops at ${end}px; the page is ${full}px long.`);
}
const size = (width, height, mobile) => cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });

// ---- downloads
const got = new Map();
async function load(url) {
  if (got.has(url)) return got.get(url);
  const p = (async () => {
    for (let n = 0; n < 2; n++) try {
      const r = await fetch(url, { credentials: 'include', signal: AbortSignal.timeout(/\.(mp4|webm|mov)/i.test(url) ? 90000 : 25000) });
      if (r.ok) return { data: new Uint8Array(await r.arrayBuffer()), type: (r.headers.get('content-type') || '').split(';')[0].trim() };
      if (r.status < 500) break;
    } catch { await wait(400); }
    try { const r = await cdp('Page.getResourceContent', { frameId, url }, 15000); return { data: r.base64Encoded ? bytes(r.content) : new TextEncoder().encode(r.content), type: '' }; } catch { if (stopped) throw new Error('Stopped, because the tab was closed or the debugging bar was cancelled.'); return null; }
  })();
  got.set(url, p); return p;
}
const loadText = async u => { const r = await load(u); return r && r.type !== 'text/html' ? new TextDecoder().decode(r.data) : null; };
function free(path) { const [, a, b] = path.match(/^(.*?)(\.[a-z0-9]+)?$/i); let p = path, i = 2; while (files.has(p)) p = `${a}-${i++}${b || ''}`; return p; }
let lastUrl;
const saveZip = () => { const a = document.createElement('a'); a.href = lastUrl; a.download = $('save').dataset.name; a.click(); };
$('save').onclick = saveZip;

async function main() {
  const tab = await chrome.tabs.get(tabId), where = new URL(tab.url);
  $('site').textContent = where.hostname + (where.pathname === '/' ? '' : where.pathname);
  try { await chrome.debugger.attach(target, '1.3'); attached = true; } catch (e) { throw new Error(/another debugger/i.test(e.message) ? 'Close the developer tools on that tab, then try again.' : 'The browser does not allow this page to be read. ' + e.message); }
  await cdp('Page.enable'); await cdp('DOM.enable'); await cdp('CSS.enable');
  frameId = (await cdp('Page.getFrameTree')).frameTree.frame.id;
  await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });

  step(0); say('Scrolling to the bottom and back. Keep the page open in front.');
  await size(1440, 900, false); await wait(900); await runIn(inPage.preparePage);

  step(1); say('Taking pictures and reading colours, type and spacing…');
  const desktop = await runIn(inPage.readStyles), boxes = await runIn(inPage.findSections);
  const { loaded: loadedFonts, samples } = await runIn(inPage.readFonts), backgrounds = new Set(await runIn(inPage.backgroundUrls));
  const names = await fontNames(samples);
  const snap = await runIn(inPage.snapshot);
  await shootPage('desktop', 1440, 1);
  for (const [k, b] of Object.entries(boxes)) files.set(`sections/${k}.png`, await shoot({ ...b, height: Math.min(b.height, 12000) }));

  step(2); say('Switching to phone width…');
  await size(390, 844, true); await wait(900); await runIn(inPage.preparePage);
  const phone = await runIn(inPage.readStyles);
  for (const u of await runIn(inPage.backgroundUrls)) backgrounds.add(u);
  await shootPage('phone', 390, 2);

  step(3); say('Reading the stylesheets…');
  let css = await joinCss(snap.sheets, loadText, fail);
  const bps = readBreakpoints(css), fonts = await saveFonts(css, loadedFonts, names); css = fonts.css;
  const local = new Map(fonts.local), inCss = new Map(fonts.local);
  await saveAssets(css, snap, backgrounds, local, inCss);

  step(4); say('Writing the files…');
  const deep = (root, fn) => { fn(root); root.querySelectorAll('template').forEach(t => deep(t.content, fn)); };
  const doc = new DOMParser().parseFromString('<!doctype html>' + snap.html, 'text/html');
  const fileCss = t => mapCssUrls(t, u => inCss.get(u) ?? null);
  for (const st of [...doc.querySelectorAll('template')].flatMap(t => [...t.content.querySelectorAll('style[data-designee-href]')])) { st.textContent = await joinCss([{ href: st.dataset.designeeHref, media: '' }], loadText, fail); st.removeAttribute('data-designee-href'); }
  deep(doc, r => {
    for (const a of ['src', 'poster', 'href']) r.querySelectorAll(`img[${a}],video[${a}],audio[${a}],source[${a}],image[${a}],link[${a}]`).forEach(e => { const p = local.get(e.getAttribute(a)); if (p) e.setAttribute(a, p); });
    r.querySelectorAll('[style]').forEach(e => { if (e.getAttribute('style').includes('url(')) e.setAttribute('style', fileCss(e.getAttribute('style'))); });
    r.querySelectorAll('style').forEach(e => { e.textContent = fileCss(e.textContent); });
  });
  doc.querySelectorAll('meta[charset]').forEach(m => m.remove());
  const meta = doc.createElement('meta'); meta.setAttribute('charset', 'utf-8'); doc.head.prepend(meta);
  const link = doc.createElement('link'); link.rel = 'stylesheet'; link.setAttribute('href', 'styles.css'); doc.head.append(link);
  const html = d => { d.querySelectorAll('[data-designee]').forEach(e => e.removeAttribute('data-designee')); return '<!doctype html>\n' + d.documentElement.outerHTML; };
  const saved = [];
  for (const k of ['header', 'hero', 'cards', 'form', 'footer']) {
    if (!boxes[k]) { notes.add(`Section not found on this page: ${k}.`); continue; }
    const d = doc.cloneNode(true); let e = d.querySelector(`[data-designee~="${k}"]`); if (!e) continue;
    // Alone in a grid or flex parent a section would shrink, so its parents become plain blocks.
    e.style.setProperty('max-width', Math.ceil(boxes[k].width) + 'px');
    for (let p = e.parentElement; p && p !== d.body; p = p.parentElement) p.style.setProperty('display', 'block', 'important');
    for (; e && e !== d.body; e = e.parentElement) for (const s of [...e.parentElement.childNodes]) if (s !== e) s.remove();
    d.querySelector('link[href="styles.css"]').setAttribute('href', '../page/styles.css');
    files.set(`sections/${k}.html`, html(d)); saved.push(k);
  }
  files.set('page/index.html', html(doc)); files.set('page/styles.css', fileCss(css));

  const tokens = buildTokens(desktop, phone, { names, files: fonts.files }, bps, snap);
  files.set('DESIGN.md', designMd(tokens, snap, saved)); files.set('tokens.json', JSON.stringify(tokens, null, 2)); files.set('tailwind.css', tailwindCss(tokens, snap)); files.set('PROMPT.md', promptMd(snap, saved));
  snap.notes.forEach(n => notes.add(n));
  if (desktop.scanned < desktop.total && desktop.scanned >= 8000) notes.add('Only the first 8,000 visible elements were read.');
  notes.add('The copy is still: scripts were removed, so menus, search, sliders and forms do not work.');
  files.set('report.txt', `Designee report\n${snap.url}\n${new Date().toString()}\n\nNot saved (${problems.length})\n${problems.join('\n') || 'Nothing. Every file was saved.'}\n\nGood to know\n${[...notes].join('\n')}\n\nPhotos, logos, text and paid fonts belong to their owners. Use them for reference only.\n`);

  const zip = makeZip(files), name = `designee_${where.hostname.replace(/^www\./, '')}${where.pathname === '/' ? '' : '_' + clean(where.pathname)}_${new Date().toLocaleDateString('en-CA')}.zip`;
  lastUrl = URL.createObjectURL(zip); $('save').dataset.name = name; $('save').hidden = false; saveZip();
  step(5); $('title').textContent = 'Design saved';
  say(`${name}, ${files.size} files, ${(zip.size / 1048576).toFixed(1)} MB. ${problems.length ? `${problems.length} could not be saved; report.txt lists them.` : 'Nothing was missed.'}`);
  document.body.dataset.state = 'done';
}

// Asks Chrome which font it really drew, so "__interLatin_4a1491" becomes "Inter".
async function fontNames(count) {
  const names = {}; if (!count) return names;
  await cdp('DOM.getDocument', { depth: 0 });
  const { executionContextId } = await cdp('Page.createIsolatedWorld', { frameId, worldName: 'designee' });
  for (let i = 0; i < count; i++) try {
    const { result } = await cdp('Runtime.evaluate', { expression: `globalThis.__designeeFonts[${i}]`, contextId: executionContextId });
    const { nodeId } = await cdp('DOM.requestNode', { objectId: result.objectId });
    const top = (await cdp('CSS.getPlatformFontsForNode', { nodeId })).fonts.filter(f => f.isCustomFont).sort((a, b) => b.glyphCount - a.glyphCount)[0]; if (!top) continue;
    const { computedStyle } = await cdp('CSS.getComputedStyleForNode', { nodeId });
    for (const f of (computedStyle.find(x => x.name === 'font-family')?.value || '').split(',')) { const k = f.trim().replace(/^["']|["']$/g, ''); if (k && !/^(system-ui|sans-serif|serif|monospace)$|fallback/i.test(k)) names[k] ||= top.familyName; }
  } catch (e) { if (stopped) throw e; }
  return names;
}

async function saveFonts(css, loaded, names) {
  const local = new Map(), out = [], used = new Map(loaded.map(f => [f.family, f]));
  const start = r => (r || '').split(',')[0].trim().toUpperCase().replace(/U\+0*/, 'U+');
  const faces = readFaces(css).filter(f => f.url && used.has(f.family) && (f.english || loaded.some(l => l.family === f.family && start(l.range) === start(f.range))));
  const done = new Map();
  for (const f of faces) {
    if (/^data:/.test(f.url)) continue;
    const r = await load(f.url);
    if (!r || r.type === 'text/html') { fail(f.url, 'font'); continue; }
    if (!done.has(f.url)) {
      const real = names[f.family] || f.family.replace(/^__/, '').replace(/_[0-9a-f]{6}$/i, '').replace(/(LatinExt|Latin|CyrillicExt|Cyrillic|GreekExt|Greek|Vietnamese)$/, '');
      const file = free(`fonts/${clean(real)}-${f.weight.replace(/\s+/g, '-')}${f.style === 'normal' ? '' : '-' + clean(f.style)}${f.english ? '' : '-other-letters'}.${nameOf(f.url, r.type).ext}`);
      files.set(file, r.data); done.set(f.url, file); local.set(f.url, '../' + file); out.push({ name: real, cssName: f.family, weight: f.weight, style: f.style, english: f.english, file });
    }
    css = css.replace(f.block, () => f.block.replace(/([;{\s])src\s*:[^;}]+/gi, (m, a) => a).replace(/\}$/, `;src:url("${f.url}")}`));
  }
  return { css, local, files: out };
}

async function saveAssets(css, snap, backgrounds, local, inCss) {
  const jobs = new Map(), add = (url, kind) => { if (/^https?:/.test(url) && !local.has(url) && !jobs.has(url)) jobs.set(url, kind); };
  snap.assets.forEach(a => add(a.url, a.kind)); backgrounds.forEach(u => add(u, 'images'));
  const fromCss = new Set(), noFaces = css.replace(/@font-face\s*\{[^}]*\}/gi, ''); mapCssUrls(noFaces, u => { fromCss.add(u); return null; });
  let extra = 0; for (const u of fromCss) if (!jobs.has(u)) { if (extra++ < 200) add(u, 'unused'); }
  if (extra > 200) notes.add(`${extra - 200} pictures named in the stylesheets but not shown on this page stay linked to the live site.`);
  let n = 0, total = 0; const list = [...jobs];
  await pool(list, async ([url, kind]) => {
    say(`Saving file ${++n} of ${list.length}…`);
    if (total > 600e6) return fail(url, 'skipped, the ZIP is already over 600 MB');
    const r = await load(url);
    if (!r || !r.data.length || r.type === 'text/html') {
      if (kind === 'unused') { notes.add(`Named in the stylesheet, not shown on this page, and missing from the site: ${url}`); return; }
      return fail(url, kind.replace(/s$/, ''));
    }
    total += r.data.length;
    const { base, ext } = nameOf(url, r.type), folder = kind === 'unused' ? 'not-shown' : ext === 'svg' && kind === 'images' ? 'svg' : kind;
    const file = free(`assets/${folder}/${base}.${ext}`); files.set(file, r.data); local.set(url, '../' + file);
    // Chrome blocks SVG masks opened from a folder, so small SVGs go straight into the stylesheet.
    inCss.set(url, ext === 'svg' && r.data.length < 100000 && !url.includes('#') ? 'data:image/svg+xml;base64,' + btoa(Array.from(r.data, c => String.fromCharCode(c)).join('')) : '../' + file);
  });
  const seen = new Set();
  for (const s of snap.svgs) { const k = s.text; if (seen.has(k)) continue; seen.add(k); files.set(free(`assets/${s.small ? 'icons' : 'svg'}/${clean(s.name) || 'icon'}.svg`), k.replace(/currentColor/g, s.color)); }
}

main().catch(e => { $('title').textContent = 'Not saved'; say(''); $('error').textContent = stopped || /detached|not attached|no tab with|target closed|no target with/i.test(e.message) ? 'The tab was closed, or the debugging bar was cancelled. Open the page and press Designee again.' : e.message; document.body.dataset.state = 'error'; console.error(e); })
  .finally(() => { if (attached) chrome.debugger.detach(target).catch(() => {}); });
