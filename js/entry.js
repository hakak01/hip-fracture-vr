// PFN (cephalomedullary nail) entry guidewire. Lies on the tray (orange T-handle).
// VR: drop it with the tip near the greater trochanter and it stays in the bone, moving with the
// proximal fragment. Browser: sliders put it in at the trochanter tip, then shift and tilt it.
// It shows on the X-ray as a 3.2 mm steel wire.
import * as THREE from 'three';

const DEPTH = 40;    // mm of wire inside the bone when placed with the sliders
const DROP_R = 0.10; // m: VR drop within this distance of the trochanter tip keeps it in
const LOCK = 2;      // mm: tip this deep in bone = the bone holds the angle; only in / out from then on
const BACK = 20;     // mm/s: B / Y pulls the wire back (trigger mode)

export const ENTRY_SLIDERS = [
  { id: 'ml', label: 'Medial / lateral (+ = lateral)', unit: 'mm', min: -20, max: 20 },
  { id: 'ap', label: 'Anterior / posterior (+ = anterior)', unit: 'mm', min: -15, max: 15 },
  { id: 'tml', label: 'Tilt on AP (+ = handle lateral)', unit: '°', min: -20, max: 20 },
  { id: 'tap', label: 'Tilt on lateral (+ = handle anterior)', unit: '°', min: -20, max: 20 },
];

export class EntryWire {
  constructor(tools, fracView, patient, sim) {
    this.tools = tools;
    this.it = tools.entry;
    this.view = fracView;
    this.patient = patient;
    this.sl = { ml: 0, ap: 0, tml: 0, tap: 0 };
    this.rel = new THREE.Matrix4(); // wire pose in the proximal fragment's rest frame (mm)
    this.sdf = sim.sdfP;
    this.mode = 'trigger'; // VR wire in bone: 'hand' = moves with the hand, 'trigger' = trigger drills it in
    this.lock = null;     // { rel, u, depth, hand0, d0 }: wire held by the bone (proximal rest frame, mm)
    this.huAt = null;     // set by main: CT value at a rest-frame point
    this.fb = null;       // set by main: (controller, load 0..1, drilling) for sound and vibration
    this.findTrochanter(sim);
    tools.onEntryDrop = () => this.drop();
  }

  /** VR, wire in the hand (after the hand has posed it). On the surface it follows the hand;
   *  once the tip is LOCK mm in bone the angle is fixed and it only goes in or out. */
  holdMove(pose, s, xr, dt) {
    const g = this.it.group, P = this.view.P;
    P.updateWorldMatrix(true, false);
    const toP = P.matrixWorld.clone().invert();
    const hand = pose.pos.clone().applyMatrix4(toP);
    if (!this.lock) {
      g.updateMatrixWorld();
      const rel = toP.clone().multiply(g.matrixWorld);
      const tip = this.it.tip.clone().applyMatrix4(rel);
      const d = this.sdf.sample(tip);
      // trigger mode: pulling the trigger with the tip on the bone (within 3 mm) locks the angle and starts drilling
      const start = this.mode === 'trigger' && d < 3 && xr.trigger(s) > 0.05;
      if (d > -LOCK && !start) return;
      const u = tip.clone().sub(new THREE.Vector3().applyMatrix4(rel)).normalize(); // handle → tip
      this.lock = { rel, u, depth: LOCK, hand0: null, d0: LOCK };
      xr.pulse(s, 0.8, 60);
    }
    const L = this.lock;
    if (!L.hand0) { L.hand0 = hand; L.d0 = L.depth; }
    const tipNow = this.it.tip.clone().applyMatrix4(L.rel).addScaledVector(L.u, L.depth - LOCK);
    const hu = this.huAt ? this.huAt(tipNow) : 0;
    const load = Math.max(0, Math.min(1, (hu - 100) / 900));
    let step = 0;
    if (this.mode === 'hand') {
      step = L.d0 + hand.sub(L.hand0).dot(L.u) - L.depth;
      if (Math.abs(step) > 0.2 && this.fb) this.fb(s, step > 0 ? load : 0.1, false);
    } else {
      const gp = s.source && s.source.gamepad;
      const back = !!(gp && gp.buttons[5] && gp.buttons[5].pressed), trig = xr.trigger(s);
      const speed = hu > 800 ? 2.5 : hu > 350 ? 5 : hu > 100 ? 9 : 18; // mm/s: cortex slow, soft tissue fast
      if (back) step = -BACK * dt;
      else if (trig > 0.05) step = speed * trig * dt;
      if (step && this.fb) this.fb(s, step > 0 ? load : 0.15, true);
    }
    L.depth = Math.min(200, L.depth + step);
    if (L.depth < 0) { this.lock = null; return; } // out of the bone: free in the hand again
    this.poseLocked(g);
  }

