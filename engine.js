// Rechenkern: Sonnenstand, Verschattung, Modulbelegung, Ertrag.
// Läuft im Web Worker und in Node (Tests). Koordinaten: x = Ost, y = Nord, z = Höhe über Gelände am Haus (m).

export const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;
export const AZ_N = 120, AZ_STEP = 3;           // Himmelsraster: 120 Richtungen zu 3°
export const EL_N = 32, EL_STEP = 2;            // 32 Höhenstufen zu 2° (0–64°, höher steht die Sonne hier nie)
export const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
export const MDAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

// Lichtdämpfung im Laub je Meter Weg: Winter (kahl), Übergang, Sommer (belaubt)
const LEAF_K = [0.08, 0.2, 0.4];
const LEAF_OF_MONTH = [0, 0, 0, 1, 2, 2, 2, 2, 2, 1, 1, 0];

export const DEFAULTS = {
  modW: 1.134, modH: 1.762, wp: 450,   // Modulmaß (m) und Leistung (Wp)
  loss: 14,                            // Systemverluste in %
  gamma: -0.0035,                      // Temperaturbeiwert je °C
  margin: 0.25,                        // Randabstand (m)
  trees: true,
  ac: 0,                               // Grenze des Wechselrichters in kW, 0 = keine
};
export const BALKON = { ac: 0.8, wp: 2000, n: 2 };   // Steckersolar: 800 W am Wechselrichter, 2.000 Wp Module

// ---------- Datenpaket ----------
export async function gunzip(buf) {
  const s = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(s).arrayBuffer();
}

export function parseHouse(ab) {
  const len = new DataView(ab).getUint32(0, true);
  const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(ab, 4, len)));
  const base = 4 + len, b = meta.bufs;
  const T = { ground: Int16Array, height: Uint16Array, cls: Uint8Array, nroof: Float32Array, nwall: Float32Array, owall: Float32Array, clumps: Float32Array, trunks: Float32Array, near: Uint8Array, wide: Uint8Array };
  const h = { ...meta };
  for (const k in b) h[k] = new T[k](ab, base + b[k][0], b[k][1] / T[k].BYTES_PER_ELEMENT);
  prepareHouse(h);
  return h;
}

export function inPoly(x, y, p) {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i], [xj, yj] = p[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
function polyDist(x, y, p) {
  let d = 1e9;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [ax, ay] = p[j], [bx, by] = p[i], ux = bx - ax, uy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * ux + (y - ay) * uy) / (ux * ux + uy * uy || 1)));
    d = Math.min(d, Math.hypot(x - ax - t * ux, y - ay - t * uy));
  }
  return d;
}
export const planeZ = (r, x, y) => r.plane[0] * x + r.plane[1] * y + r.plane[2];

// Eigenes Haus als feines 10-cm-Raster: welche Dachfläche liegt wo, wo steht ein Kamin
const OWN_C = 0.1;                             // Halbe Kantenlänge mindestens 17 m, bei weiter entfernten Flächen (Carport) mehr
function prepareHouse(h) {
  const OWN_R = h.ownR = Math.max(17, Math.ceil(Math.max(...[...h.roofs, ...(h.extra || [])].flatMap(r => r.poly.flat().map(Math.abs))) + 0.7)), OWN = h.ownN = OWN_R * 20;
  h.own = new Uint8Array(OWN * OWN); h.ownTop = new Float32Array(OWN * OWN);
  const all = [...h.roofs, ...(h.extra || [])].map(r => { const X = r.poly.map(p => p[0]), Y = r.poly.map(p => p[1]); return { plane: r.plane, poly: r.poly, x0: Math.min(...X) - 0.7, x1: Math.max(...X) + 0.7, y0: Math.min(...Y) - 0.7, y1: Math.max(...Y) + 0.7 }; });   // extra = kleine Dachteile: werfen Schatten, sind aber nicht belegbar
  const chim = h.obstacles.filter(o => o.kind === 'Kamin').map(o => ({ ...o, top: planeZ(h.roofs[o.roof], o.x, o.y) + o.h }));
  for (let i = 0; i < OWN; i++) for (let j = 0; j < OWN; j++) {
    const x = -OWN_R + (j + 0.5) * OWN_C, y = OWN_R - (i + 0.5) * OWN_C;
    let best = 0, top = -99, near = false;
    all.forEach((r, k) => {
      if (x < r.x0 || x > r.x1 || y < r.y0 || y > r.y1) return;
      if (inPoly(x, y, r.poly)) { const z = planeZ(r, x, y); if (z > top) { top = z; best = k + 1; } }
      else if (!near && polyDist(x, y, r.poly) < 0.7) near = true;
    });
    if (!best && near) best = 255;             // Randstreifen: nur Gelände, damit Rasterkanten keine falschen Schatten werfen
    if (best && best !== 255) for (const c of chim) {
      const a = c.az * RAD, dx = x - c.x, dy = y - c.y, u = dx * Math.cos(a) - dy * Math.sin(a), v = dx * Math.sin(a) + dy * Math.cos(a);
      if (Math.abs(u) < c.w / 2 && Math.abs(v) < c.d / 2 && c.top > top) { top = c.top; best = 200; }
    }
    h.own[i * OWN + j] = best; h.ownTop[i * OWN + j] = top;
  }
}

