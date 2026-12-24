import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { readFile, toText } from '../src/files.js';
import { readVisits, headerScore, keepsColumn, clock, day } from '../src/visits.js';

/** A small Excel file, built here so that the test needs no other program. */
function xlsx(rows) {
  const col = (i) => String.fromCharCode(65 + i); const cell = (v, r, c) => (typeof v === 'number' ? `<c r="${col(c)}${r + 1}"><v>${v}</v></c>` : v === '' ? '' : `<c r="${col(c)}${r + 1}" t="inlineStr"><is><t>${v.replace(/&/g, '&amp;')}</t></is></c>`);
  const xml = Buffer.from(`<worksheet><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, c) => cell(v, i, c)).join('')}</row>`).join('')}</sheetData></worksheet>`); const name = Buffer.from('xl/worksheets/sheet1.xml'), data = deflateRawSync(xml);
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(xml.length, 22); local.writeUInt16LE(name.length, 26);
  const dir = Buffer.alloc(46); dir.writeUInt32LE(0x02014b50, 0); dir.writeUInt16LE(8, 10); dir.writeUInt32LE(data.length, 20); dir.writeUInt32LE(xml.length, 24); dir.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + name.length, 12); end.writeUInt32LE(30 + name.length + data.length, 16);
  return new Uint8Array(Buffer.concat([local, name, data, dir, name, end]));
}
test('reads an Excel visit export with a title, date cells and time cells, and leaves out other columns', async () => {
  const file = xlsx([['Visit report'], [], ['Client Name', 'Participant ID', 'Provider ID', 'Procedure', 'Visit date', 'Start', 'End', 'Caregiver', 'Status'], ['Someone, Private', '00418820', 770011, 'T1019', 46370, 0.33333333333333331, 46370.4180555556, 'Lee, Tess', 'Verified']]);
  const text = toText(await readFile('v.xlsx', file), headerScore, keepsColumn); assert.ok(!/Private|Client Name/.test(text));
  const { items, bad } = readVisits(text); assert.deepEqual(bad, []); const [v] = items; assert.deepEqual([v.person, v.provider, v.date, v.start, v.end, v.worker], ['00418820', '770011', '2026-12-14', 480, 602, 'Lee, Tess']);
});
test('Excel day and time numbers are read, other numbers are not', () => { assert.equal(day('46370'), '2026-12-14'); assert.equal(day('12345'), null); assert.equal(clock('0.5'), 720); assert.equal(clock('.25'), 360); assert.equal(clock('5'), null); });
test('refuses files it can\'t read, with a reason', async () => { const b = (s) => new Uint8Array(Buffer.from(s, 'latin1')); await assert.rejects(readFile('a', b('%PDF-1')), /PDF/); await assert.rejects(readFile('a', b('\xd0\xcf\x11')), /old .xls/); await assert.rejects(readFile('a', b('<html>')), /web page/); assert.throws(() => toText([[['a', 'b'], ['1', '2']]], headerScore, keepsColumn), /No line with column names/); });
