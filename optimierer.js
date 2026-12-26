// Sucht Winkel, Himmelsrichtung und Verteilung der Module, bei denen der Solarstrom am besten zum Verbrauch passt.
import * as E from './engine.js';
import { balance, makeLoad, sumHours } from './speicher.js';

export const ZIELE = { geld: b => b.money, eigen: b => b.own, kwh: b => b.pv - b.lost };

// cfgs: Einstellungen je Fläche, use: Verbrauch und Speicher, wander: auch ausgeschaltete Dachflächen nutzen
// Erst die belegten Flächen für sich, dann auf Wunsch mit den anderen Dächern. Es gewinnt immer die bessere Lösung.
// Mit Speicher wird beides verglichen: sofort laden und vorausschauend laden
export async function optimise(h, w, cfgs, opt, use, goal, wander, tick) {
  const val = ZIELE[goal], better = (a, b) => val(a) > val(b) * 1.0005; let r = await search(h, w, cfgs, opt, use, goal, false, tick), plan = use.plan;
  if (wander) { const x = await search(h, w, r.cfgs || cfgs, opt, use, goal, true, tick); r = x.cfgs && better(x.after, r.after) ? { ...x, before: r.before, steps: r.steps + x.steps } : { ...r, steps: r.steps + x.steps }; }
  if (use.cap && !use.plan) { const b = r.balance({ plan: true }); r.steps++; if (better(b, r.after) || (b.own > r.after.own * 0.999 && b.lost < r.after.lost - 0.01 * b.pv)) { r.after = b; plan = true; r.cfgs ||= structuredClone(cfgs); } }
  const { balance: _, ...out } = r; return { ...out, plan: !!plan };
}
async function search(h, w, cfgs, opt, use, goal, wander, tick = async () => {}) {
  const load = makeLoad(w, use.kwh, use.muster), memo = h.roofs.map(() => ({})), clean = c => { const { pick, off, turn, ...r } = c; return r; };
  const runs = (i, c, m = {}) => E.simulateRoof(h, w, i, { ...c, ignore: opt.ignore }, opt, m);
  const N0 = cfgs.map((c, i) => c.on ? runs(i, c, memo[i]).count : 0), total = N0.reduce((a, b) => a + b, 0), flat = i => h.roofs[i].type !== 'haupt';
  const lim = use.limit ? use.limit * total * opt.wp / 1000 : Infinity, value = pv => ZIELE[goal](balance(w, pv, load, { ...use, lim }));
  const add = (a, b, f = 1) => { const s = a.slice(); for (let k = 0; k < s.length; k++) s[k] += f * b[k]; return s; };
  const all = list => sumHours(w, list.filter(Boolean)), before = balance(w, all(cfgs.map((c, i) => c.on ? runs(i, c, memo[i]) : null)), load, { ...use, lim });
  // Beteiligte Flächen. Leichte Dächer (Terrasse) nur, wenn sie schon eingeschaltet sind
  const use_ = h.roofs.map((r, i) => cfgs[i].on && N0[i] > 0 || (wander && r.type !== 'leicht')), full = cfgs.map((c, i) => c.on && c.n == null && !c.pick && !c.off);
  let cur = cfgs.map((c, i) => use_[i] ? { ...clean(c), n: full[i] && !wander ? null : N0[i], on: N0[i] > 0 } : { ...c, on: false }), sims = cur.map((c, i) => use_[i] ? runs(i, c, memo[i]) : null), best = value(all(sims)), steps = 0;
  const rest = i => all(sims.map((s, k) => k === i ? null : s));

  // 1. Je flacher Fläche: gemeinsamer Winkel und gemeinsame Richtung, erst grob, dann fein
  const turnAll = async i => {
    if (!sims[i] || !flat(i) || !cur[i].n && cur[i].n != null) return;
    const base = rest(i), seen = new Set(), tryIt = async (tilt, az, ew) => { const key = [tilt, az, ew].join(); if (tilt < 10 || tilt > 90 || seen.has(key)) return;   // unter 10° bleiben Schmutz und Wasser liegen
      seen.add(key); if (++steps % 4 === 0) await tick(); const c = { ...cur[i], tilt, az: (az + 360) % 360, ew }, m = {}, s = runs(i, c, m); if (cur[i].n != null && s.count < cur[i].n) return; const v = value(add(base, s.hours)); if (v > best * 1.0005) { best = v; hit = { c, s, m }; } };
    let hit = null; const take = () => { if (hit) { cur[i] = hit.c; sims[i] = hit.s; memo[i] = hit.m; hit = null; } };
    for (const tilt of [10, 25, 40, 55, 70]) for (let az = 75; az <= 285; az += 30) await tryIt(tilt, az, false); take();
    if (cur[i].n == null || cur[i].n >= 4) for (const tilt of [10, 15]) for (const az of [90, 120, 60]) await tryIt(tilt, az, true); take();
    for (const d of [10, 5]) { const { tilt, az, ew } = cur[i]; for (const a of [-d, 0, d]) for (const b of [-d * 1.5, 0, d * 1.5]) await tryIt(Math.min(ew ? 15 : 90, tilt + a), Math.round((az + b) / 5) * 5, ew); take(); }
  };
  if (!wander) for (let i = 0; i < h.roofs.length; i++) await turnAll(i);

  // 2. Module zwischen den Flächen verschieben, solange es etwas bringt
  const ids = h.roofs.map((_, i) => i).filter(i => sims[i] && cur[i].n != null);
  if (ids.length > 1) for (let step = Math.max(1, Math.round(total / 4)); step >= 1; step = step > 1 ? Math.floor(step / 2) : 0) for (let round = 0; round < 30; round++) {
    let hit = null; const got = {};
    const at = (i, n) => got[i + '|' + n] ||= runs(i, { ...cur[i], n }, memo[i]);
    for (const a of ids) for (const b of ids) { if (a === b || cur[a].n < step || cur[b].n + step > sims[b].cap) continue; if (++steps % 4 === 0) await tick(); const A = at(a, cur[a].n - step), B = at(b, cur[b].n + step), v = value(all(sims.map((s, k) => k === a ? A : k === b ? B : s))); if (v > (hit?.v ?? best * 1.002)) hit = { v, a, b, A, B }; }
    if (!hit) break; best = hit.v; cur[hit.a] = { ...cur[hit.a], n: cur[hit.a].n - step }; cur[hit.b] = { ...cur[hit.b], n: cur[hit.b].n + step }; sims[hit.a] = hit.A; sims[hit.b] = hit.B;
  }
  if (ids.length > 1) for (const i of ids) if (cur[i].n) await turnAll(i);

  // 3. Einzelne Module auf flachen Flächen drehen, wenn das spürbar hilft (mindestens 0,3 % je Modul)
  for (let i = 0; i < h.roofs.length; i++) {
    if (!sims[i] || !flat(i) || !sims[i].count || sims[i].count > 24 || cur[i].ew) continue;
    const base = rest(i), old = cur[i].az, az = [...new Set([90, 120, 150, 180, 210, 240, 270])].filter(a => Math.abs(a - old) >= 25);
    for (let round = 0; round < sims[i].count; round++) {
      let hit = null;
      for (const m of sims[i].mods) { if (m.off || cur[i].turn?.[m.id]) continue; for (const a of az) { if (++steps % 4 === 0) await tick(); const c = { ...cur[i], turn: { ...cur[i].turn, [m.id]: { az: a, tilt: cur[i].tilt } } }, s = runs(i, c, memo[i]); if (s.eng) continue; const v = value(add(base, s.hours)); if (v > (hit?.v ?? best * 1.003)) hit = { v, c, s }; } }
      if (!hit) break; best = hit.v; cur[i] = hit.c; sims[i] = hit.s;
    }
  }
  cur.forEach((c, i) => { if (use_[i]) { c.on = sims[i].count > 0; if (!c.on) c.n = cfgs[i].n ?? null; } });
  const pv = all(sims.map((s, i) => use_[i] && cur[i].on ? s : null)), after = balance(w, pv, load, { ...use, lim }), good = ZIELE[goal](after) > ZIELE[goal](before) * 1.0005;
  const own = good ? pv : all(cfgs.map((c, i) => c.on ? runs(i, c, memo[i]) : null));
  return { cfgs: good ? cur : null, before, after: good ? after : before, steps, balance: x => balance(w, own, load, { ...use, lim, ...x }) };
}