// ---------- Sonnenstand (NOAA) ----------
export function sunPos(utcMs, lat, lon) {
  const T = (utcMs / 86400000 + 2440587.5 - 2451545) / 36525;
  const L0 = (280.46646 + T * (36000.76983 + 0.0003032 * T)) % 360, M = (357.52911 + T * (35999.05029 - 0.0001537 * T)) * RAD;
  const C = Math.sin(M) * (1.914602 - T * 0.004817) + Math.sin(2 * M) * 0.019993 + Math.sin(3 * M) * 0.000289;
  const om = (125.04 - 1934.136 * T) * RAD, lam = (L0 + C - 0.00569 - 0.00478 * Math.sin(om)) * RAD;
  const eps = (23.439291 - 0.0130042 * T + 0.00256 * Math.cos(om)) * RAD;
  const dec = Math.asin(Math.sin(eps) * Math.sin(lam)), e = 0.016708634 - T * 0.000042037, y = Math.tan(eps / 2) ** 2, l0 = L0 * RAD;
  const eot = 4 * DEG * (y * Math.sin(2 * l0) - 2 * e * Math.sin(M) + 4 * e * y * Math.sin(M) * Math.cos(2 * l0) - 0.5 * y * y * Math.sin(4 * l0) - 1.25 * e * e * Math.sin(2 * M));
  const min = ((utcMs % 86400000) + 86400000) % 86400000 / 60000;
  const ha = ((min + eot + 4 * lon) / 4 - 180) * RAD, la = lat * RAD;
  const sz = Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha);
  const sx = -Math.cos(dec) * Math.sin(ha), sy = Math.cos(la) * Math.sin(dec) - Math.sin(la) * Math.cos(dec) * Math.cos(ha);
  return { x: sx, y: sy, z: sz, el: Math.asin(Math.max(-1, Math.min(1, sz))) * DEG, az: (Math.atan2(sx, sy) * DEG + 360) % 360 };
}
// Uhrzeit in Deutschland: Sommerzeit vom letzten Märzsonntag bis letzten Oktobersonntag, 01:00 UTC
export function tzOffset(utcMs) {
  const y = new Date(utcMs).getUTCFullYear();
  const last = m => { const d = new Date(Date.UTC(y, m + 1, 0)); return Date.UTC(y, m, d.getUTCDate() - d.getUTCDay(), 1); };
  return utcMs >= last(2) && utcMs < last(9) ? 2 : 1;
}
export function sunLocal(house, month, hour, day = 15, year = 2026) {
  const base = Date.UTC(year, month, day, 12), off = tzOffset(base);
  return sunPos(Date.UTC(year, month, day) + (hour - off) * 3600000, house.lat, house.lon);
}

// ---------- Wetterjahr ----------
// Stundenwerte sind Mittel der vorangehenden Stunde (UTC)
export function prepareWeather(ab, lat, lon) {
  const N = 8760, raw = new Int16Array(ab), Y = 2025, t0 = Date.UTC(Y, 0, 1), idx = [];
  const col = k => new Float32Array(k);
  const out = { n: 0, sx: col(N), sy: col(N), sz: col(N), el: col(N), bni: col(N), dhi: col(N), ghi: col(N), ai: col(N), ta: col(N), ws: col(N), month: new Uint8Array(N), hour: new Uint8Array(N), bin: new Int32Array(N), at: new Uint16Array(N) };
  // Kalender aller 8760 Stunden in Ortszeit, für Verbrauch und Speicher
  const all = out.all = { month: new Uint8Array(N), hour: new Uint8Array(N), wd: new Uint8Array(N), day: new Uint16Array(N) };
  for (let i = 0; i < N; i++) { const t = t0 + (i - 0.5) * 3600000, l = new Date(t + tzOffset(t) * 3600000), y = Math.max(t0, l.getTime()); const d = new Date(y); all.month[i] = d.getUTCMonth(); all.hour[i] = l.getUTCHours(); all.wd[i] = d.getUTCDay(); all.day[i] = 1 + Math.floor((y - t0) / 86400000) % 365; }
  let ghiSum = 0;
  for (let i = 0; i < N; i++) {
    const ghi = raw[i] / 10, dhi = Math.min(raw[N + i] / 10, ghi);
    ghiSum += ghi;
    if (ghi <= 0) continue;
    const t = t0 + (i - 0.5) * 3600000;
    // Mittel über die Stunde, damit die Randstunden bei Sonnenauf- und -untergang stimmen
    let s = 0, x = 0, y = 0, z = 0;
    for (let q = -2; q <= 2; q++) { const p = sunPos(t + q * 720000, lat, lon); if (p.z > 0) { s += p.z; x += p.x * p.z; y += p.y * p.z; z += p.z * p.z; } }
    const mean = s / 5; let sx = 0, sy = 0, sz = 0.02;
    if (s > 0) { const l = Math.hypot(x, y, z); sx = x / l; sy = y / l; sz = z / l; }
    let bni = mean > 0.02 ? Math.min((ghi - dhi) / mean, 1000) : 0;
    const n = out.n++, doy = i / 24; out.at[n] = i; const ext = 1361 * (1 + 0.033 * Math.cos(2 * Math.PI * doy / 365)), loc = new Date(t + tzOffset(t) * 3600000);
    out.sx[n] = sx; out.sy[n] = sy; out.sz[n] = sz; out.el[n] = Math.asin(sz) * DEG;
    out.bni[n] = bni; out.dhi[n] = ghi - bni * mean; out.ghi[n] = ghi; out.ai[n] = bni / ext;
    out.ta[n] = raw[2 * N + i] / 10; out.ws[n] = raw[3 * N + i] / 10;
    out.month[n] = loc.getUTCMonth(); out.hour[n] = loc.getUTCHours();
    const az = Math.atan2(sx, sy) * DEG + 360, a = Math.round(az / AZ_STEP) % AZ_N, e = Math.min(EL_N - 1, Math.floor(out.el[n] / EL_STEP));
    out.bin[n] = a * EL_N + Math.max(0, e);
  }
  out.ghiSum = ghiSum / 1000;
  return out;
}

