import * as E from './engine.js';
import * as V from './speicher.js';
import { optimise } from './optimierer.js';
const H = {}; let W = null;
const strip = ({ hours, ...s }) => ({ ...s, mods: s.mods.map(({ T, ...m }) => m) });

// Vollständige Speicherangaben: Leistung aus der Kapazität, Grenzen je nach Art der Anlage
const full = (use, opt, kwp) => ({ ...use, ac: opt.ac, pow: V.powerOf(use.cap, opt.ac), lim: opt.ac ? undefined : use.limit * kwp });
// Je Fläche: Plätze und Umgebungsschatten (memo) und die letzten Ergebnisse, damit Hin- und Herschalten sofort geht
function roof(h, i, cfg, opt) {
  const { on, ...c } = cfg, key = JSON.stringify([c, opt]), m = h.cache[i]; let s = m.get(key);
  if (!s) s = E.simulateRoof(h, W, i, { ...c, ignore: opt.ignore }, opt, h.memo[i]);
  m.delete(key); m.set(key, s); if (m.size > 3) m.delete(m.keys().next().value);
  return s;
}
function sim(h, cfgs, opt, use) {
  const all = h.roofs.map((r, i) => roof(h, i, cfgs[i], opt));
  const on = cfgs.map(c => c.on), pv = V.sumHours(W, all, on), load = V.makeLoad(W, use.kwh, use.muster), u = full(use, opt, all.reduce((s, q, i) => s + (on[i] ? q.kwp : 0), 0)), bal = V.balance(W, pv, load, u, true);
  const { lostAt, ...rest } = bal, near = opt.ac ? 0.3 : 0.8, list = [...(opt.ac ? [0, 1, 2, 3, 4, 5, 6, 8] : [0, 3, 5, 7, 10, 13, 16, 20, 30]).filter(c => !c || Math.abs(c - use.cap) >= near && (c <= (opt.ac ? 6 : 20) || c < use.cap)), ...(use.cap ? [use.cap] : [])].sort((a, b) => a - b);   // die gewählte Größe ersetzt eine fast gleiche
  h.energy = { ...rest, sizes: V.sizes(W, pv, load, u, list) };
  return opt.ac ? E.limitAc(W, all, on, opt.ac, lostAt) : all;
}
// Mit Speicher ist die Leistung der Module nicht auf 800 W begrenzt, der Überschuss lädt den Akku
function live(h, cfgs, opt_, month, hour, use) {
  const opt = use.cap ? { ...opt_, ac: 0 } : opt_;
  const all = h.last, act = all.filter((s, i) => cfgs[i].on), now = E.instant(h, act, month, hour, opt), day = [];
  for (let t = 4; t <= 22; t += 0.5) { const q = E.instant(h, act, month, t, opt); day.push([t, q.kw, q.shade]); }
  return { kw: now.kw, max: now.max, shade: now.shade, tau: E.instant(h, all, month, hour, opt).tau, day };
}

let soft = 0; const ch = new MessageChannel(), turn = []; ch.port1.onmessage = () => turn.shift()(); const pause = () => new Promise(r => { turn.push(r); ch.port2.postMessage(0); });
const api = {
  init({ id, raw, weather }) { const h = E.parseHouse(raw); h.cache = h.roofs.map(() => new Map()); h.memo = h.roofs.map(() => ({})); h.gen = 0; H[id] = h; if (!W) W = E.prepareWeather(weather, h.lat, h.lon); return { ghi: W.ghiSum }; },
  sim({ id, cfgs, opt, use, month, hour }) { const h = H[id]; h.gen++; const s = h.last = sim(h, cfgs, opt, use); h.lastAc = opt.ac; return { roofs: s.map(strip), energy: h.energy, live: live(h, cfgs, opt, month, hour, use) }; },
  // Ein nicht gezeigtes Haus Fläche für Fläche vorrechnen, damit Eingaben dazwischen drankommen
  async vor({ id, cfgs, opt }) { const h = H[id]; for (let i = 0; i < h.roofs.length; i++) { await pause(); roof(h, i, cfgs[i], opt); } },
  live({ id, cfgs, opt, use, month, hour }) { const h = H[id]; return h.last && h.lastAc === opt.ac ? live(h, cfgs, opt, month, hour, use) : null; },
  map({ id, roof, opt }) { const h = H[id], sky = E.centerSky(h, roof, opt.trees); return { ...E.angleMap(h, W, roof, opt), solid: sky.solid, tree: sky.tree }; },
  // Winkelreihe in kleinen Schritten, damit Schieber dazwischen drankommen. leise: bricht ab, sobald für dieses Haus eine neue Einstellung oder eine neuere Winkelreihe kommt
  async scan({ id, roof, cfg, opt, use, leise }) {
    const h = H[id], g = h.gen, k = leise ? ++soft : 0, c = { ...cfg, ignore: opt.ignore }, out = [];
    const lost = opt.ac && use?.cap ? raw => V.balance(W, raw.hours, V.makeLoad(W, use.kwh, use.muster), full(use, opt), true).lostAt : null;
    for (const t of E.scanTilts(h, roof, c, opt)) { await pause(); if (leise && (g !== h.gen || k !== soft)) return null; out.push(E.scanOne(h, W, roof, c, opt, t, lost)); }
    return out;
  },
  // Automatisch optimieren. Bricht ab, wenn sich die Einstellungen währenddessen ändern
  async optimise({ id, cfgs, opt, use, goal, wander }) {
    const h = H[id], g = h.gen, stop = {}, u = { ...full(use, opt, 0), limit: opt.ac ? 0 : use.limit };
    try { return await optimise(h, W, cfgs, opt, u, goal, wander, async () => { await pause(); if (g !== h.gen) throw stop; }); } catch (e) { if (e === stop) return null; throw e; }
  },
};
onmessage = async ({ data: { n, fn, arg } }) => {
  try { const r = api[fn](arg); postMessage({ n, ok: r instanceof Promise ? await r : r }); } catch (e) { postMessage({ n, err: String(e && e.stack || e) }); }
};
