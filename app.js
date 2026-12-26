import { DEFAULTS, MONTHS, MDAYS, gunzip, parseHouse, sunLocal, pickBest, RAD } from './engine.js';
import { Scene } from './scene.js';
import * as C from './charts.js';
import * as T from './tresor.js';

const $ = id => document.getElementById(id), nf = (v, d = 0) => v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const k in props) { if (k === 'class') e.className = props[k]; else if (k.startsWith('on')) e.addEventListener(k.slice(2), props[k]); else if (k in e && k !== 'list') e[k] = props[k]; else e.setAttribute(k, props[k]); } e.append(...kids.filter(k => k != null)); return e; };
const LS = 'solarplaner.v1', H = {}, res = {}, maps = {};
let S = { id: null, month: 5, hour: 13.5, sel: {}, cfg: {}, off: {}, wp: 450, loss: 14, trees: true, thermal: true, theme: null }, scene, tab = {}, scanRes = null, wk, seq = 0; const calls = new Map();
try { S = { ...S, ...JSON.parse(localStorage.getItem(LS) || '{}') }; } catch { /* erster Start */ }
const keep = () => { try { localStorage.setItem(LS, JSON.stringify(S)); } catch { /* privater Modus */ } };
const rpc = (fn, arg, tr = []) => new Promise((ok, no) => { const n = ++seq; calls.set(n, [ok, no]); wk.postMessage({ n, fn, arg }, tr); });
const opt = () => ({ ...DEFAULTS, wp: S.wp, loss: S.loss, trees: S.trees, ignore: S.thermal ? [] : ['Solarthermie'] });
const house = () => H[S.id], cfgs = () => S.cfg[S.id], sel = () => S.sel[S.id] ?? 0, theme = () => document.documentElement.dataset.theme === 'dark' ? C.DARK : C.LIGHT;
const clock = h => { const m = Math.round(h * 60); return `${String(m / 60 | 0).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
const compassName = a => ['Nord', 'Nordost', 'Ost', 'Südost', 'Süd', 'Südwest', 'West', 'Nordwest'][Math.round(a / 45) % 8];
const flat = r => r.type !== 'haupt';
const toast = (t, ms = 3500) => { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(toast.t); if (ms) toast.t = setTimeout(() => { $('toast').hidden = true; }, ms); };

// ---------- Anmeldung ----------
function setTheme(t) { document.documentElement.dataset.theme = t; }
setTheme(S.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
let info; const lockMsg = (t, err) => { $('lockMsg').textContent = t; $('lockMsg').className = err ? 'err' : ''; };
async function boot() {
  try { info = await (await fetch('daten/info.json')).json(); } catch { return lockMsg('Die Daten konnten nicht geladen werden. Bitte Seite neu laden.', true); }
  const k = await T.saved(); if (k && await T.check(k, info)) return start(k);
  $('pw').focus();
}
$('lockForm').addEventListener('submit', async e => {
  e.preventDefault(); $('lockBtn').disabled = true; lockMsg('Wird geprüft …');
  const k = await T.derive($('pw').value, info), ok = await T.check(k, info); $('lockBtn').disabled = false;
  if (!ok) { lockMsg('Das Passwort stimmt nicht.', true); $('pw').select(); return; }
  if ($('keep').checked) await T.save(k); $('pw').value = ''; start(k);
});
$('lockAgain').onclick = async () => { await T.forget(); location.reload(); };

async function start(key) {
  lockMsg('Hausdaten werden geladen …'); $('lockBtn').disabled = true;
  try {
    const get = async f => T.open(key, await (await fetch('daten/' + f)).arrayBuffer());
    const [w, ...hs] = await Promise.all([get(info.weather), ...info.houses.map(async f => gunzip(await get(f)))]);
    wk = new Worker('worker.js', { type: 'module' }); wk.onmessage = ({ data: { n, ok, err } }) => { const c = calls.get(n); calls.delete(n); if (err) { console.error(err); c[1](new Error(err)); } else c[0](ok); }; wk.onerror = e => console.error('Worker', e.message);
    for (const raw of hs) { const h = parseHouse(raw); H[h.id] = h; await rpc('init', { id: h.id, raw: raw.slice(0), weather: w }); }
  } catch (e) { console.error(e); $('lockBtn').disabled = false; return lockMsg('Laden fehlgeschlagen: ' + e.message, true); }
  for (const id in H) {
    if (!S.cfg[id] || S.cfg[id].length !== H[id].roofs.length) { S.cfg[id] = H[id].roofs.map(defaults); S.off[id] = H[id].roofs.map(() => []); }
    if (S.sel[id] == null) S.sel[id] = Math.max(0, H[id].roofs.findIndex((r, i) => S.cfg[id][i].on));
  }
  if (!H[S.id]) S.id = Object.keys(H)[0];
  $('lock').hidden = true; $('app').hidden = false;
  scene = new Scene($('gl'), { onRoof: i => pickRoof(i), onModule: toggleModule, onCamera: drawCompass });
  for (const id in H) await scene.load(H[id], C.LIGHT.cat);
  buildStatic(); await switchHouse(S.id);
  for (const id in H) if (id !== S.id) { res[id] = await rpc('sim', simArg(id)); drawCompare(); }
}
// Himmelsrichtungen, die parallel zu den Dachkanten liegen (zwischen Ost und West)
function axes(r) { const o = []; r.poly.forEach(([x, y], k) => { const [X, Y] = r.poly[(k + 1) % r.poly.length]; if (Math.hypot(X - x, Y - y) < 2.5) return; for (const s of [90, -90]) { const a = Math.round((Math.atan2(X - x, Y - y) / RAD + s + 720) % 360 / 5) * 5; if (a >= 90 && a <= 270 && !o.includes(a)) o.push(a); } }); return o; }
const defaults = r => ({ tilt: r.type === 'flach' ? 15 : r.tilt, az: r.type === 'flach' ? axes(r).reduce((a, b) => Math.abs(b - 180) < Math.abs(a - 180) ? b : a, 90) : flat(r) ? Math.round(r.az) : r.az, ew: false, gap: 1.6, orient: 'auto', on: r.type === 'flach' || (r.type === 'haupt' && r.az > 90 && r.az < 270) });
const simArg = id => ({ id, cfgs: S.cfg[id], offs: S.off[id], opt: opt(), month: S.month, hour: S.hour });

// ---------- Rechnen: immer nur der neueste Stand ----------
let busy = false, again = false, slow;
async function compute() {
  keep(); if (busy) { again = true; return; } busy = true; const id = S.id;
  try { const r = await rpc('sim', simArg(id)); res[id] = r; if (id === S.id) { drawModules(); drawSide(); drawNow(r.live); drawEval(); } } finally { busy = false; }
  if (again) { again = false; compute(); return; }
  clearTimeout(slow); slow = setTimeout(analyse, 220);
}
let lb = false, la = false;
async function live() {
  keep(); if (lb) { la = true; return; } lb = true; const id = S.id;
  try { const r = await rpc('live', simArg(id)); if (r && id === S.id && res[id]) { res[id].live = r; drawNow(r); if (scene.mode === 'schatten') drawModules(); drawDaily(); } } finally { lb = false; }
  if (la) { la = false; live(); }
}
const mapKey = id => id + JSON.stringify([S.wp, S.loss, S.trees]);
async function mapOf(id, i) { const k = mapKey(id) + i; return maps[k] || (maps[k] = await rpc('map', { id, roof: i, opt: opt() })); }
let scanN = 0;
async function analyse() {
  const id = S.id, i = sel(), n = ++scanN; for (const c of ['heat', 'tilt', 'sky']) $('plot-' + c)?.classList.add('busy');
  const m = await mapOf(id, i); if (n !== scanN) return; drawMap(m);
  const s = await rpc('scan', { id, roof: i, cfg: cfgs()[i], opt: opt() }); if (n !== scanN) return; scanRes = s; drawTilt();
  for (let k = 0; k < H[id].roofs.length; k++) { await mapOf(id, k); if (n !== scanN) return; } drawRoofTable();
}

// ---------- Bedienung ----------
function buildStatic() {
  $('houses').replaceChildren(...Object.values(H).map(h => el('button', { onclick: () => switchHouse(h.id), 'data-h': h.id }, h.title)));
  $('mticks').replaceChildren(...MONTHS.map(m => el('span', {}, m[0])));
  $('hour').value = S.hour; $('month').value = S.month;
  $('hour').oninput = e => { stop(); S.hour = +e.target.value; time(); }; $('month').oninput = e => { S.month = +e.target.value; time(); drawEval(); };
  $('views').onclick = e => { const v = e.target.dataset.v; if (!v) return; if (v === 'sonne' && scene.sunNow.el < 1) return toast('Die Sonne steht zu dieser Uhrzeit unter dem Horizont.'); scene.view(v); };
  $('modes').onclick = e => { const m = e.target.dataset.m; if (!m) return; scene.mode = m; for (const b of $('modes').children) b.setAttribute('aria-pressed', b === e.target); $('legend').hidden = m === 'foto'; $('legLo').textContent = m === 'ertrag' ? '350' : 'Schatten'; $('legHi').textContent = m === 'ertrag' ? '950 kWh je kWp' : 'volle Sonne'; drawModules(); };
  $('play').onclick = () => playing ? stop() : play();
  $('more').onclick = () => { S.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; setTheme(S.theme); keep(); time(); drawSide(); drawEval(); analyse(); };
  $('toEval').onclick = () => $('eval').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
  $('pdf').onclick = pdf;
  const sl = (id, label, min, max, step, get, set, unit) => { const o = el('output', {}, get() + unit); return el('div', { class: 'ctl' }, el('div', { class: 'top' }, el('label', { htmlFor: id }, label), o), el('input', { id, type: 'range', min, max, step, value: get(), oninput: e => { set(+e.target.value); o.textContent = e.target.value + unit; compute(); } })); };
  const sw = (label, get, set) => el('div', { class: 'line' }, el('span', {}, label), el('label', { class: 'sw' }, el('input', { type: 'checkbox', checked: get(), 'aria-label': label, onchange: e => { set(e.target.checked); time(); compute(); } }), el('i')));
  $('assumeBody').replaceChildren(sl('wp', 'Modulleistung', 380, 500, 5, () => S.wp, v => { S.wp = v; }, ' Wp'), sl('loss', 'Systemverluste', 5, 25, 1, () => S.loss, v => { S.loss = v; }, ' %'), sw('Bäume berücksichtigen', () => S.trees, v => { S.trees = v; }), sw('Solarthermie bleibt auf dem Dach', () => S.thermal, v => { S.thermal = v; resetOff(); }), el('p', { class: 'hint' }, 'Modulmaß 1,76 × 1,13 m, Randabstand 25 cm. Die Systemverluste umfassen Wechselrichter, Kabel, Schmutz und Alterung.'));
  const card = (id, title, table = true) => el('article', { class: 'card', id: 'card-' + id }, el('header', {}, el('div', {}, el('h3', {}, title), el('p', { id: 'cap-' + id })), table ? el('div', { class: 'seg small' }, ...['Grafik', 'Tabelle'].map((t, i) => el('button', { 'aria-pressed': !i, onclick: e => { tab[id] = i; [...e.target.parentElement.children].forEach((b, k) => b.setAttribute('aria-pressed', k === i)); $('plot-' + id).hidden = !!i; $('tab-' + id).hidden = !i; } }, t))) : null), el('div', { id: 'plot-' + id, class: 'plot' }), el('div', { id: 'tab-' + id, class: 'tw', hidden: true }));
  $('cards').replaceChildren(card('month', 'Ertrag pro Monat'), card('day', 'Tagesverlauf'), card('heat', 'Welche Ausrichtung ist optimal?', false), card('tilt', 'Ertrag nach Aufstellwinkel'), card('sky', 'Sonnenbahn und Hindernisse', false), card('cmp', 'Beide Häuser', false), card('roofs', 'Dachflächen im Vergleich', false));
  $('foot').replaceChildren(...SOURCES.map(t => el('p', {}, t)));
  let rt, lw = innerWidth; addEventListener('resize', () => { if (innerWidth === lw) return; lw = innerWidth; clearTimeout(rt); rt = setTimeout(() => { drawEval(); redrawAnalysis(); }, 150); });
  document.addEventListener('pointermove', tip); document.addEventListener('focusin', tip); document.addEventListener('focusout', () => { $('tip').hidden = true; });
}
export const SOURCES = ['Gebäude und Gelände: Laserscan, 3D-Gebäudemodell, Oberflächenmodell 2026 und Luftbild vom 29.04.2026, Geobasis NRW (dl-de/zero-2-0). Einstrahlung: EUMETSAT CM SAF SARAH-3 über Open-Meteo, geeicht auf den Deutschen Wetterdienst, Mittel 2016–2025. Temperatur und Wind: ERA5, Copernicus.', 'Die Werte sind eine Planungshilfe. Einzelne Jahre weichen um etwa ± 10 % ab. Nicht geprüft sind Statik, Dachzustand, Brandschutzabstände und Verschaltung: Teilschatten kann bei Reihenschaltung ohne Optimierer mehr kosten als hier berechnet.'];

async function switchHouse(id) {
  S.id = id; scanRes = null; curMap = null; for (const b of $('houses').children) b.setAttribute('aria-pressed', b.dataset.h === id); document.title = 'Solarplaner – ' + H[id].title;
  scene.show(id); time(); await compute();
}
function time() {
  const s = scene.time(S.month, S.hour, S.trees), h = house(); let a = null, b = null; for (let t = 3; t < 23; t += 1 / 12) if (sunLocal(h, S.month, t).el > -0.5) { a ??= t; b = t; }
  $('hour').value = S.hour; $('month').value = S.month; $('hourOut').textContent = clock(S.hour) + ' Uhr'; $('monthOut').textContent = MONTHS[S.month]; [...$('mticks').children].forEach((e, i) => e.classList.toggle('on', i === S.month));
  $('rise').textContent = 'Aufgang ' + clock(a); $('set').textContent = 'Untergang ' + clock(b);
  const p = t => Math.max(0, Math.min(100, (t - 4) / 18 * 100)).toFixed(1) + '%', dk = document.documentElement.dataset.theme === 'dark', n = dk ? '#3a4652' : '#8595a6'; $('hour').style.setProperty('--track', `linear-gradient(90deg,${n} ${p(a - 0.4)},#f3a65a ${p(a + 0.5)},#ffd45e ${p((a + b) / 2)},#f3a65a ${p(b - 0.5)},${n} ${p(b + 0.4)})`);
  const up = Math.max(0, Math.min(1, (s.el + 3) / 15)), mix = (x, y) => `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * up)).join(',')})`; $('view').style.background = `linear-gradient(${mix([18, 28, 46], [158, 198, 230])},${mix(s.el > -4 ? [120, 88, 84] : [38, 50, 70], [236, 244, 249])})`;
  drawCompass(scene.heading()); if ($('fig')) $('fig').innerHTML = tiltFig(h.roofs[sel()], cfgs()[sel()], theme());
  live();
}
let playing = null;
function play() { let last = performance.now(); if (S.hour >= 21.5) S.hour = 4; $('playIcon').setAttribute('d', 'M5 4h3.5v12H5zM11.5 4H15v12h-3.5z'); const f = t => { S.hour += (t - last) / 1000 * 1.6; last = t; if (S.hour >= 22) { S.hour = 22; stop(); } time(); if (playing) playing = requestAnimationFrame(f); }; playing = requestAnimationFrame(f); }
function stop() { if (!playing) return; cancelAnimationFrame(playing); playing = null; S.hour = Math.round(S.hour * 4) / 4; $('playIcon').setAttribute('d', 'M6 4l10 6-10 6z'); }

function resetOff(i) { if (i == null) for (const id in S.off) S.off[id] = S.off[id].map(() => []); else S.off[S.id][i] = []; }
function pickRoof(i) { S.sel[S.id] = i; keep(); drawSide(); drawModules(); redrawAnalysis(); clearTimeout(slow); slow = setTimeout(analyse, 60); }
function toggleModule(i, m) { const o = S.off[S.id][i], k = o.indexOf(m); if (k < 0) o.push(m); else o.splice(k, 1); S.sel[S.id] = i; compute(); }
const setCfg = (i, p) => { Object.assign(cfgs()[i], p); resetOff(i); compute(); };

async function best(goal) {
  const i = sel(), r = house().roofs[i], c = cfgs()[i], cand = []; toast('Suche den besten Winkel …', 0);
  let azs = [r.az]; if (flat(r)) { azs = [...new Set([180, ...axes(r)])]; }
  for (const az of azs) for (const ew of flat(r) && goal === 'sum' ? [false, true] : [false]) for (const s of await rpc('scan', { id: S.id, roof: i, cfg: { ...c, az, ew }, opt: opt() })) if (s.count && !(ew && s.tilt > 15)) cand.push({ ...s, az, ew });
  if (!cand.length) return toast('Auf diese Fläche passt kein Modul.');
  const b = goal === 'sum' ? pickBest(cand) : cand.reduce((x, y) => y.spec > x.spec ? y : x); setCfg(i, { tilt: b.par ? r.tilt : b.tilt, az: b.az, ew: b.ew });
  toast(`${b.par ? 'Parallel zum Dach' : b.tilt + '° Neigung'}${flat(r) ? (b.ew ? `, Ost-West (${b.az}°)` : `, nach ${compassName(b.az)} (${b.az}°)`) : ''}: ${b.count} Module, ${nf(b.kwh)} kWh im Jahr`, 6000);
}

// ---------- Zeichnen ----------
function drawModules() { const r = res[S.id]; if (r) scene.modules(r.roofs, cfgs().map(c => c.on), sel(), scene.mode === 'schatten' ? r.live.tau : null); }
function drawCompass(h) {
  const s = scene?.sunNow; let o = '<circle r="46" fill="none" stroke="currentColor" stroke-opacity=".25" stroke-width="1.5"/>'; const at = (a, r) => [Math.sin((a - h) * RAD) * r, -Math.cos((a - h) * RAD) * r];
  [['N', 0], ['O', 90], ['S', 180], ['W', 270]].forEach(([n, a]) => { const [x, y] = at(a, 32); o += `<text x="${x}" y="${y + 5}" text-anchor="middle" font-size="14" font-weight="${n === 'N' ? 700 : 500}" fill="currentColor" fill-opacity="${n === 'N' ? 1 : 0.6}">${n}</text>`; });
  if (s) { const [x, y] = at(s.az, 46); o += `<circle cx="${x}" cy="${y}" r="7" fill="${s.el > 0 ? '#ffb81c' : '#7d8a97'}"/>`; if (s.el > 0) o += `<line x1="${x * 0.78}" y1="${y * 0.78}" x2="${x * 0.12}" y2="${y * 0.12}" stroke="#ffb81c" stroke-width="2.5" stroke-linecap="round"/>`; } $('compass').innerHTML = o;
}
function drawNow(l) { const s = scene.sunNow; $('nowKw').textContent = nf(l.kw, 1) + ' kW'; $('nowSun').textContent = s.el > 0 ? `Sonne ${nf(s.el)}° hoch, ${compassName(s.az)}` : 'Sonne ist untergegangen'; $('nowSh').textContent = l.max > 0.05 ? `${nf(l.shade * 100)} % der Module im Schatten` : ' '; }
function drawSide() {
  const r = res[S.id], h = house(), cs = cfgs(), i = sel(); if (!r) return;
  $('roofs').replaceChildren(...h.roofs.map((q, k) => { const s = r.roofs[k]; return el('li', { class: (k === i ? 'sel ' : '') + (cs[k].on ? '' : 'off') }, el('button', { class: 'pick', onclick: () => pickRoof(k), 'aria-current': k === i }, el('span', { class: 'dot', style: `background:${C.LIGHT.cat[k]}` }), el('span', { class: 'nm' }, q.name), el('span', { class: 'val' }, nf(s.kwh) + ' kWh'), el('small', {}, el('span', {}, `${nf(q.tilt)}° ${compassName(q.az)}`.replace(/^[01]° .*/, 'flach')), el('span', {}, `${s.count} Module, ${nf(s.spec)} kWh/kWp`))), el('label', { class: 'sw' }, el('input', { type: 'checkbox', checked: cs[k].on, 'aria-label': q.name + ' belegen', onchange: e => { cs[k].on = e.target.checked; compute(); } }), el('i'))); }));
  drawEdit();
  const t = total(S.id); $('sum').replaceChildren(...[[nf(t.kwh) + ' kWh', 'im Jahr'], [nf(t.kwp, 1) + ' kWp', t.count + ' Module'], [nf(t.spec), 'kWh je kWp']].map(([a, b]) => el('div', {}, el('b', {}, a), el('span', {}, b))));
}
let editKey = '';
function drawEdit() {
  const i = sel(), r = house().roofs[i], c = cfgs()[i], s = res[S.id].roofs[i], box = $('edit'), key = S.id + i + s.rack + c.ew + c.orient;
  if (key !== editKey) {
    editKey = key; const sl = (id, label, min, max, step, on, dis) => el('div', { class: 'ctl' }, el('div', { class: 'top' }, el('label', { htmlFor: id }, label), el('output', { id: id + 'O' })), el('input', { id, type: 'range', min, max, step, disabled: !!dis, oninput: e => on(+e.target.value) }));
    box.replaceChildren(...[el('h2', {}, r.name, el('small', {}, flat(r) ? 'frei drehbar' : `fest nach ${compassName(r.az)}, ${nf(r.az)}°`)), el('div', { id: 'fig' }), sl('tilt', flat(r) ? 'Aufstellwinkel' : 'Dach- und Aufstellwinkel', 0, 80, 1, v => setCfg(i, { tilt: Math.abs(v - r.tilt) < 0.7 ? r.tilt : v })), el('p', { class: 'hint', id: 'tiltH' }),
      el('div', { class: 'row' }, el('button', { class: 'btn', onclick: () => best('sum'), title: 'Winkel mit dem höchsten Ertrag für die ganze Fläche' }, 'Meiste kWh gesamt'), el('button', { class: 'btn', onclick: () => best('spec'), title: 'Winkel mit dem höchsten Ertrag je Modul' }, 'Meiste kWh je Modul')),
      flat(r) ? sl('az', 'Himmelsrichtung', 0, 355, 5, v => setCfg(i, { az: v })) : null,
      s.rack && !c.ew ? sl('gap', 'Reihenabstand', 0.5, 4, 0.1, v => setCfg(i, { gap: v })) : null,
      flat(r) ? el('div', { class: 'line' }, el('span', {}, 'Doppelreihen (Ost-West-Bauweise)'), el('label', { class: 'sw' }, el('input', { type: 'checkbox', checked: c.ew, 'aria-label': 'Ost-West-Doppelreihen', onchange: e => setCfg(i, e.target.checked ? { ew: true, az: 90, tilt: 10 } : { ew: false, az: 180 }) }), el('i'))) : null,
      el('div', { class: 'line' }, el('span', {}, 'Module'), el('div', { class: 'seg small', role: 'group' }, ...[['auto', 'Auto'], ['hoch', 'Hoch'], ['quer', 'Quer']].map(([v, t]) => el('button', { 'aria-pressed': c.orient === v, onclick: () => setCfg(i, { orient: v }) }, t)))),
      el('p', { class: 'hint', id: 'offH' })].filter(Boolean));
  }
  $('tilt').value = c.tilt; $('tiltO').textContent = nf(c.tilt) + '°'; if ($('az')) { $('az').value = c.az; $('azO').textContent = c.ew ? `${nf(c.az)}° / ${nf((c.az + 180) % 360)}°` : `${nf(c.az)}° ${compassName(c.az)}`; } if ($('gap')) { $('gap').value = c.gap; $('gapO').textContent = nf(c.gap, 1) + ' × Höhe'; }
  const d = c.tilt - (flat(r) ? 0 : r.tilt); $('tiltH').textContent = s.rack ? (d < 0 ? `${nf(-d)}° flacher als das Dach, aufgeständert` : `${nf(d)}° steiler als ${flat(r) ? 'die Fläche' : 'das Dach'}, aufgeständert`) : 'Liegt parallel auf dem Dach';
  $('offH').textContent = S.off[S.id][i].length ? `${S.off[S.id][i].length === 1 ? '1 Modul' : S.off[S.id][i].length + ' Module'} von Hand abgewählt. Ein weiterer Klick holt es zurück.` : 'Ein Klick auf ein Modul in der 3D-Ansicht nimmt es heraus.';
  $('fig').innerHTML = tiltFig(r, c, theme());
}
// Seitenansicht: Dachlinie, Modul und Einfallswinkel der Mittagssonne im gewählten Monat
function tiltFig(r, c, Q) {
  const f = flat(r) ? 0 : r.tilt, noon = sunLocal(house(), S.month, S.month > 2 && S.month < 10 ? 13.4 : 12.4).el, W = 336, Hh = 118, x0 = 96, y0 = 98, p = (x, y, a, l) => [x + Math.cos(a * RAD) * l, y - Math.sin(a * RAD) * l], [rx, ry] = p(x0, y0, f, f ? Math.min(130, 84 / Math.sin(f * RAD)) : 150), m0 = p(x0, y0, f, f > 40 ? 34 : 46), up = c.tilt === f ? 5 : 6, a = [m0[0] - Math.sin(f * RAD) * up, m0[1] - Math.cos(f * RAD) * up], b = p(...a, c.tilt, 58), mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], sn = p(...mid, 180 - noon, 78), off = Math.abs(90 - noon - c.tilt);
  return `<svg class="fig" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Seitenansicht mit Modulwinkel"><line x1="10" x2="${W - 10}" y1="${y0}" y2="${y0}" stroke="${Q.base}"/><path d="M${x0} ${y0}L${rx} ${ry}V${y0}Z" fill="${Q.wash}"/><path d="M${x0} ${y0}L${rx} ${ry}" stroke="${Q.solid}" stroke-width="3" stroke-linecap="round"/><path d="M${sn}L${mid}" stroke="#ffb81c" stroke-width="2" stroke-dasharray="1 5" stroke-linecap="round"/><circle cx="${sn[0]}" cy="${sn[1]}" r="8" fill="#ffb81c"/><path d="M${a}L${b}" stroke="${Q.cat[sel()]}" stroke-width="6" stroke-linecap="round"/><text x="${W - 12}" y="24" text-anchor="end" font-size="26" font-weight="650" fill="${Q.ink}">${nf(c.tilt)}°</text><text x="${W - 12}" y="42" text-anchor="end" font-size="12" fill="${Q.sec}">Mittagssonne ${nf(noon)}°,</text><text x="${W - 12}" y="57" text-anchor="end" font-size="12" fill="${Q.sec}">${off < 6 ? 'trifft senkrecht auf' : nf(off) + '° neben senkrecht'}</text></svg>`;
}

