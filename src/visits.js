// Compares home care claims with the visit records a state holds, using Missouri's published reasons for a refusal.

const DAY = 86400000;
export const UNIT = 15;
export const GOAL = 95; // share of visits with no manual edit that the federal agency aims for
const ACCRUED = '280'; // Missouri's reason code for a visit made of leftover minutes

export function splitRows(text) {
  const src = String(text ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const first = src.split('\n').find((l) => l.trim()) ?? '';
  const sep = first.includes('\t') ? '\t' : ',';
  const rows = []; let row = [], cell = '', quoted = false;
  const endRow = () => { row.push(cell.trim()); cell = ''; if (row.some(Boolean)) rows.push(row); row = []; };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) { if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
    else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; }
    else if (c === sep) { row.push(cell.trim()); cell = ''; }
    else if (c === '\n') endRow();
    else cell += c;
  }
  endRow();
  return { rows, unclosed: quoted };
}
export function day(v) {
  const s = String(v ?? '').trim().replace(/[T ]\d{1,2}:.*$/, ''); let y, m, d, x;
  if (/^\d{5}(\.\d+)?$/.test(s)) { const n = Math.floor(Number(s)); return n >= 36526 && n < 73051 ? new Date((n - 25569) * DAY).toISOString().slice(0, 10) : null; } // a date cell from Excel
  if ((x = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s))) [, y, m, d] = x;
  else if ((x = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})$/.exec(s))) { [, m, d, y] = x; if (y.length === 2) y = `20${y}`; }
  else return null;
  const t = new Date(Date.UTC(+y, m - 1, +d));
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === +d ? t.toISOString().slice(0, 10) : null;
}
export const addDays = (a, n) => new Date(Date.parse(a) + n * DAY).toISOString().slice(0, 10);
export const usDay = (d) => { const [y, m, x] = d.split('-'); return `${+m}/${+x}/${y}`; };

