// ─────────────────────────────────────────────────────────────────────────────
// MARKDOWN → BLOCKS, FOR THE ONBOARDING READER.
//
// Not HTML. The output is a plain tree of blocks and inline runs that the page
// turns into DOM nodes with textContent, so nothing in a document, including a
// company document somebody typed into memory, can ever become markup or a
// script. A link keeps its text and its address, and only http(s), mailto and
// in-site paths survive as links.
//
// It covers what NAC's own documents use: headings, paragraphs, bullet and
// numbered lists, tables, fenced code, quotes, rules, **bold**, `code` and
// [links](url). Anything else is shown as the text it is.
// ─────────────────────────────────────────────────────────────────────────────

const SAFE_URL = /^(https?:\/\/|mailto:|\/(?!\/)|#)/i;

/** Inline runs: [{ text, bold?, code?, href? }] */
export function inline(src) {
  const out = [];
  const s = String(src ?? '');
  const re = /(\*\*([^*]+)\*\*)|(`([^`]+)`)|(\[([^\]]+)\]\(([^)\s]+)\))|(_([^_]+)_)/g;
  let last = 0, m;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push({ text: s.slice(last, m.index) });
    if (m[1]) out.push({ text: m[2], bold: true });
    else if (m[3]) out.push({ text: m[4], code: true });
    else if (m[5]) out.push(SAFE_URL.test(m[7]) ? { text: m[6], href: m[7] } : { text: m[6] });
    else if (m[8]) out.push({ text: m[9], italic: true });
    last = re.lastIndex;
  }
  if (last < s.length) out.push({ text: s.slice(last) });
  return out.filter(r => r.text !== '');
}

const isTableRow = (l) => /^\s*\|.*\|\s*$/.test(l);
const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());

/** Blocks: heading | p | ul | ol | table | code | quote | hr */
export function parse(md) {
  const lines = String(md ?? '').replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }

    if (/^```/.test(line)) {
      const body = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) body.push(lines[i++]);
      i++;
      blocks.push({ type: 'code', text: body.join('\n') });
      continue;
    }
    // An indented block (four spaces) is code too: the guides draw diagrams that way.
    if (/^ {4}\S/.test(line)) {
      const body = [];
      while (i < lines.length && (/^ {4}/.test(lines[i]) || !lines[i].trim())) body.push(lines[i++].slice(4));
      blocks.push({ type: 'code', text: body.join('\n').replace(/\s+$/, '') });
      continue;
    }
    let m;
    if ((m = /^(#{1,6})\s+(.*)$/.exec(line))) {
      blocks.push({ type: 'heading', level: m[1].length, runs: inline(m[2]) });
      i++; continue;
    }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { blocks.push({ type: 'hr' }); i++; continue; }
    if (isTableRow(line) && i + 1 < lines.length && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1]) && lines[i + 1].includes('-')) {
      const head = cells(line);
      i += 2;
      const rows = [];
      while (i < lines.length && isTableRow(lines[i])) rows.push(cells(lines[i++]).map(inline));
      blocks.push({ type: 'table', head: head.map(inline), rows });
      continue;
    }
    if (/^>\s?/.test(line)) {
      const body = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) body.push(lines[i++].replace(/^>\s?/, ''));
      blocks.push({ type: 'quote', runs: inline(body.join(' ')) });
      continue;
    }
    if (/^\s*([-*])\s+/.test(line) || /^\s*\d+[.)]\s+/.test(line)) {
      const ordered = /^\s*\d+[.)]\s+/.test(line);
      const items = [];
      while (i < lines.length) {
        const l = lines[i];
        const start = ordered ? /^\s*\d+[.)]\s+(.*)$/.exec(l) : /^\s*[-*]\s+(.*)$/.exec(l);
        if (start) { items.push(start[1]); i++; continue; }
        // A wrapped line belongs to the item above it.
        if (l.trim() && /^\s{2,}\S/.test(l) && items.length) { items[items.length - 1] += ' ' + l.trim(); i++; continue; }
        break;
      }
      blocks.push({ type: ordered ? 'ol' : 'ul', items: items.map(inline) });
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|```|>|\s*[-*]\s+|\s*\d+[.)]\s+)/.test(lines[i])
           && !(isTableRow(lines[i]) && para.length === 0)) {
      para.push(lines[i++].trim());
    }
    if (!para.length) { blocks.push({ type: 'p', runs: inline(lines[i++].trim()) }); continue; }
    blocks.push({ type: 'p', runs: inline(para.join(' ')) });
  }
  return blocks;
}

/** About how long a document takes to read, in whole minutes (at least 1). */
export function readingMinutes(md) {
  const words = String(md ?? '').split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}
