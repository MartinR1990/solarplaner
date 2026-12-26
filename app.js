import { BALKON, DEFAULTS, MONTHS, MDAYS, gunzip, parseHouse, sunLocal, pickBest, RAD } from './engine.js';
import { Scene } from './scene.js';
import * as C from './charts.js';
import * as T from './tresor.js';

const $ = id => document.getElementById(id), nf = (v, d = 0) => v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const k in props) { if (k === 'class') e.className = props[k]; else if (k.startsWith('on')) e.addEventListener(k.slice(2), props[k]); else if (k in e && k !== 'list') e[k] = props[k]; else e.setAttribute(k, props[k]); } e.append(...kids.filter(k => k != null)); return e; };
const LS = 'solarplaner.v1', H = {}, res = {}, maps = {};
let S = { id: null, month: 5, hour: 13.5, sel: {}, cfg: {}, art: 'dach', wp: 450, loss: 14, trees: true, thermal: true, theme: null }, scene, tab = {}, scanRes = null, wk, seq = 0; const calls = new Map();
try { S = { ...S, ...JSON.parse(localStorage.getItem(LS) || '{}') }; } catch { /* erster Start */ }
for (const id in S.off || {}) S.off[id].forEach((o, i) => { if (o.length && S.cfg[id]?.[i]) S.cfg[id][i].off = o; }); delete S.off;   // Abwahl aus der ersten Fassung
const keep = () => { try { localStorage.setItem(LS, JSON.stringify(S)); } catch { /* privater Modus */ } };
const rpc = (fn, arg, tr = []) => new Promise((ok, no) => { const n = ++seq; calls.set(n, [ok, no]); wk.postMessage({ n, fn, arg }, tr); });
const opt = () => ({ ...DEFAULTS, wp: S.wp, loss: S.loss, trees: S.trees, ignore: S.thermal ? [] : ['Solarthermie'], ac: balkon() ? BALKON.ac : 0 });
// Jedes Haus hat zwei getrennte Planungen: ganze Dachanlage und Balkonkraftwerk
const balkon = () => S.art === 'balkon', ck = (id = S.id) => balkon() ? id + '#b' : id;
const house = () => H[S.id], cfgs = () => S.cfg[ck()], sel = () => S.sel[ck()] ?? 0, theme = () => document.documentElement.dataset.theme === 'dark' ? C.DARK : C.LIGHT;
const clock = h => { const m = Math.round(h * 60); return `${String(m / 60 | 0).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
const compassName = a => ['Nord', 'Nordost', 'Ost', 'Südost', 'Süd', 'Südwest', 'West', 'Nordwest'][Math.round(a / 45) % 8];
const flat = r => r.type !== 'haupt', mods = n => n === 1 ? '1 Modul' : nf(n) + ' Module';
const size = kwp => balkon() ? nf(kwp * 1000) + ' Wp' : nf(kwp, 1) + ' kWp', power = kw => balkon() ? nf(kw * 1000) + ' W' : nf(kw, 1) + ' kW';
const toast = (t, ms = 3500) => { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(toast.t); if (ms) toast.t = setTimeout(() => { $('toast').hidden = true; }, ms); };

// ---------- Anmeldung ----------
function setTheme(t) { document.documentElement.dataset.theme = t; }
setTheme(S.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
let info; const lockMsg = (t, err) => { $('lockMsg').textContent = t; $('lockMsg').className = err ? 'err' : ''; };
async function boot() {
  try { info = await (await fetch('daten/info.json', { cache: 'no-cache' })).json(); } catch { return lockMsg('Die Daten konnten nicht geladen werden. Bitte Seite neu laden.', true); }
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

let houses = [];                                       // [{ id, title, file }], steht verschlüsselt in info.json
const loading = {}; let loadHouse;
async function start(key) {
  lockMsg('Hausdaten werden geladen …'); $('lockBtn').disabled = true;
  const get = async f => { const a = await fetch('daten/' + f); if (!a.ok) throw new Error('Datei fehlt'); return T.open(key, await a.arrayBuffer()); };
  try {
    houses = JSON.parse(new TextDecoder().decode(await T.open(key, T.bytes(info.index)))); if (!houses.some(h => h.id === S.id)) S.id = houses[0].id;
    wk = new Worker('worker.js', { type: 'module' }); wk.onmessage = ({ data: { n, ok, err } }) => { const c = calls.get(n); calls.delete(n); if (err) { console.error(err); c[1](new Error(err)); } else c[0](ok); }; wk.onerror = e => console.error('Worker', e.message);
    const weather = get(info.weather);
    // Jedes Haus wird einmal geholt: das gezeigte zuerst, die anderen danach im Hintergrund
    loadHouse = id => loading[id] ||= (async () => {
      const [w, raw] = await Promise.all([weather, get(houses.find(h => h.id === id).file).then(gunzip)]), h = parseHouse(raw); await rpc('init', { id, raw: raw.slice(0), weather: w });
      for (const art of ['', '#b']) if (S.cfg[id + art]?.length !== h.roofs.length) S.cfg[id + art] = art ? balkonDefaults(h) : h.roofs.map(defaults);
      for (const k of [id, id + '#b']) if (S.sel[k] == null) S.sel[k] = Math.max(0, S.cfg[k].findIndex(c => c.on)); H[id] = h;
    })().catch(e => { delete loading[id]; throw e; });
    await loadHouse(S.id);
  } catch (e) { console.error(e); $('lockBtn').disabled = false; return lockMsg('Laden fehlgeschlagen: ' + e.message, true); }
  $('lock').hidden = true; $('app').hidden = false;
  scene = new Scene($('gl'), { onRoof: i => pickRoof(i), onModule: toggleModule, onCamera: drawCompass });
  buildStatic(); await switchHouse(S.id);
  for (const h of houses) await loadHouse(h.id).catch(e => console.error(e)); others();
}
// Die nicht gezeigten Häuser nachrechnen, wenn sich Annahmen oder Art der Anlage geändert haben
const stamp = id => JSON.stringify([S.cfg[ck(id)], opt()]);
let oth = 0;
async function others() { const n = ++oth; for (const { id } of houses) { if (!H[id] || id === S.id || res[ck(id)]?.stamp === stamp(id)) continue; const k = ck(id), st = stamp(id), r = await rpc('sim', simArg(id)); r.stamp = st; res[k] = r; if (n !== oth) return; drawCompare(); } }
// Himmelsrichtungen, die parallel zu den Dachkanten liegen (zwischen Ost und West)
function axes(r) { const o = []; r.poly.forEach(([x, y], k) => { const [X, Y] = r.poly[(k + 1) % r.poly.length]; if (Math.hypot(X - x, Y - y) < 2.5) return; for (const s of [90, -90]) { const a = Math.round((Math.atan2(X - x, Y - y) / RAD + s + 720) % 360 / 5) * 5; if (a >= 90 && a <= 270 && !o.includes(a)) o.push(a); } }); return o; }
const defaults = r => ({ tilt: r.type === 'flach' ? 15 : r.tilt, az: r.type === 'flach' ? axes(r).reduce((a, b) => Math.abs(b - 180) < Math.abs(a - 180) ? b : a, 90) : flat(r) ? Math.round(r.az) : r.az, ew: false, gap: 1.6, orient: 'auto', on: r.type === 'flach' || (r.type === 'haupt' && !!r.on && r.az > 90 && r.az < 270) });
// Balkonkraftwerk: zwei Module auf einer Fläche, am liebsten auf einem Flachdach, sonst auf der sonnigsten Dachseite
function balkonDefaults(h) { const f = h.roofs.findIndex(r => r.type === 'flach'), k = f >= 0 ? f : h.roofs.reduce((b, r, i) => r.type === 'haupt' && Math.abs(r.az - 180) < Math.abs(h.roofs[b].az - 180) ? i : b, 0); return h.roofs.map((r, i) => ({ ...defaults(r), n: BALKON.n, on: i === k, ...(flat(r) ? { tilt: 30, az: 180 } : {}) })); }
const simArg = id => ({ id, cfgs: S.cfg[ck(id)], opt: opt(), month: S.month, hour: S.hour });

// ---------- Rechnen: immer nur der neueste Stand ----------
let busy = false, again = false, slow;
async function compute() {
  keep(); if (busy) { again = true; return; } busy = true; const k = ck(), st = stamp(S.id);
  try { const r = await rpc('sim', simArg(S.id)); r.stamp = st; res[k] = r; if (k === ck()) { drawModules(); drawSide(); drawNow(r.live); drawEval(); } } finally { busy = false; }
  if (again) { again = false; compute(); return; }
  clearTimeout(slow); slow = setTimeout(analyse, 220);
}
let lb = false, la = false;
async function live() {
  keep(); if (lb) { la = true; return; } lb = true; const k = ck();
  try { const r = await rpc('live', simArg(S.id)); if (r && k === ck() && res[k]) { res[k].live = r; drawNow(r); if (scene.mode === 'schatten') drawModules(); drawDaily(); } } finally { lb = false; }
  if (la) { la = false; live(); }
}
const mapKey = id => id + JSON.stringify([S.wp, S.loss, S.trees]);
async function mapOf(id, i) { const k = mapKey(id) + i; return maps[k] || (maps[k] = await rpc('map', { id, roof: i, opt: opt() })); }
let scanN = 0;
async function analyse() {
  const id = S.id, i = sel(), n = ++scanN; for (const c of ['heat', 'tilt', 'sky']) $('plot-' + c)?.classList.add('busy');
  const m = await mapOf(id, i); if (n !== scanN) return; drawMap(m);
  const s = await rpc('scan', { id, roof: i, cfg: cfgs()[i], opt: opt(), leise: true }); if (n !== scanN || !s) return; scanRes = s; drawTilt();
  for (let k = 0; k < H[id].roofs.length; k++) { await mapOf(id, k); if (n !== scanN) return; } drawRoofTable(); others();
}

// ---------- Bedienung ----------
function buildStatic() {
  $('houses').replaceChildren(...houses.map(h => el('button', { onclick: () => switchHouse(h.id), 'data-h': h.id }, h.title)));
  $('art').onclick = e => { const a = e.target.dataset.a; if (!a || a === S.art) return; S.art = a; scanN++; clearTimeout(slow); editKey = ''; scanRes = null; drawArt(); if (res[ck()]) { drawModules(); drawSide(); } redrawAnalysis(); compute(); }; drawArt();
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
  $('assumeBody').replaceChildren(sl('wp', 'Modulleistung', 380, 500, 5, () => S.wp, v => { S.wp = v; }, ' Wp'), sl('loss', 'Systemverluste', 5, 25, 1, () => S.loss, v => { S.loss = v; }, ' %'), sw('Bäume berücksichtigen', () => S.trees, v => { S.trees = v; }), sw('Solarthermie bleibt auf dem Dach', () => S.thermal, v => { S.thermal = v; for (const k in S.cfg) S.cfg[k].forEach(clearPick); }), el('p', { class: 'hint' }, 'Modulmaß 1,76 × 1,13 m, Randabstand 25 cm. Die Systemverluste umfassen Wechselrichter, Kabel, Schmutz und Alterung.'));
  const card = (id, title, table = true) => el('article', { class: 'card', id: 'card-' + id }, el('header', {}, el('div', {}, el('h3', {}, title), el('p', { id: 'cap-' + id })), table ? el('div', { class: 'seg small' }, ...['Grafik', 'Tabelle'].map((t, i) => el('button', { 'aria-pressed': !i, onclick: e => { tab[id] = i; [...e.target.parentElement.children].forEach((b, k) => b.setAttribute('aria-pressed', k === i)); $('plot-' + id).hidden = !!i; $('tab-' + id).hidden = !i; } }, t))) : null), el('div', { id: 'plot-' + id, class: 'plot' }), el('div', { id: 'tab-' + id, class: 'tw', hidden: true }));
  $('cards').replaceChildren(card('month', 'Ertrag pro Monat'), card('day', 'Tagesverlauf'), card('heat', 'Welche Ausrichtung ist optimal?', false), card('tilt', 'Ertrag nach Aufstellwinkel'), card('sky', 'Sonnenbahn und Hindernisse', false), card('cmp', 'Alle Häuser', false), card('roofs', 'Dachflächen im Vergleich', false));
  $('foot').replaceChildren(...SOURCES.map(t => el('p', {}, t)));
  let rt, lw = innerWidth; addEventListener('resize', () => { if (innerWidth === lw) return; lw = innerWidth; clearTimeout(rt); rt = setTimeout(() => { drawEval(); redrawAnalysis(); }, 150); });
  document.addEventListener('pointermove', tip); document.addEventListener('focusin', tip); document.addEventListener('focusout', () => { $('tip').hidden = true; });
}
export const SOURCES = ['Gebäude und Gelände: Laserscan, 3D-Gebäudemodell, Oberflächenmodell 2026 und Luftbild vom 29.04.2026, Geobasis NRW (dl-de/zero-2-0). Einstrahlung: EUMETSAT CM SAF SARAH-3 über Open-Meteo, geeicht auf den Deutschen Wetterdienst, Mittel 2016–2025. Temperatur und Wind: ERA5, Copernicus.', 'Die Werte sind eine Planungshilfe. Einzelne Jahre weichen um etwa ± 10 % ab. Nicht geprüft sind Statik, Dachzustand, Brandschutzabstände und Verschaltung: Teilschatten kann bei Reihenschaltung ohne Optimierer mehr kosten als hier berechnet.'];

let want;
async function switchHouse(id) {
  want = id; for (const b of $('houses').children) b.setAttribute('aria-pressed', b.dataset.h === id);
  if (!H[id] || !scene.scenes[id]) { $('view').classList.add('busy'); try { await loadHouse(id); if (!scene.scenes[id]) await scene.load(H[id], C.LIGHT.cat); } catch (e) { console.error(e); toast('Das Haus konnte nicht geladen werden. Bitte noch einmal versuchen.', 6000); want = S.id; for (const b of $('houses').children) b.setAttribute('aria-pressed', b.dataset.h === S.id); return; } finally { $('view').classList.remove('busy'); } if (want !== id) return; }
  S.id = id; scanN++; clearTimeout(slow); scanRes = null; curMap = null; document.title = 'Solarplaner – ' + H[id].title;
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

// Anzahl: ohne Vorgabe voll belegt, mit Vorgabe sucht der Rechenkern die besten Plätze, ein Klick in 3D legt die Plätze von Hand fest
function clearPick(c) { delete c.pick; delete c.off; }
const cap = i => res[ck()].roofs[i].cap, countOf = i => { const c = cfgs()[i], s = res[ck()].roofs[i]; return c.pick ? c.pick.length : c.off ? s.count : Math.min(c.n ?? s.cap, s.cap); };
function setCount(i, v) { const c = cfgs()[i]; v = Math.max(0, Math.min(cap(i), v)); clearPick(c); c.n = v >= cap(i) && !balkon() ? null : v; compute(); }
function pickRoof(i) { S.sel[ck()] = i; keep(); drawSide(); drawModules(); redrawAnalysis(); clearTimeout(slow); slow = setTimeout(analyse, 60); }
function toggleModule(i, m) { const c = cfgs()[i], p = c.pick || res[ck()].roofs[i].mods.filter(q => !q.off).map(q => q.id), k = p.indexOf(m); clearPick(c); c.pick = k < 0 ? [...p, m] : p.filter(q => q !== m); c.n = c.pick.length; if (c.n === cap(i) && !balkon()) { delete c.pick; c.n = null; } S.sel[ck()] = i; compute(); }
const setCfg = (i, p) => { Object.assign(cfgs()[i], p); clearPick(cfgs()[i]); compute(); };

async function best(goal) {
  const i = sel(), r = house().roofs[i], c = cfgs()[i], cand = []; toast('Suche den besten Winkel …', 0);
  let azs = [r.az]; if (flat(r)) { azs = [...new Set([180, ...axes(r), ...(c.n != null ? [(await mapOf(S.id, i)).best.az] : [])])]; }
  for (const az of azs) for (const ew of flat(r) && goal === 'sum' && c.n == null ? [false, true] : [false]) for (const s of await rpc('scan', { id: S.id, roof: i, cfg: { ...c, az, ew }, opt: opt() })) if (s.count && !(ew && s.tilt > 15)) cand.push({ ...s, az, ew });
  if (!cand.length) return toast('Auf diese Fläche passt kein Modul.');
  const b = goal === 'sum' ? pickBest(cand) : cand.reduce((x, y) => y.spec > x.spec ? y : x); setCfg(i, { tilt: b.par ? r.tilt : b.tilt, az: b.az, ew: b.ew });
  toast(`${b.par ? 'Parallel zum Dach' : b.tilt + '° Neigung'}${flat(r) ? (b.ew ? `, Ost-West (${b.az}°)` : `, nach ${compassName(b.az)} (${b.az}°)`) : ''}: ${mods(b.count)}, ${nf(b.kwh)} kWh im Jahr`, 6000);
}

// ---------- Zeichnen ----------
function drawArt() { for (const b of $('art').children) b.setAttribute('aria-pressed', b.dataset.a === S.art); $('artH').hidden = !balkon(); $('roofsT').textContent = balkon() ? 'Wo sollen die Module hin?' : 'Dachflächen'; }
function drawModules() { const r = res[ck()]; if (r) scene.modules(r.roofs, cfgs().map(c => c.on), sel(), scene.mode === 'schatten' ? r.live.tau : null); }
function drawCompass(h) {
  const s = scene?.sunNow; let o = '<circle r="46" fill="none" stroke="currentColor" stroke-opacity=".25" stroke-width="1.5"/>'; const at = (a, r) => [Math.sin((a - h) * RAD) * r, -Math.cos((a - h) * RAD) * r];
  [['N', 0], ['O', 90], ['S', 180], ['W', 270]].forEach(([n, a]) => { const [x, y] = at(a, 32); o += `<text x="${x}" y="${y + 5}" text-anchor="middle" font-size="14" font-weight="${n === 'N' ? 700 : 500}" fill="currentColor" fill-opacity="${n === 'N' ? 1 : 0.6}">${n}</text>`; });
  if (s) { const [x, y] = at(s.az, 46); o += `<circle cx="${x}" cy="${y}" r="7" fill="${s.el > 0 ? '#ffb81c' : '#7d8a97'}"/>`; if (s.el > 0) o += `<line x1="${x * 0.78}" y1="${y * 0.78}" x2="${x * 0.12}" y2="${y * 0.12}" stroke="#ffb81c" stroke-width="2.5" stroke-linecap="round"/>`; } $('compass').innerHTML = o;
}
function drawNow(l) { const s = scene.sunNow; $('nowKw').textContent = power(l.kw); $('nowSun').textContent = s.el > 0 ? `Sonne ${nf(s.el)}° hoch, ${compassName(s.az)}` : 'Sonne ist untergegangen'; $('nowSh').textContent = l.max > 0.05 ? `${nf(l.shade * 100)} % der Module im Schatten` : ' '; }
function drawSide() {
  const r = res[ck()], h = house(), cs = cfgs(), i = sel(); if (!r) return;
  $('roofs').replaceChildren(...h.roofs.map((q, k) => { const s = r.roofs[k]; return el('li', { class: (k === i ? 'sel ' : '') + (cs[k].on ? '' : 'off') }, el('button', { class: 'pick', onclick: () => pickRoof(k), 'aria-current': k === i }, el('span', { class: 'dot', style: `background:${C.LIGHT.cat[k]}` }), el('span', { class: 'nm' }, q.name), el('span', { class: 'val' }, nf(s.kwh) + ' kWh'), el('small', {}, el('span', {}, `${nf(q.tilt)}° ${compassName(q.az)}`.replace(/^[01]° .*/, 'flach')), el('span', {}, `${mods(s.count)}, ${nf(s.spec)} kWh/kWp`))), el('label', { class: 'sw' }, el('input', { type: 'checkbox', checked: cs[k].on, 'aria-label': q.name + ' belegen', onchange: e => { cs[k].on = e.target.checked; compute(); } }), el('i'))); }));
  drawEdit();
  const t = total(S.id), wp = Math.round(t.kwp * 1000), over = wp > BALKON.wp; $('artH').className = over ? 'hint err' : 'hint'; $('artH').textContent = over ? `${nf(wp)} Wp sind zu viel für ein Balkonkraftwerk. Erlaubt sind ${nf(BALKON.wp)} Wp, das sind ${mods(Math.floor(BALKON.wp / S.wp))} mit ${S.wp} Wp.` : `Der Wechselrichter gibt höchstens 800 W ab, die Module dürfen zusammen ${nf(BALKON.wp)} Wp haben. Jede Fläche zeigt, was sie einbringt.`;
  $('sum').replaceChildren(...[[nf(t.kwh) + ' kWh', 'im Jahr'], [size(t.kwp), mods(t.count)], [nf(t.spec), 'kWh je kWp']].map(([a, b]) => el('div', {}, el('b', {}, a), el('span', {}, b))));
}
let editKey = '';
function drawEdit() {
  const i = sel(), r = house().roofs[i], c = cfgs()[i], s = res[ck()].roofs[i], box = $('edit'), key = ck() + i + s.rack + c.ew + c.orient;
  if (key !== editKey) {
    editKey = key; const sl = (id, label, min, max, step, on, dis) => el('div', { class: 'ctl' }, el('div', { class: 'top' }, el('label', { htmlFor: id }, label), el('output', { id: id + 'O' })), el('input', { id, type: 'range', min, max, step, disabled: !!dis, oninput: e => on(+e.target.value) }));
    box.replaceChildren(...[el('h2', {}, r.name, el('small', {}, flat(r) ? 'frei drehbar' : `fest nach ${compassName(r.az)}, ${nf(r.az)}°`)), el('div', { class: 'ctl' }, el('div', { class: 'top' }, el('label', { htmlFor: 'cnt' }, 'Anzahl Module'), el('output', { id: 'cntO' })), el('div', { class: 'step' }, el('button', { class: 'btn', 'aria-label': 'Ein Modul weniger', onclick: () => setCount(i, countOf(i) - 1) }, '−'), el('input', { id: 'cnt', type: 'range', min: 0, max: s.cap, step: 1, oninput: e => setCount(i, +e.target.value) }), el('button', { class: 'btn', 'aria-label': 'Ein Modul mehr', onclick: () => setCount(i, countOf(i) + 1) }, '+'))), el('p', { class: 'hint', id: 'cntH' }),
      sl('tilt', flat(r) ? 'Aufstellwinkel' : 'Dach- und Aufstellwinkel', 0, c.ew ? 45 : 90, 1, v => setCfg(i, { tilt: Math.abs(v - r.tilt) < 0.7 ? r.tilt : v })), el('p', { class: 'hint', id: 'tiltH' }), el('div', { id: 'fig' }),
      el('div', { class: 'row' }, el('button', { class: 'btn', onclick: () => best('sum'), title: 'Winkel mit dem höchsten Ertrag für die ganze Fläche' }, 'Meiste kWh gesamt'), el('button', { class: 'btn', onclick: () => best('spec'), title: 'Winkel mit dem höchsten Ertrag je Modul' }, 'Meiste kWh je Modul')),
      flat(r) ? sl('az', 'Himmelsrichtung', 0, 355, 5, v => setCfg(i, { az: v })) : null,
      s.rack && !c.ew ? sl('gap', 'Reihenabstand', 0.5, 4, 0.1, v => setCfg(i, { gap: v })) : null,
      flat(r) ? el('div', { class: 'line' }, el('span', {}, 'Doppelreihen (Ost-West-Bauweise)'), el('label', { class: 'sw' }, el('input', { type: 'checkbox', checked: c.ew, 'aria-label': 'Ost-West-Doppelreihen', onchange: e => setCfg(i, e.target.checked ? { ew: true, az: 90, tilt: 10 } : { ew: false, az: 180 }) }), el('i'))) : null,
      el('div', { class: 'line' }, el('span', {}, 'Format'), el('div', { class: 'seg small', role: 'group' }, ...[['auto', 'Auto'], ['hoch', 'Hoch'], ['quer', 'Quer']].map(([v, t]) => el('button', { 'aria-pressed': c.orient === v, onclick: () => setCfg(i, { orient: v }) }, t))))].filter(Boolean));
  }
  const n = countOf(i), top = balkon() ? Math.min(s.cap, 8) : s.cap; $('cnt').max = Math.max(top, n); $('cnt').value = n; $('cntO').textContent = !s.cap ? 'kein Platz' : balkon() ? n : n === s.cap ? `${n}, voll belegt` : `${n} von ${s.cap}`;
  $('cntH').textContent = !s.cap ? 'Mit diesen Einstellungen passt hier kein Modul.' : !c.on ? 'Diese Fläche ist aus. Der Schalter in der Liste nimmt sie dazu.' : c.pick || c.off ? 'Von Hand gewählt, der Schieber sucht neu.' : n < s.cap ? 'Beste Plätze, per Klick in 3D änderbar.' : 'Zum Weglassen in 3D auf ein Modul klicken.';
  $('tilt').value = c.tilt; $('tiltO').textContent = nf(c.tilt) + '°'; if ($('az')) { $('az').value = c.az; $('azO').textContent = c.ew ? `${nf(c.az)}° / ${nf((c.az + 180) % 360)}°` : `${nf(c.az)}° ${compassName(c.az)}`; } if ($('gap')) { $('gap').value = c.gap; $('gapO').textContent = nf(c.gap, 1) + ' × Höhe'; }
  const d = c.tilt - (flat(r) ? 0 : r.tilt); $('tiltH').textContent = s.rack ? (d < 0 ? `${nf(-d)}° flacher als das Dach, aufgeständert` : `${nf(d)}° steiler als ${flat(r) ? 'die Fläche' : 'das Dach'}, aufgeständert`) : 'Liegt parallel auf dem Dach';
  $('fig').innerHTML = tiltFig(r, c, theme());
}
// Seitenansicht: Dachlinie, Modul und Einfallswinkel der Mittagssonne im gewählten Monat
function tiltFig(r, c, Q) {
  const f = flat(r) ? 0 : r.tilt, noon = sunLocal(house(), S.month, S.month > 2 && S.month < 10 ? 13.4 : 12.4).el, W = 336, Hh = 118, x0 = 96, y0 = 98, p = (x, y, a, l) => [x + Math.cos(a * RAD) * l, y - Math.sin(a * RAD) * l], [rx, ry] = p(x0, y0, f, f ? Math.min(130, 84 / Math.sin(f * RAD)) : 150), m0 = p(x0, y0, f, f > 40 ? 34 : 46), up = c.tilt === f ? 5 : 6, a = [m0[0] - Math.sin(f * RAD) * up, m0[1] - Math.cos(f * RAD) * up], b = p(...a, c.tilt, 58), mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], sn = p(...mid, 180 - noon, 78), off = Math.abs(90 - noon - c.tilt);
  return `<svg class="fig" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Seitenansicht mit Modulwinkel"><line x1="10" x2="${W - 10}" y1="${y0}" y2="${y0}" stroke="${Q.base}"/><path d="M${x0} ${y0}L${rx} ${ry}V${y0}Z" fill="${Q.wash}"/><path d="M${x0} ${y0}L${rx} ${ry}" stroke="${Q.solid}" stroke-width="3" stroke-linecap="round"/><path d="M${sn}L${mid}" stroke="#ffb81c" stroke-width="2" stroke-dasharray="1 5" stroke-linecap="round"/><circle cx="${sn[0]}" cy="${sn[1]}" r="8" fill="#ffb81c"/><path d="M${a}L${b}" stroke="${Q.cat[sel()]}" stroke-width="6" stroke-linecap="round"/><text x="${W - 12}" y="24" text-anchor="end" font-size="26" font-weight="650" fill="${Q.ink}">${nf(c.tilt)}°</text><text x="${W - 12}" y="42" text-anchor="end" font-size="12" fill="${Q.sec}">Mittagssonne ${nf(noon)}°,</text><text x="${W - 12}" y="57" text-anchor="end" font-size="12" fill="${Q.sec}">${off < 6 ? 'trifft senkrecht auf' : nf(off) + '° neben senkrecht'}</text></svg>`;
}