// Minutes after midnight for 9:05, 09:05, 9:05 AM or 21:05. Null when unsure.
export function clock(v) {
  const f = /^\s*(?:0|\d{5})?(\.\d+)\s*$/.exec(String(v ?? '')); if (f) return Math.round(Number(`0${f[1]}`) * 1440) % 1440; // a time cell from Excel is a part of a day
  const x = /^(?:.*[T ])?(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap])?\.?m?\.?$/i.exec(String(v ?? '').trim()); if (!x) return null;
  let h = +x[1]; const m = +x[2]; if (m > 59) return null;
  if (x[3]) { if (h < 1 || h > 12) return null; h = (h % 12) + (x[3].toLowerCase() === 'p' ? 12 : 0); } else if (h > 23) return null;
  return h * 60 + m;
}
export const time = (m) => `${((Math.floor(m / 60) % 24) + 11) % 12 + 1}:${String(m % 60).padStart(2, '0')} ${Math.floor(m / 60) % 24 < 12 ? 'AM' : 'PM'}`;
const id = (v) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const mods = (v) => String(v ?? '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean).sort().join(' ');
// A modifier can share the cell with the code: "T1019:U4", "T1019-U4" and "T1019 U4" are T1019 with U4.
export function service(code, m) {
  const [head, ...tail] = String(code ?? '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
  const split = tail.length > 0 && tail.every((x) => x.length === 2);
  return [split ? head : id(code), mods(`${split ? tail.join(' ') : ''} ${m ?? ''}`)].filter(Boolean).join(' ');
}

const NAMES = {
  claim: ['claim', 'claim id', 'claim number', 'claim no', 'icn', 'line'],
  person: ['participant id', 'participant', 'participant dcn', 'dcn', 'member id', 'client id', 'client', 'medicaid id', 'client medicaid id'],
  provider: ['provider id', 'provider', 'provider medicaid id', 'npi'],
  code: ['procedure', 'procedure code', 'service code', 'service', 'code', 'hcpcs'],
  mods: ['modifier', 'modifiers', 'mod', 'mods'],
  from: ['date of service', 'service date', 'from date', 'from', 'date', 'visit date', 'dos'],
  to: ['to date', 'to', 'through', 'end date'],
  units: ['units', 'billed units', 'quantity'],
  amount: ['charge', 'charges', 'amount', 'billed amount'],
  start: ['start', 'start time', 'time in', 'clock in', 'call in', 'adjusted in'],
  end: ['end', 'end time', 'time out', 'clock out', 'call out', 'adjusted out'],
  worker: ['worker', 'caregiver', 'employee', 'employee name', 'aide'],
  status: ['status', 'visit status'],
  edited: ['manual', 'manual edit', 'edited', 'manually edited', 'entry', 'call type'],
  reason: ['reason code', 'reason'],
};
const clean = (h) => h.toLowerCase().replace(/[._:#]/g, ' ').replace(/\s+/g, ' ').trim();
const SAY = { person: 'participant ID', provider: 'provider ID', code: 'procedure code', from: 'date', units: 'units', start: 'start', end: 'end', status: 'status' };
function readList(text, wanted, needed, build) {
  const { rows, unclosed } = splitRows(text);
  if (!rows.length) return { items: [], bad: [], error: 'Nothing to read yet.' };
  if (unclosed) return { items: [], bad: [], error: 'A quote mark is opened and never closed, so the rows can\'t be told apart.' };
  // A report can have a title or a date range above its column names.
  const top = rows.slice(0, 30).reduce((best, r, i) => (headerScore(r) > headerScore(rows[best]) ? i : best), 0);
  const h = rows[top].map(clean), at = {}, used = new Set();
  for (const k of wanted) for (const n of NAMES[k]) { const i = h.findIndex((x, j) => x === n && !used.has(j)); if (i >= 0) { at[k] = i; used.add(i); break; } }
  const missing = needed.filter((k) => at[k] === undefined);
  if (missing.length) return { items: [], bad: [], error: `The first line must name the columns. Missing: ${missing.map((k) => SAY[k]).join(', ')}.` };
  const items = [], bad = [];
  rows.slice(top + 1).forEach((r, i) => {
    const out = build((k) => (at[k] === undefined ? '' : r[at[k]] ?? '')); const row = top + i + 2;
    if (typeof out === 'string') bad.push({ row, why: out }); else items.push({ ...out, row });
  });
  return { items, bad, error: '', has: at };
}

export const readClaims = (text) => readList(text, ['claim', 'person', 'provider', 'code', 'mods', 'from', 'to', 'units', 'amount'], ['person', 'provider', 'code', 'from', 'units'], (get) => {
  const from = day(get('from')); const to = get('to') ? day(get('to')) : from; const units = Number(get('units') || NaN);
  if (!id(get('person'))) return 'no participant ID'; if (!id(get('provider'))) return 'no provider ID'; if (!id(get('code'))) return 'no procedure code';
  if (!from || !to || to < from) return 'date not understood'; if (!Number.isInteger(units) || units < 1) return 'units not understood';
  const amount = get('amount') ? Number(get('amount').replace(/[$,\s]/g, '')) : null; if (Number.isNaN(amount)) return 'amount not understood';
  return { claim: get('claim'), person: id(get('person')), provider: id(get('provider')), service: service(get('code'), get('mods')), from, to, units, amount };
});

const YES = /^(y|yes|true|1|manual|edited|manual entry|manual edit)$/i;
export const readVisits = (text) => readList(text, ['person', 'provider', 'code', 'mods', 'from', 'start', 'end', 'worker', 'status', 'edited', 'reason'], ['person', 'provider', 'code', 'from', 'start', 'end', 'status'], (get) => {
  const date = day(get('from')); if (!id(get('person'))) return 'no participant ID'; if (!id(get('provider'))) return 'no provider ID'; if (!id(get('code'))) return 'no procedure code'; if (!date) return 'date not understood';
  const start = get('start') ? clock(get('start')) : null, end = get('end') ? clock(get('end')) : null;
  if ((get('start') && start === null) || (get('end') && end === null)) return 'time not understood';
  // An end before the start means the visit ran past midnight. Equal times are no visit at all.
  const minutes = start === null || end === null ? null : (end - start + 1440) % 1440;
  return { person: id(get('person')), provider: id(get('provider')), service: service(get('code'), get('mods')), date, start, end, minutes, worker: get('worker'), statusText: get('status'), verified: /^verified$/i.test(get('status').trim()), edited: YES.test(get('edited').trim()), accrued: id(get('reason')) === ACCRUED };
});

export const unitsOf = (v) => (v.minutes === null ? 0 : Math.floor(v.minutes / UNIT));

export function nearly(a, b) {
  if (a === b || Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 4) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  let j = 0; while (j < Math.min(a.length, b.length) - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  const x = a.slice(i, a.length - j), y = b.slice(i, b.length - j);
  return (x.length <= 1 && y.length <= 1) || (x.length === 2 && y.length === 2 && x[0] === y[1] && x[1] === y[0]);
}
const bare = (s) => s.replace(/^0+/, '');

export function check(claims, visits) {
  const groups = new Map();
  claims.forEach((c, i) => { const k = [c.person, c.provider, c.service].join('|'); groups.set(k, [...(groups.get(k) ?? []), i]); });
  const inRange = (v, c) => v.date >= c.from && v.date <= c.to;
  const exact = (v, c) => v.person === c.person && v.provider === c.provider && v.service === c.service && inRange(v, c);
  const claimed = new Set(); visits.forEach((v, j) => { if (claims.some((c) => exact(v, c))) claimed.add(j); });
  const results = new Array(claims.length);

  for (const list of groups.values()) {
    // Claim lines whose dates touch share the same visits, so they are added up together.
    const sorted = [...list].sort((a, b) => claims[a].from.localeCompare(claims[b].from)); const clusters = [];
    for (const i of sorted) { const last = clusters.at(-1); if (last && claims[i].from <= last.to) { last.ids.push(i); if (claims[i].to > last.to) last.to = claims[i].to; } else clusters.push({ ids: [i], from: claims[i].from, to: claims[i].to }); }
    for (const g of clusters) {
      const c0 = claims[g.ids[0]]; const range = { ...c0, from: g.from, to: g.to };
      const hits = visits.filter((v) => exact(v, range)); const good = hits.filter((v) => v.verified);
      const got = good.reduce((s, v) => s + unitsOf(v), 0); const asked = g.ids.reduce((s, i) => s + claims[i].units, 0);
      const waiting = hits.filter((v) => !v.verified);
      for (const i of g.ids) results[i] = { ...claims[i], got, asked, visits: hits, ...judge(claims[i], { got, asked, good, waiting, shared: g.ids.length > 1 }, visits, claimed) };
    }
  }
  const unbilled = visits.filter((v, j) => v.verified && unitsOf(v) && !claimed.has(j) && !results.some((r) => r.near?.includes(v)));
  return { results, unbilled, open: visits.filter((v) => !v.verified && !results.some((r) => r.visits.includes(v))), clashes: clashes(visits), edits: edits(visits) };
}

function judge(c, g, visits, claimed) {
  if (g.good.length || g.waiting.length) {
    if (g.got === g.asked) return { kind: 'ready' };
    if (g.got > g.asked) return { kind: 'under' };
    if (g.shared && g.got >= c.units) return { kind: 'double' };
    if (g.waiting.length) return { kind: 'notVerified', waiting: g.waiting };
    return { kind: 'units', spare: leftover(c, visits) };
  }
  // No visit fits. Look for one that misses on exactly one field and that no other claim uses.
  const free = visits.filter((v, j) => !claimed.has(j)); const inDates = (v) => v.date >= c.from && v.date <= c.to;
  const tries = [
    ['service', (v) => v.person === c.person && v.provider === c.provider && inDates(v)],
    ['provider', (v) => v.person === c.person && v.service === c.service && inDates(v)],
    ['person', (v) => (bare(v.person) === bare(c.person) || nearly(v.person, c.person)) && v.provider === c.provider && v.service === c.service && inDates(v)],
    ['date', (v) => v.person === c.person && v.provider === c.provider && v.service === c.service && (v.date === addDays(c.from, -1) || v.date === addDays(c.to, 1))],
  ];
  for (const [kind, fits] of tries) { const near = free.filter(fits); if (near.length) return { kind, near }; }
  return { kind: 'none' };
}

// Minutes under a full unit that are left in the same month and could be put on one accrued minutes visit.
export function leftover(c, visits) {
  const same = visits.filter((v) => v.verified && v.person === c.person && v.provider === c.provider && v.service === c.service && v.date.slice(0, 7) === c.from.slice(0, 7) && v.minutes !== null);
  const left = same.filter((v) => !v.accrued).reduce((s, v) => s + (v.minutes % UNIT), 0);
  return Math.max(0, left - same.filter((v) => v.accrued).reduce((s, v) => s + v.minutes, 0));
}

function clashes(visits) {
  const real = visits.filter((v) => v.minutes && !v.accrued).map((v) => { const at = Date.parse(v.date) / 60000 + v.start; return { v, at, to: at + v.minutes }; }).sort((a, b) => a.at - b.at); const out = [];
  real.forEach((a, i) => { for (let j = i + 1; j < real.length && real[j].at < a.to; j++) { const b = real[j];
    if (a.v.worker && a.v.worker === b.v.worker) out.push({ kind: 'worker', a: a.v, b: b.v });
    else if (a.v.person === b.v.person && a.v.service === b.v.service) out.push({ kind: 'person', a: a.v, b: b.v }); } });
  return out;
}
function edits(visits) { const v = visits.filter((x) => x.verified && !x.accrued); return { all: v.length, clean: v.filter((x) => !x.edited).length, share: v.length ? Math.floor((1000 * v.filter((x) => !x.edited).length) / v.length) / 10 : null }; }

const u = (n) => `${n} unit${n === 1 ? '' : 's'}`;
const NOT_FOUND = 'Verified Visit not found for the procedure code and date range';
const dates = (l) => [...new Set(l.map((v) => usDay(v.date)))].join(', ');
export const KINDS = {
  none: { order: 1, hold: true, tag: 'No visit', tone: 'fail', reason: NOT_FOUND, say: () => 'There is no visit record for this person, service and date.', next: 'Check that the visit happened and was sent. If it did not happen, don\'t bill it.' },
  notVerified: { order: 1, hold: true, tag: 'Not verified', tone: 'fail', reason: NOT_FOUND, say: (r) => `Verified visits cover ${r.got} of ${u(r.asked)}. ${r.waiting.length === 1 ? 'One visit is' : `${r.waiting.length} visits are`} not verified: ${r.waiting.map((v) => `${usDay(v.date)} ("${v.statusText || 'blank'}"${v.minutes === null ? `, no ${v.start === null ? 'start' : 'end'} time` : ''})`).join(', ')}.`, next: 'Clear the visit, wait until it shows as verified, then bill.' },
  service: { order: 1, hold: true, tag: 'Different service', tone: 'fail', reason: NOT_FOUND, say: (r) => `The claim says ${r.service}. The visit on ${dates(r.near)} says ${[...new Set(r.near.map((v) => v.service))].join(' and ')}.`, next: 'Correct whichever one is wrong.' },
  provider: { order: 1, hold: true, tag: 'Provider ID', tone: 'fail', reason: 'Provider ID does not match', say: (r) => `The visit is under provider ${r.near[0].provider}, and the claim is under ${r.provider}.`, next: 'Bill under the ID that holds the visit, or have it moved.' },
  person: { order: 1, hold: true, tag: 'Participant ID', tone: 'fail', reason: 'Participant DCN does not match', say: (r) => `The claim has ${r.person}. A visit that otherwise fits has ${r.near[0].person}.${bare(r.person) === bare(r.near[0].person) ? ' Only the zeros in front differ, which a spreadsheet can remove.' : ''}`, next: 'Check the ID on the person\'s card.' },
  date: { order: 1, hold: true, tag: 'Different date', tone: 'fail', reason: NOT_FOUND, say: (r) => `The nearest visit is on ${dates(r.near)}.`, next: 'Check the date. A visit counts for the day it started.' },
  units: { order: 1, hold: true, tag: 'Too many units', tone: 'fail', reason: 'Unmatched Units', say: (r) => `The claims ask for ${u(r.asked)}. The verified visits hold ${r.got}, counting only full 15 minutes in each visit.`, next: (r) => (r.spare >= UNIT ? `${r.spare} leftover minutes are free this month. An accrued minutes visit may cover ${u(Math.min(r.asked - r.got, Math.floor(r.spare / UNIT)))}. Otherwise bill ${u(r.got)}.` : `Bill ${u(r.got)}, unless a visit time is wrong.`) },
  double: { order: 1, hold: true, tag: 'Billed twice?', tone: 'fail', reason: 'Unmatched Units', say: (r) => `Two or more claims share these visits. Together they ask for ${u(r.asked)}, and the visits hold ${r.got}.`, next: 'Remove the extra claim.' },
  under: { order: 2, hold: false, tag: 'Bills too little', tone: 'unknown', reason: '', say: (r) => `The visits hold ${u(r.got)}, and the claims ask for ${r.asked}.`, next: 'Check the units. State pages differ on whether a lower number passes.' },
  ready: { order: 3, hold: false, tag: 'Matches', tone: 'pass', reason: '', say: (r) => `${u(r.got)} verified.`, next: '' },
};
/** What each service is billed per unit in these claims (the median), to put a dollar value on unbilled units. */
export function rates(claims) {
  const per = new Map();
  for (const c of claims) if (c.amount > 0) per.set(c.service, [...(per.get(c.service) ?? []), c.amount / c.units]);
  return new Map([...per].map(([s, l]) => { l.sort((a, b) => a - b); return [s, (l[(l.length - 1) >> 1] + l[l.length >> 1]) / 2]; }));
}
export const nextOf = (r) => { const n = KINDS[r.kind].next; return typeof n === 'function' ? n(r) : n; };
export const todo = (results) => results.filter((r) => r.kind !== 'ready').sort((a, b) => KINDS[a.kind].order - KINDS[b.kind].order || a.from.localeCompare(b.from) || (b.amount ?? 0) - (a.amount ?? 0));

// Kept free of names, IDs and services, because a text can be read by anyone holding the phone.
export function askWorker(v) {
  const what = v.start === null ? 'no start time' : v.end === null ? 'no end time' : 'a time that needs checking';
  return `Hi${v.worker ? ` ${v.worker.split(/[ ,]+/)[0]}` : ''}, your visit on ${usDay(v.date)}${v.start !== null ? ` that began at ${time(v.start)}` : ''} has ${what}. Please call the office today with the right time. Don't text any details about the person you visited.`;
}

/** Whose visits cause the held claims, so that training goes to the right place. */
export function byWorker(visits, results) {
  const map = new Map(); const get = (n) => { const k = n || 'No name given'; if (!map.has(k)) map.set(k, { worker: k, visits: 0, open: 0, edited: 0, held: 0 }); return map.get(k); };
  for (const v of visits) { if (v.accrued) continue; const w = get(v.worker); w.visits++; if (!v.verified) w.open++; if (v.edited) w.edited++; }
  for (const r of results) if (KINDS[r.kind].hold) for (const n of new Set([...(r.waiting ?? []), ...(r.near ?? [])].map((v) => v.worker))) get(n).held++;
  return [...map.values()].filter((w) => w.open || w.held || w.edited).sort((a, b) => b.held - a.held || b.open - a.open || b.edited - a.edited || a.worker.localeCompare(b.worker));
}

const KNOWN = new Set(Object.values(NAMES).flat());
export const keepsColumn = (h) => KNOWN.has(clean(String(h ?? '')));
export const headerScore = (row) => new Set(row.map((c) => clean(String(c ?? ''))).filter((c) => KNOWN.has(c))).size;
