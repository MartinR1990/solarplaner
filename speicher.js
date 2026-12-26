// Verbrauch, Speicher und Eigenverbrauch: Stunde für Stunde durch ein typisches Jahr.

// BDEW-Standardlastprofil H0 (Haushalt), Stundenmittel in W bei 1000 kWh im Jahr.
// Zeilen: Winter Werktag, Samstag, Sonntag, dann Übergang, dann Sommer
const H0 = [
  [58, 43, 40, 39, 39, 47, 90, 129, 133, 123, 116, 118, 131, 130, 115, 105, 105, 129, 166, 187, 168, 141, 117, 86],
  [67, 53, 42, 40, 38, 40, 53, 82, 120, 142, 148, 155, 167, 166, 153, 144, 145, 180, 209, 210, 172, 134, 122, 104],
  [78, 56, 45, 41, 39, 39, 41, 50, 89, 138, 174, 203, 207, 173, 136, 117, 107, 126, 156, 176, 160, 136, 115, 85],
  [67, 49, 44, 43, 44, 53, 93, 130, 137, 136, 132, 133, 150, 146, 127, 113, 106, 116, 145, 172, 168, 156, 136, 100],
  [73, 56, 46, 44, 43, 45, 59, 93, 130, 150, 163, 172, 181, 177, 161, 149, 147, 159, 183, 198, 180, 147, 139, 117],
  [84, 62, 49, 44, 43, 43, 46, 66, 111, 160, 185, 205, 208, 169, 136, 121, 107, 112, 138, 161, 155, 144, 128, 94],
  [74, 55, 50, 47, 49, 59, 98, 130, 142, 144, 139, 142, 158, 153, 132, 119, 115, 122, 142, 165, 167, 158, 145, 112],
  [83, 64, 52, 50, 50, 52, 64, 93, 128, 156, 165, 171, 182, 176, 157, 148, 145, 149, 166, 180, 173, 154, 149, 125],
  [90, 67, 54, 51, 50, 49, 51, 69, 112, 160, 187, 206, 209, 175, 144, 124, 108, 110, 127, 152, 159, 151, 140, 108],
];
// Verbrauchsmuster: Faktor je Uhrzeit auf das Standardprofil, die Jahressumme bleibt gleich
export const MUSTER = {
  std: { name: 'Typisch', f: () => 1 },
  tag: { name: 'Tagsüber da', f: h => h >= 9 && h < 17 ? 1.35 : 0.85 },
  abend: { name: 'Abends da', f: (h, wd) => wd > 0 && wd < 6 && h >= 8 && h < 17 ? 0.55 : h >= 17 && h < 23 ? 1.3 : 1 },
};
const memo = new Map();
export function makeLoad(w, kwh, muster) {
  let p = memo.get(muster);
  if (!p) {
    p = new Float64Array(8760); let sum = 0; const a = w.all, f = MUSTER[muster].f;
    for (let i = 0; i < 8760; i++) {
      const d = a.day[i], s = d >= 305 || d <= 79 ? 0 : d >= 135 && d <= 257 ? 2 : 1, k = a.wd[i] === 0 ? 2 : a.wd[i] === 6 ? 1 : 0;   // Winter 1.11.–20.3., Sommer 15.5.–14.9.
      const dyn = -3.92e-10 * d ** 4 + 3.2e-7 * d ** 3 - 7.02e-5 * d ** 2 + 2.1e-3 * d + 1.24;                                             // Jahresgang laut BDEW
      sum += p[i] = H0[3 * s + k][a.hour[i]] * dyn * f(a.hour[i], a.wd[i]);
    }
    for (let i = 0; i < 8760; i++) p[i] /= sum; memo.set(muster, p);
  }
  return Float32Array.from(p, v => v * kwh);
}