export function total(id) { const r = res[id], on = S.cfg[id].map((c, i) => c.on ? i : -1).filter(i => i >= 0), q = on.map(i => r.roofs[i]), a = f => q.reduce((s, x) => s + f(x), 0), kwp = a(x => x.kwp), kwh = a(x => x.kwh); return { on, kwp, kwh, count: a(x => x.count), spec: kwp ? kwh / kwp : 0, shade: kwh ? 1 - kwh / a(x => x.shade < 1 ? x.kwh / (1 - x.shade) : 0) : 0, best: on.length ? on.reduce((x, y) => r.roofs[y].spec > r.roofs[x].spec ? y : x) : -1 }; }
const plotW = id => Math.max(300, ($('card-' + id).clientWidth || 640) - 36);
function put(id, c) { const p = $('plot-' + id); p.innerHTML = c.svg; p.tips = c.tips; p.classList.remove('busy'); return p; }
const legend = items => el('div', { class: 'lg' }, ...items.map(([c, t, ln]) => el('span', {}, el('i', { class: ln ? 'ln' : '', style: 'background:' + c }), t)));
function table(head, rows, foot, hi = -1) { const tr = (cs, t) => el('tr', {}, ...cs.map(c => el(t, {}, c instanceof Node ? c : String(c)))); return el('table', {}, el('thead', {}, tr(head, 'th')), el('tbody', {}, ...rows.map((r, i) => { const e = tr(r, 'td'); if (i === hi) e.className = 'hi'; return e; })), foot ? el('tfoot', {}, tr(foot, 'td')) : ''); }
const dotName = (k, n) => el('span', {}, el('span', { class: 'dot', style: 'background:' + C.LIGHT.cat[k] }), n);

