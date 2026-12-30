// Usage: node test/panel.mjs <playwright-core folder> <output folder> [url]
// Set BROWSER=msedge to test in Microsoft Edge.
// Without a url: checks saving, form privacy and error messages on a small local page. With a url: checks every tab on that page.
import { createRequire } from 'module'; import fs from 'fs'; import os from 'os'; import path from 'path'; import http from 'http'; import { fileURLToPath } from 'url';
const [pw, out, url] = process.argv.slice(2), { chromium } = createRequire(import.meta.url)(pw), src = path.dirname(path.dirname(fileURLToPath(import.meta.url))), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'designee-')), ext = path.join(tmp, 'ext');
fs.cpSync(src, ext, { recursive: true, filter: f => !/[\\/]test$/.test(f) });
const m = JSON.parse(fs.readFileSync(path.join(ext, 'manifest.json'))); m.host_permissions = m.optional_host_permissions; delete m.optional_host_permissions; fs.writeFileSync(path.join(ext, 'manifest.json'), JSON.stringify(m));
const srv = http.createServer((q, r) => { if (q.url !== '/') { r.statusCode = 404; return r.end('no'); } r.setHeader('content-type', 'text/html'); r.end('<title>Tiny</title><h1>Tiny page</h1><p>Hello</p><img src="/missing.png" width=50 height=50><form><input name=a type=password value=secret><input type=hidden value=token123></form>'); }).listen(0, '127.0.0.1'); await new Promise(r => srv.once('listening', r));
const ctx = await chromium.launchPersistentContext(path.join(tmp, 'p'), { channel: process.env.BROWSER || 'chromium', headless: true, acceptDownloads: true, viewport: null, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
const ok = (n, v) => { console.log(v ? 'PASS' : 'FAIL', n); if (!v) process.exitCode = 1; }, state = (p, ms) => p.waitForFunction(() => document.body.dataset.state, null, { polling: 300, timeout: ms });
try {
  const page = await ctx.newPage(); await page.setViewportSize({ width: 1300, height: 860 }); const at = url || `http://127.0.0.1:${srv.address().port}/`; await page.goto(at, { timeout: 30000 }).catch(e => console.log(e.message.split('\n')[0])); await page.waitForTimeout(1200);
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker'), base = `chrome-extension://${sw.url().split('/')[2]}/`, id = await sw.evaluate(async h => (await chrome.tabs.query({})).find(t => (t.url || '').includes(h)).id, new URL(at).hostname.replace('www.', ''));
  const p = await ctx.newPage(); p.on('pageerror', e => ok('no script errors: ' + e.message, false)); p.on('console', c => /Uncaught|Content Security/.test(c.text()) && ok('console: ' + c.text().slice(0, 160), false)); await p.setViewportSize({ width: 420, height: 860 });
  await p.goto(`${base}panel.html?tab=${id}`); await p.waitForFunction(() => document.body.dataset.ready, null, { polling: 300, timeout: 30000 });
  const shot = n => p.screenshot({ path: path.join(out, `panel-${n}.png`) });
  if (url) {
    await p.waitForTimeout(500); await shot('styles'); ok('10 main colours', await p.locator('.sw:not(.small) button').count() === 10); console.log('fonts:', await p.locator('.card h3').allInnerTexts()); console.log(await p.innerText('footer'));
    const fd = p.waitForEvent('download', { timeout: 15000 }); await p.locator('[aria-label^="Download "]').first().click(); ok('font file saves', fs.statSync(await (await fd).path()).size > 5000);
    await p.evaluate(() => { document.querySelector('#view').scrollTop = 420; }); await shot('styles2');
    await p.click('#tab-assets'); await p.waitForTimeout(1500); await shot('assets'); console.log(await p.innerText('.filters'));
    await p.locator('.filters button', { hasText: 'Icons' }).click(); const d = p.waitForEvent('download', { timeout: 20000 }); await p.click('#dl-all'); const z = await d; ok('icons save as a ZIP', /assets\.zip$/.test(z.suggestedFilename()) && fs.statSync(await z.path()).size > 1000); await shot('icons');
    await p.click('#tab-design'); await shot('design'); await p.click('#make'); await shot('design2'); await p.evaluate(() => { document.querySelector('#view').scrollTop = 9999; }); await shot('design3'); ok('DESIGN.md shown', /^# /.test(await p.innerText('#out')));
    await p.click('#tab-inspect'); await shot('inspect'); await p.getByText('Start inspecting').click(); await p.waitForTimeout(300); await page.bringToFront(); const b = await page.locator('h1').first().boundingBox(); await page.mouse.move(b.x + 40, b.y + 20); await page.waitForTimeout(400); await page.screenshot({ path: path.join(out, 'inspect-page.png') });
    const before = page.url(); await page.mouse.click(b.x + 40, b.y + 20); await p.bringToFront(); await p.getByText('Copy Tailwind').waitFor({ timeout: 5000 }); await shot('inspect2'); ok('picked element shows its styles', /font-size/.test(await p.innerText('.props'))); ok('picking does not follow links', page.url() === before);
    await p.click('#tab-save'); await shot('save');
  } else {
    await p.click('#tab-save'); const dl = p.waitForEvent('download', { timeout: 45000 }); await p.click('#save-go'); await page.bringToFront(); const f = path.join(out, 'tiny.zip'); await (await dl).saveAs(f); const z = fs.readFileSync(f, 'latin1');
    ok('Save tab gives a ZIP', z.length > 5000); ok('missing picture listed in the report', /image: http:\/\/127[^\n]*missing\.png/.test(z)); ok('form values left out', !/token123|secret/.test(z)); ok('missing values say not found', /button background \| not found/.test(z)); await p.bringToFront(); await shot('saved');
    await p.click('#t-refresh'); await p.waitForTimeout(1200); await p.click('#tab-save'); ok('can save again after refresh', await p.isVisible('#save-go'));
    const bl = await ctx.newPage(); const own = await sw.evaluate(async () => (await chrome.tabs.query({})).find(t => /panel\.html/.test(t.url || t.pendingUrl || ''))?.id); await bl.goto(`${base}panel.html?tab=${own ?? 1}`); await bl.waitForTimeout(900); ok('blocked page is explained', /normal website/.test(await bl.innerText('#view')));
    const w = ctx.waitForEvent('page'); await sw.evaluate(n => chrome.windows.create({ url: `run.html?tab=${n}`, type: 'popup' }), id); const mid = await w; await mid.waitForTimeout(1200); await page.close(); await state(mid, 15000); ok('tab closed midway is explained', /closed/.test(await mid.innerText('#error')));
  }
} catch (e) { ok(e.message.slice(0, 400), false); } finally { await ctx.close(); srv.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