export function total(id) { const r = res[ck(id)], on = S.cfg[ck(id)].map((c, i) => c.on ? i : -1).filter(i => i >= 0), q = on.map(i => r.roofs[i]), a = f => q.reduce((s, x) => s + f(x), 0), kwp = a(x => x.kwp), kwh = a(x => x.kwh); return { on, kwp, kwh, cut: a(x => x.cut), count: a(x => x.count), spec: kwp ? kwh / kwp : 0, shade: kwh ? 1 - kwh / a(x => x.shade < 1 ? x.kwh / (1 - x.shade) : 0) : 0, best: on.length ? on.reduce((x, y) => r.roofs[y].spec > r.roofs[x].spec ? y : x) : -1 }; }
const plotW = id => Math.max(300, ($('card-' + id).clientWidth || 640) - 36);
function put(id, c) { const p = $('plot-' + id); p.innerHTML = c.svg; p.tips = c.tips; p.classList.remove('busy'); return p; }
const legend = items => el('div', { class: 'lg' }, ...items.map(([c, t, ln]) => el('span', {}, el('i', { class: ln ? 'ln' : '', style: 'background:' + c }), t)));
function table(head, rows, foot, hi = -1) { const tr = (cs, t) => el('tr', {}, ...cs.map(c => el(t, {}, c instanceof Node ? c : String(c)))); return el('table', {}, el('thead', {}, tr(head, 'th')), el('tbody', {}, ...rows.map((r, i) => { const e = tr(r, 'td'); if (i === hi) e.className = 'hi'; return e; })), foot ? el('tfoot', {}, tr(foot, 'td')) : ''); }
const dotName = (k, n) => el('span', {}, el('span', { class: 'dot', style: 'background:' + C.LIGHT.cat[k] }), n);