// ---------- Verschattung ----------
const STEPS = (() => { const s = []; let r = 0.25; while (r < 4) { s.push([r, 0.2]); r += 0.2; } while (r < 30) { s.push([r, 0.5]); r += 0.5; } while (r < 148) { s.push([r, 1]); r += 1; } return s; })();
const DIRS = Array.from({ length: AZ_N }, (_, a) => [Math.sin(a * AZ_STEP * RAD), Math.cos(a * AZ_STEP * RAD)]);
const COS_EL = Float32Array.from({ length: EL_N }, (_, k) => Math.cos((k + 0.5) * EL_STEP * RAD));
const LEAF_N = LEAF_K.length;

// Tastet von einem Punkt aus alle Richtungen ab. solid[a] = Tangens der höchsten festen Kante, path = Weg durch Laub je Himmelsfeld.
export function marchSky(h, x0, y0, z0, ownRoof, trees, solid, path) {
  const n = h.n, R = h.R, c = h.cell, G = h.ground, H = h.height, K = h.cls, OWN = h.ownN, OWN_R = h.ownR;
  path.fill(0);
  for (let a = 0; a < AZ_N; a++) {
    const [dx, dy] = DIRS[a], off = a * EL_N;
    let mx = Math.tan(h.horizon[a] * RAD), any = false;
    for (let s = 0; s < STEPS.length; s++) {
      const r = STEPS[s][0], x = x0 + dx * r, y = y0 + dy * r;
      if (x > -OWN_R && x < OWN_R && y > -OWN_R && y < OWN_R) {
        const o = ((OWN_R - y) / OWN_C | 0) * OWN + ((x + OWN_R) / OWN_C | 0), id = h.own[o];
        if (id) {
          if (id !== 255 && id !== ownRoof + 1) { const t = (h.ownTop[o] - z0) / r; if (t > mx) mx = t; }
          continue;
        }
      }
      const i = (R - y) / c | 0, j = (x + R) / c | 0;
      if (i < 0 || j < 0 || i >= n || j >= n) break;
      const q = i * n + j, g = G[q] / 100, hh = H[q] / 100;
      if (K[q] === 2) {
        if (!trees) continue;
        const e = Math.atan((g + hh - z0) / r) * DEG / EL_STEP;
        if (e > 0) { path[off + Math.min(EL_N - 1, e | 0)] += STEPS[s][1]; any = true; }
      } else { const t = (g + hh - z0) / r; if (t > mx) mx = t; }
    }
    if (any) for (let k = EL_N - 2; k >= 0; k--) path[off + k] += path[off + k + 1];
    solid[a] = mx;
  }
}

// Schneidet ein Sichtstrahl ein anderes Modul? (für aufgeständerte Reihen)
function blockers(mods, m) {
  return mods.filter(o => o !== m && Math.hypot(o.c[0] - m.c[0], o.c[1] - m.c[1]) < 7 && Math.abs(o.c[2] - m.c[2]) < 4);
}
function hitsModule(px, py, pz, dx, dy, dz, o) {
  const den = dx * o.n[0] + dy * o.n[1] + dz * o.n[2];
  if (den > -1e-6 && den < 1e-6) return false;
  const rx = o.c[0] - px, ry = o.c[1] - py, rz = o.c[2] - pz, t = (rx * o.n[0] + ry * o.n[1] + rz * o.n[2]) / den;
  if (t < 0.02) return false;
  const qx = dx * t - rx, qy = dy * t - ry, qz = dz * t - rz;
  return Math.abs(qx * o.u[0] + qy * o.u[1] + qz * o.u[2]) < o.hw && Math.abs(qx * o.v[0] + qy * o.v[1] + qz * o.v[2]) < o.hh;
}

