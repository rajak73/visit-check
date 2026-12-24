// Turns the files people already have into rows: Excel (.xlsx), CSV and text. Nothing is uploaded.
import { splitRows } from './visits.js';

const LIMIT = 30 * 1024 * 1024; // a sheet larger than this once unpacked is refused, so a bad file can't freeze the page
const text = (b) => new TextDecoder().decode(b);
const plain = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#x([0-9a-f]+);/gi, (_, h) => char(parseInt(h, 16))).replace(/&#(\d+);/g, (_, n) => char(+n)).replace(/&amp;/g, '&');
const char = (n) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '');

async function unpack(bytes) {
  let size = 0; const parts = []; const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > LIMIT) { await reader.cancel(); throw new Error('This file is too large to read here. Export a shorter period.'); } parts.push(value); }
  const out = new Uint8Array(size); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out;
}

/** The files inside a zip, found through the list at its end. */
export function zipList(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error('This Excel file is damaged or locked with a password. Save it again without one.');
  const files = new Map(); let at = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n > 0 && v.getUint32(at, true) === 0x02014b50; n--) {
    const nameLength = v.getUint16(at + 28, true); const start = v.getUint32(at + 42, true);
    files.set(text(bytes.subarray(at + 46, at + 46 + nameLength)), { method: v.getUint16(at + 10, true), size: v.getUint32(at + 20, true), start });
    at += 46 + nameLength + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return { files, async read(name) { const f = files.get(name); if (!f) return ''; const from = f.start + 30 + v.getUint16(f.start + 26, true) + v.getUint16(f.start + 28, true); const raw = bytes.subarray(from, from + f.size); return text(f.method === 0 ? raw : await unpack(raw)); } };
}

const column = (ref) => { let n = 0; for (const c of /^[A-Z]+/.exec(ref)?.[0] ?? '') n = n * 26 + c.charCodeAt(0) - 64; return n - 1; };
const inner = (xml) => plain([...xml.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((m) => m[1]).join(''));

/** Every sheet that has rows, in the order of the workbook's file names. */
export async function readXlsx(bytes) {
  const zip = zipList(bytes); const names = [...zip.files.keys()].filter((n) => /^xl\/worksheets\/[^/]+\.xml$/.test(n)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  if (!names.length) throw new Error('No sheet was found in this file. Is it an Excel .xlsx file?');
  const shared = [...(await zip.read('xl/sharedStrings.xml')).matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g)].map((m) => inner(m[1])); const sheets = [];
  for (const name of names) {
    const rows = [];
    for (const r of (await zip.read(name)).matchAll(/<(?:\w+:)?row\b([^>]*[^/])?>([\s\S]*?)<\/(?:\w+:)?row>/g)) {
      const place = Number(/\br="(\d+)"/.exec(r[1] ?? '')?.[1]) - 1; while (rows.length < place && rows.length < 50000) rows.push([]); // keeps the file's own row numbers
      const row = []; let next = 0;
      for (const c of r[2].matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
        const ref = /\br="([A-Z]+)\d+"/.exec(c[1])?.[1]; const at = ref ? column(ref) : next; next = at + 1; if (at > 200) continue;
        const type = /\bt="(\w+)"/.exec(c[1])?.[1]; const v = /<(?:\w+:)?v>([\s\S]*?)<\/(?:\w+:)?v>/.exec(c[2] ?? '')?.[1];
        row[at] = (type === 's' ? shared[Number(v)] ?? '' : type === 'inlineStr' ? inner(c[2] ?? '') : plain(v ?? '')).trim();
      }
      const full = Array.from(row, (x) => x ?? ''); while (full.length && !full.at(-1)) full.pop(); rows.push(full);
    }
    if (rows.some((x) => x.length)) sheets.push(rows);
  }
  return sheets;
}

export function decode(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes); if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  if (bytes.length > 3 && bytes[1] === 0 && bytes[3] === 0) return new TextDecoder('utf-16le').decode(bytes);
  return text(bytes);
}

/** Returns a list of sheets, each a list of rows. */
export async function readFile(name, bytes) {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return readXlsx(bytes);
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error('This is an old .xls file or one with a password. Open it in Excel and save it as .xlsx.');
  if (bytes[0] === 0x25 && bytes[1] === 0x50) throw new Error('A PDF can\'t be read here. Export the same report as Excel.');
  const s = decode(bytes); if (/^\s*<(\?xml|html|!doctype)/i.test(s)) throw new Error('This is a web page or XML, not a list. Export it as Excel or CSV.');
  const { rows, unclosed } = splitRows(s); if (unclosed) throw new Error('A quote mark is opened and never closed, so the rows can\'t be told apart.'); return [rows];
}

const quote = (c) => (/[",\n\r\t]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c);
/** The best sheet as text to check, starting at its column names and holding only the columns the tool uses. score(row) counts known names. */
export function toText(sheets, score, keeps) {
  let best = null; for (const rows of sheets) rows.slice(0, 30).forEach((r, i) => { const n = score(r); if (n > (best?.n ?? 1)) best = { n, rows: rows.slice(i) }; });
  if (!best) throw new Error('No line with column names was found in this file.');
  const cols = best.rows[0].map((h, i) => (keeps(h) ? i : -1)).filter((i) => i >= 0);
  // Excel can store 58.5 as 58.499999999999996.
  const tidy = (c) => (/^-?\d+\.\d{7,}$/.test(c) ? String(Number(Number(c).toFixed(6))) : c);
  return best.rows.map((r) => cols.map((i) => quote(tidy(r[i] ?? ''))).join(',')).filter((l) => /[^,]/.test(l)).join('\n');
}
