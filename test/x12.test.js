import test from 'node:test';
import assert from 'node:assert/strict';
import { read837, is837 } from '../src/x12.js';
import { readVisits, check, byWorker } from '../src/visits.js';

// A made-up file. The people, numbers and visits in it do not exist.
export const sample = (o = {}) => { const e = o.el ?? '*', t = o.end ?? '~', c = o.sub ?? ':';
  const isa = ['ISA', '00', ' '.repeat(10), '00', ' '.repeat(10), 'ZZ', 'EXAMPLE'.padEnd(15), 'ZZ', 'EXAMPLEPAYER'.padEnd(15), '261221', '0900', '^', '00501', '000000001', '0', 'T', c].join(e);
  const claim = (n, p, lines) => [`HL|${n + 1}|1|22|0`, 'SBR|P|18|||||||MC', `NM1|IL|1|SURNAME|GIVEN||||MI|${p}`, 'N3|1 EXAMPLE ST', 'DMG|D8|19500101|F', 'NM1|PR|2|EXAMPLE MEDICAID|||||PI|99999', ...(o.g2 === false ? [] : ['REF|G2|770011']), `CLM|C${n}|52|||12^B^1|Y|A|Y|Y`, 'HI|ABK^Z741', 'NM1|82|1|WORKER|SOME||||XX|1999999999', 'REF|G2|555', ...lines.flatMap((l, i) => [`LX|${i + 1}`, `SV1|HC^${l[0]}|52|${l[3] ?? 'UN'}|${l[1]}|||1`, `DTP|472|${l[2].includes('-') ? 'RD8' : 'D8'}|${l[2]}`])];
  return [isa, ...['GS|HC|A|B|20261221|0900|1|X|005010X222A1', 'ST|837|0001|005010X222A1', 'BHT|0019|00|1|20261221|0900|CH', 'NM1|41|2|EXAMPLE CARE|||||46|1', 'HL|1||20|1', 'NM1|85|2|EXAMPLE CARE|||||XX|1888888888', 'REF|EI|000000000', ...claim(1, '00418820', o.lines ?? [['T1019', 8, '20261214'], ['T1019^U2', 4, '20261215-20261216']]), ...claim(2, '00533107', [['S5130', 6, '20261214']]), 'SE|30|0001', 'GE|1|1', 'IEA|1|000000001'].map((s) => s.replace(/\|/g, e).replace(/\^/g, c))].join(t + (o.nl ?? '\n')) + t; };

test('reads lines, modifiers, date ranges and the right IDs', () => {
  const r = read837(sample()); assert.equal(r.error, ''); assert.deepEqual(r.items.map((c) => [c.claim, c.person, c.provider, c.service, c.from, c.to, c.units, c.amount]), [['C1-1', '00418820', '1888888888', 'T1019', '2026-12-14', '2026-12-14', 8, 52], ['C1-2', '00418820', '1888888888', 'T1019 U2', '2026-12-15', '2026-12-16', 4, 52], ['C2-1', '00533107', '1888888888', 'S5130', '2026-12-14', '2026-12-14', 6, 52]]);
  assert.deepEqual(read837(sample(), 'medicaid').items.map((c) => c.provider), ['770011', '770011', '770011']); assert.deepEqual(r.ids, { npi: ['1888888888'], medicaid: ['770011'] });
});
test('takes the separators from the file, with or without line breaks', () => { for (const o of [{ nl: '' }, { nl: '\r\n' }, { el: '|', end: '\n', nl: '', sub: '>' }]) assert.equal(read837(sample(o)).items.length, 3, JSON.stringify(o)); });
test('keeps no name, address, birth date or diagnosis', () => { assert.ok(!/SURNAME|GIVEN|EXAMPLE ST|19500101|Z741|1950/.test(JSON.stringify(read837(sample())))); });
test('lines it can\'t use are named, not dropped', () => {
  const r = read837(sample({ lines: [['T1019', 8, '20261214', 'MJ'], ['T1019', 2.5, '20261214'], ['T1019', 1, '20261399']] })); assert.deepEqual(r.bad.map((b) => [b.row, b.why]), [['claim C1, line 1', 'not billed in units'], ['claim C1, line 2', 'units not understood'], ['claim C1, line 3', 'date not understood']]); assert.equal(r.items.length, 1);
  assert.match(read837(sample({ g2: false }), 'medicaid').bad[0].why, /no Medicaid number/);
});
test('refuses other files', () => { assert.ok(!is837('Claim,Units')); assert.match(read837('ISA*00').error, /complete/); assert.match(read837(sample().replaceAll('X222A1', 'X223A2')).error, /not an 837P/); assert.match(read837(sample().replace('ST*837', 'ST*835')).error, /other than claims/); });
test('a claim file matches the visits, and problems are counted by caregiver', () => {
  const v = readVisits('Participant ID,Provider ID,Procedure,Modifier,Date,Start,End,Caregiver,Status,Manual edit\n00418820,770011,T1019,,12/14/2026,8:00 AM,10:00 AM,Tess,Verified,yes\n00418820,770011,T1019,U2,12/15/2026,8:00 AM,,Tess,Incomplete,\n00533107,770011,T1019,,12/14/2026,8:00 AM,9:30 AM,Omar,Verified,').items;
  const r = check(read837(sample(), 'medicaid').items, v); assert.deepEqual(r.results.map((x) => x.kind), ['ready', 'notVerified', 'service']);
  assert.deepEqual(byWorker(v, r.results), [{ worker: 'Tess', visits: 2, open: 1, edited: 1, held: 1 }, { worker: 'Omar', visits: 1, open: 0, edited: 0, held: 1 }]);
});
