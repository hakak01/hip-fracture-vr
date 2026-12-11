// PFN (cephalomedullary nail) entry guidewire. Lies on the tray (orange T-handle).
// VR: drop it with the tip near the greater trochanter and it stays in the bone, moving with the
// proximal fragment. Browser: sliders put it in at the trochanter tip, then shift and tilt it.
// It shows on the X-ray as a 3.2 mm steel wire.
import * as THREE from 'three';

const DEPTH = 40;    // mm of wire inside the bone when placed with the sliders
const DROP_R = 0.10; // m: VR drop within this distance of the trochanter tip keeps it in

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
    this.findTrochanter(sim);
    tools.onEntryDrop = () => this.drop();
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
