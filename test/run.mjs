// Usage: node test/run.mjs <playwright-core folder> <output folder> <url>
// Loads Designee in a throwaway Chromium, saves one page, and stores the ZIP. Uses a temporary copy with site access already granted.
import { createRequire } from 'module'; import fs from 'fs'; import os from 'os'; import path from 'path'; import { fileURLToPath } from 'url';
const [pw, out, url] = process.argv.slice(2), { chromium } = createRequire(import.meta.url)(pw);
const src = path.dirname(path.dirname(fileURLToPath(import.meta.url))), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'designee-')), ext = path.join(tmp, 'ext');
fs.cpSync(src, ext, { recursive: true, filter: f => !/[\\/]test$/.test(f) });
const m = JSON.parse(fs.readFileSync(path.join(ext, 'manifest.json'))); m.host_permissions = m.optional_host_permissions; delete m.optional_host_permissions; m.background = { service_worker: 'bg.js' };
fs.writeFileSync(path.join(ext, 'bg.js'), ''); fs.writeFileSync(path.join(ext, 'manifest.json'), JSON.stringify(m));
const ctx = await chromium.launchPersistentContext(path.join(tmp, 'profile'), { channel: process.env.BROWSER || 'chromium', headless: true, acceptDownloads: true, viewport: null, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
let code = 0;
try {
  const page = await ctx.newPage(); await page.goto(url, { waitUntil: 'load', timeout: 25000 }).catch(e => console.log('goto:', e.message.split('\n')[0])); await page.waitForTimeout(1500);
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker', { timeout: 10000 });
  const id = await sw.evaluate(async u => (await chrome.tabs.query({})).find(t => (t.url || "").includes(new URL(u).hostname.replace('www.', '')))?.id, url);
  const opened = ctx.waitForEvent('page'); const t = Date.now();
  await sw.evaluate(n => chrome.windows.create({ url: `run.html?tab=${n}`, type: 'popup', width: 400, height: 470 }), id);
  const run = await opened; run.on('pageerror', e => console.log('pageerror', e.message)); run.on('console', c => c.type() === 'error' && console.log('console', c.text().slice(0, 200)));
  const dl = run.waitForEvent('download', { timeout: 70000 }).catch(() => null);
  await run.waitForFunction(() => document.body.dataset.state, null, { timeout: 60000, polling: 400 }).catch(() => console.log('STALLED'));
  console.log(((Date.now() - t) / 1000).toFixed(0) + 's', (await run.innerText('main')).replace(/\n+/g, ' | '));
  if (await run.evaluate(() => document.body.dataset.state) === 'done') { const d = await dl, f = path.join(out, d.suggestedFilename()); await d.saveAs(f); console.log('ZIP', f); } else code = 1;
} catch (e) { console.log('FAILED', e.message); code = 1; } finally { await ctx.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
process.exit(code);
