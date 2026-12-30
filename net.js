// Small helpers shared by the panel and the full save.
export const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif', 'image/gif': 'gif', 'image/svg+xml': 'svg', 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico', 'video/mp4': 'mp4', 'video/webm': 'webm', 'font/woff2': 'woff2', 'font/woff': 'woff', 'font/ttf': 'ttf', 'font/otf': 'otf', 'application/json': 'json' };
export const clean = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
export function nameOf(url, type) {
  let u = new URL(url); const inner = u.searchParams.get('url'); if (inner && /image/i.test(u.pathname)) try { u = new URL(inner, u); } catch {}
  let last = u.pathname.split('/').pop(); try { last = decodeURIComponent(last); } catch {}
  const ext = EXT[type] || last.match(/\.([a-z0-9]{2,5})$/i)?.[1]?.toLowerCase() || 'bin';
  return { base: clean(last.replace(/\.[a-z0-9]{2,5}$/i, '')) || 'file', ext };
}
export async function pool(items, fn, n = 6) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) await fn(items[i++]); })); }
export async function fetchFile(url) {
  try { const r = await fetch(url, { credentials: 'include', signal: AbortSignal.timeout(60000) }); const type = (r.headers.get('content-type') || '').split(';')[0].trim();
    return r.ok && type !== 'text/html' ? { data: new Uint8Array(await r.arrayBuffer()), type } : null; } catch { return null; }
}
export function saveAs(data, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data])); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
