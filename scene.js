// 3D-Ansicht: Gelände, Gebäude, Bäume, Sonne, Module
import * as THREE from './vendor/three.module.min.js';
import { OrbitControls } from './vendor/OrbitControls.js';
import { sunLocal, planeZ, RAD } from './engine.js';

const P = (x, y, z) => new THREE.Vector3(x, z, -y);               // Ost/Nord/Höhe -> three.js
const LEAF = [0, 0, 0, 1, 2, 2, 2, 2, 2, 1, 1, 0];
const hex = c => new THREE.Color(c);

export class Scene {
  constructor(canvas, { onRoof, onModule, onCamera }) {
    this.canvas = canvas; this.cb = { onRoof, onModule, onCamera };
    const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.cam = new THREE.PerspectiveCamera(38, 1, 1, 900);
    this.ctl = new OrbitControls(this.cam, canvas);
    Object.assign(this.ctl, { enableDamping: true, dampingFactor: 0.12, minDistance: 14, maxDistance: 230, maxPolarAngle: 1.5, zoomSpeed: 0.8 });
    this.ctl.addEventListener('change', () => { this.dirty = true; this.follow = false; });
    this.scenes = {}; this.dirty = true; this.mode = 'foto';
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement); this.resize();
    let down = null;
    canvas.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
    canvas.addEventListener('pointerup', e => { if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) this.pick(e); down = null; });
    const loop = () => { requestAnimationFrame(loop); if (this.anim) this.step(); this.ctl.update(); if (this.dirty && this.cur) { this.dirty = false; this.r.render(this.cur.scene, this.cam); this.cb.onCamera(this.heading()); } };
    loop();
  }
  resize() { const b = this.canvas.parentElement.getBoundingClientRect(); if (!b.width) return; this.r.setSize(b.width, b.height, false); this.cam.aspect = b.width / b.height; this.cam.updateProjectionMatrix(); this.dirty = true; }
  heading() { const d = this.ctl.target.clone().sub(this.cam.position); return Math.atan2(d.x, -d.z) / RAD; }

  async load(h, colors) {
    const s = { h, scene: new THREE.Scene(), roofs: [], leaf: -1, colors }, g = s.scene;
    const tex = async bytes => { const t = new THREE.Texture(await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }), { imageOrientation: 'flipY' })); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.generateMipmaps = true; t.needsUpdate = true; return t; };
    const [near, wide] = await Promise.all([tex(h.near), tex(h.wide)]);
    const mNear = new THREE.MeshLambertMaterial({ map: near }), mWide = new THREE.MeshLambertMaterial({ map: wide, side: THREE.DoubleSide });
    const zG = (x, y) => { const i = Math.max(0, Math.min(h.n - 1, Math.round((h.R - y) / h.cell - 0.5))), j = Math.max(0, Math.min(h.n - 1, Math.round((x + h.R) / h.cell - 0.5))); return h.ground[i * h.n + j] / 100; };
    const plate = (step, half, inside, R, mat) => {
      const m = Math.round(2 * half / step), pos = [], uv = [], ix = [];
      for (let i = 0; i <= m; i++) for (let j = 0; j <= m; j++) { const x = -half + j * step, y = -half + i * step; pos.push(x, zG(x, y), -y); uv.push((x + R) / (2 * R), (y + R) / (2 * R)); }
      for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) { const x = -half + (j + 0.5) * step, y = -half + (i + 0.5) * step; if (!inside(x, y)) continue; const a = i * (m + 1) + j; ix.push(a, a + 1, a + m + 2, a, a + m + 2, a + m + 1); }
      const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); b.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); b.setIndex(ix); b.computeVertexNormals();
      const q = new THREE.Mesh(b, mat); q.receiveShadow = true; g.add(q); return q;
    };
    plate(1, 34, () => true, h.nearR, mNear);
    plate(2, 146, (x, y) => (Math.abs(x) > 34 || Math.abs(y) > 34) && Math.hypot(x, y) < 143, h.R, mWide);
    // Nachbarhäuser und eigene Wände
    const soup = (arr, mat, uvR) => {
      const n = arr.length / 3, pos = new Float32Array(arr.length), uv = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) { const x = arr[3 * i], y = arr[3 * i + 1]; pos[3 * i] = x; pos[3 * i + 1] = arr[3 * i + 2]; pos[3 * i + 2] = -y; uv[2 * i] = (x + uvR) / (2 * uvR); uv[2 * i + 1] = (y + uvR) / (2 * uvR); }
      const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.BufferAttribute(pos, 3)); b.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); b.computeVertexNormals();
      const m = new THREE.Mesh(b, mat); m.castShadow = m.receiveShadow = true; g.add(m); return m;
    };
    const wall = new THREE.MeshLambertMaterial({ color: 0xe9e6df, side: THREE.DoubleSide }), own = new THREE.MeshLambertMaterial({ color: 0xf6f4ef, side: THREE.DoubleSide });
    soup(h.nroof, mWide, h.R); soup(h.nwall, wall, 1); soup(h.owall, own, 1);
    // eigene Dachflächen
    const edge = new THREE.MeshLambertMaterial({ color: 0x4a4744, side: THREE.DoubleSide }), mRoof = new THREE.MeshLambertMaterial({ map: near, side: THREE.DoubleSide });
    const roofMesh = r => {
      const tri = THREE.ShapeUtils.triangulateShape(r.poly.map(p => new THREE.Vector2(...p)), []), pos = [], uv = [], sd = [];
      for (const t of tri) for (const k of t) { const [x, y] = r.poly[k]; pos.push(x, planeZ(r, x, y), -y); uv.push((x + h.nearR) / (2 * h.nearR), (y + h.nearR) / (2 * h.nearR)); }
      const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); b.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); b.computeVertexNormals();
      const m = new THREE.Mesh(b, mRoof); m.castShadow = m.receiveShadow = true; g.add(m);
      r.poly.forEach(([x, y], k) => { const [X, Y] = r.poly[(k + 1) % r.poly.length], a = planeZ(r, x, y), c = planeZ(r, X, Y), d = 0.16; sd.push(x, a, -y, x, a - d, -y, X, c - d, -Y, x, a, -y, X, c - d, -Y, X, c, -Y); });
      const sb = new THREE.BufferGeometry(); sb.setAttribute('position', new THREE.Float32BufferAttribute(sd, 3)); sb.computeVertexNormals(); g.add(new THREE.Mesh(sb, edge)); return m;
    };
    (h.extra || []).forEach(roofMesh);
    h.roofs.forEach((r, i) => {
      const m = roofMesh(r); m.userData.roof = i;
      const pts = [...r.poly, r.poly[0]].map(([x, y]) => P(x, y, planeZ(r, x, y) + 0.09)), curve = new THREE.CurvePath(); for (let k = 0; k < pts.length - 1; k++) curve.add(new THREE.LineCurve3(pts[k], pts[k + 1]));
      const out = new THREE.Mesh(new THREE.TubeGeometry(curve, pts.length * 24, 0.075, 5, false), new THREE.MeshBasicMaterial({ color: colors[i] })); out.visible = false; g.add(out);
      s.roofs.push({ mesh: m, out });
    });
    for (const o of h.obstacles) if (o.kind === 'Kamin') { const t = planeZ(h.roofs[o.roof], o.x, o.y) + o.h, m = new THREE.Mesh(new THREE.BoxGeometry(o.w * 0.9, 2.2, o.d * 0.9), new THREE.MeshLambertMaterial({ color: 0xc9c2b8 })); m.position.set(o.x, t - 1.1, -o.y); m.rotation.y = -o.az * RAD; m.castShadow = true; g.add(m); }
    // Bäume
    const n = h.clumps.length / 7; s.clumps = new THREE.InstancedMesh(leafBall(), new THREE.MeshLambertMaterial(), n); s.clumps.castShadow = s.clumps.receiveShadow = true; s.clumps.frustumCulled = false; g.add(s.clumps);
    const nt = h.trunks.length / 4, tm = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.13, 0.22, 1, 6), new THREE.MeshLambertMaterial({ color: 0x5b4a3b }), nt), M = new THREE.Matrix4();
    for (let i = 0; i < nt; i++) { const [x, y, z, H] = h.trunks.subarray(4 * i, 4 * i + 4), L = H * 0.75; M.makeScale(1, L, 1); M.setPosition(x, z + L / 2, -y); tm.setMatrixAt(i, M); } tm.castShadow = true; g.add(tm); s.trunks = tm;
    // Licht
    s.sun = new THREE.DirectionalLight(0xffffff, 3); s.sun.castShadow = true; const sc = s.sun.shadow; sc.mapSize.set(4096, 4096); Object.assign(sc.camera, { left: -75, right: 75, top: 75, bottom: -75, near: 10, far: 520 }); sc.bias = -0.0004; sc.normalBias = 0.06; g.add(s.sun, s.sun.target);
    s.hemi = new THREE.HemisphereLight(0xdfeaf5, 0x8a8f80, 1.2); g.add(s.hemi);
    s.arc = new THREE.Group(); g.add(s.arc); s.ball = new THREE.Mesh(new THREE.SphereGeometry(1.7, 24, 16), new THREE.MeshBasicMaterial({ color: 0xffb81c })); g.add(s.ball);
    s.mods = new THREE.Group(); g.add(s.mods); this.scenes[h.id] = s;
  }

  show(id) { const o = this.cur; if (o && o !== this.scenes[id]) { o.sun.shadow.map?.dispose(); o.sun.shadow.map = null; }   // Schattenkarte des ausgeblendeten Hauses freigeben
    const alt = this.mid(); this.cur = this.scenes[id]; const d = this.mid().sub(alt); if (this.pan) d.sub(this.pan); this.pan = null; if (this.placed) for (const v of [this.cam.position, this.ctl.target, ...(this.anim ? [this.anim.a, this.anim.b, this.anim.p, this.anim.t] : [])]) v.add(d);
    this.dirty = true; if (!this.placed) { this.view('3d', true); this.placed = true; } }

  leaf(state, trees) {
    const s = this.cur, k = trees ? state : -2; if (s.leaf === k) return; s.leaf = k;
    s.clumps.visible = s.trunks.visible = trees; if (!trees) { this.dirty = true; return; }
    const c = s.h.clumps, n = c.length / 7, M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), C = new THREE.Color(), bare = hex(0x8b7f6c), f = [0.5, 0.72, 0.82][state], mix = [0.6, 0.12, 0][state];
    for (let i = 0; i < n; i++) {
      const o = 7 * i, r = c[o + 3] * f, w = (i * 2.399) % 6.28; E.set(w, w * 1.7, w * 0.6); Q.setFromEuler(E);
      M.compose(new THREE.Vector3(c[o], c[o + 2], -c[o + 1]), Q, new THREE.Vector3(r, r * 0.92, r)); s.clumps.setMatrixAt(i, M);
      C.setRGB(c[o + 4], c[o + 5], c[o + 6], THREE.SRGBColorSpace); if (mix) C.lerp(bare, mix); s.clumps.setColorAt(i, C);
    }
    s.clumps.instanceMatrix.needsUpdate = true; if (s.clumps.instanceColor) s.clumps.instanceColor.needsUpdate = true; this.dirty = true;
  }

  time(month, hour, trees) {
    const s = this.cur, sun = this.sunNow = sunLocal(s.h, month, hour); this.leaf(LEAF[month], trees);
    const up = Math.max(0, Math.min(1, (sun.el + 1) / 14)), dir = P(sun.x, sun.y, Math.max(sun.z, 0.02)).normalize();
    s.sun.position.copy(dir.clone().multiplyScalar(260)); s.sun.target.position.set(0, 2, 0); s.sun.visible = sun.el > 0;
    s.sun.color.set(0xff9a4a).lerp(hex(0xfff6e6), Math.min(1, sun.el / 22)); s.sun.intensity = 3.4 * Math.min(1, 0.25 + up);
    s.hemi.intensity = 0.3 + 0.85 * up; s.hemi.color.set(0x5d719c).lerp(hex(0xe3edf7), up);
    s.ball.visible = sun.el > -1; s.ball.position.copy(P(sun.x, sun.y, sun.z).multiplyScalar(46)).add(new THREE.Vector3(0, 3, 0));
    if (s.arcM !== month) {
      s.arcM = month; s.arc.clear(); const pts = [], tick = [];
      for (let t = 3; t <= 22.5; t += 0.125) { const q = sunLocal(s.h, month, t); if (q.el > 0) { const p = P(q.x, q.y, q.z).multiplyScalar(46).add(new THREE.Vector3(0, 3, 0)); pts.push(p); if (t % 1 === 0) tick.push([p, t]); } }
      if (pts.length > 2) s.arc.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 120, 0.14, 5), new THREE.MeshBasicMaterial({ color: 0xffb81c, transparent: true, opacity: 0.75 })));
      for (const [p, t] of tick) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffb81c })); m.position.copy(p); s.arc.add(m); if (t % 3 === 0) { const l = label(t + ' Uhr'); l.position.copy(p).multiplyScalar(1.07); s.arc.add(l); } }
    }
    if (this.follow) this.view('sonne', true, true);
    this.dirty = true; return sun;
  }

  // Module zeichnen. sims: je Dachfläche Ergebnis des Rechenkerns, on: aktiv?
  modules(sims, on, sel, tau, picked) {
    const s = this.cur; s.mods.traverse(c => c.geometry?.dispose()); s.mods.clear(); s.pick = [];
    s.roofs.forEach((r, i) => { r.out.visible = i === sel; });
    const list = []; sims.forEach((q, i) => { if (on[i]) q.mods.forEach((m, k) => list.push({ m, i, k, t: tau ? tau[i][k] : 1 })); });
    const live = list.filter(o => !o.m.off), ghost = list.filter(o => o.m.off && !o.m.hide && o.i === sel);   // freie Plätze nur auf der gewählten Fläche
    const box = () => new THREE.BoxGeometry(1, 0.035, 1), M = new THREE.Matrix4(), col = new THREE.Color();
    const place = (mesh, arr) => arr.forEach(({ m }, k) => {
      const X = P(...m.u), Y = P(...m.n), Z = X.clone().cross(Y); M.makeBasis(X, Y, Z); M.scale(new THREE.Vector3(m.hw * 2, 1, m.hh * 2)); M.setPosition(P(...m.c)); mesh.setMatrixAt(k, M);
    });
    if (live.length) {
      const side = new THREE.MeshLambertMaterial({ color: 0x9aa3ab }), foto = this.mode === 'foto', top = foto ? new THREE.MeshLambertMaterial({ map: cells(), emissive: 0x0a1220 }) : new THREE.MeshBasicMaterial({ map: grid() });
      const im = new THREE.InstancedMesh(box(), [side, side, top, side, side, side], live.length); place(im, live); im.castShadow = true; im.receiveShadow = true;
      live.forEach((o, k) => { col.set(foto ? 0xffffff : this.mode === 'ertrag' ? ramp((o.m.y - 350) / 600) : ramp(o.t)); im.setColorAt(k, col); }); s.mods.add(im); s.pick.push([im, live]);
    }
    // Freie Plätze nur als feine Umrisse, damit sie nicht wie Module aussehen. Die unsichtbare Fläche dient zum Anklicken
    if (ghost.length) {
      const im = new THREE.InstancedMesh(box(), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), ghost.length); place(im, ghost); s.mods.add(im); s.pick.push([im, ghost]);
      const p = []; for (const { m } of ghost) { const k = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => P(...m.c.map((c, i) => c + a * 0.94 * m.hw * m.u[i] + b * 0.94 * m.hh * m.v[i] + 0.03 * m.n[i]))); k.forEach((q, i) => p.push(q, k[(i + 1) % 4])); }
      s.mods.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(p), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 })));
    }
    // Rahmen: gewähltes Modul gelb, Modul ohne Platz rot
    for (const [arr, c] of [[live.filter(o => o.m.eng), 0xe5352b], [live.filter(o => picked && o.i === picked.i && o.m.id === picked.id), 0xffb81c]]) if (arr.length) { const im = new THREE.InstancedMesh(box(), new THREE.MeshBasicMaterial({ color: c }), arr.length); place(im, arr.map(o => ({ m: { ...o.m, hw: o.m.hw + 0.07, hh: o.m.hh + 0.07, c: o.m.c.map((v, i) => v - 0.012 * o.m.n[i]) } }))); s.mods.add(im); }
    this.dirty = true;
  }

  pick(e) {
    const s = this.cur; if (!s) return; const b = this.canvas.getBoundingClientRect(), rc = new THREE.Raycaster(); rc.setFromCamera(new THREE.Vector2((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2), this.cam);
    const hit = rc.intersectObjects([...s.roofs.map(r => r.mesh), ...(s.pick || []).map(p => p[0])], false)[0]; if (!hit) return;
    const p = (s.pick || []).find(q => q[0] === hit.object); if (p) { const o = p[1][hit.instanceId]; this.cb.onModule(o.i, o.m.id, !o.m.off); } else this.cb.onRoof(hit.object.userData.roof);
  }

  // Blickmittelpunkt: das Haus, bei weit entfernten Flächen (Carport) auf breiten Bildschirmen etwas in deren Richtung gerückt
  mid() {
    const t = new THREE.Vector3(1, 4.5, 0), h = this.cur?.h; if (!h || h.ownR < 20 || this.cam.aspect < 1) return t;
    const q = k => { const v = h.roofs.flatMap(r => r.poly.map(p => p[k])); return Math.max(0, Math.max(...v) - 17) + Math.min(0, Math.min(...v) + 17); }; t.x += q(0) * 0.6; t.z -= q(1) * 0.6; return t;
  }
  // Schwenkt zu einer Fläche, wenn ihre Mitte nicht im Bild ist
  reveal(i) {
    const r = this.cur.h.roofs[i], n = r.poly.length, x = r.poly.reduce((s, p) => s + p[0], 0) / n, y = r.poly.reduce((s, p) => s + p[1], 0) / n, c = P(x, y, planeZ(r, x, y)), q = c.clone().project(this.cam);
    if (Math.abs(q.x) < 0.9 && q.y > -0.7 && q.y < 0.9 && q.z < 1) return;
    const d = c.clone().sub(this.ctl.target); this.pan = (this.pan || new THREE.Vector3()).add(d); this.follow = false; this.anim = { p: this.cam.position.clone().add(d), t: c, k: 0, a: this.cam.position.clone(), b: this.ctl.target.clone(), v: '3d' }; this.dirty = true;
  }
  view(v, now, keep) {
    const t = this.mid(); let p; this.pan = null;
    if (v === 'oben') p = new THREE.Vector3(t.x, 74, t.z + 0.05); else if (v === 'sonne') { const q = this.sunNow; if (!q || q.el < 1) return; p = P(q.x, q.y, q.z).multiplyScalar(62).add(t); } else p = new THREE.Vector3(18, 30.5, 40).add(t);
    this.anim = now ? null : { p, t, k: 0, a: this.cam.position.clone(), b: this.ctl.target.clone(), v };
    if (now) { this.cam.position.copy(p); this.ctl.target.copy(t); this.ctl.update(); }
    this.follow = v === 'sonne'; if (keep) this.follow = true; this.dirty = true;
  }
  step() { const a = this.anim; a.k = Math.min(1, a.k + 0.045); const e = 1 - (1 - a.k) ** 3; this.cam.position.lerpVectors(a.a, a.p, e); this.ctl.target.lerpVectors(a.b, a.t, e); this.dirty = true; if (a.k === 1) { this.anim = null; setTimeout(() => { this.follow = a.v === 'sonne'; }, 0); } }

  // Standbild für den PDF-Bericht
  snapshot(w, hgt) {
    const sz = this.r.getSize(new THREE.Vector2()), pr = this.r.getPixelRatio(), asp = this.cam.aspect; this.r.setPixelRatio(1); this.r.setSize(w, hgt, false); this.cam.aspect = w / hgt; this.cam.updateProjectionMatrix(); this.r.render(this.cur.scene, this.cam);
    const c = document.createElement('canvas'); c.width = w; c.height = hgt; const x = c.getContext('2d'), gr = x.createLinearGradient(0, 0, 0, hgt); gr.addColorStop(0, '#bcd6ea'); gr.addColorStop(1, '#eef4f8'); x.fillStyle = gr; x.fillRect(0, 0, w, hgt); x.drawImage(this.canvas, 0, 0, w, hgt);
    this.r.setPixelRatio(pr); this.r.setSize(sz.x, sz.y, false); this.cam.aspect = asp; this.cam.updateProjectionMatrix(); this.dirty = true; return c.toDataURL('image/jpeg', 0.88);
  }
}

