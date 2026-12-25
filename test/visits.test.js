import test from 'node:test';
import assert from 'node:assert/strict';
import { clock, time, day, service, readClaims, readVisits, unitsOf, check, todo, KINDS, nextOf, askWorker, leftover, rates } from '../src/visits.js';

const C = 'Claim,Participant ID,Provider ID,Procedure,Modifier,From,To,Units,Charge';
const V = 'Participant ID,Provider ID,Procedure,Modifier,Date,Start,End,Caregiver,Status,Edited,Reason code';
const run = (claims, visits) => { const c = readClaims(`${C}\n${claims}`), v = readVisits(`${V}\n${visits}`); for (const x of [c, v]) { assert.equal(x.error, ''); assert.deepEqual(x.bad, []); } return check(c.items, v.items); };
const kinds = (r) => r.results.map((x) => x.kind);
const visit = (o = {}) => { const x = { p: '00123456', pr: '900', c: 'T1019', m: '', d: '12/1/2026', s: '9:00 AM', e: '10:00 AM', w: 'Ann', st: 'Verified', ed: '', r: '', ...o }; return [x.p, x.pr, x.c, x.m, x.d, x.s, x.e, x.w, x.st, x.ed, x.r].join(','); };
const claim = (o = {}) => { const x = { n: 'A1', p: '00123456', pr: '900', c: 'T1019', m: '', f: '12/1/2026', t: '', u: 4, a: 25, ...o }; return [x.n, x.p, x.pr, x.c, x.m, x.f, x.t, x.u, x.a].join(','); };