// Durchlässigkeit je Modul: Tabelle [Laubzustand][Himmelsfeld], Mittel aus mehreren Punkten auf dem Modul
export function moduleSky(h, mods, trees, racks) {
  const N = AZ_N * EL_N, solid = new Float32Array(AZ_N), path = new Float32Array(N);
  const pts = [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]];
  for (const m of mods) {
    const T = m.T = new Float32Array(N * LEAF_N), bl = racks ? blockers(mods, m) : [];
    for (const [fu, fv] of pts) {
      const x = m.c[0] + m.u[0] * m.hw * fu + m.v[0] * m.hh * fv, y = m.c[1] + m.u[1] * m.hw * fu + m.v[1] * m.hh * fv, z = m.c[2] + m.u[2] * m.hw * fu + m.v[2] * m.hh * fv + 0.03;
      marchSky(h, x, y, z, m.roof, trees, solid, path);
      for (let a = 0; a < AZ_N; a++) {
        const e = Math.atan(solid[a]) * DEG / EL_STEP;
        for (let k = 0; k < EL_N; k++) {
          let f = Math.max(0, Math.min(1, k + 1 - e));
          if (!f) continue;
          const q = a * EL_N + k;
          if (bl.length) {
            const ce = COS_EL[k], dx = DIRS[a][0] * ce, dy = DIRS[a][1] * ce, dz = Math.sin((k + 0.5) * EL_STEP * RAD);
            if (dx * m.n[0] + dy * m.n[1] + dz * m.n[2] > 0) { let hit = false; for (const o of bl) if (hitsModule(x, y, z, dx, dy, dz, o)) { hit = true; break; } if (hit) continue; }
          }
          const L = path[q] / COS_EL[k];
          for (let l = 0; l < LEAF_N; l++) T[l * N + q] += (L ? f * Math.exp(-LEAF_K[l] * L) : f) / pts.length;
        }
      }
    }
  }
}

// Anteil des sichtbaren Himmels aus Sicht der Modulfläche (diffuses Licht)
function skyWeights(n) {
  const w = new Float32Array(AZ_N * EL_N); let low = 0, rest = 0;
  for (let a = 0; a < AZ_N; a++) for (let k = 0; k < 45; k++) {
    const el = (k + 0.5) * EL_STEP * RAD, ce = Math.cos(el), c = Math.max(0, DIRS[a][0] * ce * n[0] + DIRS[a][1] * ce * n[1] + Math.sin(el) * n[2]) * ce;
    if (k < EL_N) { w[a * EL_N + k] = c; low += c; } else rest += c;
  }
  return { w, rest, sum: low + rest };
}

// ---------- Modulbelegung ----------
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const normalOf = (tilt, az) => [Math.sin(tilt * RAD) * Math.sin(az * RAD), Math.sin(tilt * RAD) * Math.cos(az * RAD), Math.cos(tilt * RAD)];

export function layoutRoof(h, ri, cfg, opt) {
  const r = h.roofs[ri], flat = r.type !== 'haupt';
  const frameAz = flat ? cfg.az : r.az, roofTilt = flat ? 0 : r.tilt, tilt = cfg.tilt;
  const d = [Math.sin(frameAz * RAD), Math.cos(frameAz * RAD)], e = [d[1], -d[0]], cb = Math.cos(roofTilt * RAD);
  const poly = r.poly.map(([x, y]) => [x * e[0] + y * e[1], -(x * d[0] + y * d[1]) / cb]);
  const back = (u, v) => { const x = u * e[0] - v * cb * d[0], y = u * e[1] - v * cb * d[1]; return [x, y, planeZ(r, x, y)]; };
  const obs = h.obstacles.filter(o => o.roof === ri && !(cfg.ignore || []).includes(o.kind)).map(o => {
    const da = (o.az - frameAz) * RAD, w = Math.abs(o.w * Math.cos(da)) + Math.abs(o.d * Math.sin(da)), dd = Math.abs(o.d * Math.cos(da)) + Math.abs(o.w * Math.sin(da));
    return { u: o.x * e[0] + o.y * e[1], v: -(o.x * d[0] + o.y * d[1]) / cb, w: w / 2 + 0.12, d: dd / cb / 2 + 0.12 };
  });
  const delta = tilt - roofTilt, sinD = Math.abs(Math.sin(delta * RAD)), cosD = Math.cos(delta * RAD), rack = Math.abs(delta) > 0.6, ew = flat && cfg.ew && tilt > 0;
  const us = poly.map(p => p[0]), vs = poly.map(p => p[1]), u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs), mg = opt.margin;
  const free = (a, b, c, f) => {
    const A = a - mg, B = b + mg, C = c - mg, F = f + mg;
    for (let i = 0; i <= 4; i++) { const u = A + (B - A) * i / 4; if (!inPoly(u, C, poly) || !inPoly(u, F, poly)) return false; }
    for (let i = 1; i < 4; i++) { const v = C + (F - C) * i / 4; if (!inPoly(A, v, poly) || !inPoly(B, v, poly)) return false; }
    for (const [pu, pv] of poly) if (pu > A && pu < B && pv > C && pv < F) return false;
    for (const o of obs) if (a < o.u + o.w && b > o.u - o.w && c < o.v + o.d && f > o.v - o.d) return false;
    return true;
  };
  let best = null;
  const orient = cfg.orient === 'hoch' ? [0] : cfg.orient === 'quer' ? [1] : [0, 1];
  for (const q of orient) {
    const W = q ? opt.modH : opt.modW, L = q ? opt.modW : opt.modH, Lp = L * cosD, rise = L * sinD;
    const pitch = rack && !ew ? Lp + Math.max(0.02, rise * cfg.gap) : Lp + 0.02;
    const cyc = ew ? 2 * Lp + 0.05 + 0.25 : pitch, tries = 10;
    for (let t = 0; t < tries; t++) {
      const rows = []; for (let v = v0 + mg + cyc * t / tries, row = 0; v + Lp <= v1; row++) { rows.push([v, row]); v += ew ? (row % 2 ? Lp + 0.25 : Lp + 0.05) : pitch; }
      // Dichteste Belegung: jede Reihe für sich. Ruhigere Belegung: alle Reihen im selben Spaltenraster.
      const dense = []; for (const [v, row] of rows) { let u = u0 + mg, col = 0; while (u + W <= u1) { if (free(u, u + W, v, v + Lp)) { dense.push([u + W / 2, v + Lp / 2, row, col++]); u += W + 0.02; } else u += 0.05; } }
      if (best && dense.length < best.list.length) continue;
      let list = [];
      for (let s = 0; s < 14; s++) { const g = []; for (const [v, row] of rows) for (let u = u0 + mg + (W + 0.02) * s / 14, col = 0; u + W <= u1; u += W + 0.02, col++) if (free(u, u + W, v, v + Lp)) g.push([u + W / 2, v + Lp / 2, row, col]); if (g.length > list.length) list = g; }
      if (list.length < dense.length * 0.9) list = dense;
      // Bei gleicher Anzahl gewinnt Hochformat und die Lage möglichst weit oben am Dach (weniger Schatten)
      const score = list.length - q * 0.4 + (list.length ? list.reduce((s, m) => s + m[1], 0) / list.length : 0) * 0.02;
      if (!best || score > best.score) best = { score, list, W, L, rise, q, pitch: ew ? cyc / 2 : pitch };
    }
  }
  const mods = best.list.map(([u, v, row, col], i) => {
    const flip = ew && row % 2 === 1, az = (frameAz + (flip ? 180 : 0)) % 360, n = normalOf(tilt, az);
    const D = [Math.sin(az * RAD), Math.cos(az * RAD)], U = [D[1], -D[0], 0], Vv = [-D[0] * Math.cos(tilt * RAD), -D[1] * Math.cos(tilt * RAD), Math.sin(tilt * RAD)];
    const c = back(u, v), lift = 0.12 + (rack ? best.rise / 2 : 0), up = normalOf(roofTilt, frameAz);
    return { id: i, roof: ri, row, col, p: [u / (best.W + 0.02), v / best.pitch], c: c.map((q, k) => q + up[k] * lift), u: U, v: Vv, n, hw: best.W / 2, hh: best.L / 2, az, tilt };
  });
  return { mods, quer: !!best.q, rack };
}