function drawEval() {
  const r = res[ck()]; if (!r) return; const h = house(), t = total(S.id), Q = theme();
  $('kpis').replaceChildren(...[['Jahresertrag', nf(t.kwh) + ' kWh', 'im typischen Jahr'], ['Anlagengröße', size(t.kwp), `${mods(t.count)} mit ${S.wp} Wp`], ['Ertrag je kWp', nf(t.spec) + ' kWh', 'je höher, desto besser die Lage'], ['Verlust durch Schatten', nf(t.shade * 100, 1) + ' %', S.trees ? 'Haus, Nachbarn, Bäume' : 'ohne Bäume gerechnet'], balkon() ? ['Durch die 800-W-Grenze', nf(t.cut) + ' kWh', t.cut < 0.5 ? 'geht nichts verloren' : 'gehen im Jahr verloren'] : ['Beste Fläche', t.best < 0 ? '–' : nf(r.roofs[t.best].spec) + ' kWh/kWp', t.best < 0 ? 'keine Fläche belegt' : h.roofs[t.best].name]].map(([a, b, c]) => el('div', {}, el('span', {}, a), el('b', {}, b), el('small', {}, c))));
  const se = t.on.map(i => ({ name: h.roofs[i].name, color: Q.cat[i], v: Array.from(r.roofs[i].month) })), sum = MONTHS.map((_, m) => se.reduce((s, q) => s + q.v[m], 0));
  const p = put('month', C.monthly(Q, plotW('month'), 290, se, S.month)); if (se.length > 1) p.append(legend(se.map(q => [q.color, q.name])));
  $('cap-month').textContent = `${h.title}, ${nf(sum.slice(3, 9).reduce((a, b) => a + b, 0) / (t.kwh || 1) * 100)} % fallen zwischen April und September an`;
  $('tab-month').replaceChildren(table(['kWh', ...se.map(q => q.name), 'Summe', 'pro Tag'], MONTHS.map((m, i) => [m, ...se.map(q => nf(q.v[i])), nf(sum[i]), nf(sum[i] / MDAYS[i], 1)]), ['Jahr', ...se.map(q => nf(q.v.reduce((a, b) => a + b, 0))), nf(t.kwh), nf(t.kwh / 365, 1)], S.month));
  drawDaily(); drawRoofTable(); drawCompare();
}
export const avgDay = (id, m) => { const t = total(id), a = Array(24).fill(0); t.on.forEach(i => { for (let k = 0; k < 24; k++) a[k] += res[ck(id)].roofs[i].prof[m * 24 + k]; }); return a; };
function drawDaily() {
  const r = res[ck()]; if (!r) return; const Q = theme(), a = avgDay(S.id, S.month), d = r.live.day, p = put('day', C.daily(Q, plotW('day'), 290, d, a, S.month, S.hour)); p.append(legend([[Q.sun, 'klarer Himmel', 1], [Q.avg, 'Durchschnitt im ' + MONTHS[S.month], 1]]));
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
  $('cap-tilt').textContent = `${r.name}: ${c.n == null ? 'ganze Fläche neu belegt' : `mit ${c.n === 1 ? 'einem Modul' : c.n + ' Modulen'} gerechnet`}. Empfehlung: ${b.par ? 'parallel zum Dach' : b.tilt + '°'}${c.n == null ? ` mit ${b.count} Modulen` : ''}.`;
  $('tab-tilt').replaceChildren(table(['Winkel', 'Module', 'kWp', 'kWh im Jahr', 'kWh je kWp'], scanRes.map(s => [s.tilt + '°' + (s.par ? ' (wie Dach)' : ''), s.count, nf(s.kwp, 1), nf(s.kwh), nf(s.spec)]), null, scanRes.indexOf(near)));
}
function redrawAnalysis() { if (curMap) drawMap(curMap); drawTilt(); }
export const roofRows = id => H[id].roofs.map((r, i) => { const s = res[ck(id)].roofs[i], c = S.cfg[ck(id)][i], m = maps[mapKey(id) + i]; return { i, r, s, c, pct: m ? yieldAt(m, { tilt: c.tilt, az: flat(r) ? c.az : r.az }) / m.best.y : null, best: m?.best }; });
function drawRoofTable() {
  if (!res[ck()]) return;
  const rows = roofRows(S.id).sort((a, b) => b.s.spec - a.s.spec), t = total(S.id); $('cap-roofs').textContent = 'Sortiert nach Ertrag je kWp. „Vom Optimum“ vergleicht Neigung und Richtung mit dem besten Wert an dieser Stelle.';
  $('plot-roofs').replaceChildren(el('div', { class: 'tw' }, table(['Fläche', 'Neigung', 'Richtung', 'Module', 'kWp', 'kWh im Jahr', 'kWh je kWp', 'Schatten', 'Vom Optimum'], rows.map(q => [dotName(q.i, q.r.name + (q.c.on ? '' : ' (aus)')), nf(q.c.tilt) + '°', q.c.ew ? 'Ost-West' : compassName(flat(q.r) ? q.c.az : q.r.az), q.s.count, nf(q.s.kwp, 1), nf(q.s.kwh), nf(q.s.spec), nf(q.s.shade * 100) + ' %', q.pct == null || q.c.ew ? '–' : nf(q.pct * 100) + ' %']), ['Belegt', '', '', t.count, nf(t.kwp, 1), nf(t.kwh), nf(t.spec), nf(t.shade * 100) + ' %', '']))); $('plot-roofs').classList.remove('busy');
}
const done = () => houses.map(h => h.id).filter(id => H[id] && res[ck(id)]);
export const compareRows = () => done().map(id => { const t = total(id); return [H[id].title, t.on.map(i => H[id].roofs[i].name).join(', ') || 'keine', t.count, nf(t.kwp, 1), nf(t.kwh), nf(t.spec), nf(t.shade * 100, 1) + ' %']; });
export const CMP = ['Haus', 'Belegte Flächen', 'Module', 'kWp', 'kWh im Jahr', 'kWh je kWp', 'Schatten'];
function drawCompare() { const w = compareRows(); const cut = a => a.filter((_, i) => i !== 1); $('cap-cmp').textContent = (balkon() ? 'Balkonkraftwerk mit' : 'Dachanlage mit') + ' den jeweils eingestellten Flächen, Winkeln und Modulen'; $('plot-cmp').replaceChildren(el('div', { class: 'tw' }, table(cut(CMP), w.map(cut), null, done().indexOf(S.id))), ...w.map(q => el('p', { class: 'hint' }, `${q[0]}: ${q[1]}`))); }