  /** wire pose in the bone from the lock and depth */
  lockedRel() {
    const L = this.lock;
    return new THREE.Matrix4().makeTranslation(L.u.x * (L.depth - LOCK), L.u.y * (L.depth - LOCK), L.u.z * (L.depth - LOCK)).multiply(L.rel);
  }

  poseLocked(g) {
    g.parent.updateWorldMatrix(true, false);
    g.parent.matrixWorld.clone().invert().multiply(this.view.P.matrixWorld).multiply(this.lockedRel())
      .decompose(g.position, g.quaternion, g.scale);
    g.scale.set(1, 1, 1);
  }

  /** greater trochanter tip: most superior bone point well lateral of the head (rest frame, mm) */
  findTrochanter(sim) {
    const H = sim.H;
    const latSign = Math.sign(H.x) || -1;         // lateral = away from the midline
    this.lat = new THREE.Vector3(latSign, 0, 0);
    const P = this.view.P;
    P.updateWorldMatrix(true, true);
    const toP = P.matrixWorld.clone().invert();
    const v = new THREE.Vector3();
    let best = null;
    this.patient.parts.femur_prox.traverse(o => {
      if (!o.isMesh) return;
      const M = toP.clone().multiply(o.matrixWorld);
      const pos = o.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(M);
        if ((v.x - H.x) * latSign < 35) continue;
        if (!best || v.z < best.z) best = v.clone();
      }
    });
    this.gt = best || H.clone().addScaledVector(this.lat, 55);
    // out of the bone = up the shaft axis (superior, -z)
    this.out = sim.shaft.clone();
    if (this.out.z > 0) this.out.negate();
  }

  /** VR: wire let go; keep it if the tip is near the trochanter */
  drop() {
    const g = this.it.group;
    if (this.lock) { // in bone: stays where it is; grab again = carry on in / out
      this.lock.hand0 = null;
      this.rel.copy(this.lockedRel());
      this.place();
      return true;
    }
    g.updateMatrixWorld();
    const tip = this.it.tip.clone().applyMatrix4(g.matrixWorld);
    if (tip.distanceTo(this.view.worldPoint('P', this.gt)) > DROP_R) return false;
    this.view.P.updateWorldMatrix(true, false);
    this.rel.copy(this.view.P.matrixWorld).invert().multiply(g.matrixWorld);
    this.place();
    return true;
  }

  /** browser sliders: put the wire in at the trochanter tip, shifted and tilted */
  set(id, v) {
    this.lock = null;
    this.sl[id] = v;
    const { ml, ap, tml, tap } = this.sl;
    const r = THREE.MathUtils.degToRad;
    const z = this.out.clone()
      .addScaledVector(this.lat, Math.tan(r(tml)))
      .addScaledVector(new THREE.Vector3(0, 1, 0), Math.tan(r(tap))).normalize();
    const x = new THREE.Vector3(0, 1, 0).cross(z).normalize();
    const y = z.clone().cross(x);
    const tip = this.gt.clone().addScaledVector(this.lat, ml).add(new THREE.Vector3(0, ap, 0)).addScaledVector(z, -DEPTH);
    this.rel.makeBasis(x, y, z).scale(new THREE.Vector3(1000, 1000, 1000));
    this.rel.setPosition(tip.addScaledVector(z, 300)); // group origin is 0.30 m up the wire from the tip
    this.place();
  }

  place() {
    const it = this.it;
    it.held = false;
    it.placed = true;
    it.group.matrixAutoUpdate = false;
    this.update();
  }

  remove() {
    this.lock = null;
    this.sl = { ml: 0, ap: 0, tml: 0, tap: 0 };
    this.tools.goHome(this.it);
  }

  /** follow the proximal fragment (call every frame) */
  update() {
    if (!this.it.placed) return;
    const g = this.it.group;
    this.view.P.updateWorldMatrix(true, false);
    g.parent.updateWorldMatrix(true, false);
    g.matrix.copy(g.parent.matrixWorld).invert().multiply(this.view.P.matrixWorld).multiply(this.rel);
    g.matrixWorldNeedsUpdate = true;
  }

  /** placed wire in the proximal rest frame (mm): tip, top end, u = into bone; null if not placed */
  axis() {
    const it = this.it;
    if (!it.placed) return null;
    const tip = it.tip.clone().applyMatrix4(this.rel);
    const top = new THREE.Vector3(0, 0, it.tip.z + it.len).applyMatrix4(this.rel);
    return { tip, top, u: tip.clone().sub(top).normalize() };
  }

  /** steel in the beam (patient frame, mm) */
  metal(out) {
    const it = this.it;
    if (!it.held && !it.placed) return;
    const g = it.group;
    g.updateMatrixWorld();
    const a = this.patient.toLocal(it.tip.clone().applyMatrix4(g.matrixWorld));
    const b = this.patient.toLocal(new THREE.Vector3(0, 0, it.tip.z + it.len).applyMatrix4(g.matrixWorld));
    out.cyl.push({ a, b, r: 1.6, mu: 0.9 });
  }
}
