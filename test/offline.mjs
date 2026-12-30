// Usage: node test/offline.mjs <playwright-core folder> <unzipped folder>
// Opens the saved copy from disk with the network blocked and reports anything broken.
import { createRequire } from 'module'; import path from 'path'; import { pathToFileURL } from 'url'; import fs from 'fs';
const [pw, dir] = process.argv.slice(2), { chromium } = createRequire(import.meta.url)(pw), b = await chromium.launch({ channel: 'chromium' });
try { for (const [w, h] of [[1440, 900], [390, 844]]) {
  const p = await b.newPage({ viewport: { width: w, height: h } }), blocked = new Set(); await p.route(/^https?:/, r => { blocked.add(r.request().url().slice(0, 110)); r.abort(); });
  await p.goto(pathToFileURL(path.join(dir, 'page/index.html')).href, { waitUntil: 'load', timeout: 20000 }); await p.waitForTimeout(1500);
  const r = await p.evaluate(() => ({ imgs: document.images.length, broken: [...document.images].filter(i => i.getAttribute('src') && (!i.complete || !i.naturalWidth)).map(i => i.getAttribute('src').slice(0, 90)), videos: [...document.querySelectorAll('video')].map(v => v.readyState + ' ' + v.currentSrc.split('/').pop()), fontsOk: [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family), fontsBad: [...document.fonts].filter(f => f.status === 'error').map(f => f.family), scripts: document.scripts.length, h: document.documentElement.scrollHeight }));
  console.log(path.basename(dir), w, JSON.stringify({ ...r, blocked: [...blocked].slice(0, 6), blockedCount: blocked.size }));
  await p.screenshot({ path: path.join(dir, `offline-${w}.png`) }); await p.close(); }
  for (const f of fs.readdirSync(path.join(dir, 'sections')).filter(f => f.endsWith('.html'))) { const p = await b.newPage({ viewport: { width: 1440, height: 900 } }); await p.route(/^https?:/, r => r.abort()); await p.goto(pathToFileURL(path.join(dir, 'sections', f)).href); await p.waitForTimeout(400); await p.screenshot({ path: path.join(dir, 'offline-' + f.replace('.html', '.png')) }); await p.close(); }
} finally { await b.close(); }
