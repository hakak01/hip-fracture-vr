// PFNA-II cannulated curved awl (PLAN.md). Step 1: real shape. Step 2: cuts bone (AwlCut). Step 3a: twisting. 3b: steering. 3c: over the wire.
// Step 4: levering moves the head fragment; crack + perforation warnings. Step 5: tunnel on the X-ray (js/drr.js).
// Sizes: Ø 14 mm head, 3.2 mm cannulation (NCT07648719; Synthes 14 mm cannulated awl 03.010.041),
// cutting point with 3 flutes, Ø 10 mm shaft, T-handle in the bend plane (tells where the tip points).
// Tool frame (mm): tip at origin, +z from the tip up the shaft to the handle.
import * as THREE from 'three';

export const AWL = { hole: 3.2, shaft: 10, point: 14, head: 60, taper: 8, bar: 110, barR: 12, hubR: 9, hub: 20 };
const Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const STEEL = new THREE.MeshStandardMaterial({ color: 0xd5dbdf, metalness: 0.7, roughness: 0.3 });
const FLUTE = new THREE.MeshStandardMaterial({ color: 0x4a5257, metalness: 0.8, roughness: 0.35 });
const HOLE = new THREE.MeshBasicMaterial({ color: 0x060606, side: THREE.DoubleSide });
const GRIP = new THREE.MeshStandardMaterial({ color: 0x2b2f33, roughness: 0.6 });

class Part extends THREE.Curve { // piece [a, b] (0..1 of arc length) of a curve
  constructor(c, a, b) { super(); this.c = c; this.a = a; this.b = b; }
  getPoint(t, out = new THREE.Vector3()) { return this.c.getPointAt(this.a + (this.b - this.a) * t, out); }
}

/** awl mesh (mm). curves: centre line from the tip (toolcal.path); R: head radius; bend: [x, y] tip offset.
 *  Meshes with userData.handle = T-handle; group userData.grip = handle centre (mm). */
export function makeAwl(curves, R, bend = [1, 0]) {
  const g = new THREE.Group(), cp = new THREE.CurvePath();
  for (const c of curves) cp.add(c);
  const L = cp.getLength(), at = s => cp.getPointAt(THREE.MathUtils.clamp(s / L, 0, 1));
  const rS = Math.min(R, AWL.shaft / 2), rT = Math.min(2.6, R * 0.6);
  const H = curves.length > 1 ? curves[0].getLength() : Math.min(AWL.head, L * 0.4); // end of the Ø 14 head
  const piece = (s0, s1, r0, r1, mat, seg = 16) => { // straight cone/cylinder from s0 to s1
    const a = at(s0), b = at(s1), d = b.clone().sub(a);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, d.length(), seg), mat);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(Y, d.normalize());
    g.add(m);
    return m;
  };
  // cutting point: cone from the tip (3.2 mm hole) to the head, 3 flutes
  const cone = piece(0, AWL.point, rT, R, STEEL);
  const h = cone.geometry.parameters.height;
  for (let k = 0; k < 3; k++) {
    const f = k * 2 * Math.PI / 3, c = Math.cos(f), s = Math.sin(f);
    const dir = new THREE.Vector3(c * (R - rT), h, s * (R - rT));
    const fl = new THREE.Mesh(new THREE.BoxGeometry(1, dir.length(), 1), FLUTE);
    fl.position.set(c * (R + rT) / 2, 0, s * (R + rT) / 2);
    fl.quaternion.setFromUnitVectors(Y, dir.normalize());
    cone.add(fl);
  }
  const tipDir = at(1).sub(at(0)).normalize();
  const hole = new THREE.Mesh(new THREE.CircleGeometry(AWL.hole / 2, 16), HOLE);
  hole.position.copy(tipDir).multiplyScalar(-0.05);
  hole.quaternion.setFromUnitVectors(Z, tipDir.clone().negate());
  g.add(hole);
  // Ø 14 head along the bend, taper, shaft
  g.add(new THREE.Mesh(new THREE.TubeGeometry(new Part(cp, AWL.point / L, H / L), 20, R, 16, false), STEEL));
  piece(H, H + AWL.taper, R, rS, STEEL);
  const top = L - AWL.barR - AWL.hub;
  if (top > H + AWL.taper) piece(H + AWL.taper, top, rS, rS, STEEL);
  // T-handle: hub + crossbar in the bend plane, cannulation open at the top
  const E = at(L), hub = piece(top, L - AWL.barR + 2, AWL.hubR, AWL.hubR, GRIP, 20);
  const bd = new THREE.Vector3(bend[0], bend[1], 0);
  if (bd.lengthSq() < 1e-6) bd.set(1, 0, 0);
  const bar = new THREE.Mesh(new THREE.CapsuleGeometry(AWL.barR, AWL.bar - 2 * AWL.barR, 6, 20), GRIP);
  bar.position.copy(E);
  bar.quaternion.setFromUnitVectors(Y, bd.normalize());
  g.add(bar);
  hub.userData.handle = bar.userData.handle = true;
  const cap = new THREE.Mesh(new THREE.CircleGeometry(AWL.hole / 2, 16), HOLE);
  cap.position.copy(E).add(new THREE.Vector3(0, 0, AWL.barR + 0.05));
  g.add(cap);
  g.userData.grip = E;
  g.userData.tipDir = tipDir; // from the tip up the bent part (mesh frame)
  return g;
}

