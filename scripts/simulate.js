// Makes up agencies with known billing mistakes and counts how many are found. No real person or visit is in here.
import { check, unitsOf, KINDS } from '../src/visits.js';
function rng(seed) { let s = seed; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const score = {}; let clean = 0, held = 0;
for (let s = 1; s <= 300; s++) {
  const r = rng(s); const claims = [], visits = [], truth = [];
  for (let p = 0; p < 20; p++) for (let d = 1; d <= 20; d++) {
    if (r() < 0.35) continue;
    const base = { person: String(10000000 + s * 1000 + p * 37), provider: '900', service: r() < 0.7 ? 'T1019' : 'S5130 U2' }; const date = `2026-12-${String(d).padStart(2, '0')}`;
    const start = 420 + Math.floor(r() * 500), minutes = 30 + Math.floor(r() * 180);
    const v = { ...base, date, start, end: start + minutes, minutes, worker: `W${p}`, statusText: 'Verified', verified: true, edited: false, accrued: false };
    const c = { claim: `${p}-${d}`, ...base, from: date, to: date, units: unitsOf(v), amount: null }; let t = 'ready'; const roll = r();
    if (roll < 0.02) t = 'none'; else if (roll < 0.05) { v.verified = false; v.statusText = 'Incomplete'; t = 'notVerified'; } else if (roll < 0.07) { c.units += 1; t = 'units'; } else if (roll < 0.09) { v.service = v.service === 'T1019' ? 'S5130 U2' : 'T1019'; t = 'service'; } else if (roll < 0.1) { v.provider = '901'; t = 'provider'; } else if (roll < 0.11) { c.units -= 1; t = 'under'; }
    if (t !== 'none') visits.push(v); claims.push(c); truth.push(t);
  }
  check(claims, visits).results.forEach((x, i) => { const t = truth[i]; if (t === 'ready') { clean++; if (x.kind !== 'ready') held++; return; } score[t] ??= [0, 0, 0]; score[t][0]++; if (x.kind !== 'ready') score[t][1]++; if (x.kind === t) score[t][2]++; });
}
console.log('300 made-up agencies');
for (const [k, [all, found, named]] of Object.entries(score)) console.log(`  ${KINDS[k].tag.padEnd(18)} found ${(100 * found / all).toFixed(1)}%, named right ${(100 * named / all).toFixed(1)}% of ${all}`);
console.log(`  good claims held by mistake: ${held} of ${clean}`);