function drawEval() {
  const r = res[S.id]; if (!r) return; const h = house(), t = total(S.id), Q = theme();
  $('kpis').replaceChildren(...[['Jahresertrag', nf(t.kwh) + ' kWh', 'im typischen Jahr'], ['Anlagengröße', nf(t.kwp, 1) + ' kWp', `${t.count} Module mit ${S.wp} Wp`], ['Ertrag je kWp', nf(t.spec) + ' kWh', 'je höher, desto besser die Lage'], ['Verlust durch Schatten', nf(t.shade * 100, 1) + ' %', S.trees ? 'Haus, Nachbarn, Bäume' : 'ohne Bäume gerechnet'], ['Beste Fläche', t.best < 0 ? '–' : nf(r.roofs[t.best].spec) + ' kWh/kWp', t.best < 0 ? 'keine Fläche belegt' : h.roofs[t.best].name]].map(([a, b, c]) => el('div', {}, el('span', {}, a), el('b', {}, b), el('small', {}, c))));
  const se = t.on.map(i => ({ name: h.roofs[i].name, color: Q.cat[i], v: Array.from(r.roofs[i].month) })), sum = MONTHS.map((_, m) => se.reduce((s, q) => s + q.v[m], 0));
  const p = put('month', C.monthly(Q, plotW('month'), 290, se, S.month)); if (se.length > 1) p.append(legend(se.map(q => [q.color, q.name])));
  $('cap-month').textContent = `${h.title}, ${nf(sum.slice(3, 9).reduce((a, b) => a + b, 0) / (t.kwh || 1) * 100)} % fallen zwischen April und September an`;
  $('tab-month').replaceChildren(table(['kWh', ...se.map(q => q.name), 'Summe', 'pro Tag'], MONTHS.map((m, i) => [m, ...se.map(q => nf(q.v[i])), nf(sum[i]), nf(sum[i] / MDAYS[i], 1)]), ['Jahr', ...se.map(q => nf(q.v.reduce((a, b) => a + b, 0))), nf(t.kwh), nf(t.kwh / 365, 1)], S.month));
  drawDaily(); drawRoofTable(); drawCompare();
}
export const avgDay = (id, m) => { const t = total(id), a = Array(24).fill(0); t.on.forEach(i => { for (let k = 0; k < 24; k++) a[k] += res[id].roofs[i].prof[m * 24 + k]; }); return a; };
function drawDaily() {
  const r = res[S.id]; if (!r) return; const Q = theme(), a = avgDay(S.id, S.month), d = r.live.day, p = put('day', C.daily(Q, plotW('day'), 290, d, a, S.month, S.hour)); p.append(legend([[Q.sun, 'klarer Himmel', 1], [Q.avg, 'Durchschnitt im ' + MONTHS[S.month], 1]]));
  $('cap-day').textContent = `${MONTHS[S.month]}: im Mittel ${nf(a.reduce((x, y) => x + y, 0), 1)} kWh am Tag, bei klarem Himmel ${nf(d.reduce((x, y) => x + y[1], 0) / 2, 1)} kWh`;
  $('tab-day').replaceChildren(table(['Uhrzeit', 'klarer Himmel kW', 'Durchschnitt kW', 'Module im Schatten'], d.filter(q => q[0] % 1 === 0.5).map(q => [clock(q[0]), nf(q[1], 2), nf(a[q[0] | 0], 2), q[1] > 0.02 ? nf(q[2] * 100) + ' %' : '–'])));
}
let curMap = null;
function drawMap(m) {
  curMap = m; const Q = theme(), i = sel(), h = house(), r = h.roofs[i], c = cfgs()[i], cur = { tilt: c.tilt, az: flat(r) ? c.az : r.az }, k = C.heat(Q, plotW('heat'), 300, m, cur, Q.cat[i]), p = put('heat', k), y = yieldAt(m, cur); p.append(el('div', { class: 'scale' }, nf(k.lo), el('i'), nf(k.hi) + ' kWh je kWp'));
  $('cap-heat').textContent = `${r.name}: am besten wären ${m.best.tilt}° nach ${compassName(m.best.az)} (${m.best.az}°). Eingestellt sind ${nf(y / m.best.y * 100)} % davon.`;
  put('sky', C.sunpath(Q, plotW('sky'), 300, h, m, S.month, S.hour)).append(legend([[Q.solid, 'Gebäude und Gelände'], [Q.tree, 'Bäume'], [Q.sun, 'Sonne im ' + MONTHS[S.month], 1]]));
  $('cap-sky').textContent = `Blick aus der Mitte der Fläche „${r.name}“. Wo die Sonnenbahn verdeckt ist, liegt Schatten.`;
}
export function yieldAt(m, c) { const f = Math.min(17.999, c.tilt / 5), g = (c.az % 360) / 15, i = f | 0, j = g | 0, u = f - i, v = g - j, V = (a, b) => m.val[a * 24 + b % 24]; return (V(i, j) * (1 - v) + V(i, j + 1) * v) * (1 - u) + (V(i + 1, j) * (1 - v) + V(i + 1, j + 1) * v) * u; }
function drawTilt() {
  if (!scanRes) return; const Q = theme(), i = sel(), r = house().roofs[i], c = cfgs()[i], b = pickBest(scanRes), near = scanRes.reduce((x, y) => Math.abs(y.tilt - c.tilt) < Math.abs(x.tilt - c.tilt) ? y : x); put('tilt', C.tilt(Q, plotW('tilt'), 290, scanRes, c.tilt, Q.cat[i]));
  $('cap-tilt').textContent = `${r.name}: ganze Fläche neu belegt. Empfehlung: ${b.par ? 'parallel zum Dach' : b.tilt + '°'} mit ${b.count} Modulen.`;
  $('tab-tilt').replaceChildren(table(['Winkel', 'Module', 'kWp', 'kWh im Jahr', 'kWh je kWp'], scanRes.map(s => [s.tilt + '°' + (s.par ? ' (wie Dach)' : ''), s.count, nf(s.kwp, 1), nf(s.kwh), nf(s.spec)]), null, scanRes.indexOf(near)));
}
function redrawAnalysis() { if (curMap) drawMap(curMap); drawTilt(); }
export const roofRows = id => H[id].roofs.map((r, i) => { const s = res[id].roofs[i], c = S.cfg[id][i], m = maps[mapKey(id) + i]; return { i, r, s, c, pct: m ? yieldAt(m, { tilt: c.tilt, az: flat(r) ? c.az : r.az }) / m.best.y : null, best: m?.best }; });
function drawRoofTable() {
  const rows = roofRows(S.id).sort((a, b) => b.s.spec - a.s.spec), t = total(S.id); $('cap-roofs').textContent = 'Sortiert nach Ertrag je kWp. „Vom Optimum“ vergleicht Neigung und Richtung mit dem besten Wert an dieser Stelle.';
  $('plot-roofs').replaceChildren(el('div', { class: 'tw' }, table(['Fläche', 'Neigung', 'Richtung', 'kWp', 'kWh im Jahr', 'kWh je kWp', 'Schatten', 'Vom Optimum'], rows.map(q => [dotName(q.i, q.r.name + (q.c.on ? '' : ' (aus)')), nf(q.c.tilt) + '°', q.c.ew ? 'Ost-West' : compassName(flat(q.r) ? q.c.az : q.r.az), nf(q.s.kwp, 1), nf(q.s.kwh), nf(q.s.spec), nf(q.s.shade * 100) + ' %', q.pct == null || q.c.ew ? '–' : nf(q.pct * 100) + ' %']), ['Belegt', '', '', nf(t.kwp, 1), nf(t.kwh), nf(t.spec), nf(t.shade * 100) + ' %', '']))); $('plot-roofs').classList.remove('busy');
}
export const compareRows = () => Object.keys(H).filter(id => res[id]).map(id => { const t = total(id); return [H[id].title, t.on.map(i => H[id].roofs[i].name).join(', ') || 'keine', t.count, nf(t.kwp, 1), nf(t.kwh), nf(t.spec), nf(t.shade * 100, 1) + ' %']; });
export const CMP = ['Haus', 'Belegte Flächen', 'Module', 'kWp', 'kWh im Jahr', 'kWh je kWp', 'Schatten'];
function drawCompare() { const w = compareRows(); const cut = a => a.filter((_, i) => i !== 1); $('cap-cmp').textContent = 'Mit den jeweils eingestellten Flächen und Winkeln'; $('plot-cmp').replaceChildren(el('div', { class: 'tw' }, table(cut(CMP), w.map(cut), null, Object.keys(H).filter(id => res[id]).indexOf(S.id))), ...w.map(q => el('p', { class: 'hint' }, `${q[0]}: ${q[1]}`))); }