// ---------- Einzeln gedrehte Module auf flachen Flächen ----------
const quad = m => { const [x, y] = m.c, a = m.u[0] * m.hw, b = m.u[1] * m.hw, c = m.v[0] * m.hh, d = m.v[1] * m.hh; return [[x - a - c, y - b - d], [x + a - c, y + b - d], [x + a + c, y + b + d], [x - a + c, y - b + d]]; };
// Überlappen sich zwei konvexe Vierecke im Grundriss (mit Mindestabstand gap)?
function overlap(A, B, gap) {
  for (const P of [A, B]) for (let i = 0; i < P.length; i++) {
    const [x0, y0] = P[i], [x1, y1] = P[(i + 1) % P.length], l = Math.hypot(x1 - x0, y1 - y0); if (l < 1e-6) continue;
    const nx = (y1 - y0) / l, ny = (x0 - x1) / l, pr = Q => Q.map(([x, y]) => x * nx + y * ny), a = pr(A), b = pr(B);
    if (Math.min(...b) - Math.max(...a) >= gap || Math.min(...a) - Math.max(...b) >= gap) return false;
  }
  return true;
}
// Dreht Modul m auf az/tilt um seine Mitte und stellt es an die Stelle x, y
function turned(r, m, t, x, y) {
  const az = (t.az + 360) % 360, tilt = t.tilt ?? m.tilt, D = [Math.sin(az * RAD), Math.cos(az * RAD)], cs = Math.cos(tilt * RAD), sn = Math.sin(tilt * RAD);
  return { ...m, az, tilt, n: normalOf(tilt, az), u: [D[1], -D[0], 0], v: [-D[0] * cs, -D[1] * cs, sn], c: [x, y, planeZ(r, x, y) + 0.12 + m.hh * sn], turned: true };
}
// Setzt alle gedrehten Module. Ist es zu eng, rückt ein Modul bis 1,6 m zur Seite. Findet sich kein Platz, bleibt es stehen und wird als eng gemeldet
function applyTurns(h, ri, act, turn, opt, ignore) {
  const r = h.roofs[ri], obs = h.obstacles.filter(o => o.roof === ri && !(ignore || []).includes(o.kind)).map(o => { const a = o.az * RAD, u = [Math.cos(a) * o.w / 2, -Math.sin(a) * o.w / 2], v = [Math.sin(a) * o.d / 2, Math.cos(a) * o.d / 2]; return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => [o.x + p * u[0] + q * v[0], o.y + p * u[1] + q * v[1]]); });
  const fits = q => q.every(([x, y]) => inPoly(x, y, r.poly) && polyDist(x, y, r.poly) >= opt.margin - 0.01) && !r.poly.some(([x, y]) => inPoly(x, y, q)) && !obs.some(o => overlap(o, q, 0.12));
  const todo = act.filter(m => turn[m.id]), set = act.filter(m => !turn[m.id]).map(quad);
  for (const m of todo) {
    const t = turn[m.id]; let hit = null;
    for (let d = 0; d < 1.65 && !hit; d += 0.1) for (let k = 0; k < (d ? 24 : 1); k++) { const c = turned(r, m, t, m.c[0] + d * Math.sin(k * Math.PI / 12), m.c[1] + d * Math.cos(k * Math.PI / 12)), q = quad(c); if (fits(q) && !set.some(s => overlap(s, q, 0.02))) { hit = c; break; } }
    Object.assign(m, hit || turned(r, m, t, m.c[0], m.c[1]), { eng: !hit }); set.push(quad(m));
  }
  return set;
}

