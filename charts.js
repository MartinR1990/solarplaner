// Diagramme als SVG-Text. Farben kommen als feste Werte, damit Bildschirm und PDF dieselben Funktionen nutzen.
import { MONTHS, sunLocal } from './engine.js';
import { RAMP } from './scene.js';
export const LIGHT = { ink: '#191f26', sec: '#5c6672', grid: '#e6e9ed', base: '#bcc4cc', surface: '#ffffff', wash: '#eef1f4', cat: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17'], solid: '#aab3bc', tree: '#9cc39a', sun: '#d98e00', avg: '#6a4ce2', akku: '#009488', feed: '#5b6ee1' };
export const DARK = { ink: '#eef2f5', sec: '#9fabb6', grid: '#2b353f', base: '#4a5763', surface: '#1a222b', wash: '#232d37', cat: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23'], solid: '#55616d', tree: '#3f6a48', sun: '#ffc23d', avg: '#9887ef', direct: '#d28e05', akku: '#17a398', feed: '#7383f0' };
const nf = (v, d = 0) => v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const nice = m => { if (m <= 0) return 1; const p = 10 ** Math.floor(Math.log10(m / 4)), q = m / 4 / p; return (q <= 1 ? 1 : q <= 2 ? 2 : q <= 2.5 ? 2.5 : q <= 5 ? 5 : 10) * p; };
const txt = (x, y, s, c, a = 'middle', extra = '') => `<text x="${x}" y="${y}" fill="${c}" text-anchor="${a}" ${extra}>${esc(s)}</text>`;
const wrap = (w, h, body, label) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(label)}" font-family="system-ui,-apple-system,'Segoe UI',Helvetica,Arial,sans-serif" font-size="12">${body}</svg>`;
function yAxis(T, x0, x1, y, max, step, unit, dec) { let s = ''; for (let v = 0; v <= max + 1e-9; v += step) s += `<line x1="${x0}" x2="${x1}" y1="${y(v)}" y2="${y(v)}" stroke="${v ? T.grid : T.base}"/>` + txt(x0 - 8, y(v) + 4, nf(v, dec), T.sec, 'end'); return s + txt(x0 - 8, 12, unit, T.sec, 'end'); }
const cap = (x, y, w, h, r) => { r = Math.min(r, h, w / 2); return `M${x} ${y + h}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h}Z`; };

export function monthly(T, w, h, series, sel) {
  const L = 48, R = 8, B = 26, top = 22, tot = MONTHS.map((_, m) => series.reduce((s, q) => s + q.v[m], 0)), mx = Math.max(...tot, 1), st = nice(mx), M = Math.ceil(mx / st) * st, y = v => top + (h - top - B) * (1 - v / M), bw = (w - L - R) / 12, cw = Math.min(24, bw * 0.62), tips = [], pk = tot.indexOf(Math.max(...tot));
  let s = yAxis(T, L, w - R, y, M, st, 'kWh', 0);
  MONTHS.forEach((n, m) => {
    const x = L + bw * m + (bw - cw) / 2; let a = 0; const on = series.filter(q => q.v[m] > 0);
    if (m === sel) s += `<rect x="${L + bw * m + 1}" y="${top}" width="${bw - 2}" height="${h - top - B}" fill="${T.wash}" rx="4"/>`;
    on.forEach((q, i) => { const y1 = y(a + q.v[m]), hh = y(a) - y1 - (i ? 2 : 0); a += q.v[m]; if (hh > 0.5) s += i === on.length - 1 ? `<path d="${cap(x, y1, cw, hh, 4)}" fill="${q.color}"/>` : `<rect x="${x}" y="${y1}" width="${cw}" height="${hh}" fill="${q.color}"/>`; });
    if (m === sel || (m === pk && Math.abs(pk - sel) * bw > 40) || (m === pk && sel < 0)) s += txt(x + cw / 2, y(tot[m]) - 6, nf(tot[m]), T.ink, 'middle', 'font-weight="600"');
    s += txt(x + cw / 2, h - 8, n.slice(0, bw < 32 ? 1 : 3), m === sel ? T.ink : T.sec, 'middle', m === sel ? 'font-weight="600"' : '');
    tips.push({ title: n, rows: [...series.map(q => [q.color, nf(q.v[m]) + ' kWh', q.name]), [null, nf(tot[m]) + ' kWh', 'Summe']] }); s += `<rect data-i="${m}" tabindex="0" x="${L + bw * m}" y="${top}" width="${bw}" height="${h - top}" fill="transparent"/>`;
  });
  return { svg: wrap(w, h, s, 'Monatsertrag in kWh'), tips };
}

export function daily(T, w, h, clear, avg, month, hour) {
  const L = 44, R = 12, B = 26, top = 22, t0 = 4, t1 = 22, X = t => L + (w - L - R) * (t - t0) / (t1 - t0), mx = Math.max(...clear.map(c => c[1]), ...avg, 0.1), st = nice(mx), M = Math.ceil(mx / st) * st, y = v => top + (h - top - B) * (1 - v / M), tips = [], a = [];
  for (let k = t0; k < t1; k++) a.push([k + 0.5, avg[k]]);
  const path = p => p.map(([t, v], i) => `${i ? 'L' : 'M'}${X(t).toFixed(1)} ${y(v).toFixed(1)}`).join('');
  let s = yAxis(T, L, w - R, y, M, st, 'kW', st < 1 ? 1 : 0);
  for (let t = 6; t <= 22; t += 4) s += txt(X(t), h - 8, w < 420 ? t : t + ' Uhr', T.sec, t === 22 ? 'end' : 'middle');
  s += `<path d="${path(a)}L${X(t1 - 0.5)} ${y(0)}L${X(t0 + 0.5)} ${y(0)}Z" fill="${T.avg}" opacity=".1"/><path d="${path(clear)}" fill="none" stroke="${T.sun}" stroke-width="2" stroke-linejoin="round"/><path d="${path(a)}" fill="none" stroke="${T.avg}" stroke-width="2" stroke-linejoin="round"/>`;
  const now = Math.max(t0, Math.min(t1, hour)), i0 = Math.min(clear.length - 2, Math.floor((now - t0) * 2)), f = (now - t0) * 2 - i0, kw = clear[i0][1] * (1 - f) + clear[i0 + 1][1] * f;
  s += `<line x1="${X(now)}" x2="${X(now)}" y1="${top}" y2="${h - B}" stroke="${T.sec}"/><circle cx="${X(now)}" cy="${y(kw)}" r="5" fill="${T.sun}" stroke="${T.surface}" stroke-width="2"/>`;
  for (let k = t0; k < t1; k++) { const c = clear.find(q => q[0] === k + 0.5) || [0, 0, 0]; tips.push({ title: `${k}:30 Uhr`, rows: [[T.sun, nf(c[1], 1) + ' kW', 'klarer Himmel'], [T.avg, nf(avg[k], 1) + ' kW', 'Monatsmittel']] }); s += `<rect data-i="${k - t0}" data-x="${X(k + 0.5)}" x="${X(k)}" y="${top}" width="${X(k + 1) - X(k)}" height="${h - top}" fill="transparent"/>`; }
  return { svg: wrap(w, h, s, `Tagesgang im ${MONTHS[month]}`), tips };
}

const mixc = (a, b, t) => '#' + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('');
export const rampHex = t => { t = Math.max(0, Math.min(0.9999, t)) * (RAMP.length - 1); const i = t | 0; return mixc(RAMP[i], RAMP[i + 1], t - i); };

export function heat(T, w, h, map, cur, color) {
  const L = 44, R = 10, B = 42, top = 10, nx = map.azs.length, ny = map.tilts.length, cw = (w - L - R) / nx, ch = (h - top - B) / ny, lo = Math.min(...map.val), hi = map.best.y, tips = []; let s = '';
  const X = a => L + (a / 15 + 0.5) * cw, Y = t => top + (ny - 0.5 - t / 5) * ch, dir = ['Nord', 'Ost', 'Süd', 'West'];
  map.tilts.forEach((t, i) => map.azs.forEach((a, j) => { const v = map.val[i * nx + j]; s += `<rect data-i="${tips.length}" x="${(L + j * cw).toFixed(1)}" y="${(top + (ny - 1 - i) * ch).toFixed(1)}" width="${(cw + 0.4).toFixed(1)}" height="${(ch + 0.4).toFixed(1)}" fill="${rampHex((v - lo) / (hi - lo))}"/>`; tips.push({ title: `${t}° Neigung, ${a}° Richtung`, rows: [[null, nf(v) + ' kWh/kWp', nf(v / hi * 100) + ' % vom Optimum']] }); }));
  for (let t = 0; t <= 90; t += 30) s += txt(L - 8, Y(t) + 4, t + '°', T.sec, 'end');
  dir.forEach((d, i) => { s += txt(X(i * 90), h - 24, d, T.sec); }); s += txt((L + w - R) / 2, h - 6, 'Himmelsrichtung', T.sec) + `<text transform="translate(12 ${(top + h - B) / 2}) rotate(-90)" fill="${T.sec}" text-anchor="middle">Neigung</text>`;
  const tag = (x, y, t, below) => { const tw = t.length * 6.6 + 12, tx = Math.max(L + tw / 2, Math.min(w - R - tw / 2, x)), ty = below ? y + 22 : y - 14; return `<rect x="${tx - tw / 2}" y="${ty - 12}" width="${tw}" height="17" rx="4" fill="#14191f" opacity=".82"/>` + txt(tx, ty + 1, t, '#ffffff', 'middle', 'font-weight="600"'); };
  const bx = X(map.best.az), by = Y(map.best.tilt), cx = X(cur.az % 360), cy = Y(cur.tilt), below = cy >= by;
  s += `<circle cx="${bx}" cy="${by}" r="6" fill="none" stroke="#14191f" stroke-width="4"/><circle cx="${bx}" cy="${by}" r="6" fill="none" stroke="#fff" stroke-width="2"/><circle cx="${cx}" cy="${cy}" r="6" fill="${color}" stroke="#fff" stroke-width="2"/>` + tag(bx, by, 'Optimum', !below) + tag(cx, cy, 'eingestellt', below);
  return { svg: wrap(w, h, s, 'Ertrag nach Neigung und Himmelsrichtung'), tips, lo, hi };
}

export function sunpath(T, w, h, house, map, month, hour) {
  const L = 38, R = 10, B = 26, top = 10, a0 = 40, a1 = 320, X = a => L + (w - L - R) * (a - a0) / (a1 - a0), Y = e => top + (h - top - B) * (1 - Math.min(e, 65) / 65); let s = '';
  for (let e = 0; e <= 60; e += 20) s += `<line x1="${L}" x2="${w - R}" y1="${Y(e)}" y2="${Y(e)}" stroke="${e ? T.grid : T.base}"/>` + txt(L - 7, Y(e) + 4, e + '°', T.sec, 'end');
  const area = (arr, c, o) => { let d = `M${X(a0)} ${Y(0)}`; for (let a = a0; a <= a1; a += 1) { const k = Math.floor(a / 3) % 120; d += `L${X(a).toFixed(1)} ${Y(arr[k]).toFixed(1)}`; } return `<path d="${d}L${X(a1)} ${Y(0)}Z" fill="${c}" opacity="${o}"/>`; };
  s += area(map.tree, T.tree, 0.75) + area(map.solid, T.solid, 0.95);
  const arc = (m, day, c, sw, dots) => { let d = '', q = ''; for (let t = 3; t <= 23; t += 0.1) { const p = sunLocal(house, m, t, day); if (p.el > 0 && p.az > a0 && p.az < a1) d += `${d ? 'L' : 'M'}${X(p.az).toFixed(1)} ${Y(p.el).toFixed(1)}`; } if (dots) for (let t = 4; t <= 22; t++) { const p = sunLocal(house, m, t, day); if (p.el > 0 && p.az > a0 && p.az < a1) { q += `<circle cx="${X(p.az)}" cy="${Y(p.el)}" r="2.6" fill="${c}"/>`; if (t % 3 === 0) q += txt(X(p.az), Y(p.el) - 9, t, T.ink, 'middle', 'font-size="11"'); } } return `<path d="${d}" fill="none" stroke="${c}" stroke-width="${sw}"/>` + q; };
  s += arc(5, 21, T.base, 1.5) + arc(11, 21, T.base, 1.5) + arc(month, 15, T.sun, 2, true);
  const j = sunLocal(house, 5, 13.45, 21), d = sunLocal(house, 11, 12.4, 21); s += txt(X(j.az) + 46, Y(j.el) - 5, '21. Juni', T.sec, 'start') + txt(X(d.az) + 46, Y(d.el) - 7, '21. Dezember', T.sec, 'start');
  const p = sunLocal(house, month, hour); if (p.el > 0 && p.az > a0 && p.az < a1) s += `<circle cx="${X(p.az)}" cy="${Y(p.el)}" r="7" fill="${T.sun}" stroke="${T.surface}" stroke-width="2"/>`;
  [['Ost', 90], ['Süd', 180], ['West', 270]].forEach(([n, a]) => { s += txt(X(a), h - 8, n, T.sec); });
  return { svg: wrap(w, h, s, 'Sonnenbahn und Horizont'), tips: [] };
}

export function tilt(T, w, h, scan, cur, color) {
  const L = 48, R = 8, B = 26, top = 22, mx = Math.max(...scan.map(s => s.kwh), 1), st = nice(mx), M = Math.ceil(mx / st) * st, y = v => top + (h - top - B) * (1 - v / M), bw = (w - L - R) / scan.length, cw = Math.min(24, bw * 0.62), near = scan.reduce((a, b) => Math.abs(b.tilt - cur) < Math.abs(a.tilt - cur) ? b : a), best = scan.reduce((a, b) => b.kwh > a.kwh ? b : a), tips = [];
  let s = yAxis(T, L, w - R, y, M, st, 'kWh', 0);
  scan.forEach((q, i) => { const x = L + bw * i + (bw - cw) / 2, on = q === near; s += `<path d="${cap(x, y(q.kwh), cw, y(0) - y(q.kwh), 4)}" fill="${on ? color : T.solid}"/>`; if (q === best || on) s += txt(x + cw / 2, y(q.kwh) - 6, nf(q.kwh), T.ink, 'middle', 'font-weight="600"'); if (bw > 26 || i % 2 === 0) s += txt(x + cw / 2, h - 8, q.tilt + '°', on ? T.ink : T.sec, 'middle', on ? 'font-weight="600"' : ''); tips.push({ title: `${q.tilt}°${q.par ? ' (wie Dach)' : ''}`, rows: [[null, nf(q.kwh) + ' kWh', 'pro Jahr'], [null, q.count, 'Module'], [null, nf(q.spec) + ' kWh/kWp', 'je Modulleistung']] }); s += `<rect data-i="${i}" tabindex="0" x="${L + bw * i}" y="${top}" width="${bw}" height="${h - top}" fill="transparent"/>`; });
  return { svg: wrap(w, h, s, 'Jahresertrag nach Aufstellwinkel'), tips };
}

// Woher der Strom im Haus kommt: gestapelte Säulen je Stunde, dazu der Solarertrag als Linie, solange er die Säulen nicht platt drückt. d = Monatsmittel je Stunde in kW
export function flow(T, w, h, d, month) {
  const L = 44, R = 10, B = 26, top = 22, ser = [['direct', T.direct || T.sun, 'direkt vom Dach'], ['bat', T.akku, 'aus dem Speicher'], ['grid', T.solid, 'aus dem Netz']], tot = d.pv.map((_, k) => d.direct[k] + d.bat[k] + d.grid[k]), top1 = Math.max(...tot, 0.1), pvMax = Math.max(...d.pv), mit = pvMax <= 2 * top1, mx = mit ? Math.max(top1, pvMax) : top1, st = nice(mx), M = Math.ceil(mx / st) * st, y = v => top + (h - top - B) * (1 - v / M), bw = (w - L - R) / 24, cw = Math.min(20, bw * 0.68), tips = [];
  let s = yAxis(T, L, w - R, y, M, st, 'kW', st < 0.1 ? 2 : st < 1 || st % 1 ? 1 : 0);
  for (let k = 0; k < 24; k++) {
    const x = L + bw * k + (bw - cw) / 2, on = ser.filter(([n]) => d[n][k] > M * 0.002); let a = 0;
    on.forEach(([n, c], i) => { const v = d[n][k], y1 = y(a + v), hh = y(a) - y1 - (i ? 1.5 : 0); a += v; if (hh > 0.4) s += i === on.length - 1 ? `<path d="${cap(x, y1, cw, hh, 3)}" fill="${c}"/>` : `<rect x="${x}" y="${y1}" width="${cw}" height="${hh}" fill="${c}"/>`; });
    if (k % 4 === 0) s += txt(L + bw * (k + 0.5), h - 8, w < 420 ? k : k + ' Uhr', T.sec);
  }
  const line = d.pv.map((v, k) => `${k ? 'L' : 'M'}${(L + bw * (k + 0.5)).toFixed(1)} ${y(v).toFixed(1)}`).join('');
  if (mit) s += `<path d="${line}" fill="none" stroke="${T.surface}" stroke-width="5" stroke-linejoin="round"/><path d="${line}" fill="none" stroke="${T.ink}" stroke-width="2" stroke-linejoin="round"/>`;
  for (let k = 0; k < 24; k++) { tips.push({ title: `${k} bis ${k + 1} Uhr`, rows: [[T.ink, nf(d.pv[k], 2) + ' kW', 'Solarertrag'], ...ser.map(([n, c, t]) => [c, nf(d[n][k], 2) + ' kW', t]), [T.akku, nf(d.charge[k], 2) + ' kW', 'in den Speicher'], [T.feed, nf(d.feed[k], 2) + ' kW', 'ins Netz']] }); s += `<rect data-i="${k}" x="${L + bw * k}" y="${top}" width="${bw}" height="${h - top}" fill="transparent"/>`; }
  return { svg: wrap(w, h, s, `Stromverbrauch und Solarertrag im Tagesverlauf, ${MONTHS[month]}`), tips, line: mit };
}

// Selbst genutzter Solarstrom je Speichergröße
export const kap = v => v.toLocaleString('de-DE', { maximumFractionDigits: 2 });   // Speichergröße so genau wie eingegeben
export function sizes(T, w, h, list, cur) {
  const L = 52, R = 8, B = 42, top = 22, mx = Math.max(...list.map(q => q.own), 1), st = nice(mx), M = Math.ceil(mx / st) * st, y = v => top + (h - top - B) * (1 - v / M), bw = (w - L - R) / list.length, cw = Math.min(28, bw * 0.62), tips = [];
  let s = yAxis(T, L, w - R, y, M, st, 'kWh', 0);
  list.forEach((q, i) => { const x = L + bw * i + (bw - cw) / 2, on = q.cap === cur; s += `<path d="${cap(x, y(q.own), cw, y(0) - y(q.own), 4)}" fill="${on ? T.akku : T.solid}"/>`; if (on || !i || i === list.length - 1) s += txt(x + cw / 2, y(q.own) - 6, nf(q.own), T.ink, 'middle', 'font-weight="600"'); s += txt(x + cw / 2, h - 24, kap(q.cap), on ? T.ink : T.sec, 'middle', on ? 'font-weight="600"' : ''); tips.push({ title: q.cap ? `Speicher mit ${kap(q.cap)} kWh` : 'ohne Speicher', rows: [[null, nf(q.own) + ' kWh', 'selbst genutzt'], [null, nf(q.autark * 100) + ' %', 'vom Verbrauch gedeckt'], [null, nf(q.money) + ' €', 'Ersparnis im Jahr']] }); s += `<rect data-i="${i}" tabindex="0" x="${L + bw * i}" y="${top}" width="${bw}" height="${h - top}" fill="transparent"/>`; });
  s += txt((L + w - R) / 2, h - 6, 'Speichergröße in kWh', T.sec);
  return { svg: wrap(w, h, s, 'Selbst genutzter Solarstrom je Speichergröße'), tips };
}

// Mittlerer Ladestand am Ende jeder Stunde
export function soc(T, w, h, d, max, month) {
  const L = 44, R = 10, B = 26, top = 22, st = nice(max), M = Math.ceil(max / st) * st, y = v => top + (h - top - B) * (1 - v / M), bw = (w - L - R) / 24, x = k => L + bw * k, v = [d.soc[23], ...d.soc], tips = [];
  let s = yAxis(T, L, w - R, y, M, st, 'kWh', st % 1 ? 1 : 0); const line = v.map((q, k) => `${k ? 'L' : 'M'}${x(k).toFixed(1)} ${y(q).toFixed(1)}`).join('');
  s += `<path d="${line}V${y(0)}H${L}Z" fill="${T.akku}" fill-opacity=".14"/><path d="${line}" fill="none" stroke="${T.akku}" stroke-width="2.5" stroke-linejoin="round"/>`;
  s += `<line x1="${L}" x2="${w - R}" y1="${y(max)}" y2="${y(max)}" stroke="${T.sec}" stroke-width="1" stroke-dasharray="4 4"/>` + txt(w - R, y(max) - 6, 'voll', T.sec, 'end');
  for (let k = 0; k < 24; k++) { if (k % 4 === 0) s += txt(x(k), h - 8, w < 420 ? k : k + ' Uhr', T.sec, k ? 'middle' : 'start'); tips.push({ title: `${k + 1} Uhr`, rows: [[T.akku, nf(d.soc[k], 2) + ' kWh', 'Ladestand'], [null, nf(d.soc[k] / max * 100) + ' %', 'gefüllt'], [null, nf(d.charge[k], 2) + ' kWh', 'geladen'], [null, nf(d.bat[k], 2) + ' kWh', 'entnommen']] }); s += `<rect data-i="${k}" x="${x(k)}" y="${top}" width="${bw}" height="${h - top}" fill="transparent"/>`; }
  return { svg: wrap(w, h, s, `Ladestand des Speichers im Tagesverlauf, ${MONTHS[month]}`), tips };
}
