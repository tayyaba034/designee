const NF = 'not found';
const cell = v => String(v ?? NF).replace(/\|/g, '\\|').replace(/\n/g, ' ');
const table = (head, rows) => rows.length ? `| ${head.join(' | ')} |\n|${head.map(() => '---').join('|')}|\n${rows.map(r => `| ${r.map(cell).join(' | ')} |`).join('\n')}\n` : `${NF}\n`;
export const family = s => s.split(',')[0].trim().replace(/^["']|["']$/g, '');

export function buildTokens(d, p, fonts, bps, info) {
  // Headings: the largest size in real use. Other text: the style with the most characters.
  const all = (s, role) => { const l = (s?.type || []).filter(t => t.role === role); return /^h\d/.test(role) ? l.sort((a, b) => parseFloat(b.size) - parseFloat(a.size)) : l; };
  const main = (s, role) => all(s, role)[0];
  const roles = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'body', 'link', 'button'], type = {};
  for (const r of roles) { const a = main(d, r), b = main(p, r); if (a || b) type[r] = { font: a || b ? realName((a || b).stack, fonts) : null, desktop: strip(a), phone: strip(b), otherSizes: [...new Set(all(d, r).map(t => t.size))].filter(x => x !== a?.size).slice(0, 5) }; }
  const button = d.buttons.find(b => b.background || b.backgroundImage) || null, input = d.inputs[0] || null;
  const named = {
    background: d.pageBackground, text: main(d, 'body')?.color, heading: (main(d, 'h1') || main(d, 'h2'))?.color, link: main(d, 'link')?.color,
    'button-background': button?.background, 'button-text': button?.color, border: d.borders[0]?.value };
  const buttonGradient = button && !button.background ? button.backgroundImage : null;
  const palette = new Map();
  for (const [where, list] of [['background', d.backgrounds], ['text', d.textColors], ['border', d.borders], ['gradient', d.gradientColors || []]]) for (const c of list) { if (!palette.has(c.value)) palette.set(c.value, new Set()); palette.get(c.value).add(where); }
  const semantic = n => { const k = Object.keys(d.colorVars).find(k => new RegExp(`(^|-)(${n})(-|$)`).test(k)); return k ? { value: d.colorVars[k], from: k } : null; };
  return { source: { url: info.url, title: info.title, savedAt: new Date().toISOString(), desktopWidth: d.width, phoneWidth: p?.width ?? null, elementsRead: d.scanned },
    colors: { buttonGradient, named: Object.fromEntries(Object.entries(named).map(([k, v]) => [k, v || null])), success: semantic('success|positive'), warning: semantic('warning|caution'), error: semantic('error|danger|destructive'),
      palette: [...palette].map(([value, w]) => ({ value, usedFor: [...w] })), siteVariables: d.colorVars },
    gradients: d.gradients.map(g => g.value), type, fonts: fonts.files, spacing: d.spacing, radii: d.radii, shadows: d.shadows, maxWidths: d.widths, buttons: d.buttons, inputs: d.inputs,
    breakpoints: bps };
}
const strip = t => t ? { size: t.size, weight: t.weight, lineHeight: t.lineHeight === 'normal' ? 'normal' : t.lineHeight, letterSpacing: t.letterSpacing, color: t.color } : null;
export const realName = (stack, fonts) => { for (const f of stack.split(',').map(x => x.trim().replace(/^["']|["']$/g, ''))) if (fonts.names[f]) return fonts.names[f]; return family(stack); };

export function designMd(t, info, sections) {
  const c = t.colors, sem = (n, v) => [n, v?.value, v ? `the site's ${v.from}` : 'the site does not name one'];
  const btn = b => [b.example || '(no text)', b.background || (b.backgroundImage ? 'gradient' : 'none'), b.color, b.border || 'none', b.radius, b.padding, `${b.fontSize} / ${b.fontWeight}`, b.count];
  return `# ${info.title || info.url}

Read from ${info.url} at ${t.source.desktopWidth}px${t.source.phoneWidth ? ` and ${t.source.phoneWidth}px` : ''} wide. Every value below was read from the live page. "${NF}" means the page did not show one.

## Colours

${table(['Use', 'Value', 'Source'], [...Object.entries(c.named).map(([k, v]) => k === 'button-background' && !v && c.buttonGradient ? ['button background', '`' + c.buttonGradient + '`', 'gradient on the most used button'] : [k.replace('-', ' '), v, v ? 'most used on the page' : '']), sem('success', c.success), sem('warning', c.warning), sem('error', c.error)])}
### All colours seen

${table(['Value', 'Used for'], c.palette.map(x => [x.value, x.usedFor.join(', ')]))}
### The site's own colour names

${table(['Name', 'Value'], Object.entries(c.siteVariables).slice(0, 80))}
### Gradients

${t.gradients.length ? t.gradients.map(g => '- `' + g + '`').join('\n') : NF}

## Type

${table(['Text', 'Font', 'Desktop size / line height', 'Phone size / line height', 'Weight', 'Letter spacing', 'Colour', 'Also seen on desktop'], Object.entries(t.type).map(([r, x]) => { const a = x.desktop || x.phone; return [r, x.font, x.desktop && `${x.desktop.size} / ${x.desktop.lineHeight}`, x.phone && `${x.phone.size} / ${x.phone.lineHeight}`, a.weight, a.letterSpacing, a.color, x.otherSizes.join(', ') || 'none']; }))}Headings show their largest size. Other text shows the most used style.

### Font files

${table(['Font', 'Weight', 'Style', 'File'], t.fonts.map(f => [f.name, f.weight, f.style, f.file]))}
## Buttons

${table(['Example', 'Background', 'Text', 'Border', 'Corners', 'Padding', 'Size / weight', 'Times seen'], t.buttons.map(btn))}
## Form fields

${table(['Type', 'Background', 'Text', 'Border', 'Corners', 'Padding', 'Size / weight', 'Times seen'], t.inputs.map(btn))}
## Spacing, corners and shadows

- Most used spacing: ${t.spacing.map(s => s.value).join(', ') || NF}
- Corners: ${t.radii.map(s => s.value).join(', ') || NF}
- Content widths: ${t.maxWidths.map(s => s.value).join(', ') || NF}
- Shadows: ${t.shadows.length ? '\n' + t.shadows.map(s => '  - `' + s.value + '`').join('\n') : NF}

## Breakpoints

- From this width up: ${t.breakpoints.min.map(b => b.px + 'px').join(', ') || NF}
- Up to this width: ${t.breakpoints.max.map(b => b.px + 'px').join(', ') || NF}
${sections ? '\n## Sections saved\n\n' + (sections.length ? sections.map(s => `- ${s}: \`sections/${s}.html\` and \`sections/${s}.png\``).join('\n') : NF) + '\n' : ''}`;
}

export function tailwindCss(t, info) {
  const o = [`/* Read from ${info.url.replace(/\*\//g, '')}. Values the page did not show are listed as "not found". */`, '@theme {'];
  const put = (k, v) => o.push(v ? `  --${k}: ${v};` : `  /* --${k}: ${NF} */`);
  for (const [k, v] of Object.entries(t.colors.named)) put('color-' + k, v);
  for (const k of ['success', 'warning', 'error']) put('color-' + k, t.colors[k]?.value);
  const used = new Set(Object.values(t.colors.named)); let i = 1;
  for (const c of t.colors.palette) if (!used.has(c.value)) put('color-palette-' + i++, c.value);
  const q = n => n && `"${n.replace(/"/g, '')}", sans-serif`;
  put('font-heading', q((t.type.h1 || t.type.h2)?.font)); put('font-body', q(t.type.body?.font));
  for (const [r, x] of Object.entries(t.type)) { const a = x.desktop || x.phone; put('text-' + r, a.size); if (a.lineHeight !== 'normal') put(`text-${r}--line-height`, a.lineHeight); if (a.letterSpacing !== 'normal') put(`text-${r}--letter-spacing`, a.letterSpacing); put(`text-${r}--font-weight`, a.weight); }
  put('radius-button', t.buttons.find(b => b.background || b.backgroundImage)?.radius); put('radius-field', t.inputs[0]?.radius);
  t.radii.filter(r => !/[ %]/.test(r.value)).forEach((r, n) => put('radius-' + (n + 1), r.value));
  t.shadows.forEach((s, n) => put('shadow-' + (n + 1), s.value));
  const std = { 640: 'sm', 768: 'md', 1024: 'lg', 1280: 'xl', 1536: '2xl' };
  t.breakpoints.min.forEach(b => put('breakpoint-' + (std[b.px] || 'w' + Math.round(b.px)), b.px / 16 + 'rem'));
  o.push('}');
  if (t.gradients.length) o.push('', ':root {', ...t.gradients.map((g, n) => `  --gradient-${n + 1}: ${g};`), '}');
  return o.join('\n') + '\n';
}

export const promptMd = (info, sections) => `Build a page in the style of the reference in this folder (${info.url}).

- Look at \`screenshots/\` first. They decide the layout at desktop and phone width.
- Take colours, type, spacing, corners and shadows from \`DESIGN.md\`. \`tailwind.css\` has the same values for Tailwind v4.
- If \`DESIGN.md\` and a screenshot disagree, trust the screenshot and tell me.
- Where a value says "not found", ask me or pick one and say so. Do not present it as the site's own.
- ${sections.length ? 'Use `sections/` for the structure of: ' + sections.join(', ') + '.' : 'No sections were found, so use `page/index.html` for the structure.'}
- \`page/index.html\` is a still copy for reference. Write clean code; do not paste it.
- Do not reuse the site's text, logo or photos unless I say I own them. Use my content instead, and ask for what is missing.

My content and what I want built:

`;

export function cssVars(t) {
  const o = [':root {'];
  const put = (k, v) => o.push(v ? `  --${k}: ${v};` : `  /* --${k}: ${NF} */`);
  for (const [k, v] of Object.entries(t.colors.named)) put('color-' + k, v);
  for (const [r, x] of Object.entries(t.type)) { const a = x.desktop || x.phone; put('font-' + r, `"${x.font}"`); put('size-' + r, a.size); put('weight-' + r, a.weight); put('line-' + r, a.lineHeight); }
  t.radii.forEach((r, n) => put('radius-' + (n + 1), r.value)); t.shadows.forEach((s, n) => put('shadow-' + (n + 1), s.value)); t.gradients.forEach((g, n) => put('gradient-' + (n + 1), g));
  return o.join('\n') + '\n}\n';
}