// ---------- Ertrag ----------
// Wirkungsgrad relativ zu Normbedingungen (Huld-Modell wie bei PVGIS, Temperaturbeiwert einstellbar)
export function relEff(g, tm, gamma) {
  if (g < 1) return 0;
  const l = Math.log(g / 1000), t = tm - 25;
  return Math.max(0, 1 - 0.017237 * l - 0.040465 * l * l + t * (gamma + 0.000149 * l + 0.00017 * l * l) + 0.000005 * t * t);
}

// Einstrahlung auf eine Ebene, getrennt nach direkt / diffus / Boden
export function planeIrr(w, n) {
  const N = w.n, beam = new Float32Array(N), iso = new Float32Array(N), refl = new Float32Array(N), fs = (1 + n[2]) / 2, fg = 0.2 * (1 - n[2]) / 2;
  for (let i = 0; i < N; i++) {
    const c = w.sx[i] * n[0] + w.sy[i] * n[1] + w.sz[i] * n[2];
    if (c > 0.01) { const iam = Math.max(0, 1 - 0.05 * (1 / c - 1)); beam[i] = (w.bni[i] + w.dhi[i] * w.ai[i] / Math.max(w.sz[i], 0.087)) * c * iam; }
    iso[i] = w.dhi[i] * (1 - w.ai[i]) * fs * 0.95; refl[i] = w.ghi[i] * fg * 0.95;
  }
  return { beam, iso, refl };
}

// Jahresertrag (kWh je kWp) einer Ebene. T = Durchlässigkeitstabelle oder null (ohne Schatten)
export function yieldPlane(w, n, T, opt, sink, irr) {
  const N = AZ_N * EL_N, p = irr || planeIrr(w, n), pr = 1 - opt.loss / 100, svf = [1, 1, 1];
  if (T) { const W = (irr && irr.W) || skyWeights(n); if (irr) irr.W = W; for (let l = 0; l < LEAF_N; l++) { let s = W.rest; const o = l * N; for (let q = 0; q < N; q++) s += T[o + q] * W.w[q]; svf[l] = s / W.sum; } }
  let sum = 0;
  for (let i = 0; i < w.n; i++) {
    const l = LEAF_OF_MONTH[w.month[i]], tau = T ? T[l * N + w.bin[i]] : 1, g = p.beam[i] * tau + p.iso[i] * svf[l] + p.refl[i];
    if (g < 1) continue;
    const e = g / 1000 * relEff(g, w.ta[i] + g / (26.9 + 6.2 * w.ws[i] * 0.6), opt.gamma) * pr;
    sum += e;
    if (sink) { sink.month[w.month[i]] += e * sink.f; sink.prof[w.month[i] * 24 + w.hour[i]] += e * sink.f; sink.hours[i] += e * sink.f; }
  }
  return sum;
}

// Sucht die n besten Plätze, die zugleich einen zusammenhängenden Block bilden. y = Ertrag je Modul, p = Lage in Modulbreiten und Reihen
export function choose(mods, n) {
  if (n >= mods.length) return mods.map(m => m.id);
  if (n <= 0) return [];
  const top = Math.max(...mods.map(m => m.y)) || 1, d = (a, b) => Math.hypot(a.p[0] - b.p[0], (a.p[1] - b.p[1]) * 1.4);
  let best = null;
  for (const seed of mods) {
    const set = [seed], near = mods.map(m => d(m, seed)); let cu = seed.p[0], cv = seed.p[1], val = seed.y / top;
    while (set.length < n) {
      let k = -1, bv = -1e9;
      mods.forEach((m, i) => { if (set.includes(m)) return; const v = m.y / top - 0.05 * Math.max(0, near[i] - 1) - 0.004 * Math.hypot(m.p[0] - cu, (m.p[1] - cv) * 1.4); if (v > bv) { bv = v; k = i; } });
      const m = mods[k]; set.push(m); val += bv; cu += (m.p[0] - cu) / set.length; cv += (m.p[1] - cv) / set.length;
      mods.forEach((o, i) => { near[i] = Math.min(near[i], d(o, m)); });
    }
    if (!best || val > best.val + 1e-9) best = { val, set };
  }
  return best.set.map(m => m.id);
}

