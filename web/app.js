import { readClaims, readVisits, check, todo, KINDS, nextOf, rates, askWorker, unitsOf, usDay, time, GOAL, byWorker, keepsColumn, headerScore } from '../src/visits.js';
import { read837, is837 } from '../src/x12.js';
import { readFile, decode, toText } from '../src/files.js';

const $ = (s, root = document) => root.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = (n) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
let example = true; let texts = []; let claimFile = null; // what was read from an 837P file, without any names
const notes = (r, what) => (r.error ? (r.error === 'Nothing to read yet.' ? '' : `<p class="banner fail" style="margin-top:12px">${esc(r.error)}</p>`)
  : `<p class="note">${r.items.length} ${what} read.</p>${r.bad.length ? `<p class="banner unknown" style="margin-top:12px">${r.bad.length} left out: ${r.bad.slice(0, 5).map((b) => `${typeof b.row === 'number' ? `line ${b.row}` : esc(b.row)}, ${esc(b.why)}`).join('; ')}${r.bad.length > 5 ? '; and more' : ''}.</p>` : ''}`);
const line = (v) => `<strong>${usDay(v.date)}</strong>, ${v.start === null ? 'no start' : time(v.start)} to ${v.end === null ? 'no end' : time(v.end)}, participant ${esc(v.person)}, ${esc(v.service)}${v.worker ? `, ${esc(v.worker)}` : ''}`;
const button = (v) => { texts.push(askWorker(v)); return `<button data-text="${texts.length - 1}">Text ${esc(v.worker || 'the caregiver')}</button>`; };

