// Reads claims from a standard US 837P file (X12 005010X222). Names, birth dates and addresses in it are never kept.
import { service } from './visits.js';

const plainId = (v) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const x12Day = (v) => (/^\d{8}$/.test(v) && !Number.isNaN(Date.parse(`${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6)}`)) ? `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6)}` : null);
export const is837 = (text) => /^\s*ISA/.test(text);

/** providerId: 'npi' takes the billing NPI, 'medicaid' the payer's own number for the provider, where the file has it. */
export function read837(text, providerId = 'npi') {
  const src = text.replace(/^\s+/, ''); const fail = (error) => ({ items: [], bad: [], error });
  if (!src.startsWith('ISA') || src.length < 106) return fail('This is not a complete claim file.');
  const el = src[3], sub = src[104], end = src[105]; // the file names its own separators at fixed places in its first line
  const segs = src.split(end).map((s) => s.trim().split(el)).filter((s) => s[0]);
  if (!segs.some((s) => s[0] === 'ST' && s[1] === '837')) return fail('This file holds something other than claims.');
  if (segs.some((s) => s[0] === 'GS' && !/X222/.test(s[8] ?? ''))) return fail('This is not an 837P professional claim file.');
  const items = [], bad = []; let npi = '', payerNo = '', person = '', loop = '', claim = null, line = null; const ids = { npi: new Set(), medicaid: new Set() };
  const close = () => { if (!line) return; const l = line; line = null; const where = `claim ${l.claim}, line ${l.no}`; const provider = providerId === 'medicaid' ? l.payerNo : l.npi;
    if (!l.unit) { bad.push({ row: where, why: 'not billed in units' }); return; }
    if (!Number.isInteger(l.units) || l.units < 1) { bad.push({ row: where, why: 'units not understood' }); return; } if (!l.from || l.to < l.from) { bad.push({ row: where, why: 'date not understood' }); return; }
    if (!l.person) { bad.push({ row: where, why: 'no participant ID' }); return; } if (!provider) { bad.push({ row: where, why: `no ${providerId === 'medicaid' ? 'Medicaid number' : 'NPI'} for the provider` }); return; }
    items.push({ claim: `${l.claim}-${l.no}`, person: l.person, provider, service: l.service, from: l.from, to: l.to, units: l.units, amount: l.amount, row: where }); };
  for (const s of segs) {
    const [tag] = s;
    if (tag === 'HL') { close(); claim = null; loop = s[3]; if (loop === '20') { npi = ''; payerNo = ''; person = ''; } if (loop === '22') person = ''; }
    else if (tag === 'NM1') { if (claim) { claim.at = s[1]; } else if (s[1] === '85') { npi = s[8] === 'XX' ? plainId(s[9]) : ''; loop = '85'; } else if (s[1] === 'IL') { person = plainId(s[9]); loop = 'IL'; } else if (s[1] === 'PR') loop = 'PR'; else loop = s[1]; }
    // The payer's number for the billing provider sits with the payer. A claim-level one belongs to the worker or site, so it is not used.
    else if (tag === 'REF' && s[1] === 'G2' && !claim && loop === 'PR') payerNo = plainId(s[2]);
    else if (tag === 'CLM') { close(); claim = { id: s[1], from: null, to: null, no: 0 }; }
    else if (tag === 'LX') { close(); if (claim) claim.no = s[1]; }
    else if (tag === 'SV1' && claim) { close(); const [kind, code, ...mods] = (s[1] ?? '').split(sub); line = { claim: claim.id, no: claim.no, person, npi, payerNo, service: kind === 'HC' ? service(code, mods.slice(0, 4).filter((m) => /^[A-Z0-9]{2}$/i.test(m)).join(' ')) : plainId(code), amount: s[2] === undefined || s[2] === '' ? null : Number(s[2]), unit: s[3] === 'UN', units: Number(s[4]), from: null, to: null }; if (npi) ids.npi.add(npi); if (payerNo) ids.medicaid.add(payerNo); }
    else if (tag === 'DTP' && s[1] === '472' && line) { const [a, b] = (s[3] ?? '').split('-'); line.from = x12Day(a ?? ''); line.to = s[2] === 'RD8' ? x12Day(b ?? '') : line.from; }
    else if (tag === 'SE') { close(); claim = null; }
  }
  close(); if (!items.length && !bad.length) return fail('No claim lines were found in this file.');
  return { items, bad, error: '', ids: { npi: [...ids.npi], medicaid: [...ids.medicaid] } };
}