// Rechnet eine Fläche. cfg.pick = von Hand gewählte Plätze, cfg.n = gewünschte Anzahl (leer = voll belegt), cfg.off = alte Abwahlliste.
// memo merkt sich die Plätze samt Umgebungsschatten, damit der Schieber für die Anzahl sofort reagiert.
export function simulateRoof(h, w, ri, cfg, opt, memo) {
  const { pick, n, off, on, turn, ...geo } = cfg, key = JSON.stringify([geo, opt]);
  if (!memo || memo.key !== key) { memo = Object.assign(memo || {}, { key, env: false, irr: {} }, layoutRoof(h, ri, geo, opt)); }
  const { quer, rack } = memo, cap = memo.mods.length, irrOf = m => { const k = m.az + '|' + m.tilt, q = memo.irr[k] || (memo.irr[k] = planeIrr(w, m.n)); if (q.ideal === undefined) q.ideal = yieldPlane(w, m.n, null, opt, null, q); return q; };
  const env = () => { if (memo.env) return; moduleSky(h, memo.mods, opt.trees, false); for (const m of memo.mods) m.y = yieldPlane(w, m.n, m.T, opt, null, irrOf(m)); memo.env = true; };
  let ids; if (pick) ids = pick; else if (n != null && n < cap) { env(); ids = choose(memo.mods, n); } else if (off) ids = memo.mods.map(m => m.id).filter(i => !off.includes(i)); else ids = memo.mods.map(m => m.id);
  const use = new Set(ids), mods = memo.mods.map(m => ({ ...m, off: !use.has(m.id) })), act = mods.filter(m => !m.off);
  // Einzeln gedrehte Module nur auf flachen Flächen. Freie Plätze, die ein gedrehtes Modul jetzt verdeckt, entfallen
  const spun = turn && h.roofs[ri].type !== 'haupt' && act.some(m => turn[m.id]);
  if (spun) { const set = applyTurns(h, ri, act, turn, opt, cfg.ignore); for (const m of mods) if (m.off) m.hide = set.some(q => overlap(q, quad(m), 0)); }
  if (rack || spun) moduleSky(h, act, opt.trees, true); else if (!memo.env) env(), act.forEach(m => { m.T = memo.mods[m.id].T; });
  const month = new Float64Array(12), prof = new Float64Array(288), hours = new Float32Array(w.n), f = opt.wp / 1000; let ideal = 0, kwh = 0;
  for (const m of mods) {
    if (m.off) { m.y = 0; m.T = null; continue; }
    const irr = irrOf(m); m.y = yieldPlane(w, m.n, m.T, opt, { month, prof, hours, f }, irr); m.loss = 1 - m.y / irr.ideal;
    ideal += irr.ideal * f; kwh += m.y * f;
  }
  for (let q = 0; q < 12; q++) for (let k = 0; k < 24; k++) prof[q * 24 + k] /= MDAYS[q];
  const cnt = act.length;
  return { roof: ri, mods, quer, rack, cap, count: cnt, kwp: cnt * f, kwh, cut: 0, spec: cnt ? kwh / (cnt * f) : 0, shade: ideal ? 1 - kwh / ideal : 0, month, prof, hours, spun: !!spun, eng: act.filter(m => m.eng).length };
}

// Grenze des Wechselrichters: Stunde für Stunde kappen, was alle eingeschalteten Flächen zusammen darüber liefern
// lost = je Stunde verlorene Energie aus der Speicherrechnung: mit Akku geht weniger verloren, weil er den Überschuss aufnimmt
export function limitAc(w, sims, on, ac, lost) {
  const sum = new Float32Array(w.n);
  sims.forEach((s, i) => { if (on[i]) for (let k = 0; k < w.n; k++) sum[k] += s.hours[k]; });
  return sims.map((s, i) => {
    const ref = on[i] ? sum : s.hours, month = new Float64Array(12), prof = new Float64Array(288); let kwh = 0;
    for (let k = 0; k < w.n; k++) { const e = s.hours[k] * (lost && on[i] ? 1 - lost[k] / (ref[k] || 1) : ref[k] > ac ? ac / ref[k] : 1); if (!e) continue; kwh += e; month[w.month[k]] += e; prof[w.month[k] * 24 + w.hour[k]] += e / MDAYS[w.month[k]]; }
    return { ...s, month, prof, kwh, cut: Math.max(0, s.kwh - kwh), spec: s.kwp ? kwh / s.kwp : 0 };
  });
}

// Himmelstabelle für die Dachmitte (Horizontbild und Winkelkarte)
export function centerSky(h, ri, trees) {
  const r = h.roofs[ri]; let A = 0, x = 0, y = 0;
  r.poly.forEach(([a, b], i) => { const [c, d] = r.poly[(i + 1) % r.poly.length], k = a * d - c * b; A += k; x += (a + c) * k; y += (b + d) * k; });
  x /= 3 * A; y /= 3 * A;
  // Bei verwinkelten Flächen liegt der Schwerpunkt daneben oder unter einem Quergiebel: dann die Stelle mit dem größten Randabstand
  const here = (a, b) => h.own[((h.ownR - b) / OWN_C | 0) * h.ownN + ((a + h.ownR) / OWN_C | 0)] === ri + 1;
  if (!here(x, y)) {
    const X = r.poly.map(p => p[0]), Y = r.poly.map(p => p[1]); let best = 0;
    for (let a = Math.min(...X); a < Math.max(...X); a += 0.2) for (let b = Math.min(...Y); b < Math.max(...Y); b += 0.2) if (here(a, b)) { const d = polyDist(a, b, r.poly); if (d > best) { best = d; x = a; y = b; } }
  }
  const m = { c: [x, y, planeZ(r, x, y) + 0.15], u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1], hw: 0.5, hh: 0, roof: ri };
  moduleSky(h, [m], trees, false);
  const solid = new Float32Array(AZ_N), path = new Float32Array(AZ_N * EL_N), tree = new Float32Array(AZ_N);
  marchSky(h, ...m.c, ri, trees, solid, path);
  for (let a = 0; a < AZ_N; a++) for (let k = 0; k < EL_N; k++) if (path[a * EL_N + k] > 0) tree[a] = (k + 1) * EL_STEP;
  return { T: m.T, solid: Array.from(solid, t => Math.max(0, Math.atan(t) * DEG)), tree: Array.from(tree) };
}

