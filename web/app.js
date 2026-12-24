import { readClaims, readVisits, check, todo, KINDS, nextOf, askWorker, unitsOf, usDay, time, GOAL } from '../src/visits.js';

const $ = (s, root = document) => root.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = (n) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
let example = true; let texts = [];
const notes = (r, what) => (r.error ? (r.error === 'Nothing to read yet.' ? '' : `<p class="banner fail" style="margin-top:12px">${esc(r.error)}</p>`)
  : `<p class="note">${r.items.length} ${what} read.</p>${r.bad.length ? `<p class="banner unknown" style="margin-top:12px">${r.bad.length} left out: ${r.bad.slice(0, 5).map((b) => `line ${b.row}, ${esc(b.why)}`).join('; ')}${r.bad.length > 5 ? '; and more' : ''}.</p>` : ''}`);
const line = (v) => `<strong>${usDay(v.date)}</strong>, ${v.start === null ? 'no start' : time(v.start)} to ${v.end === null ? 'no end' : time(v.end)}, participant ${esc(v.person)}, ${esc(v.service)}${v.worker ? `, ${esc(v.worker)}` : ''}`;
const button = (v) => { texts.push(askWorker(v)); return `<button data-text="${texts.length - 1}">Text ${esc(v.worker || 'the caregiver')}</button>`; };

function draw() {
  const claims = readClaims($('#t-claims').value), visits = readVisits($('#t-visits').value); texts = [];
  $('#r-claims').innerHTML = notes(claims, 'claims'); $('#r-visits').innerHTML = notes(visits, 'visits');
  $('#example').hidden = !example;
  const both = claims.items.length > 0 && !visits.error;
  const out = check(both ? claims.items : [], visits.items); const list = todo(out.results); const hold = list.filter((r) => KINDS[r.kind].hold);
  const priced = hold.filter((r) => r.amount !== null);
  $('#count').innerHTML = [[hold.length, 'to hold back'], ...(priced.length ? [[money(priced.reduce((s, r) => s + r.amount, 0)), 'in those claims']] : []), [out.results.length - list.length, 'match']].map(([n, l]) => `<li><strong>${n}</strong>${l}</li>`).join('');
  $('#jobs').innerHTML = list.map((r) => { const k = KINDS[r.kind]; const ask = (r.waiting ?? []).slice(0, 3).map(button).join('');
    return `<li class="job"><h3>${esc(r.claim || `Line ${r.row}`)}<span class="tag ${k.tone}">${k.tag}</span></h3><p class="who">Participant ${esc(r.person)}, ${esc(r.service)}, ${usDay(r.from)}${r.to !== r.from ? ` to ${usDay(r.to)}` : ''}${r.amount !== null ? `, ${money(r.amount)}` : ''}</p><p>${esc(k.say(r))} ${esc(nextOf(r))}</p>${k.reason ? `<p class="who">Missouri's words: "${k.reason}"</p>` : ''}${ask ? `<div class="row">${ask}</div>` : ''}</li>`; }).join('')
    || `<li class="job"><p>${!claims.items.length ? 'Paste your claims to start.' : !both ? 'Now paste the visit records.' : 'Every claim matches its visits.'}</p></li>`;
  $('#unbilled').innerHTML = both ? out.unbilled.map((v) => `<div class="ask"><p>${line(v)}. ${plural(unitsOf(v), 'unit')}.</p></div>`).join('') || '<p class="note" style="margin:0">None.</p>' : '<p class="note" style="margin:0">Shown once both lists are in.</p>';
  $('#clash-box').hidden = !out.clashes.length;
  $('#clashes').innerHTML = out.clashes.map((c) => `<div class="ask"><p>${c.kind === 'worker' ? `${esc(c.a.worker)} is in two places at once.` : 'The same person has the same service twice at one time.'}<br>${line(c.a)}<br>${line(c.b)}</p></div>`).join('');
  $('#open-box').hidden = !both || !out.open.length;
  $('#open').innerHTML = out.open.map((v) => `<div class="ask"><p>${line(v)}. Status "${esc(v.statusText || 'blank')}".</p>${button(v)}</div>`).join('');
  const e = out.edits;
  $('#edits').innerHTML = e.share === null || visits.has?.edited === undefined ? '<p class="note" style="margin:0">Add a column called "Manual edit" to see this.</p>' : `<p style="margin:0"><strong>${e.share}%</strong>, ${e.clean} of ${e.all} verified visits</p><div class="bar${e.share < GOAL ? ' low' : ''}"><i style="width:${e.share}%"></i><b style="left:${GOAL}%"></b></div><p class="bar-note"><span></span><span>Federal goal for states: ${GOAL}%</span></p>`;
}
for (const s of ['#t-claims', '#t-visits']) $(s).addEventListener('input', draw);
$('#new').addEventListener('click', () => { example = false; $('#t-claims').value = $('#t-visits').value = ''; draw(); $('#t-claims').focus(); });
document.addEventListener('click', (e) => { const b = e.target.closest('[data-text]'); if (b) { $('#dlg textarea').value = texts[b.dataset.text]; $('#dlg-copy').textContent = 'Copy'; $('#dlg').showModal(); } });
$('#dlg').addEventListener('click', async (e) => {
  if (e.target.closest('[data-close]')) $('#dlg').close();
  if (e.target.id === 'dlg-copy') { const t = $('#dlg textarea'); try { await navigator.clipboard.writeText(t.value); $('#dlg-copy').textContent = 'Copied'; } catch { t.select(); $('#dlg-copy').textContent = 'Press Ctrl+C'; } }
});
$('#t-claims').value = EXAMPLE.claims; $('#t-visits').value = EXAMPLE.visits; draw();
