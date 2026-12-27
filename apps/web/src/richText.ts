const ALLOWED_TAGS = new Set([
  'P', 'DIV', 'BR', 'HR', 'STRONG', 'B', 'EM', 'I', 'U', 'S',
  'H3', 'H4', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'SPAN', 'A', 'FONT',
]);

const STYLE_TAGS = new Set([
  'P', 'DIV', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'H3', 'H4', 'LI', 'BLOCKQUOTE', 'SPAN',
]);

const DROP_SUBTREE = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'MATH']);

export function normalizeSafeColor(raw: string): string {
  const v = raw.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  if (/^#[0-9a-f]{3}$/.test(v)) {
    return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
  }
  const rgb = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/.exec(v);
  if (rgb) {
    const nums = [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
    if (nums.every(n => n >= 0 && n <= 255)) {
      return '#' + nums.map(n => n.toString(16).padStart(2, '0')).join('');
    }
  }
  return '';
}

export function isSafeHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500 || /[\r\n\u0000]/.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && Boolean(parsed.host);
  } catch {
    return false;
  }
}

export function looksLikeRichHtml(value: string): boolean {
  return /<\/?(p|div|br|strong|b|em|i|u|s|h3|h4|ul|ol|li|blockquote|span|a|font)(\s|>|\/)/i.test(value);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function plainTextToHtml(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  if (looksLikeRichHtml(trimmed)) return sanitizeResourceHtml(trimmed);
  return trimmed
    .split(/\n{2,}/)
    .map(paragraph => `<p>${escapeHtml(paragraph).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

function sanitizeStyle(raw: string): string {
  const kept: string[] = [];
  for (const part of raw.split(';')) {
    const idx = part.indexOf(':');
    if (idx < 0) continue;
    const prop = part.slice(0, idx).trim().toLowerCase();
    const val = part.slice(idx + 1).trim();
    if (prop !== 'color' && prop !== 'background-color') continue;
    const color = normalizeSafeColor(val);
    if (color) kept.push(`${prop}:${color}`);
  }
  return kept.join(';');
}

export function sanitizeResourceHtml(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (typeof DOMParser === 'undefined') return escapeHtml(trimmed);
  const doc = new DOMParser().parseFromString(`<div>${trimmed}</div>`, 'text/html');
  const root = doc.body.firstElementChild;
  if (!root) return '';

  function walk(node: Node): string {
    if (node.nodeType === Node.TEXT_NODE) {
      return escapeHtml(node.textContent ?? '');
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const el = node as HTMLElement;
    const rawTag = el.tagName.toUpperCase();
    if (DROP_SUBTREE.has(rawTag)) return '';
    const inner = Array.from(el.childNodes).map(walk).join('');
    if (!ALLOWED_TAGS.has(rawTag)) return inner;
    if (rawTag === 'BR') return '<br>';
    if (rawTag === 'HR') return '<hr>';

    const tag = rawTag === 'FONT' ? 'span' : rawTag.toLowerCase();
    if (tag === 'a') {
      const href = (el.getAttribute('href') ?? '').trim();
      if (!isSafeHttpUrl(href)) return inner;
      return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${inner}</a>`;
    }
    let style = '';
    if (STYLE_TAGS.has(tag.toUpperCase())) {
      style = sanitizeStyle(el.getAttribute('style') ?? '');
      if (!style && rawTag === 'FONT') {
        const c = normalizeSafeColor(el.getAttribute('color') ?? '');
        if (c) style = `color:${c}`;
      }
    }
    return style ? `<${tag} style="${style}">${inner}</${tag}>` : `<${tag}>${inner}</${tag}>`;
  }

  return Array.from(root.childNodes).map(walk).join('').trim();
}