test('times in several styles, and refuses bad ones', () => {
  assert.equal(clock('9:05 AM'), 545); assert.equal(clock('12:00 AM'), 0); assert.equal(clock('12:30 pm'), 750); assert.equal(clock('21:05'), 1265); assert.equal(clock('2026-12-01 08:15:00'), 495); assert.equal(clock('9:05a'), 545);
  for (const x of ['25:00', '13:00 PM', '9', '9:75', '']) assert.equal(clock(x), null, x);
  assert.equal(time(0), '12:00 AM'); assert.equal(time(750), '12:30 PM'); assert.equal(day('13/1/2026'), null);
});
test('units are whole 15 minutes in each visit, rounded down', () => {
  const m = (s, e) => unitsOf(readVisits(`${V}\n${visit({ s, e })}`).items[0]);
  assert.equal(m('9:00 AM', '9:14 AM'), 0); assert.equal(m('9:00 AM', '9:18 AM'), 1); assert.equal(m('9:00 AM', '9:30 AM'), 2); assert.equal(m('11:30 PM', '12:30 AM'), 4); assert.equal(m('9:00 AM', ''), 0); assert.equal(m('9:00 AM', '9:00 AM'), 0);
});
test('a matching claim is ready, with modifiers in any order', () => {
  assert.deepEqual(kinds(run(claim({ m: 'U2 U1' }), visit({ m: 'U1:U2' }))), ['ready']); assert.equal(service('t1019', ''), 'T1019');
});
test('a modifier written in the procedure cell still matches', () => {
  for (const c of ['T1019:U4', 'T1019-U4', 'T1019 U4']) assert.deepEqual(kinds(run(claim({ m: 'U4' }), visit({ c }))), ['ready'], c);
  assert.equal(service('T1019:U4', 'U1'), 'T1019 U1 U4'); assert.equal(service('T-1019', ''), 'T1019');
});
test('column names below a title are found', () => {
  const v = readVisits(`Visit export\nDecember 2026\n${V}\n${visit()}`); assert.equal(v.error, ''); assert.deepEqual(v.items.map((x) => x.row), [4]);
});
test('unbilled units are valued at the median charge per unit in the claims', () => {
  const lines = [claim({ a: 24 }), claim({ n: 'A2', a: 28 }), claim({ n: 'A3', u: 2, a: 20 }), claim({ n: 'A4', c: 'S5130', a: '' })];
  assert.deepEqual([...rates(readClaims([C, ...lines].join('\n')).items)], [['T1019', 7]]);
});
test('several visits on a day, and a claim over several days, add up', () => {
  assert.deepEqual(kinds(run(claim({ u: 8 }), `${visit()}\n${visit({ s: '1:00 PM', e: '2:00 PM' })}`)), ['ready']);
  assert.deepEqual(kinds(run(claim({ t: '12/3/2026', u: 8 }), `${visit()}\n${visit({ d: '12/3/2026' })}`)), ['ready']);
});
test('no visit, not verified, no end time', () => {
  assert.deepEqual(kinds(run(claim(), visit({ p: '99999999' }))), ['none']);
  assert.deepEqual(kinds(run(claim(), visit({ st: 'Incomplete' }))), ['notVerified']);
  const r = run(claim(), visit({ e: '', st: 'Incomplete' })); assert.match(KINDS.notVerified.say(r.results[0]), /no end time/);
  assert.deepEqual(kinds(run(claim(), visit({ st: 'Not verified' }))), ['notVerified']);
});
test('an unverified extra visit does not block a claim that is already covered', () => {
  assert.deepEqual(kinds(run(claim(), `${visit()}\n${visit({ s: '1:00 PM', e: '', st: 'Incomplete' })}`)), ['ready']);
});
test('one wrong field is named', () => {
  assert.deepEqual(kinds(run(claim(), visit({ c: 'S5130' }))), ['service']); assert.deepEqual(kinds(run(claim(), visit({ m: 'U1' }))), ['service']);
  assert.deepEqual(kinds(run(claim(), visit({ pr: '901' }))), ['provider']); assert.deepEqual(kinds(run(claim(), visit({ d: '12/2/2026' }))), ['date']);
  assert.deepEqual(kinds(run(claim(), visit({ p: '00123465' }))), ['person']);
  const z = run(claim({ p: '123456' }), visit()); assert.equal(z.results[0].kind, 'person'); assert.match(KINDS.person.say(z.results[0]), /zeros/);
});
test('a visit that another claim uses is never offered as the near one', () => {
  assert.deepEqual(kinds(run(`${claim()}\n${claim({ n: 'A2', f: '12/2/2026' })}`, visit())), ['ready', 'none']);
});
test('too many units, with and without leftover minutes', () => {
  let r = run(claim({ u: 5 }), visit({ e: '10:10 AM' })); assert.equal(r.results[0].kind, 'units'); assert.equal(r.results[0].spare, 10); assert.match(nextOf(r.results[0]), /^Bill 4 units/);
  r = run(claim({ u: 5 }), `${visit({ e: '10:10 AM' })}\n${visit({ d: '12/8/2026', e: '10:08 AM' })}`); assert.equal(r.results[0].spare, 18); assert.match(nextOf(r.results[0]), /may cover 1 unit\./);
});
test('leftover minutes stop at the month and are used up by accrued visits', () => {
  const v = readVisits(`${V}\n${visit({ e: '10:14 AM' })}\n${visit({ d: '11/30/2026', e: '10:14 AM' })}\n${visit({ d: '12/2/2026', e: '10:14 AM' })}\n${visit({ d: '12/3/2026', s: '8:00 AM', e: '8:15 AM', r: '280', ed: 'manual' })}`).items;
  assert.equal(leftover(readClaims(`${C}\n${claim()}`).items[0], v), 13);
});
test('an accrued minutes visit counts for its own claim', () => {
  assert.deepEqual(kinds(run(claim({ f: '12/3/2026', u: 1 }), visit({ d: '12/3/2026', s: '8:00 AM', e: '8:15 AM', r: '280' }))), ['ready']);
});
test('two claims on one visit are caught, two halves of it are not', () => {
  assert.deepEqual(kinds(run(`${claim()}\n${claim({ n: 'A2' })}`, visit())), ['double', 'double']);
  assert.deepEqual(kinds(run(`${claim({ u: 2 })}\n${claim({ n: 'A2', u: 2 })}`, visit())), ['ready', 'ready']);
  assert.deepEqual(kinds(run(`${claim({ t: '12/3/2026', u: 8 })}\n${claim({ n: 'A2', f: '12/3/2026' })}`, `${visit()}\n${visit({ d: '12/3/2026' })}`)), ['double', 'double']);
});
test('billing less than recorded is a softer flag', () => {
  const r = run(claim({ u: 3 }), visit()); assert.deepEqual(kinds(r), ['under']); assert.equal(KINDS.under.hold, false);
});
test('verified visits nobody billed are listed, and near ones are not repeated', () => {
  const r = run(claim(), `${visit()}\n${visit({ d: '12/9/2026' })}\n${visit({ d: '12/10/2026', st: 'Incomplete' })}`); assert.deepEqual(r.unbilled.map((v) => v.date), ['2026-12-09']); assert.deepEqual(r.open.map((v) => v.date), ['2026-12-10']);
  assert.equal(run(claim(), visit({ c: 'S5130' })).unbilled.length, 0);
});
test('one worker in two places, also past midnight, and no clash when visits only touch', () => {
  assert.equal(run(claim(), `${visit()}\n${visit({ p: '00777777', s: '9:59 AM', e: '11:00 AM' })}`).clashes.length, 1);
  assert.equal(run(claim(), `${visit()}\n${visit({ p: '00777777', s: '10:00 AM', e: '11:00 AM' })}`).clashes.length, 0);
  assert.equal(run(claim(), `${visit({ s: '11:00 PM', e: '1:00 AM' })}\n${visit({ p: '00777777', d: '12/2/2026', s: '12:30 AM', e: '2:00 AM' })}`).clashes[0].kind, 'worker');
});
test('manual edit share leaves out accrued visits and never rounds up to the goal', () => {
  const many = Array.from({ length: 21 }, (_, i) => visit({ d: `12/${i + 1}/2026`, ed: i < 2 ? 'Yes' : '' })).join('\n');
  const r = run(claim(), `${many}\n${visit({ d: '12/30/2026', s: '8:00 AM', e: '8:15 AM', r: '280', ed: 'manual' })}`); assert.deepEqual(r.edits, { all: 21, clean: 19, share: 90.4 });
});
test('bad rows and missing columns are said out loud', () => {
  const c = readClaims(`${C}\n${claim({ u: 2.5 })}\n${claim({ f: '13/1/2026' })}\n${claim({ t: '11/1/2026' })}`); assert.deepEqual(c.bad.map((b) => [b.row, b.why]), [[2, 'units not understood'], [3, 'date not understood'], [4, 'date not understood']]);
  assert.match(readVisits('Client,Date\n1,2').error, /provider ID, procedure code, start, end, status/);
});
test('the text to a worker holds no ID, service or name of the person', () => {
  const v = readVisits(`${V}\n${visit({ e: '', st: 'Incomplete', w: 'Ann Lee' })}`).items[0]; const t = askWorker(v); assert.match(t, /Hi Ann, your visit on 12\/1\/2026 that began at 9:00 AM has no end time/); assert.ok(!/123456|T1019|900/.test(t));
});
test('problems come before soft flags, oldest first', () => {
  const r = run(`${claim({ u: 3 })}\n${claim({ n: 'A2', f: '12/5/2026' })}\n${claim({ n: 'A3', f: '12/3/2026' })}`, visit()); assert.deepEqual(todo(r.results).map((x) => x.claim), ['A3', 'A2', 'A1']);
});