// Farbskala dunkel -> hell (wenig -> viel Sonne)
export const RAMP = ['#2b2140', '#6b2f4f', '#b0493f', '#e58a2b', '#ffd34d'];
export function ramp(t) { t = Math.max(0, Math.min(0.9999, t)) * (RAMP.length - 1); const i = t | 0; return new THREE.Color(RAMP[i]).lerp(new THREE.Color(RAMP[i + 1]), t - i); }
// Laubballen: verbeulte Kugel, unten dunkler
function leafBall() {
  const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position, c = [];
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + 0.16 * Math.sin(5 * x + 3 * z) * Math.cos(4 * y + 2 * x); p.setXYZ(i, x * k, y * k, z * k); }
  g.computeVertexNormals(); const n = g.attributes.normal; for (let i = 0; i < p.count; i++) { const v = new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i)).normalize(); n.setXYZ(i, (n.getX(i) + v.x) / 2, (n.getY(i) + v.y) / 2 + 0.15, (n.getZ(i) + v.z) / 2); }
  return g;
}
let _c, _g;
function cells() {
  if (_c) return _c; const c = document.createElement('canvas'); c.width = 192; c.height = 288; const x = c.getContext('2d'); x.fillStyle = '#c4ccd4'; x.fillRect(0, 0, 192, 288); x.fillStyle = '#0c1626'; x.fillRect(5, 5, 182, 278);
  for (let i = 0; i < 6; i++) for (let j = 0; j < 9; j++) { x.fillStyle = (i + j) % 2 ? '#1a2c4a' : '#1d3152'; x.fillRect(8 + i * 29.6, 8 + j * 30.4, 28, 28.8); }
  _c = new THREE.CanvasTexture(c); _c.colorSpace = THREE.SRGBColorSpace; _c.anisotropy = 8; return _c;
}
function grid() { if (_g) return _g; const c = document.createElement('canvas'); c.width = 96; c.height = 144; const x = c.getContext('2d'); x.fillStyle = '#333'; x.fillRect(0, 0, 96, 144); x.fillStyle = '#fff'; x.fillRect(3, 3, 90, 138); _g = new THREE.CanvasTexture(c); _g.colorSpace = THREE.SRGBColorSpace; _g.anisotropy = 8; return _g; }
function label(txt) {
  const c = document.createElement('canvas'); c.width = 160; c.height = 48; const x = c.getContext('2d'); x.font = '600 30px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineWidth = 7; x.strokeStyle = 'rgba(20,28,38,.75)'; x.strokeText(txt, 80, 24); x.fillStyle = '#fff'; x.fillText(txt, 80, 24);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false })); s.scale.set(6.6, 2, 1); return s;
}