function tip(e) {
  const t = e.target.closest?.('[data-i]'), p = t?.closest('.plot'), box = $('tip'), d = p?.tips?.[+t.dataset.i]; if (!d) { box.hidden = true; return; }
  box.replaceChildren(el('h4', {}, d.title), ...d.rows.map(([c, v, n]) => el('div', {}, c ? el('i', { style: 'background:' + c }) : null, el('b', {}, String(v)), el('span', {}, n)))); box.hidden = false;
  const b = t.getBoundingClientRect(), x = e.clientX ?? b.right, y = e.clientY ?? b.top; box.style.left = Math.min(innerWidth - box.offsetWidth - 8, x + 14) + 'px'; box.style.top = Math.max(8, Math.min(innerHeight - box.offsetHeight - 8, y - box.offsetHeight - 10)) + 'px';
}

async function pdf() {
  const b = $('pdf'); b.disabled = true; b.textContent = 'Bericht wird erstellt …';
  try {
    const id = S.id, i = sel(); for (let k = 0; k < H[id].roofs.length; k++) await mapOf(id, k); const scan = await rpc('scan', { id, roof: i, cfg: cfgs()[i], opt: opt() });
    const { report } = await import('./report.js'); const name = await report({ S, h: H[id], r: res[id], t: total(id), sel: i, map: await mapOf(id, i), scan, rows: roofRows(id), cmp: compareRows(), CMP, avg: avgDay(id, S.month), scene, sources: SOURCES, compassName, clock, flat }); toast(name + ' wurde gespeichert.');
  } catch (e) { console.error(e); toast('Der Bericht konnte nicht erstellt werden: ' + e.message, 7000); } finally { b.disabled = false; b.textContent = 'Als PDF speichern'; }
}
boot();
