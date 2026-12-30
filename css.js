const URLS = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"'\s]+))\s*\)/g;
export const mapCssUrls = (text, fn) => text.replace(URLS, (m, a, b, c) => { const u = a ?? b ?? c; if (!u || /^(data:|#|blob:|about:)/.test(u)) return m; const v = fn(u); return v == null ? m : `url("${v}")`; });
export const absolute = (u, base) => { try { return new URL(u, base).href; } catch { return u; } };

// Joins every stylesheet in page order, pulling in @import files and making addresses complete.
export async function joinCss(sheets, load, fail) {
  const seen = new Set();
  const one = async (text, base, depth) => {
    text = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@charset[^;]+;/gi, '');
    const imports = [];
    text = text.replace(/@import\s+(?:url\(\s*)?["']?([^"')\s;]+)["']?\s*\)?([^;]*);/gi, (_, u, rest) => { imports.push([absolute(u, base), rest.trim()]); return ''; });
    let out = '';
    for (const [u, rest] of imports) {
      if (depth > 4 || seen.has(u)) continue; seen.add(u);
      const t = await load(u); if (t == null) { fail(u, 'stylesheet'); continue; }
      let body = await one(t, u, depth + 1), media = rest;
      const layer = rest.match(/^layer(?:\(([^)]*)\))?/i); if (layer) media = rest.slice(layer[0].length).trim();
      if (media) body = `@media ${media} {\n${body}\n}`;
      if (layer) body = `@layer ${layer[1] || ''} {\n${body}\n}`;
      out += body + '\n';
    }
    return out + mapCssUrls(text, u => absolute(u, base));
  };
  let all = '';
  for (const s of sheets) {
    let text = s.text;
    if (s.href) { text = await load(s.href); if (text == null) { fail(s.href, 'stylesheet'); continue; } }
    const body = await one(text, s.href || s.base, 0);
    all += (s.media && s.media !== 'all' ? `@media ${s.media} {\n${body}\n}` : body) + '\n';
  }
  return all;
}

export function readFaces(css) {
  return [...css.matchAll(/@font-face\s*\{([^}]*)\}/gi)].map(m => {
    const get = p => (m[1].match(new RegExp(`(?:^|[;\\s])${p}\\s*:\\s*([^;]+)`, 'i'))?.[1] || '').trim();
    const srcs = [...m[1].matchAll(/url\("([^"]*)"\)(?:\s*format\(\s*["']?([^"')]+)["']?\s*\))?/gi)].map(x => ({ url: x[1], format: x[2] || '' }));
    const rank = s => /woff2/i.test(s.format + s.url) ? 3 : /woff/i.test(s.format + s.url) ? 2 : /truetype|opentype|\.ttf|\.otf/i.test(s.format + s.url) ? 1 : 0;
    const src = srcs.sort((a, b) => rank(b) - rank(a))[0], range = get('unicode-range');
    return { block: m[0], family: get('font-family').replace(/^["']|["']$/g, ''), weight: get('font-weight') || '400', style: get('font-style') || 'normal', range, url: src?.url, english: coversEnglish(range) };
  });
}
export function coversEnglish(range) {
  if (!range) return true;
  return range.split(',').some(p => { const m = p.trim().match(/^U\+([0-9a-f?]+)(?:-([0-9a-f]+))?$/i); if (!m) return false;
    const lo = parseInt(m[1].replace(/\?/g, '0'), 16), hi = parseInt(m[2] || m[1].replace(/\?/g, 'f'), 16); return lo <= 0x61 && hi >= 0x7a; });
}
export function readBreakpoints(css) {
  const n = new Map();
  const add = (v, u) => { const px = Math.round(parseFloat(v) * (/em$/i.test(u) ? 16 : 1) * 100) / 100; if (px >= 200 && px <= 3000) n.set(px, (n.get(px) || 0) + 1); };
  for (const m of css.matchAll(/@media([^{]+)\{/gi)) {
    for (const x of m[1].matchAll(/min-width\s*:\s*([\d.]+)(px|r?em)/gi)) add(x[1], x[2]);
    for (const x of m[1].matchAll(/width\s*>=\s*([\d.]+)(px|r?em)/gi)) add(x[1], x[2]);
    for (const x of m[1].matchAll(/([\d.]+)(px|r?em)\s*<=\s*width/gi)) add(x[1], x[2]);
  }
  const max = new Map();
  for (const m of css.matchAll(/max-width\s*:\s*([\d.]+)(px|r?em)\s*\)[^{};]*\{/gi)) { const px = parseFloat(m[1]) * (/em$/i.test(m[2]) ? 16 : 1); if (px >= 200 && px <= 3000) max.set(px, (max.get(px) || 0) + 1); }
  const sort = x => [...x].sort((a, b) => a[0] - b[0]).map(([px, uses]) => ({ px, uses }));
  return { min: sort(n), max: sort(max) };
}
