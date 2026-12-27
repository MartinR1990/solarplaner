import { BALKON, DEFAULTS, MONTHS, MDAYS, gunzip, parseHouse, sunLocal, pickBest, RAD } from './engine.js';
import { Scene } from './scene.js';
import * as C from './charts.js';
import * as T from './tresor.js';
import { MUSTER } from './speicher.js';

const $ = id => document.getElementById(id), nf = (v, d = 0) => v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const k in props) { if (k === 'class') e.className = props[k]; else if (k.startsWith('on')) e.addEventListener(k.slice(2), props[k]); else if (k in e && k !== 'list') e[k] = props[k]; else e.setAttribute(k, props[k]); } e.append(...kids.filter(k => k != null)); return e; };
const LS = 'solarplaner.v1', H = {}, res = {}, maps = {};
let S = { id: null, month: 5, hour: 13.5, sel: {}, cfg: {}, art: 'dach', use: {}, bat: {}, price: 37, feed: 7, limit: 50, goal: 'geld', wander: false, wp: 450, ml: 1762, mw: 1134, loss: 14, trees: true, thermal: true, theme: null }, scene, tab = {}, scanRes = null, wk, seq = 0; const calls = new Map();
try { S = { ...S, ...JSON.parse(localStorage.getItem(LS) || '{}') }; } catch { /* erster Start */ }
for (const id in S.off || {}) S.off[id].forEach((o, i) => { if (o.length && S.cfg[id]?.[i]) S.cfg[id][i].off = o; }); delete S.off;   // Abwahl aus der ersten Fassung
const keep = () => { try { localStorage.setItem(LS, JSON.stringify(S)); } catch { /* privater Modus */ } };
const rpc = (fn, arg, tr = []) => new Promise((ok, no) => { const n = ++seq; calls.set(n, [ok, no]); wk.postMessage({ n, fn, arg }, tr); });
const opt = () => ({ ...DEFAULTS, wp: S.wp, modH: Math.max(S.ml, S.mw) / 1000, modW: Math.min(S.ml, S.mw) / 1000, loss: S.loss, trees: S.trees, ignore: S.thermal ? [] : ['Solarthermie'], ac: balkon() ? BALKON.ac : 0 });
// Jedes Haus hat zwei getrennte Planungen: ganze Dachanlage und Balkonkraftwerk
const balkon = () => S.art === 'balkon', ck = (id = S.id) => balkon() ? id + '#b' : id;
const house = () => H[S.id], cfgs = () => S.cfg[ck()], sel = () => S.sel[ck()] ?? 0, theme = () => document.documentElement.dataset.theme === 'dark' ? C.DARK : C.LIGHT;
const clock = h => { const m = Math.round(h * 60); return `${String(m / 60 | 0).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
const compassName = a => ['Nord', 'Nordost', 'Ost', 'Südost', 'Süd', 'Südwest', 'West', 'Nordwest'][Math.round(a / 45) % 8];
// Verbrauch je Haus, Speicher je Haus und Art der Anlage
const useOf = id => S.use[id] ||= { kwh: 4000, muster: 'std' }, batOf = id => S.bat[ck(id)] ||= { on: false, kwh: balkon() ? 2 : 8 };
const useArg = id => ({ ...useOf(id), cap: batOf(id).on ? batOf(id).kwh : 0, plan: batOf(id).on && !!batOf(id).plan, price: S.price / 100, feed: balkon() ? 0 : S.feed / 100, limit: S.limit / 100 });
const flat = r => r.type !== 'haupt', mods = n => n === 1 ? '1 Modul' : nf(n) + ' Module';
const size = kwp => balkon() ? nf(kwp * 1000) + ' Wp' : nf(kwp, 1) + ' kWp', power = kw => balkon() ? nf(kw * 1000) + ' W' : nf(kw, 1) + ' kW';
// Eingabefeld für genaue Werte aus dem Datenblatt. Komma und Punkt gelten beide, eine Einheit dahinter stört nicht
const zahl = t => { const m = /^\s*([\d.,]*\d)\s*[a-zA-Z]*\s*$/.exec(t); if (!m) return NaN; const p = m[1].replace(/,/g, '.').split('.'), e = p.length > 1 ? '.' + p.pop() : ''; return +(p.join('') + e); };
const field = (id, label, unit, on) => el('span', { class: 'num' }, el('input', { id, type: 'text', inputmode: 'decimal', autocomplete: 'off', 'aria-label': `${label} in ${unit}`, onfocus: e => e.target.select(), onkeydown: e => { if (e.key === 'Enter') e.target.blur(); }, onchange: e => on(zahl(e.target.value)) }), el('span', {}, unit));
const fit = (v, lo, hi, unit) => { if (v < lo || v > hi) toast(`Möglich sind ${nf(lo, lo % 1 ? 1 : 0)} bis ${nf(hi)} ${unit}.`, 5000); return Math.max(lo, Math.min(hi, v)); };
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
      // Neue Flächen kommen hinten dazu, die gespeicherte Planung der anderen bleibt
      for (const art of ['', '#b']) { const d = art ? balkonDefaults(h) : h.roofs.map(defaults), c = S.cfg[id + art]; S.cfg[id + art] = c?.length <= d.length ? [...c, ...d.slice(c.length)] : d; }
      for (const k of [id, id + '#b']) if (S.sel[k] == null) S.sel[k] = Math.max(0, S.cfg[k].findIndex(c => c.on)); H[id] = h;
    })().catch(e => { delete loading[id]; throw e; });
    await loadHouse(S.id);
  } catch (e) { console.error(e); $('lockBtn').disabled = false; return lockMsg('Laden fehlgeschlagen: ' + e.message, true); }
  $('lock').hidden = true; $('app').hidden = false;
  scene = new Scene($('gl'), { onRoof: i => pickRoof(i), onModule: clickModule, onCamera: drawCompass });
  buildStatic(); await switchHouse(S.id);
  for (const h of houses) if (!H[h.id]) { await idle(); await loadHouse(h.id).catch(e => console.error(e)); } others();
}
// Die nicht gezeigten Häuser nachrechnen, wenn sich Annahmen oder Art der Anlage geändert haben
const stamp = id => JSON.stringify([S.cfg[ck(id)], opt(), useArg(id)]);
let oth = 0, last = 0;
// Hintergrundarbeit wartet, solange jemand etwas verstellt
const idle = async () => { while (busy || performance.now() - last < 700) await new Promise(r => setTimeout(r, 120)); };
async function others(now) { const n = ++oth; for (const { id } of houses) { if (!H[id] || id === S.id || res[ck(id)]?.stamp === stamp(id)) continue; if (!now) { await idle(); if (n !== oth) return; } const k = ck(id), st = stamp(id), arg = simArg(id); if (!now) { await rpc('vor', arg); if (n !== oth) return; } const r = await rpc('sim', arg); r.stamp = st; r.use = arg.use; res[k] = r; if (n !== oth) return; drawCompare(); } }
// Himmelsrichtungen, die parallel zu den Dachkanten liegen (zwischen Ost und West)
function axes(r) { const o = []; r.poly.forEach(([x, y], k) => { const [X, Y] = r.poly[(k + 1) % r.poly.length]; if (Math.hypot(X - x, Y - y) < 2.5) return; for (const s of [90, -90]) { const a = Math.round((Math.atan2(X - x, Y - y) / RAD + s + 720) % 360 / 5) * 5; if (a >= 90 && a <= 270 && !o.includes(a)) o.push(a); } }); return o; }
const defaults = r => ({ tilt: r.type === 'flach' ? 15 : r.tilt, az: r.type === 'flach' ? axes(r).reduce((a, b) => Math.abs(b - 180) < Math.abs(a - 180) ? b : a, 90) : flat(r) ? Math.round(r.az) : r.az, ew: false, gap: 1.6, orient: 'auto', on: r.type === 'flach' || (r.type === 'haupt' && !!r.on && r.az > 90 && r.az < 270) });
// Balkonkraftwerk: zwei Module auf einer Fläche, am liebsten auf einem Flachdach, sonst auf der sonnigsten Dachseite
function balkonDefaults(h) { const f = h.roofs.findIndex(r => r.type === 'flach'), k = f >= 0 ? f : h.roofs.reduce((b, r, i) => r.type === 'haupt' && Math.abs(r.az - 180) < Math.abs(h.roofs[b].az - 180) ? i : b, 0); return h.roofs.map((r, i) => ({ ...defaults(r), n: BALKON.n, on: i === k, ...(flat(r) ? { tilt: 30, az: 180 } : {}) })); }
// Eine ausgeschaltete Fläche ohne Module wird mit der üblichen Anzahl gerechnet, sonst stünden dort 0 kWh je kWp. Sie zählt trotzdem nirgends mit
const leer = c => !c.on && (c.n === 0 || c.pick && !c.pick.length), probe = c => { const { pick, off, ...r } = c; return { ...r, n: balkon() ? BALKON.n : null }; };
const simArg = id => ({ id, cfgs: S.cfg[ck(id)].map(c => leer(c) ? probe(c) : c), opt: opt(), use: useArg(id), month: S.month, hour: S.hour });

// ---------- Rechnen: immer nur der neueste Stand ----------
let busy = false, again = false, slow;
async function compute() {
  keep(); last = performance.now(); if (busy) { again = true; return; } busy = true; const k = ck(), st = stamp(S.id), arg = simArg(S.id);   // r.use: womit gerechnet wurde, die Regler können schon weiter sein
  try { const r = await rpc('sim', arg); r.stamp = st; r.use = arg.use; res[k] = r; if (k === ck()) { drawModules(); drawSide(); drawNow(r.live); drawEval(); } } finally { busy = false; }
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
  const s = await rpc('scan', { id, roof: i, cfg: cfgs()[i], opt: opt(), use: useArg(id), leise: true }); if (n !== scanN || !s) return; scanRes = s; drawTilt();
  for (let k = 0; k < H[id].roofs.length; k++) { await mapOf(id, k); if (n !== scanN) return; } drawRoofTable(); others();
}

// ---------- Bedienung ----------
function buildStatic() {
  $('houses').replaceChildren(...houses.map(h => el('button', { onclick: () => switchHouse(h.id), 'data-h': h.id }, h.title)));
  $('art').onclick = e => { const a = e.target.dataset.a; if (!a || a === S.art) return; S.art = a; scanN++; clearTimeout(slow); editKey = ''; msel = null; scanRes = null; drawArt(); drawAkku(); if (res[ck()]) { drawModules(); drawSide(); } redrawAnalysis(); compute(); }; drawArt();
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
  buildModul();
  $('assumeBody').replaceChildren(sl('loss', 'Systemverluste', 5, 25, 1, () => S.loss, v => { S.loss = v; }, ' %'), sw('Bäume berücksichtigen', () => S.trees, v => { S.trees = v; }), sl('price', 'Strompreis', 20, 50, 0.5, () => S.price, v => { S.price = v; }, ' ct/kWh'), sl('feed', 'Einspeisevergütung (Dachanlage)', 0, 13, 0.1, () => S.feed, v => { S.feed = v; }, ' ct/kWh'), sl('limit', 'Einspeisung höchstens', 50, 100, 5, () => S.limit, v => { S.limit = v; }, ' % der kWp'), el('p', { class: 'hint' }, 'Vorbelegt sind der Durchschnittspreis 2026 (BDEW) und die Sätze, die für neue Anlagen ab 2027 vorgesehen sind: 7 ct und höchstens 50 % der Leistung ins Netz. Trag deine Werte ein.'), sw('Solarthermie bleibt auf dem Dach', () => S.thermal, v => { S.thermal = v; for (const k in S.cfg) S.cfg[k].forEach(c => { clearPick(c); delete c.turn; }); S.hand = {}; }), el('p', { class: 'hint' }, 'Zum Dachrand bleiben 25 cm frei. Die Systemverluste umfassen Wechselrichter, Kabel, Schmutz und Alterung.'));
  const card = (id, title, table = true) => el('article', { class: 'card', id: 'card-' + id }, el('header', {}, el('div', {}, el('h3', {}, title), el('p', { id: 'cap-' + id })), table ? el('div', { class: 'seg small' }, ...['Grafik', 'Tabelle'].map((t, i) => el('button', { 'aria-pressed': !i, onclick: e => { tab[id] = i; [...e.target.parentElement.children].forEach((b, k) => b.setAttribute('aria-pressed', k === i)); $('plot-' + id).hidden = !!i; $('tab-' + id).hidden = !i; } }, t))) : null), el('div', { id: 'plot-' + id, class: 'plot' }), el('div', { id: 'tab-' + id, class: 'tw', hidden: true }));
  $('cards').replaceChildren(card('month', 'Ertrag pro Monat'), card('day', 'Tagesverlauf'), card('heat', 'Welche Ausrichtung ist optimal?', false), card('tilt', 'Ertrag nach Aufstellwinkel'), card('sky', 'Sonnenbahn und Hindernisse', false), card('cmp', 'Alle Häuser', false), el('h2', {}, 'Verbrauch und Speicher'), el('div', { class: 'kpis', id: 'kpis2' }), card('flow', 'Woher kommt der Strom?'), card('soc', 'Wie voll ist der Speicher?'), card('bil', 'Wohin geht der Solarstrom?'), card('size', 'Welche Speichergröße passt?'), card('tips', 'Was bringt die Optimierung?', false), card('roofs', 'Dachflächen im Vergleich', false));
  buildAkku();
  let rt, lw = innerWidth; addEventListener('resize', () => { if (innerWidth === lw) return; lw = innerWidth; clearTimeout(rt); rt = setTimeout(() => { drawEval(); redrawAnalysis(); }, 150); });
  document.addEventListener('pointermove', tip); document.addEventListener('focusin', tip); document.addEventListener('focusout', () => { $('tip').hidden = true; });
}
export const sources = h => [`Gebäude und Gelände: Laserscan, 3D-Gebäudemodell, Oberflächenmodell ${h.dom || 2026} und Luftbild vom ${h.photo || '29.04.2026'}, Geobasis NRW (dl-de/zero-2-0). Einstrahlung: EUMETSAT CM SAF SARAH-3 über Open-Meteo, geeicht auf den Deutschen Wetterdienst, Mittel 2016–2025. Temperatur und Wind: ERA5, Copernicus.`, 'Die Werte sind eine Planungshilfe. Einzelne Jahre weichen um etwa ± 10 % ab. Nicht geprüft sind Statik, Dachzustand, Brandschutzabstände und Verschaltung: Teilschatten kann bei Reihenschaltung ohne Optimierer mehr kosten als hier berechnet.', 'Verbrauch: Standardlastprofil Haushalt (BDEW H0), Speicher mit rund 90 % Wirkungsgrad, vorausschauendes Laden mit perfekter Wettervorhersage. Gerechnet wird in Stundenschritten. Kurze Verbrauchsspitzen fallen dabei weg, der echte Eigenverbrauch liegt deshalb meist etwas niedriger.'];

let want;
async function switchHouse(id) {
  const side = document.querySelector('.side'); side.classList.toggle('busy', id !== S.id || stale());   // blass, bis die Zahlen zum gewählten Haus gehören
  want = id; for (const b of $('houses').children) b.setAttribute('aria-pressed', b.dataset.h === id);
  if (!H[id] || !scene.scenes[id]) { $('view').classList.add('busy'); try { await loadHouse(id); if (!scene.scenes[id]) await scene.load(H[id], C.LIGHT.cat); } catch (e) { console.error(e); toast('Das Haus konnte nicht geladen werden. Bitte noch einmal versuchen.', 6000); want = S.id; side.classList.toggle('busy', stale()); for (const b of $('houses').children) b.setAttribute('aria-pressed', b.dataset.h === S.id); return; } finally { $('view').classList.remove('busy'); } if (want !== id) return; }
  S.id = id; msel = null; drawAkku(); scanN++; clearTimeout(slow); scanRes = null; curMap = null; document.title = 'Solarplaner – ' + H[id].title; $('foot').replaceChildren(...sources(H[id]).map(t => el('p', {}, t)));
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
// Eine ausgeschaltete Fläche zählt überall als 0 Module: im Regler, in der Liste und in der Summe
const cap = i => res[ck()]?.roofs[i].cap ?? 0, countOf = i => { const c = cfgs()[i], s = res[ck()]?.roofs[i]; return !c.on || !s ? 0 : c.pick ? c.pick.length : c.off ? s.count : Math.min(c.n ?? s.cap, s.cap); };
// Kurz nach einem Wechsel zeigt die Seitenleiste noch die vorige Planung. Bis sie neu gezeichnet ist, zählt keine Eingabe
let drawn = ''; const stale = () => drawn !== ck();
function setOn(i, on) { if (stale()) return; const c = cfgs()[i]; c.on = on; if (on && (c.n === 0 || c.pick && !c.pick.length)) { clearPick(c); c.n = balkon() ? BALKON.n : null; } S.sel[ck()] = i; msel = null; compute(); }
function setCount(i, v) { if (stale()) return; const c = cfgs()[i]; v = Math.max(0, Math.min(cap(i), v)); clearPick(c); if (!v) return setOn(i, false); c.on = true; c.n = v >= cap(i) && !balkon() ? null : v; msel = null; compute(); }
function pickRoof(i) { if (stale()) return; S.sel[ck()] = i; msel = null; scene.reveal(i); drawMod(); keep(); drawSide(); drawModules(); redrawAnalysis(); clearTimeout(slow); slow = setTimeout(analyse, 60); }
const chosen = i => { const c = cfgs()[i]; return c.pick || res[ck()].roofs[i].mods.filter(q => !q.off).map(q => q.id); };
function setPick(i, p) { const c = cfgs()[i]; clearPick(c); if (!p.length) return setOn(i, false); c.pick = p; c.n = p.length; if (c.n === cap(i) && !balkon()) { delete c.pick; c.n = null; } S.sel[ck()] = i; compute(); }
// Klick in 3D: freier Platz bekommt ein Modul. Auf flachen Flächen öffnet ein Modul seine Einstellungen, auf dem Schrägdach verschwindet es
function clickModule(i, m, da) { if (stale()) return; if (!da) return setPick(i, [...chosen(i), m]); if (!flat(house().roofs[i])) return setPick(i, chosen(i).filter(q => q !== m)); selectMod(i, m); }
const setCfg = (i, p) => { if (stale()) return; const c = cfgs()[i], t = c.turn && Object.keys(c.turn).length; Object.assign(c, p); clearPick(c); delete c.turn; msel = null; if (t) toast('Die einzeln gedrehten Module stehen wieder wie die anderen.', 3500); compute(); };

// ---------- Einzelnes Modul drehen ----------
let msel = null;                                     // { i: Fläche, id: Modul }
function selectMod(i, id) { if (stale()) return; const neu = S.sel[ck()] !== i; S.sel[ck()] = i; msel = { i, id }; if (neu) { redrawAnalysis(); clearTimeout(slow); slow = setTimeout(analyse, 60); } keep(); drawSide(); drawModules(); }
function setTurn(p) { if (stale() || !modOf()) return; const { i, id } = msel, c = cfgs()[i], m = modOf(); if (cap(i) !== countOf(i)) { const p = chosen(i); clearPick(c); c.pick = p; c.n = p.length; } const t = { az: m.az, tilt: m.tilt, ...c.turn?.[id], ...p }; c.turn = { ...c.turn, [id]: t }; compute(); }
const modOf = () => { const m = msel && cfgs()[msel.i].on && res[ck()]?.roofs[msel.i].mods.find(q => q.id === msel.id); return m && !m.off ? m : null; };
const numOf = (i, id) => res[ck()].roofs[i].mods.filter(q => !q.off).findIndex(q => q.id === id) + 1;
let modKey = '';
function drawMod() {
  const m = modOf(), box = $('modBox'); if (!m) { msel = null; box.hidden = true; modKey = ''; return; }
  const { i, id } = msel, c = cfgs()[i], t = c.turn?.[id], key = ck() + i + '|' + id;
  if (key !== modKey) {
    modKey = key; const sl = (id, label, max, step, on) => el('div', { class: 'ctl' }, el('div', { class: 'top' }, el('label', { htmlFor: id }, label), el('output', { id: id + 'O' })), el('input', { id, type: 'range', min: 0, max, step, oninput: e => on(+e.target.value) }));
    box.replaceChildren(el('header', {}, el('span', { id: 'mT' }), el('button', { class: 'ghost icon', 'aria-label': 'Schließen', onclick: () => { msel = null; drawMod(); drawSide(); drawModules(); } }, '✕')), sl('mAz', 'Himmelsrichtung', 355, 5, v => setTurn({ az: v })), sl('mTilt', 'Aufstellwinkel', 90, 1, v => setTurn({ tilt: v })), el('p', { class: 'hint', id: 'mH' }),
      el('div', { class: 'row' }, el('button', { class: 'btn', id: 'mReset', onclick: () => { delete cfgs()[i].turn[id]; compute(); } }, 'Wie die anderen'), el('button', { class: 'btn', onclick: () => { msel = null; setPick(i, chosen(i).filter(q => q !== id)); } }, 'Wegnehmen')));
  }
  const az = Math.round(t?.az ?? m.az), ti = t?.tilt ?? m.tilt; $('mT').textContent = `Modul ${numOf(i, id)}, ${house().roofs[i].name}`; $('mAz').value = az; $('mAzO').textContent = `${az}° ${compassName(az)}`; $('mTilt').value = ti; $('mTiltO').textContent = nf(ti) + '°'; $('mReset').disabled = !t;
  $('mH').className = m.eng ? 'hint err' : 'hint'; $('mH').textContent = m.eng ? 'Zu eng: Das Modul stößt an ein anderes oder an den Rand. Nimm ein Nachbarmodul weg.' : `${nf(m.y * S.wp / 1000)} kWh im Jahr. Bei Bedarf rückt das Modul etwas zur Seite.`;
  box.hidden = false;
}

// ---------- Modulgröße und Leistung, gilt für alle Häuser ----------
const MASSE = [[1722, 1134], [1762, 1134], [1961, 1134], [2278, 1134]];
const masse = (a = S.ml, b = S.mw) => Math.max(a, b) + 'x' + Math.min(a, b);   // welche Seite in welchem Feld steht, ist egal
const mm = v => Math.round(v < 10 ? v * 1000 : v < 300 ? v * 10 : v);   // auch in m oder cm eingegeben
function buildModul() {
  const setWp = v => { S.wp = v; drawModul(); compute(); };
  $('modulBody').replaceChildren(
    el('div', { class: 'pair' }, el('div', {}, el('label', { htmlFor: 'ml' }, 'Länge'), field('ml', 'Modullänge', 'mm', v => setMasse(mm(v), S.mw))), el('div', {}, el('label', { htmlFor: 'mw' }, 'Breite'), field('mw', 'Modulbreite', 'mm', v => setMasse(S.ml, mm(v))))),
    el('div', { class: 'ctl' }, el('span', {}, 'Übliche Größen'), el('div', { class: 'chips', id: 'masse', role: 'group', 'aria-label': 'Übliche Modulgrößen' }, ...MASSE.map(([l, b]) => el('button', { 'data-m': l + 'x' + b, title: `${l} × ${b} mm`, onclick: () => setMasse(l, b) }, `${nf(l / 1000, 2)} × ${nf(b / 1000, 2)}`)))),
    el('div', { class: 'ctl' }, el('div', { class: 'top' }, el('label', { htmlFor: 'wpN' }, 'Leistung je Modul'), field('wpN', 'Leistung je Modul', 'Wp', v => { if (isNaN(v)) return drawModul(); setWp(Math.round(fit(v, 100, 750, 'Wp'))); })), el('input', { id: 'wp', type: 'range', min: 100, max: 750, step: 5, 'aria-label': 'Leistung je Modul', oninput: e => setWp(+e.target.value) })),
    el('p', { class: 'hint', id: 'modH' })); drawModul();
}
function drawModul() {
  const a = S.ml * S.mw / 1e6, d = S.wp / a, odd = d < 180 || d > 255; $('ml').value = S.ml; $('mw').value = S.mw; $('wp').value = $('wpN').value = S.wp; $('modS').textContent = `${nf(S.ml / 1000, 2)} × ${nf(S.mw / 1000, 2)} m, ${S.wp} Wp`;
  for (const b of $('masse').children) b.setAttribute('aria-pressed', b.dataset.m === masse());
  $('modH').className = odd ? 'hint err' : 'hint'; $('modH').textContent = odd ? `Das sind ${nf(d)} W je m², üblich sind etwa 200 bis 240. Passt die Leistung zur Größe?` : `${nf(a, 2)} m² je Modul, ${nf(d)} W je m². Maße und Leistung stehen im Datenblatt und gelten hier für alle Häuser.`;
}
// Andere Größe, andere Plätze: Von Hand gewählte Plätze und gedrehte Module gelten nur für ihre Größe. Sie werden dazu gemerkt und
// kommen mit der alten Größe zurück, solange die Fläche sonst nicht verstellt wurde. Die gewünschte Anzahl bleibt
const lage = c => JSON.stringify([c.tilt, c.az, c.ew, c.gap, c.orient, c.n]);
function setMasse(a, b) {
  if (isNaN(a) || isNaN(b)) return drawModul(); const l = fit(a, 400, 2500, 'mm'), w = fit(b, 400, 2500, 'mm'), key = masse(l, w), vor = masse();
  if (l * w < 4e5) { toast('Das Modul wäre kleiner als 0,4 m². Bitte die Maße prüfen.', 5000); return drawModul(); } if (key === vor) { S.ml = l; S.mw = w; keep(); return drawModul(); }
  const hand = {}, own = c => c.pick || c.off || c.turn && Object.keys(c.turn).length, clear = c => { clearPick(c); delete c.turn; }; let weg = 0;
  for (const k in S.cfg) S.cfg[k].forEach((c, i) => { if (own(c)) { (hand[k] ||= {})[i] = { pick: c.pick, off: c.off, turn: c.turn, lage: lage(c) }; weg++; } clear(c); });
  for (const q of Object.values(lastAuto)) q.old.forEach(clear);
  S.hand = { ...S.hand }; if (weg) S.hand[vor] = hand; S.ml = l; S.mw = w; const alt = S.hand[key] || {}; delete S.hand[key];
  for (const k in alt) for (const i in alt[k]) { const c = S.cfg[k]?.[i], { lage: g, ...q } = alt[k][i]; if (c && lage(c) === g) for (const n in q) if (q[n]) c[n] = q[n]; }
  if (weg) toast('Die Plätze sind neu verteilt. Von Hand gewählte oder gedrehte Module kommen mit der alten Größe zurück.', 7000);
  msel = null; drawModul(); for (const k of ['sum', 'roofs']) $(k).classList.add('busy'); compute();   // blass, bis die Zahlen zur neuen Größe gehören
}

// ---------- Verbrauch, Speicher, Optimierung ----------
const ZIEL = { geld: ['Ausgewogen', 'Höchste Ersparnis: selbst genutzter Strom und Einspeisung zusammen.'], eigen: ['Eigenverbrauch', 'Möglichst viel Solarstrom direkt oder über den Speicher selbst nutzen.'], kwh: ['Meiste kWh', 'Höchster Ertrag, egal wann er anfällt.'] };
function buildAkku() {
  const sl = (id, label, on) => el('div', { class: 'ctl', id: id + 'C' }, el('div', { class: 'top' }, el('label', { htmlFor: id }, label), el('output', { id: id + 'O' })), el('input', { id, type: 'range', oninput: e => { on(+e.target.value); drawAkku(); compute(); } }));
  const sw = (id, label, on) => el('div', { class: 'line' }, el('span', {}, label), el('label', { class: 'sw' }, el('input', { id, type: 'checkbox', 'aria-label': label, onchange: e => on(e.target.checked) }), el('i')));
  $('akkuBody').replaceChildren(sl('load', 'Stromverbrauch im Jahr', v => { useOf(S.id).kwh = v; }), el('div', { class: 'seg small wide', id: 'muster', role: 'group', 'aria-label': 'Wann wird Strom verbraucht?' }, ...Object.entries(MUSTER).map(([k, m]) => el('button', { 'data-k': k, onclick: () => { useOf(S.id).muster = k; drawAkku(); compute(); } }, m.name))),
    sw('batOn', 'Mit Speicher rechnen', v => { batOf(S.id).on = v; drawAkku(); compute(); }), el('div', { class: 'ctl', id: 'batC' }, el('div', { class: 'top' }, el('label', { htmlFor: 'batN' }, 'Speichergröße'), field('batN', 'Speichergröße', 'kWh', v => { if (isNaN(v)) return drawAkku(); const [lo, hi] = batMax(); setBat(Math.round(fit(v >= 100 ? v / 1000 : v, lo, hi, 'kWh') * 100) / 100); })), el('input', { id: 'bat', type: 'range', step: 0.5, 'aria-label': 'Speichergröße', oninput: e => setBat(+e.target.value) })), el('p', { class: 'hint', id: 'batH' }), el('div', { id: 'planC' }, sw('plan', 'Vorausschauend laden', v => { batOf(S.id).plan = v; drawAkku(); compute(); }), el('p', { class: 'hint' }, 'Der Speicher nimmt vor allem die Mittagsspitze auf und ist abends trotzdem voll. Dafür muss er eine Wettervorhersage nutzen.')), el('p', { class: 'hint', id: 'akkuH' }),
    el('div', { class: 'auto' }, el('h3', {}, 'Automatisch optimieren'), el('div', { class: 'seg small', id: 'goal', role: 'group', 'aria-label': 'Ziel der Optimierung' }, ...Object.entries(ZIEL).map(([k, [n]]) => el('button', { 'data-k': k, onclick: () => { S.goal = k; keep(); drawAkku(); } }, n))), el('p', { class: 'hint', id: 'goalH' }), sw('wander', 'Auch ausgeschaltete Dächer nutzen', v => { S.wander = v; keep(); }), el('button', { class: 'primary', id: 'autoBtn', onclick: auto }, 'Beste Aufstellung suchen'), el('div', { class: 'res', id: 'autoRes', hidden: true })));
  $('load').min = 1000; $('load').max = 12000; $('load').step = 100; drawAkku();
}
// Wer eine Größe einstellt, will auch mit Speicher rechnen
const batMax = () => balkon() ? [0.5, 10] : [1, 40], setBat = v => { const b = batOf(S.id); b.kwh = v; b.on = true; drawAkku(); compute(); };
function drawAkku() {
  if (!$('load')) return; const u = useOf(S.id), b = batOf(S.id); $('load').value = u.kwh; $('loadO').textContent = nf(u.kwh) + ' kWh'; for (const e of $('muster').children) e.setAttribute('aria-pressed', e.dataset.k === u.muster);
  [$('bat').min, $('bat').max] = batMax(); $('bat').value = b.kwh; $('batN').value = C.kap(b.kwh); $('batC').classList.toggle('aus', !b.on); $('batH').textContent = b.on ? 'Nutzbare Kapazität aus dem Datenblatt.' : 'Der Speicher ist aus. Sobald du eine Größe einstellst, wird er mitgerechnet.'; $('planC').hidden = !b.on; $('plan').checked = !!b.plan; $('batOn').checked = b.on; $('wander').checked = S.wander;
  for (const e of $('goal').children) e.setAttribute('aria-pressed', e.dataset.k === S.goal); $('goalH').textContent = ZIEL[S.goal][1]; drawAkkuOut();
}
function drawAkkuOut() { const e = res[ck()]?.energy; if (e && $('akkuH')) $('akkuH').textContent = e.pv < 1 ? 'Noch kein Modul gesetzt.' : `${nf(e.own)} kWh nutzt du selbst, das sind ${nf(e.own / e.pv * 100)} % vom Solarstrom. Damit sind ${nf(e.autark * 100)} % vom Verbrauch gedeckt.`; drawAuto(); }
const lastAuto = {};                                  // letztes Ergebnis je Planung, mit der Aufstellung davor
async function auto() {
  if (stale()) return;
  const k = ck(), id = S.id, old = structuredClone(cfgs()), plan = !!batOf(id).plan, b = $('autoBtn'); if (!total(id).count) return toast('Schalte zuerst eine Fläche ein. Verteilt werden so viele Module, wie du gesetzt hast.', 6000);
  b.disabled = true; b.textContent = 'Varianten werden verglichen …'; clearTimeout(slow); scanN++;
  try {
    const r = await rpc('optimise', { id, cfgs: old, opt: opt(), use: useArg(id), goal: S.goal, wander: S.wander });
    if (k !== ck() || !r) return toast('Abgebrochen, weil sich eine Einstellung geändert hat.');
    if (r.cfgs) { S.cfg[k] = r.cfgs; batOf(id).plan = r.plan; msel = null; editKey = ''; if (!r.cfgs[sel()].on) S.sel[k] = Math.max(0, r.cfgs.findIndex(c => c.on)); }
    lastAuto[k] = { ...r, old, was: plan, goal: S.goal, stamp: stamp(id) }; drawAkku(); await compute();
  } catch (e) { console.error(e); toast('Die Optimierung ist fehlgeschlagen: ' + e.message, 6000); } finally { b.disabled = false; b.textContent = 'Beste Aufstellung suchen'; }
}
// Ergebnis nur zeigen, solange es zur aktuellen Aufstellung passt. Der Weg zurück bleibt auch danach
const fresh = () => { const q = lastAuto[ck()]; return q && q.stamp === stamp(S.id) ? q : null; };
function drawAuto() {
  const k = ck(), q = lastAuto[k], f = fresh(), box = $('autoRes'); box.hidden = !q || !f && !q.cfgs; if (box.hidden) return;
  const d = (x, y, u) => el('div', {}, `${nf(x)} → `, el('b', {}, `${nf(y)} ${u}`)), back = t => el('button', { onclick: () => { S.cfg[k] = q.old; batOf(S.id).plan = q.was; delete lastAuto[k]; drawAkku(); editKey = ''; msel = null; compute(); } }, t);
  box.replaceChildren(...(!f ? [back('Zurück zur Aufstellung vor der Optimierung')] : !q.cfgs ? [q.steps > 4 ? `Deine Aufstellung ist schon die beste von ${nf(q.steps)} Varianten.` : `Das Dach gibt Winkel und Richtung vor, hier ist nichts zu verbessern.${S.wander ? '' : ' Mit dem Schalter oben kommen andere Dächer dazu.'}`] : [el('div', {}, `Beste von ${nf(q.steps)} Varianten:`), d(q.before.own, q.after.own, 'kWh selbst genutzt'), d(q.before.pv - q.before.lost, q.after.pv - q.after.lost, 'kWh Ertrag'), d(q.before.money, q.after.money, '€ Ersparnis im Jahr'), q.plan && !q.was ? el('div', {}, 'Der Speicher lädt jetzt vorausschauend.') : '', back('Rückgängig')]));
}

async function best(goal) {
  if (stale()) return; const k = ck();
  const i = sel(), r = house().roofs[i], c = cfgs()[i], cand = []; toast('Suche den besten Winkel …', 0);
  let azs = [r.az]; if (flat(r)) { azs = [...new Set([180, ...axes(r), ...(c.n != null ? [(await mapOf(S.id, i)).best.az] : [])])]; }
  for (const az of azs) for (const ew of flat(r) && goal === 'sum' && c.n == null ? [false, true] : [false]) for (const s of await rpc('scan', { id: S.id, roof: i, cfg: { ...c, az, ew }, opt: opt(), use: useArg(S.id) })) if (s.count && !(ew && s.tilt > 15)) cand.push({ ...s, az, ew });
  if (k !== ck() || stale()) return; if (!cand.length) return toast('Auf diese Fläche passt kein Modul.');
  const b = goal === 'sum' ? pickBest(cand) : cand.reduce((x, y) => y.spec > x.spec ? y : x); c.on = true; setCfg(i, { tilt: b.par ? r.tilt : b.tilt, az: b.az, ew: b.ew });
  toast(`${b.par ? 'Parallel zum Dach' : b.tilt + '° Neigung'}${flat(r) ? (b.ew ? `, Ost-West (${b.az}°)` : `, nach ${compassName(b.az)} (${b.az}°)`) : ''}: ${mods(b.count)}, ${nf(b.kwh)} kWh im Jahr`, 6000);
}

// ---------- Zeichnen ----------
function drawArt() { for (const b of $('art').children) b.setAttribute('aria-pressed', b.dataset.a === S.art); $('artH').hidden = !balkon(); $('roofsT').textContent = balkon() ? 'Wo sollen die Module hin?' : 'Dachflächen'; }
function drawModules() { const r = res[ck()]; if (r) scene.modules(r.roofs, cfgs().map(c => c.on), sel(), scene.mode === 'schatten' ? r.live.tau : null, msel); }
function drawCompass(h) {
  const s = scene?.sunNow; let o = '<circle r="46" fill="none" stroke="currentColor" stroke-opacity=".25" stroke-width="1.5"/>'; const at = (a, r) => [Math.sin((a - h) * RAD) * r, -Math.cos((a - h) * RAD) * r];
  [['N', 0], ['O', 90], ['S', 180], ['W', 270]].forEach(([n, a]) => { const [x, y] = at(a, 32); o += `<text x="${x}" y="${y + 5}" text-anchor="middle" font-size="14" font-weight="${n === 'N' ? 700 : 500}" fill="currentColor" fill-opacity="${n === 'N' ? 1 : 0.6}">${n}</text>`; });
  if (s) { const [x, y] = at(s.az, 46); o += `<circle cx="${x}" cy="${y}" r="7" fill="${s.el > 0 ? '#ffb81c' : '#7d8a97'}"/>`; if (s.el > 0) o += `<line x1="${x * 0.78}" y1="${y * 0.78}" x2="${x * 0.12}" y2="${y * 0.12}" stroke="#ffb81c" stroke-width="2.5" stroke-linecap="round"/>`; } $('compass').innerHTML = o;
}
function drawNow(l) { const s = scene.sunNow; $('nowKw').textContent = power(l.kw); $('nowSun').textContent = s.el > 0 ? `Sonne ${nf(s.el)}° hoch, ${compassName(s.az)}` : 'Sonne ist untergegangen'; $('nowSh').textContent = l.max > 0.05 ? `${nf(l.shade * 100)} % der Module im Schatten` : ' '; }
function drawSide() {
  const r = res[ck()], h = house(), cs = cfgs(), i = sel(); if (!r) return; drawn = ck(); document.querySelector('.side').classList.remove('busy'); if (r.stamp === stamp(S.id)) for (const k of ['sum', 'roofs']) $(k).classList.remove('busy');
  $('roofs').replaceChildren(...h.roofs.map((q, k) => { const s = r.roofs[k]; return el('li', { class: (k === i ? 'sel ' : '') + (cs[k].on ? '' : 'off') }, el('button', { class: 'pick', onclick: () => pickRoof(k), 'aria-current': k === i }, el('span', { class: 'dot', style: `background:${C.LIGHT.cat[k]}` }), el('span', { class: 'nm' }, q.name), el('span', { class: 'val' }, cs[k].on ? nf(s.kwh) + ' kWh' : 'aus'), el('small', {}, el('span', {}, `${nf(q.tilt)}° ${compassName(q.az)}`.replace(/^[01]° .*/, 'flach')), el('span', {}, `${cs[k].on ? mods(s.count) : s.cap ? 'Platz für ' + s.cap : 'kein Platz'}${s.cap ? `, ${nf(s.spec)} kWh/kWp` : ''}`))), el('label', { class: 'sw' }, el('input', { type: 'checkbox', checked: cs[k].on, 'aria-label': q.name + ' belegen', onchange: e => setOn(k, e.target.checked) }), el('i'))); }));
  drawEdit(); drawMod(); drawAkkuOut();
  const t = total(S.id), wp = Math.round(t.kwp * 1000), over = wp > BALKON.wp; $('artH').className = over ? 'hint err' : 'hint'; $('artH').textContent = over ? `${nf(wp)} Wp sind zu viel für ein Balkonkraftwerk. Erlaubt sind ${nf(BALKON.wp)} Wp, das sind ${mods(Math.floor(BALKON.wp / S.wp))} mit ${S.wp} Wp.` : `Der Wechselrichter gibt höchstens 800 W ab, die Module dürfen zusammen ${nf(BALKON.wp)} Wp haben. Alle eingeschalteten Flächen zählen zusammen.`;
  $('sum').replaceChildren(...[[nf(t.kwh) + ' kWh', 'im Jahr'], [size(t.kwp), mods(t.count)], [nf(r.energy.own) + ' kWh', 'selbst genutzt']].map(([a, b]) => el('div', {}, el('b', {}, a), el('span', {}, b))));
}
let editKey = '';
function drawEdit() {
  const i = sel(), r = house().roofs[i], c = cfgs()[i], s = res[ck()].roofs[i], box = $('edit'), key = ck() + i + s.rack + c.ew + c.orient;
  if (key !== editKey) {
    editKey = key; const sl = (id, label, min, max, step, on, dis) => el('div', { class: 'ctl' }, el('div', { class: 'top' }, el('label', { htmlFor: id }, label), el('output', { id: id + 'O' })), el('input', { id, type: 'range', min, max, step, disabled: !!dis, oninput: e => on(+e.target.value) }));
    box.replaceChildren(...[el('h2', {}, r.name, el('small', {}, flat(r) ? 'frei drehbar' : `fest nach ${compassName(r.az)}, ${nf(r.az)}°`)), el('div', { class: 'ctl' }, el('div', { class: 'top' }, el('label', { htmlFor: 'cnt' }, 'Anzahl Module'), el('output', { id: 'cntO' })), el('div', { class: 'step' }, el('button', { class: 'btn', 'aria-label': 'Ein Modul weniger', onclick: () => setCount(i, countOf(i) - 1) }, '−'), el('input', { id: 'cnt', type: 'range', min: 0, max: s.cap, step: 1, oninput: e => setCount(i, +e.target.value) }), el('button', { class: 'btn', 'aria-label': 'Ein Modul mehr', onclick: () => setCount(i, countOf(i) + 1) }, '+'))), el('p', { class: 'hint', id: 'cntH' }),
      sl('tilt', flat(r) ? 'Aufstellwinkel' : 'Dach- und Aufstellwinkel', 0, c.ew ? 45 : 90, 1, v => setCfg(i, { tilt: Math.abs(v - r.tilt) < 0.7 ? r.tilt : v })), el('p', { class: 'hint', id: 'tiltH' }), el('div', { id: 'fig' }),
      el('div', { class: 'row' }, el('button', { class: 'btn', onclick: () => best('sum'), title: 'Winkel mit dem höchsten Ertrag für die ganze Fläche' }, 'Meiste kWh gesamt'), el('button', { class: 'btn', onclick: () => best('spec'), title: 'Winkel mit dem höchsten Ertrag je Modul' }, 'Meiste kWh je Modul')),
      flat(r) ? sl('az', 'Himmelsrichtung für alle', 0, 355, 5, v => setCfg(i, { az: v })) : null,
      flat(r) ? el('div', { class: 'ctl', id: 'chipsC' }, el('span', {}, 'Einzelne Module drehen'), el('div', { class: 'chips', id: 'chips' })) : null,
      s.rack && !c.ew ? sl('gap', 'Reihenabstand', 0.5, 4, 0.1, v => setCfg(i, { gap: v })) : null,
      flat(r) ? el('div', { class: 'line' }, el('span', {}, 'Doppelreihen (Ost-West-Bauweise)'), el('label', { class: 'sw' }, el('input', { type: 'checkbox', checked: c.ew, 'aria-label': 'Ost-West-Doppelreihen', onchange: e => setCfg(i, e.target.checked ? { ew: true, az: 90, tilt: 10 } : { ew: false, az: 180 }) }), el('i'))) : null,
      el('div', { class: 'line' }, el('span', {}, 'Format'), el('div', { class: 'seg small', role: 'group' }, ...[['auto', 'Auto'], ['hoch', 'Hoch'], ['quer', 'Quer']].map(([v, t]) => el('button', { 'aria-pressed': c.orient === v, onclick: () => setCfg(i, { orient: v }) }, t))))].filter(Boolean));
  }
  const n = countOf(i), top = balkon() ? Math.min(s.cap, Math.max(8, Math.floor(BALKON.wp / S.wp))) : s.cap; $('cnt').max = Math.max(top, n); $('cnt').value = n; const sum = cfgs().reduce((a, q, k) => a + countOf(k), 0); $('cntO').textContent = (!s.cap ? 'kein Platz' : balkon() && c.on ? n : n === s.cap ? `${n}, voll belegt` : `${n} von ${s.cap}`) + (s.cap && sum !== n ? `, insgesamt ${sum}` : '');
  $('cntH').textContent = !s.cap ? 'Mit diesen Einstellungen passt hier kein Modul.' : !c.on ? `Fläche ist aus. Mit dem Schieber kommen Module dazu${balkon() ? '' : `, Platz ist für ${s.cap}`}.` : c.pick || c.off ? 'Von Hand gewählt, der Schieber sucht neu.' : flat(r) ? 'Klick auf ein Modul: drehen oder wegnehmen.' : n < s.cap ? 'Beste Plätze, per Klick in 3D änderbar.' : 'Zum Weglassen in 3D auf ein Modul klicken.';
  if ($('chips')) { const ms = c.on ? s.mods.filter(q => !q.off) : []; $('chipsC').hidden = !ms.length; $('chips').replaceChildren(...ms.map((m, k) => { const b = el('button', { class: (c.turn?.[m.id] ? 'own ' : '') + (m.eng ? 'eng' : ''), 'aria-pressed': msel?.i === i && msel.id === m.id, 'aria-label': `Modul ${k + 1}, ${compassName(m.az)}`, title: `${nf(m.az)}° ${compassName(m.az)}, ${nf(m.tilt)}°`, onclick: () => selectMod(i, m.id) }); b.innerHTML = `<svg viewBox="-8 -8 16 16" width="15" height="15"><path d="M0 -6L4.5 5L0 2.5L-4.5 5Z" fill="currentColor" transform="rotate(${m.az})"/></svg>${k + 1}`; return b; })); }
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
  drawDaily(); drawRoofTable(); drawCompare(); drawEnergy();
}
const dayOf = (e, m) => Object.fromEntries(Object.entries(e.day).map(([k, a]) => [k, Array.from(a.slice(m * 24, m * 24 + 24))]));
export const BIL = Q => [['direct', Q.direct || Q.sun, 'direkt genutzt'], ['charge', Q.akku, 'in den Speicher'], ['feed', Q.feed, 'eingespeist'], ['lost', Q.solid, 'nicht nutzbar']];
function drawEnergy() {
  const r = res[ck()]; if (!r) return; const e = r.energy, Q = theme(), u = r.use, D = dayOf(e, S.month), la = fresh(), kap = C.kap;
  $('kpis2').replaceChildren(...[['Selbst genutzt', nf(e.own) + ' kWh', `${nf(e.pv ? e.own / e.pv * 100 : 0)} % vom Solarstrom`], ['Gedeckter Verbrauch', nf(e.autark * 100) + ' %', `von ${nf(e.load)} kWh im Jahr`], ['Eingespeist', nf(e.feed) + ' kWh', balkon() ? 'ohne Vergütung' : `für ${nf(S.feed, 1)} ct je kWh`], ['Aus dem Netz', nf(e.grid) + ' kWh', `zu ${nf(S.price, S.price % 1 ? 1 : 0)} ct je kWh`], ['Ersparnis', nf(e.money) + ' €', 'im Jahr, ohne Anschaffung']].map(([a, b, c]) => el('div', {}, el('span', {}, a), el('b', {}, b), el('small', {}, c))));
  const fl = C.flow(Q, plotW('flow'), 290, D, S.month); put('flow', fl).append(legend([[Q.direct || Q.sun, 'direkt vom Dach'], ...(u.cap ? [[Q.akku, 'aus dem Speicher']] : []), [Q.solid, 'aus dem Netz'], ...(fl.line ? [[Q.ink, 'Solarertrag', 1]] : [])]));
  const s = a => a.reduce((x, y) => x + y, 0), ver = s(D.direct) + s(D.bat) + s(D.grid); $('cap-flow').textContent = `Mittlerer Tag im ${MONTHS[S.month]}: ${nf((s(D.direct) + s(D.bat)) / ver * 100)} % vom Verbrauch kommen vom Dach${u.cap ? `, davon ${nf(s(D.bat), 1)} kWh über den Speicher` : ''}`;
  $('tab-flow').replaceChildren(table(['Uhrzeit', 'Solarertrag kW', 'direkt', 'aus Speicher', 'aus Netz', 'in Speicher', 'ins Netz'], D.pv.map((v, k) => [clock(k), nf(v, 2), nf(D.direct[k], 2), nf(D.bat[k], 2), nf(D.grid[k], 2), nf(D.charge[k], 2), nf(D.feed[k], 2)]), ['kWh am Tag', ...['pv', 'direct', 'bat', 'grid', 'charge', 'feed'].map(k => nf(s(D[k]), 1))]));
  $('card-soc').hidden = !u.cap; if (u.cap) { const hi = Math.max(...D.soc), lo = Math.min(...D.soc), at = v => clock(D.soc.indexOf(v) + 1); put('soc', C.soc(Q, plotW('soc'), 290, D, u.cap, S.month)); $('cap-soc').textContent = `Mittlerer Tag im ${MONTHS[S.month]}: am vollsten um ${at(hi)} Uhr mit ${nf(hi, 1)} kWh, am leersten um ${at(lo)} Uhr mit ${nf(lo, 1)} kWh. ${u.plan ? 'Lädt vorausschauend.' : 'Lädt sofort.'}`; $('tab-soc').replaceChildren(table(['Ende der Stunde', 'Ladestand kWh', 'geladen kWh', 'entnommen kWh'], D.soc.map((v, k) => [clock(k + 1), nf(v, 2), nf(D.charge[k], 2), nf(D.bat[k], 2)]))); }
  const se = BIL(Q).filter(([k]) => e[k] > 0.5).map(([k, c, n]) => ({ name: n, color: c, v: Array.from(e.mon[k]) })); put('bil', C.monthly(Q, plotW('bil'), 290, se, S.month)).append(legend(se.map(q => [q.color, q.name])));
  $('cap-bil').textContent = e.lost < 1 ? 'Solarstrom je Monat nach Verwendung' : `Solarstrom je Monat nach Verwendung. ${nf(e.lost)} kWh gehen im Jahr ${balkon() ? 'an der 800-W-Grenze' : 'an der Einspeisegrenze'} verloren.`;
  $('tab-bil').replaceChildren(table(['kWh', ...se.map(q => q.name), 'aus dem Netz', 'gedeckt'], MONTHS.map((m, i) => [m, ...se.map(q => nf(q.v[i])), nf(e.mon.grid[i]), nf((1 - e.mon.grid[i] / e.mon.load[i]) * 100) + ' %']), ['Jahr', ...se.map(q => nf(q.v.reduce((a, b) => a + b, 0))), nf(e.grid), nf(e.autark * 100) + ' %'], S.month));
  const z = e.sizes[0], cur = e.sizes.find(q => q.cap === u.cap); put('size', C.sizes(Q, plotW('size'), 290, e.sizes, u.cap));
  $('cap-size').textContent = u.cap ? `${kap(u.cap)} kWh Speicher sparen im Jahr ${nf(cur.money - z.money)} € mehr als ohne und werden rund ${nf(cur.cycles)}-mal voll geladen.` : `Ohne Speicher gerechnet. Zum Vergleich: ${kap(e.sizes[3].cap)} kWh würden im Jahr ${nf(e.sizes[3].money - z.money)} € mehr sparen.`;
  $('tab-size').replaceChildren(table(['Speicher', 'selbst genutzt', 'gedeckt', 'Ersparnis', 'mehr als ohne'], e.sizes.map(q => [q.cap ? kap(q.cap) + ' kWh' : 'ohne', nf(q.own) + ' kWh', nf(q.autark * 100) + ' %', nf(q.money) + ' €', q.cap ? nf(q.money - z.money) + ' €' : '–']), null, e.sizes.indexOf(cur)));
  $('card-tips').hidden = !la; $('cap-tips').textContent = la ? `Ziel „${ZIEL[la.goal][0]}“, ${nf(la.steps)} Varianten verglichen` : '';
  $('plot-tips').replaceChildren(la ? el('div', { class: 'tw' }, table(['', 'vorher', 'nachher'], [['Ertrag', la.before.pv - la.before.lost, la.after.pv - la.after.lost, 'kWh'], ['Selbst genutzt', la.before.own, la.after.own, 'kWh'], ['Aus dem Netz', la.before.grid, la.after.grid, 'kWh'], ['Nicht nutzbar', la.before.lost, la.after.lost, 'kWh'], ['Ersparnis im Jahr', la.before.money, la.after.money, '€']].map(([n, a, b, u]) => [n, nf(a) + ' ' + u, nf(b) + ' ' + u]))) : '');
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
  $('plot-roofs').replaceChildren(el('div', { class: 'tw' }, table(['Fläche', 'Neigung', 'Richtung', 'Module', 'kWp', 'kWh im Jahr', 'kWh je kWp', 'Schatten', 'Vom Optimum'], rows.map(q => [dotName(q.i, q.r.name + (q.c.on ? '' : ' (aus)')), nf(q.c.tilt) + '°', q.s.spun ? 'gemischt' : q.c.ew ? 'Ost-West' : compassName(flat(q.r) ? q.c.az : q.r.az), ...(q.c.on ? [q.s.count, nf(q.s.kwp, 1), nf(q.s.kwh)] : ['–', '–', '–']), nf(q.s.spec), nf(q.s.shade * 100) + ' %', q.pct == null || q.c.ew ? '–' : nf(q.pct * 100) + ' %']), ['Belegt', '', '', t.count, nf(t.kwp, 1), nf(t.kwh), nf(t.spec), nf(t.shade * 100) + ' %', '']))); $('plot-roofs').classList.remove('busy');
}
const done = () => houses.map(h => h.id).filter(id => H[id] && res[ck(id)]);
export const compareRows = () => done().map(id => { const t = total(id); return [H[id].title, t.on.map(i => H[id].roofs[i].name).join(', ') || 'keine', t.count, nf(t.kwp, 1), nf(t.kwh), nf(t.spec), nf(t.shade * 100, 1) + ' %', nf(res[ck(id)].energy.own)]; });
export const CMP = ['Haus', 'Belegte Flächen', 'Module', 'kWp', 'kWh im Jahr', 'kWh je kWp', 'Schatten', 'selbst genutzt'];
function drawCompare() { const w = compareRows(); const cut = a => a.filter((_, i) => i !== 1); $('cap-cmp').textContent = (balkon() ? 'Balkonkraftwerk mit' : 'Dachanlage mit') + ' den jeweils eingestellten Flächen, Winkeln und Modulen'; $('plot-cmp').replaceChildren(el('div', { class: 'tw' }, table(cut(CMP), w.map(cut), null, done().indexOf(S.id))), ...w.map(q => el('p', { class: 'hint' }, `${q[0]}: ${q[1]}`))); }

function tip(e) {
  const t = e.target.closest?.('[data-i]'), p = t?.closest('.plot'), box = $('tip'), d = p?.tips?.[+t.dataset.i]; if (!d) { box.hidden = true; return; }
  box.replaceChildren(el('h4', {}, d.title), ...d.rows.map(([c, v, n]) => el('div', {}, c ? el('i', { style: 'background:' + c }) : null, el('b', {}, String(v)), el('span', {}, n)))); box.hidden = false;
  const b = t.getBoundingClientRect(), x = e.clientX ?? b.right, y = e.clientY ?? b.top; box.style.left = Math.min(innerWidth - box.offsetWidth - 8, x + 14) + 'px'; box.style.top = Math.max(8, Math.min(innerHeight - box.offsetHeight - 8, y - box.offsetHeight - 10)) + 'px';
}

async function pdf() {
  const b = $('pdf'); b.disabled = true; b.textContent = 'Bericht wird erstellt …';
  try {
    await others(true); const id = S.id, i = sel(); for (let k = 0; k < H[id].roofs.length; k++) await mapOf(id, k); const scan = await rpc('scan', { id, roof: i, cfg: cfgs()[i], opt: opt(), use: useArg(id) });
    const { report } = await import('./report.js'); const name = await report({ S, h: H[id], r: res[ck(id)], cfg: cfgs(), balkon: balkon(), energy: res[ck(id)].energy, day: dayOf(res[ck(id)].energy, S.month), use: res[ck(id)].use, muster: MUSTER[useOf(id).muster].name.toLowerCase(), BIL, size, mods, t: total(id), sel: i, map: await mapOf(id, i), scan, rows: roofRows(id), cmp: compareRows(), CMP, avg: avgDay(id, S.month), scene, sources: sources(H[id]), compassName, clock, flat }); toast(name + ' wurde gespeichert.');
  } catch (e) { console.error(e); toast('Der Bericht konnte nicht erstellt werden: ' + e.message, 7000); } finally { b.disabled = false; b.textContent = 'Als PDF speichern'; }
}
boot();