export function angleMap(h, w, ri, opt) {
  const { T } = centerSky(h, ri, opt.trees), tilts = [], azs = [], val = [];
  for (let t = 0; t <= 90; t += 5) tilts.push(t);
  for (let a = 0; a < 360; a += 15) azs.push(a);
  let best = { y: 0 };
  const f = (t, a) => { const y = yieldPlane(w, normalOf(t, a), T, opt); if (y > best.y) best = { y, tilt: t, az: a }; return y; };
  for (const t of tilts) for (const a of azs) val.push(f(t, a));
  const c = { ...best };
  for (let t = Math.max(0, c.tilt - 4); t <= Math.min(90, c.tilt + 4); t += 2) for (let a = c.az - 10; a <= c.az + 10; a += 5) f(t, (a + 360) % 360);
  return { tilts, azs, val, best };
}

// Ertrag über den Aufstellwinkel, jeweils mit neuer Belegung
export function scanTilts(h, ri, cfg, opt) {
  const r = h.roofs[ri], set = new Set();
  if (r.type === 'haupt') { for (let t = Math.max(0, Math.ceil(r.tilt / 5) * 5 - 20); t <= Math.min(90, r.tilt + 25); t += 5) set.add(t); set.add(Math.round(r.tilt)); }
  else for (let t = 0; t <= (cfg.ew ? 45 : opt.ac ? 90 : 60); t += 5) set.add(t);
  return [...set].sort((a, b) => a - b);
}
export function scanOne(h, w, ri, cfg, opt, t, lost) {
  const r = h.roofs[ri], par = r.type === 'haupt' && t === Math.round(r.tilt), raw = simulateRoof(h, w, ri, { ...cfg, pick: null, off: null, turn: null, tilt: par ? r.tilt : t }, opt), s = opt.ac ? limitAc(w, [raw], [true], opt.ac, lost && lost(raw))[0] : raw;
  return { tilt: t, par, count: s.count, kwp: s.kwp, kwh: s.kwh, spec: s.spec };
}
export const tiltScan = (h, w, ri, cfg, opt) => scanTilts(h, ri, cfg, opt).map(t => scanOne(h, w, ri, cfg, opt, t));

// Empfehlung für die ganze Fläche. Aufständern auf dem Schrägdach lohnt den Aufwand erst ab 5 % mehr Ertrag.
export function pickBest(scan) {
  const b = scan.reduce((x, y) => y.kwh > x.kwh ? y : x), p = scan.find(s => s.par);
  return p && p.kwh * 1.05 >= b.kwh ? p : b;
}

// Momentanwerte bei klarem Himmel
export function instant(h, sims, month, hour, opt) {
  const s = sunLocal(h, month, hour), N = AZ_N * EL_N, l = LEAF_OF_MONTH[month], out = { sun: s, tau: [], kw: 0, max: 0, shade: 0 };
  if (s.el <= 0) { out.tau = sims.map(q => new Float32Array(q.mods.length)); return out; }
  const am = 1 / (s.z + 0.50572 * Math.pow(s.el + 6.07995, -1.6364)), dni = 1361 * Math.pow(0.7, Math.pow(am, 0.678)), dhi = 25 + 0.1 * dni * s.z, ghi = dni * s.z + dhi;
  const a = Math.round(s.az / AZ_STEP) % AZ_N, k = Math.min(EL_N - 1, s.el / EL_STEP | 0), T0 = [2, 3, 6, 10, 14, 17, 19, 19, 15, 11, 6, 3][month] + 3;
  let lit = 0, tot = 0;
  for (const q of sims) {
    const tau = new Float32Array(q.mods.length);
    q.mods.forEach((m, i) => {
      if (m.off) return;
      const c = Math.max(0, dot([s.x, s.y, s.z], m.n)), t = c > 0 ? m.T[l * N + a * EL_N + k] : 0; tau[i] = t;
      const dif = dhi * (1 + m.n[2]) / 2 + ghi * 0.1 * (1 - m.n[2]), P = x => { const g = dni * c * x + dif; return g / 1000 * relEff(g, T0 + g / 35, opt.gamma) * (1 - opt.loss / 100) * opt.wp / 1000; };
      out.kw += P(t); out.max += P(1); lit += t; tot++;
    });
    out.tau.push(tau);
  }
  if (opt.ac) { out.kw = Math.min(out.kw, opt.ac); out.max = Math.min(out.max, opt.ac); }
  out.shade = tot ? 1 - lit / tot : 0;
  return out;
}