function tip(e) {
  const t = e.target.closest?.('[data-i]'), p = t?.closest('.plot'), box = $('tip'), d = p?.tips?.[+t.dataset.i]; if (!d) { box.hidden = true; return; }
  box.replaceChildren(el('h4', {}, d.title), ...d.rows.map(([c, v, n]) => el('div', {}, c ? el('i', { style: 'background:' + c }) : null, el('b', {}, String(v)), el('span', {}, n)))); box.hidden = false;
  const b = t.getBoundingClientRect(), x = e.clientX ?? b.right, y = e.clientY ?? b.top; box.style.left = Math.min(innerWidth - box.offsetWidth - 8, x + 14) + 'px'; box.style.top = Math.max(8, Math.min(innerHeight - box.offsetHeight - 8, y - box.offsetHeight - 10)) + 'px';
}

async function pdf() {
  const b = $('pdf'); b.disabled = true; b.textContent = 'Bericht wird erstellt …';
  try {
    await others(); const id = S.id, i = sel(); for (let k = 0; k < H[id].roofs.length; k++) await mapOf(id, k); const scan = await rpc('scan', { id, roof: i, cfg: cfgs()[i], opt: opt() });
    const { report } = await import('./report.js'); const name = await report({ S, h: H[id], r: res[ck(id)], cfg: cfgs(), balkon: balkon(), size, mods, t: total(id), sel: i, map: await mapOf(id, i), scan, rows: roofRows(id), cmp: compareRows(), CMP, avg: avgDay(id, S.month), scene, sources: SOURCES, compassName, clock, flat }); toast(name + ' wurde gespeichert.');
  } catch (e) { console.error(e); toast('Der Bericht konnte nicht erstellt werden: ' + e.message, 7000); } finally { b.disabled = false; b.textContent = 'Als PDF speichern'; }
}
boot();
