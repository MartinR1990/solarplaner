import * as E from './engine.js';
const H = {}; let W = null;
const strip = ({ hours, ...s }) => ({ ...s, mods: s.mods.map(({ T, ...m }) => m) });

// Je Fläche: Plätze und Umgebungsschatten (memo) und die letzten Ergebnisse, damit Hin- und Herschalten sofort geht
function sim(h, cfgs, opt) {
  const all = h.roofs.map((r, i) => {
    const { on, ...c } = cfgs[i], key = JSON.stringify([c, opt]), m = h.cache[i]; let s = m.get(key);
    if (!s) s = E.simulateRoof(h, W, i, { ...c, ignore: opt.ignore }, opt, h.memo[i]);
    m.delete(key); m.set(key, s); if (m.size > 3) m.delete(m.keys().next().value);
    return s;
  });
  return opt.ac ? E.limitAc(W, all, cfgs.map(c => c.on), opt.ac) : all;
}
function live(h, cfgs, opt, month, hour) {
  const all = h.last, act = all.filter((s, i) => cfgs[i].on), now = E.instant(h, act, month, hour, opt), day = [];
  for (let t = 4; t <= 22; t += 0.5) { const q = E.instant(h, act, month, t, opt); day.push([t, q.kw, q.shade]); }
  return { kw: now.kw, max: now.max, shade: now.shade, tau: E.instant(h, all, month, hour, opt).tau, day };
}

let soft = 0; const ch = new MessageChannel(), turn = []; ch.port1.onmessage = () => turn.shift()(); const pause = () => new Promise(r => { turn.push(r); ch.port2.postMessage(0); });
const api = {
  init({ id, raw, weather }) { const h = E.parseHouse(raw); h.cache = h.roofs.map(() => new Map()); h.memo = h.roofs.map(() => ({})); h.gen = 0; H[id] = h; if (!W) W = E.prepareWeather(weather, h.lat, h.lon); return { ghi: W.ghiSum }; },
  sim({ id, cfgs, opt, month, hour }) { const h = H[id]; h.gen++; const s = h.last = sim(h, cfgs, opt); h.lastAc = opt.ac; return { roofs: s.map(strip), live: live(h, cfgs, opt, month, hour) }; },
  live({ id, cfgs, opt, month, hour }) { const h = H[id]; return h.last && h.lastAc === opt.ac ? live(h, cfgs, opt, month, hour) : null; },
  map({ id, roof, opt }) { const h = H[id], sky = E.centerSky(h, roof, opt.trees); return { ...E.angleMap(h, W, roof, opt), solid: sky.solid, tree: sky.tree }; },
  // Winkelreihe in kleinen Schritten, damit Schieber dazwischen drankommen. leise: bricht ab, sobald für dieses Haus eine neue Einstellung oder eine neuere Winkelreihe kommt
  async scan({ id, roof, cfg, opt, leise }) {
    const h = H[id], g = h.gen, k = leise ? ++soft : 0, c = { ...cfg, ignore: opt.ignore }, out = [];
    for (const t of E.scanTilts(h, roof, c, opt)) { await pause(); if (leise && (g !== h.gen || k !== soft)) return null; out.push(E.scanOne(h, W, roof, c, opt, t)); }
    return out;
  },
};
onmessage = async ({ data: { n, fn, arg } }) => {
  try { const r = api[fn](arg); postMessage({ n, ok: r instanceof Promise ? await r : r }); } catch (e) { postMessage({ n, err: String(e && e.stack || e) }); }
};
