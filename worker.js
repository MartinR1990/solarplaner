import * as E from './engine.js';
const H = {}; let W = null;
const strip = s => ({ ...s, mods: s.mods.map(({ T, ...m }) => m) });

function sim(h, cfgs, offs, opt) {
  return h.roofs.map((r, i) => {
    const key = JSON.stringify([cfgs[i], offs[i], opt]);
    if (!h.cache[i] || h.cache[i].key !== key) h.cache[i] = { key, s: E.simulateRoof(h, W, i, { ...cfgs[i], ignore: opt.ignore }, opt, offs[i]) };
    return h.cache[i].s;
  });
}
const active = (h, cfgs) => h.roofs.map((r, i) => cfgs[i].on ? h.cache[i].s : null).filter(Boolean);
function live(h, cfgs, opt, month, hour) {
  const all = h.cache.map(c => c.s), act = active(h, cfgs), now = E.instant(h, act, month, hour, opt), day = [];
  for (let t = 4; t <= 22; t += 0.5) { const q = E.instant(h, act, month, t, opt); day.push([t, q.kw, q.shade]); }
  return { kw: now.kw, max: now.max, shade: now.shade, tau: E.instant(h, all, month, hour, opt).tau, day };
}

const api = {
  init({ id, raw, weather }) { const h = E.parseHouse(raw); h.cache = []; H[id] = h; if (!W) W = E.prepareWeather(weather, h.lat, h.lon); return { ghi: W.ghiSum }; },
  sim({ id, cfgs, offs, opt, month, hour }) { const h = H[id], s = sim(h, cfgs, offs, opt); return { roofs: s.map(strip), live: live(h, cfgs, opt, month, hour) }; },
  live({ id, cfgs, opt, month, hour }) { const h = H[id]; return h.cache.length ? live(h, cfgs, opt, month, hour) : null; },
  map({ id, roof, opt }) { const h = H[id], sky = E.centerSky(h, roof, opt.trees); return { ...E.angleMap(h, W, roof, opt), solid: sky.solid, tree: sky.tree }; },
  scan({ id, roof, cfg, opt }) { return E.tiltScan(H[id], W, roof, { ...cfg, ignore: opt.ignore }, opt); },
};
onmessage = ({ data: { n, fn, arg } }) => {
  try { postMessage({ n, ok: api[fn](arg) }); } catch (e) { postMessage({ n, err: String(e && e.stack || e) }); }
};