export const ETA = 0.95;                              // Laden und Entladen je 95 %, zusammen rund 90 %
// Vorausschauend laden: Der Speicher wartet auf die Mittagsspitze und nimmt nur, was über der Schwelle T liegt. T ist so gewählt,
// dass er am Abend trotzdem voll ist. Reicht die Sonne an dem Tag nicht dafür, lädt er sofort alles (T = 0)
function threshold(w, pv, load, i, q, need, pow, ac) {
  const end = i - i % 24 + 23, r = []; let sum = 0, hi = 0;
  for (let k = q; k < w.n && w.at[k] <= end; k++) { const x = pv[k] - Math.min(pv[k], load[w.at[k]], ac); if (x > 0) { r.push(x); sum += Math.min(pow, x); if (x > hi) hi = x; } }
  if (sum <= need) return 0; let lo = 0;
  for (let n = 0; n < 22; n++) { const T = (lo + hi) / 2; let s = 0; for (const x of r) if (x > T) s += Math.min(pow, x - T); if (s > need) lo = T; else hi = T; }
  return lo;
}
// pv: kWh je Tageslichtstunde (Index wie w.at), load: kWh je Stunde des Jahres
// use = { cap: Speicher in kWh, pow: Lade-/Entladeleistung in kW, ac: Grenze des Wechselrichters in kW (0 = keine), lim: höchste Einspeisung in kW, plan: vorausschauend laden, price, feed: € je kWh }
export function balance(w, pv, load, use, detail) {
  const { cap, pow } = use, ac = use.ac || Infinity, lim = use.lim ?? Infinity, z = k => new Float64Array(k), at = w.at;
  const o = detail ? { mon: { pv: z(12), direct: z(12), bat: z(12), grid: z(12), feed: z(12), charge: z(12), lost: z(12), load: z(12) }, day: { pv: z(288), direct: z(288), bat: z(288), grid: z(288), feed: z(288), charge: z(288), soc: z(288) }, lostAt: new Float32Array(w.n) } : null;
  let soc = cap * 0.2, q = 0, sPv = 0, sD = 0, sB = 0, sF = 0, sC = 0, sL = 0, sLoad = 0;
  for (let i = 0; i < 8760; i++) {
    const day = q < w.n && at[q] === i, p = day ? pv[q] : 0, l = load[i], direct = Math.min(p, l, ac); let rest = p - direct, need = l - direct, ch = 0, b = 0;
    if (cap > 0) {
      const free = (cap - soc) / ETA; ch = Math.min(rest, pow, free); if (use.plan && ch > 0) ch = Math.min(ch, Math.max(0, rest - threshold(w, pv, load, i, q, free, pow, ac))); soc += ch * ETA; rest -= ch;
      if (need > 0) { b = Math.min(need, pow - ch, soc * ETA, ac - direct); if (b < 0) b = 0; soc -= b / ETA; need -= b; }
    }
    const f = Math.min(rest, ac - direct - b, lim), lost = rest - f;
    sPv += p; sD += direct; sB += b; sF += f; sC += ch; sL += lost; sLoad += l;
    if (o) {
      const m = w.all.month[i], k = m * 24 + w.all.hour[i], M = o.mon, D = o.day;
      M.pv[m] += p; M.direct[m] += direct; M.bat[m] += b; M.grid[m] += need; M.feed[m] += f; M.charge[m] += ch; M.lost[m] += lost; M.load[m] += l;
      D.pv[k] += p; D.direct[k] += direct; D.bat[k] += b; D.grid[k] += need; D.feed[k] += f; D.charge[k] += ch; D.soc[k] += soc; if (day) o.lostAt[q] = lost;
    }
    if (day) q++;
  }
  const own = sD + sB, r = { pv: sPv, load: sLoad, direct: sD, bat: sB, own, feed: sF, charge: sC, lost: sL, grid: sLoad - own, quote: sPv ? (sD + sC) / sPv : 0, autark: sLoad ? own / sLoad : 0, money: own * use.price + sF * use.feed, cycles: cap ? sB / ETA / cap : 0 };
  if (o) { const N = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]; for (const k in o.day) for (let i = 0; i < 288; i++) o.day[k][i] /= N[i / 24 | 0]; Object.assign(r, o); }
  return r;
}

export const sumHours = (w, sims, on) => { const s = new Float32Array(w.n); sims.forEach((q, i) => { if (!on || on[i]) for (let k = 0; k < w.n; k++) s[k] += q.hours[k]; }); return s; };
// Was bringt welche Speichergröße?
export function sizes(w, pv, load, use, list) { return list.map(cap => { const b = balance(w, pv, load, { ...use, cap, pow: powerOf(cap, use.ac) }); return { cap, own: b.own, autark: b.autark, money: b.money, feed: b.feed, cycles: b.cycles }; }); }
// Übliche Leistung: halbe Kapazität je Stunde, beim Balkonkraftwerk höchstens so viel wie die Module liefern
export const powerOf = (cap, ac) => ac ? Math.min(2, Math.max(0.8, cap * 0.5)) : cap * 0.5;