// ---------- step 2: the awl cuts bone ----------
// Hardness from CT (strength ~ density², Carter & Hayes 1977). Virtual awl = "god object": it stops
// at hard bone, the hand pulls it in by a spring and it moves only when the push beats the bone.
// Bone it passes is removed in a 1 mm grid, so the tunnel is easy after. All in the proximal
// fragment's rest frame (mm), so the awl moves with the head fragment.
const LOCK = 2;    // mm: tip this deep in bone = the bone holds the angle; only in / out
const BACK = 150;  // mm/s: pulling back through the tunnel
// Step 3a: twisting. PFNA-II guide: "bi-directional turns" of the awl make the cavity. Wrist roll about
// the shaft turns the virtual awl (slower in hard bone); the bent tip sweeps a circle and cuts it, and
// while turning, pushing on is easier (cancellous much easier, cortex still stops it).
const TWIST = 6;   // rad/s: fastest turn in soft bone
const rotOf = m => { const q = new THREE.Quaternion(); m.decompose(new THREE.Vector3(), q, new THREE.Vector3()); return q; };
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const twistOf = (M, L) => { const q = rotOf(M).multiply(L.q0); return 2 * Math.atan2(q.x * L.a.x + q.y * L.a.y + q.z * L.a.z, q.w); }; // roll about L.a since the lock
// Step 3b: the bent tip steers. The awl goes where its bent tip points, so turning the handle aims it
// (twisting back and forth averages out = straight on). Glancing off hard bone (cortex), the tip slides
// toward the softer side (canal). Hardness for sliding is raw CT, not the awl's own cut.
const SLIDE = 0.4; // sideways slide per unit hardness difference across the tip
const GRID = { half: 45, up: 25, down: 150 };
// Step 3c: over the wire (PFNA-II guide: slide the cannulated awl over the 3.2 mm entry wire). Tip near the
// placed wire and pointing along it = snaps on: tip on the wire, bent tip along it; it only slides in / out
// and turns about the wire, no steering. Stops at the wire tip (end of the rail).
const RAIL_ON = 8, RAIL_OFF = 15;          // mm: tip to wire, snap on / come off
const RAIL_ANG = Math.cos(20 * Math.PI / 180), RAIL_ANG_OFF = Math.cos(30 * Math.PI / 180); // cut grid around the trochanter tip (mm)
// Step 4: tilting the handle vs. the awl in its tunnel = lever (entry point = fulcrum): a spring pulls the handle,
// the head fragment turns at the hip (js/physics.js lever). Limits are training estimates (no published
// awl-lever failure loads found): tune here.
const LEVER_WARN = 60, LEVER_CRACK = 120; // N at the handle: yellow warning / crack if held 0.3 s
const PUSH_HARD = 35;                       // mm hand ahead of the awl, against cortex, for 1 s = crack (15 = warning)