function draw() {
  const visits = readVisits($('#t-visits').value), claims = claimFile ? fromFile(visits.items) : readClaims($('#t-claims').value); texts = [];
  $('#r-claims').innerHTML = notes(claims, claimFile ? 'claim lines' : 'claims'); $('#r-visits').innerHTML = notes(visits, 'visits');
  $('#example').hidden = !example;
  document.querySelector('main').classList.toggle('fresh', !example && !(claims.items.length && visits.items.length));
  const both = claims.items.length > 0 && !visits.error;
  const out = check(both ? claims.items : [], visits.items); const list = todo(out.results); const hold = list.filter((r) => KINDS[r.kind].hold);
  const priced = hold.filter((r) => r.amount !== null);
  const rate = rates(claims.items); const worth = (v) => unitsOf(v) * (rate.get(v.service) ?? 0);
  const unbilled = both ? out.unbilled.reduce((s, v) => s + worth(v), 0) : 0;
  $('#count').innerHTML = [[hold.length, 'to hold back'],
    ...(priced.length ? [[money(priced.reduce((s, r) => s + r.amount, 0)), 'in those claims']] : []),
    [out.results.length - list.length, 'match'], ...(unbilled ? [[money(unbilled), 'in visits not billed']] : []),
  ].map(([n, l]) => `<li><strong>${n}</strong>${l}</li>`).join('');
  $('#jobs').innerHTML = list.map((r) => { const k = KINDS[r.kind]; const ask = (r.waiting ?? []).slice(0, 3).map(button).join('');
    return `<li class="job"><h3>${esc(r.claim || `Line ${r.row}`)}<span class="tag ${k.tone}">${k.tag}</span></h3><p class="who">Participant ${esc(r.person)}, ${esc(r.service)}, ${usDay(r.from)}${r.to !== r.from ? ` to ${usDay(r.to)}` : ''}${r.amount !== null ? `, ${money(r.amount)}` : ''}</p><p>${esc(k.say(r))} ${esc(nextOf(r))}</p>${k.reason ? `<p class="who">Missouri's words: "${k.reason}"</p>` : ''}${ask ? `<div class="row">${ask}</div>` : ''}</li>`; }).join('')
    || `<li class="job"><p>${!claims.items.length ? 'Add your claims to start.' : !both ? 'Now add the visit records.' : 'Every claim matches its visits.'}</p></li>`;
  const value = (v) => (worth(v) ? `, about ${money(worth(v))} at your claim rates` : '');
  $('#unbilled').innerHTML = both
    ? out.unbilled.map((v) => `<div class="ask"><p>${line(v)}. ${plural(unitsOf(v), 'unit')}${value(v)}.</p></div>`).join('')
      || '<p class="note" style="margin:0">None.</p>'
    : '<p class="note" style="margin:0">Shown once both lists are in.</p>';
  $('#clash-box').hidden = !out.clashes.length;
  $('#clashes').innerHTML = out.clashes.map((c) => `<div class="ask"><p>${c.kind === 'worker' ? `${esc(c.a.worker)} is in two places at once.` : 'The same person has the same service twice at one time.'}<br>${line(c.a)}<br>${line(c.b)}</p></div>`).join('');
  $('#open-box').hidden = !both || !out.open.length;
  $('#open').innerHTML = out.open.map((v) => `<div class="ask"><p>${line(v)}. Status "${esc(v.statusText || 'blank')}".</p>${button(v)}</div>`).join('');
  const team = both ? byWorker(visits.items, out.results) : []; $('#worker-box').hidden = !team.length;
  $('#workers').innerHTML = team.map((w) => `<tr><td>${esc(w.worker)}</td><td>${w.visits}</td><td>${w.open}</td><td>${w.edited}</td><td>${w.held}</td></tr>`).join('');
  const e = out.edits;
  $('#edits').innerHTML = e.share === null || visits.has?.edited === undefined ? '<p class="note" style="margin:0">Add a column called "Manual edit" to see this.</p>' : `<p style="margin:0"><strong>${e.share}%</strong>, ${e.clean} of ${e.all} verified visits</p><div class="bar${e.share < GOAL ? ' low' : ''}"><i style="width:${e.share}%"></i><b style="left:${GOAL}%"></b></div><p class="bar-note"><span></span><span>Federal goal for states: ${GOAL}%</span></p>`;
}
/** A claim file can carry an NPI and a Medicaid number. The one your visit records use is the one to compare. */
function fromFile(visits) { const have = new Set(visits.map((v) => v.provider)); const { npi, medicaid } = claimFile; return !medicaid.error && medicaid.ids.medicaid.some((x) => have.has(x)) && !npi.ids.npi.some((x) => have.has(x)) ? medicaid : npi; }
function take837(text) { const npi = read837(text, 'npi'); claimFile = npi.error ? null : { npi, medicaid: read837(text, 'medicaid') }; $('#t-claims').value = ''; draw(); if (npi.error) $('#r-claims').innerHTML = notes(npi, ''); }
const start = () => { if (example) { example = false; claimFile = null; $('#t-claims').value = $('#t-visits').value = ''; } };
/** Pasting over the example clears the other half of it too, so that made-up visits never mix with real ones. */
function own(kind) { const v = $(`#t-${kind}`).value; if (example && !v.includes(EXAMPLE[kind].split('\n')[1])) { start(); $(`#t-${kind}`).value = v; } draw(); }
async function takeFile(kind, file) {
  try {
    if (file.size > 20 * 1024 * 1024) throw new Error('This file is over 20 MB. Export a shorter period.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes[0] === 0x49 && is837(decode(bytes.subarray(0, 200)))) { if (kind !== 'claims') throw new Error('This is a claim file. Add it under step 1.'); start(); take837(decode(bytes)); return; }
    const text = toText(await readFile(file.name, bytes), headerScore, keepsColumn); start(); if (kind === 'claims') claimFile = null; $(`#t-${kind}`).value = text; draw();
  } catch (e) { $(`#r-${kind}`).innerHTML = notes({ error: e.message }, ''); }
}
$('#t-claims').addEventListener('input', () => { claimFile = null; if (is837($('#t-claims').value)) { const s = $('#t-claims').value; if (example) start(); take837(s); } else own('claims'); });
$('#t-visits').addEventListener('input', () => own('visits'));
for (const k of ['claims', 'visits']) $(`#f-${k}`).addEventListener('change', async (e) => { const f = e.target.files[0]; if (f) await takeFile(k, f); e.target.value = ''; });
document.addEventListener('click', (e) => { const b = e.target.closest('[data-pick]'); if (b) $(`#f-${b.dataset.pick}`).click(); });
$('#new').addEventListener('click', () => { start(); draw(); $('#t-claims').focus(); });
document.addEventListener('click', (e) => { const b = e.target.closest('[data-text]'); if (b) { $('#dlg textarea').value = texts[b.dataset.text]; $('#dlg-copy').textContent = 'Copy'; $('#dlg').showModal(); } });
$('#dlg').addEventListener('click', async (e) => {
  if (e.target.closest('[data-close]')) $('#dlg').close();
  if (e.target.id === 'dlg-copy') { const t = $('#dlg textarea'); try { await navigator.clipboard.writeText(t.value); $('#dlg-copy').textContent = 'Copied'; } catch { t.select(); $('#dlg-copy').textContent = 'Press Ctrl+C'; } }
});
$('#t-claims').value = EXAMPLE.claims; $('#t-visits').value = EXAMPLE.visits; draw();