export class AwlCut {
  constructor(tools, fracView, sim, gt) {
    this.it = tools.awl;
    this.view = fracView;
    this.sdf = sim.sdfP;
    this.sim = sim;
    this.stats = { cracks: 0, perfs: 0 }; // for the score (step 6)
    this.warn = null;  // set by main: (text) alarm sound + browser message
    const cv = this.cv = document.createElement('canvas'); cv.width = 512; cv.height = 80; // warning above the handle (VR)
    this.label = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), depthTest: false }));
    this.label.scale.set(0.3, 0.047, 1);
    this.label.renderOrder = 1000;
    this.label.visible = false;
    this.noteS = { text: '', until: 0, pri: 0 };
    this.lock = null;  // { rel, u, tip0, depth }
    this.huAt = null;  // set by main: CT value at a rest-frame point
    this.fb = null;    // set by main: (controller, load 0..1, moving)
    this.wire = null;  // set by main: () => placed entry wire { tip, top, u } (rest frame) or null
    this.rail = false; // awl in the hand is on the wire
    const n = this.n = [2 * GRID.half, 2 * GRID.half, GRID.up + GRID.down];
    this.o = new THREE.Vector3(gt.x - GRID.half, gt.y - GRID.half, gt.z - GRID.up);
    this.cut = new Uint8Array(n[0] * n[1] * n[2]);
    this.gap = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      new THREE.LineBasicMaterial({ color: 0xff4040, depthTest: false }));
    this.gap.visible = false;
    this.gap.frustumCulled = false;
    this.gap.renderOrder = 999;
  }

  idx(p) {
    const i = Math.floor(p.x - this.o.x), j = Math.floor(p.y - this.o.y), k = Math.floor(p.z - this.o.z), n = this.n;
    return i < 0 || j < 0 || k < 0 || i >= n[0] || j >= n[1] || k >= n[2] ? -1 : i + n[0] * (j + n[1] * k);
  }
  /** CT value, or soft if the awl already cut there */
  hard(p) { const n = this.idx(p); return n >= 0 && this.cut[n] ? 0 : this.huAt ? this.huAt(p) : 0; }
  stamp(c, r) {
    const q = new THREE.Vector3();
    for (let x = -r; x <= r; x++) for (let y = -r; y <= r; y++) for (let z = -r; z <= r; z++) {
      if (x * x + y * y + z * z > r * r) continue;
      const n = this.idx(q.set(c.x + x, c.y + y, c.z + z));
      if (n >= 0 && !this.cut[n]) { this.cut[n] = 255; this.dirty = true; } // 255 = full on the X-ray texture
    }
  }

  /** awl tip and into-bone direction in the rest frame for group matrix M (group → rest mm) */
  tipOf(M) {
    const d = (this.it.tipDir || new THREE.Vector3(0, 0, 1)).clone().negate().transformDirection(M);
    return { tip: this.it.tip.clone().applyMatrix4(M), u: d };
  }

  /** VR, awl in the hand (after the hand has posed it) */
  holdMove(s, xr, dt) {
    const g = this.it.group, P = this.view.P;
    P.updateWorldMatrix(true, false);
    g.updateMatrixWorld();
    const toP = P.matrixWorld.clone().invert(), rel = toP.clone().multiply(g.matrixWorld);
    let h = this.tipOf(rel), W = null;
    if (this.lock && this.lock.regrab) this.regrab(rel);
    if (!this.lock) {
      const snap = rel.clone(); // awl pose: the hand's, or snapped onto the wire
      W = this.onRail(h, snap, s, xr);
      if (W) { h = this.tipOf(snap); this.pose(g, snap); }
      if (this.sdf.sample(h.tip) > -LOCK) { this.gap.visible = false; this.sim.lever.active = false; return; }
      const p0 = this.it.grabAt.clone().applyMatrix4(snap), a = W ? W.u.clone() : new THREE.Vector3(0, 0, 1).transformDirection(snap);
      this.lock = { rel: snap, u: h.u, tip0: h.tip, depth: LOCK, p0, a, c: W ? h.tip.clone() : p0, q0: rotOf(snap).invert(),
        S: new THREE.Matrix4(), spin: 0, hand: 0, handPrev: 0, act: 0, last: h.tip.clone(), W,
        off: W ? rel.clone().invert().multiply(snap) : null, z0: Z.clone().transformDirection(rel) }; // on the wire: hand keeps its snap offset
      this.it.inBone = true;
      xr.pulse(s, 0.8, 60);
    }
    const L = this.lock, H = L.off ? rel.clone().multiply(L.off) : rel; // hand pose (offset from the snap / re-grab)
    const uNow = this.it.tipDir ? this.it.tipDir.clone().negate().transformDirection(this.lockedRel()) : L.u.clone(); // where the bent tip points now
    const gap = this.it.grabAt.clone().applyMatrix4(H).sub(L.p0.clone().applyMatrix4(L.S)).dot(uNow);
    let step = 0, load = 0;
    // wrist roll about the shaft (twist part of hand rotation vs. the lock pose), unwrapped
    const roll = twistOf(H, L);
    L.hand += wrap(roll - L.handPrev); L.handPrev = roll;
    const tipNow = this.tipNow();
    const stOf = p => Math.min(2, Math.max(0, (this.hard(p) - 100) / 900)); // 0 soft, 1 ≈ cortex
    // bone in front of the cut: 3.5 mm ahead of the point, and the Ø 14 head edge (7 mm back, 5 mm out)
    const side = new THREE.Vector3().crossVectors(uNow, Math.abs(uNow.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize();
    const side2 = new THREE.Vector3().crossVectors(uNow, side);
    const back = tipNow.clone().addScaledVector(uNow, -7), ahead = tipNow.clone().addScaledVector(uNow, 3.5);
    const sAhead = stOf(ahead);
    const sRing = (stOf(back.clone().addScaledVector(side, 5)) + stOf(back.clone().addScaledVector(side, -5))) / 2;
    const want = L.hand - L.spin, sT = Math.max(sAhead, sRing);
    // the bent tip sweeps sideways when turning: dense cortex in its way stops the turn (thin GT shell does not)
    const sw = new THREE.Vector3().crossVectors(L.a, tipNow.clone().sub(L.c.clone().applyMatrix4(L.S)));
    const sSweep = want && sw.length() > 2 ? stOf(tipNow.clone().addScaledVector(sw.normalize(), 3 * Math.sign(want))) : 0;
    const free = Math.min(1, Math.max(0, (1.2 - sSweep) / 0.6)); // 1 up to ~650 HU, 0 from ~1200 HU
    const turn = Math.sign(want) * Math.min(Math.abs(want), TWIST * Math.max(0.05, 1 - 0.5 * sT) * free * dt);
    L.spin += turn;
    L.act += (Math.min(1, Math.abs(turn) / dt / 3) - L.act) * Math.min(1, dt * 4); // 0..1 how much it is twisting
    if (gap < 0) step = Math.max(gap, -BACK * dt);
    else {
      const st = sT;
      load = Math.min(1, st);
      const ease = 1 - 0.6 * L.act * Math.max(0, Math.min(1, 2 - st)); // twisting helps, not through cortex
      const v = Math.min(150, Math.max(0, gap - 40 * st * st * ease) * 3); // mm/s: push must beat the bone first
      step = Math.min(gap, v * dt);
      if (L.W) step = Math.max(0, Math.min(step, L.W.tip.clone().sub(tipNow).dot(L.W.u))); // rail ends at the wire tip
    }
    L.depth += step;
    if (L.depth < 0) { this.release(); return; } // out of the bone: free in the hand again
    const dir = uNow.clone();
    if (step > 0 && !L.W) { // slide off hard bone toward soft
      const ct = (v, k) => this.huAt ? Math.min(2, Math.max(0, (this.huAt(ahead.clone().addScaledVector(v, k)) - 100) / 900)) : 0;
      dir.addScaledVector(side, -SLIDE * (ct(side, 3) - ct(side, -3)) / 2)
        .addScaledVector(side2, -SLIDE * (ct(side2, 3) - ct(side2, -3)) / 2).normalize();
    }
    L.S.premultiply(new THREE.Matrix4().makeTranslation(dir.x * step, dir.y * step, dir.z * step));
    const w = this.it.tipDir ? this.it.tipDir.clone().negate().transformDirection(this.lockedRel()) : uNow;
    const tip = this.tipNow();
    if (tip.distanceTo(L.last) > 0.5) { // cutting point: Ø 3 at the tip to Ø 14 at 14 mm (swept when turning)
      this.stamp(tip, 2); this.stamp(tip.clone().addScaledVector(w, -7), 4); this.stamp(tip.clone().addScaledVector(w, -14), 7);
      L.last.copy(tip);
    }
    this.pose(g);
    // step 4: lever. Tilt of the hand shaft since the lock / grab (twisting about the shaft is not a tilt, also on
    // the wire), about the entry point = where the hand wants the handle; the spring there turns the head fragment.
    const lr = this.lockedRel(), ag = this.it.grabAt.clone().applyMatrix4(lr), hg = this.it.grabAt.clone().applyMatrix4(H);
    const zh = Z.clone().transformDirection(rel); // the real hand's shaft (not H: the snap offset would turn a twist into a tilt)
    const tgt = ag.clone().sub(L.tip0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(L.z0, zh)).add(L.tip0);
    const lv = this.sim.lever, F = lv.force, lag = tgt.distanceTo(ag) > 4;
    lv.active = true;
    lv.point.copy(ag);
    this.sim.P.apply(tgt, lv.target);
    // warnings, each counted once per insertion: too much levering = GT crack; forcing into cortex = crack;
    // tip out of the bone outline (both fragments as if reduced) = perforation
    L.leverT = F > LEVER_CRACK ? (L.leverT || 0) + dt : 0;
    L.pushT = gap > PUSH_HARD && sT > 0.9 ? (L.pushT || 0) + dt : 0;
    const out = L.depth > 10 && Math.min(this.sdf.sample(tip), this.sim.sdfD.sample(tip)) > 1.5;
    const F5 = Math.round(F / 5) * 5; // fewer label redraws
    if (L.leverT > 0.3 && !L.crack) { L.crack = true; this.stats.cracks++; this.alarm(s, xr, 'GT CRACKED - too much levering'); }
    else if (L.pushT > 1 && !L.crack) { L.crack = true; this.stats.cracks++; this.alarm(s, xr, 'CRACK - awl forced into cortex'); }
    else if (out && !L.perf) { L.perf = true; this.stats.perfs++; this.alarm(s, xr, 'CORTEX PERFORATED - tip out of bone'); }
    else if (F > LEVER_WARN) this.note(`Lever ${F5} N - GT may crack`, '#ffd23f');
    else if (gap > 15 && sT > 0.9) this.note('Hard cortex ahead - change direction', '#ffd23f');
    else if (Math.abs(want) > 0.3 && free < 0.3) this.note('Tip on cortex - turn back', '#ffd23f');
    else if (F > 15) this.note(`Lever ${F5} N`, '#ffffff');
    // red line from the awl to where the hand is pushing it (handle to handle when levering)
    const show = Math.abs(gap) > 3 || lag;
    this.gap.visible = show;
    if (show) {
      const a = this.view.worldPoint('P', lag ? ag : tip), b = this.view.worldPoint('P', lag ? hg : this.it.tip.clone().applyMatrix4(H));
      this.gap.geometry.attributes.position.setXYZ(0, a.x, a.y, a.z);
      this.gap.geometry.attributes.position.setXYZ(1, b.x, b.y, b.z);
      this.gap.geometry.attributes.position.needsUpdate = true;
    }
    if (this.fb && Math.abs(turn) > 0.6 * dt) this.fb(s, 0.2 + 0.6 * Math.min(1, sT), true); // turning: crunch
    else if (this.fb && Math.abs(step) > 0.05) this.fb(s, step > 0 ? 0.2 + 0.8 * load : 0.1, step > 0);
    else if (this.fb && gap > 5 && load > 0.6) this.fb(s, load, false); // pushing on cortex
    else if (this.fb && F > 15) this.fb(s, Math.min(1, F / LEVER_CRACK), false); // levering
  }

  /** short text above the awl handle (VR); pri 1 = alarm, not covered by plain notes */
  note(text, color, ms = 300, pri = 0) {
    const n = this.noteS, now = performance.now();
    if (pri < n.pri && now < n.until) return;
    n.until = now + ms;
    n.pri = pri;
    if (n.text === text + color) return;
    n.text = text + color;
    const c = this.cv.getContext('2d');
    c.clearRect(0, 0, 512, 80);
    c.fillStyle = 'rgba(0,0,0,0.7)';
    c.fillRect(0, 0, 512, 80);
    c.font = 'bold 34px sans-serif';
    c.fillStyle = color;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, 256, 42, 496);
    this.label.material.map.needsUpdate = true;
  }
  alarm(s, xr, text) {
    this.note(text, '#ff5050', 3000, 1);
    xr.pulse(s, 1, 250);
    if (this.warn) this.warn(text);
  }

  /** over the wire: snap the hand pose rel (changed in place) onto the placed entry wire; returns wire or null */
  onRail(h, rel, s, xr) {
    const W = this.wire && this.wire();
    if (!W || !this.it.tipDir) { this.rail = false; return null; }
    const t = h.tip.clone().sub(W.top).dot(W.u), len = W.tip.distanceTo(W.top);
    const near = W.top.clone().addScaledVector(W.u, Math.max(0, Math.min(len, t)));
    const d = h.tip.distanceTo(near), c = h.u.dot(W.u), was = this.rail;
    this.rail = t > -10 && t < len && (was ? d < RAIL_OFF && c > RAIL_ANG_OFF : d < RAIL_ON && c > RAIL_ANG);
    if (!this.rail) return null;
    if (!was) xr.pulse(s, 0.5, 40);
    const on = W.top.clone().addScaledVector(W.u, Math.max(0, t)); // tip onto the wire
    const R = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(h.u, W.u));
    rel.premultiply(new THREE.Matrix4().makeTranslation(-h.tip.x, -h.tip.y, -h.tip.z))
      .premultiply(R).premultiply(new THREE.Matrix4().makeTranslation(on.x, on.y, on.z));
    return W;
  }

  /** grabbed again while in the bone: the hand takes the awl as it is (no jump, no twist, no lever);
   *  hand far from the handle ("In hand" button) = it comes out into the hand */
  regrab(rel) {
    const L = this.lock, lr = this.lockedRel(), ga = this.it.grabAt;
    L.regrab = false;
    if (ga.clone().applyMatrix4(rel).distanceTo(ga.clone().applyMatrix4(lr)) > 120) { this.release(); return; }
    L.off = rel.clone().invert().multiply(lr);
    L.z0 = Z.clone().transformDirection(rel);
    L.handPrev = twistOf(lr, L);
    L.hand = L.spin;
    L.leverT = L.pushT = 0;
  }

  /** Restart: awl back to the tray, holes filled, counts cleared */
  reset() {
    this.release();
    this.cut.fill(0);
    this.dirty = true;
    this.stats.cracks = this.stats.perfs = 0;
  }

  release() { this.lock = null; this.it.inBone = false; this.gap.visible = false; this.sim.lever.active = false; }

  /** awl pose (group → rest): moved along its (steered) path by S, turned by spin about the shaft */
  lockedRel() {
    const L = this.lock, p = L.c;
    return L.S.clone().multiply(new THREE.Matrix4().makeTranslation(p.x, p.y, p.z))
      .multiply(new THREE.Matrix4().makeRotationAxis(L.a, L.spin))
      .multiply(new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z)).multiply(L.rel);
  }
  tipNow() { return this.it.tip.clone().applyMatrix4(this.lockedRel()); }

  pose(g, rel = this.lockedRel()) {
    g.parent.updateWorldMatrix(true, false);
    g.parent.matrixWorld.clone().invert().multiply(this.view.P.matrixWorld).multiply(rel)
      .decompose(g.position, g.quaternion, g.scale);
    g.scale.set(1, 1, 1);
  }

  /** let go: in bone = stays there; returns true if kept */
  drop() {
    this.gap.visible = false;
    this.sim.lever.active = false;
    if (!this.lock) return false;
    this.lock.regrab = true;
    const it = this.it;
    it.held = false;
    it.placed = true;
    this.update();
    return true;
  }

  /** follow the proximal fragment (call every frame) */
  update() {
    const it = this.it, lb = this.label;
    if (!it.held) this.sim.lever.active = false;
    if (!it.held && !it.placed && this.lock) this.release(); // sent back to the tray
    if (this.lock && (it.placed || it.held)) this.pose(it.group); // after the physics step: no lag behind the head fragment
    lb.visible = performance.now() < this.noteS.until && (it.held || it.placed);
    if (lb.visible) { it.group.updateMatrixWorld(); it.group.localToWorld(lb.position.copy(it.grabAt)).y += 0.09; }
  }
}
