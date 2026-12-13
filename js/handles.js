// Three white VR balls on the traction frame, each sliding along its own white line:
// traction (straight line), rotation (arc over the boot), abduction/adduction (arc beside the boot).
// They drive the same foot sliders as the browser (reducer.values), so physics, muscles and X-rays react.
// Built in the distal fragment's rest frame (mm, unmirrored); the group follows the slider reference pose.
import * as THREE from 'three';

const deg = d => d * Math.PI / 180;
const TR_SCALE = 3;    // ball travel per mm of traction
const AB_K = 1.5;      // ball arc angle per degree of abduction
const AB_R = 300;      // abduction arc radius (mm)

export class FootHandles {
  constructor(patient, sim, reducer, fracView, app) {
    Object.assign(this, { patient, sim, reducer, fracView, app });
    const f = sim.foot, h = sim.heel, H = sim.H;
    const ya = h.y + 40, zf = h.z - 15, yt = f.y + 160;
    // traction: straight line under the calf, along the shaft
    this.trDir = reducer.shaft.clone().normalize();
    this.tr0 = new THREE.Vector3(f.x - 40, h.y - 60, zf - 300);
    // rotation: arc round the leg axis (hip -> foot), over the top of the boot
    this.mech = f.clone().sub(H).normalize();
    this.A = H.clone().addScaledVector(this.mech, (zf - H.z) / this.mech.z);
    this.u0 = new THREE.Vector3(0, 1, 0).addScaledVector(this.mech, -this.mech.y).normalize();
    this.w0 = new THREE.Vector3().crossVectors(this.mech, this.u0);
    this.Rr = yt + 35 - this.A.y;
    // abduction: horizontal arc beside the boot (lateral = -x for the right-hip data)
    this.ab0 = new THREE.Vector3(f.x - 145, ya, zf - 40);
    this.abC = this.ab0.clone().add(new THREE.Vector3(0, 0, -AB_R));

    const g = this.group = new THREE.Group();
    g.matrixAutoUpdate = false;
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const tube = pts => new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 2.2, 6), lineMat);
    const n = 24, arc = (fn, a, b) => Array.from({ length: n + 1 }, (_, i) => fn(a + (b - a) * i / n));
    g.add(tube([this.trPoint(-8), this.trPoint(68)]));
    g.add(tube(arc(r => this.rotPoint(r), -60, 60)));
    g.add(tube(arc(a => this.abPoint(a), -20, 30)));
    const ballGeo = new THREE.SphereGeometry(20, 24, 16);
    this.balls = {};
    for (const id of ['traction', 'rot', 'abd']) {
      const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25, metalness: 0.05, emissive: 0x000000 });
      const m = new THREE.Mesh(ballGeo, mat);
      g.add(m);
      this.balls[id] = m;
    }
    patient.local.add(g);
    this.M = new THREE.Matrix4();
    this.drag = null;
  }

  trPoint(t) { return this.tr0.clone().addScaledVector(this.trDir, t * TR_SCALE); }
  rotPoint(r) {
    const a = deg(r);
    return this.A.clone().addScaledVector(this.u0, this.Rr * Math.cos(a)).addScaledVector(this.w0, this.Rr * Math.sin(a));
  }
  abPoint(v) {
    const t = deg(-v * AB_K);
    return this.abC.clone().add(new THREE.Vector3(AB_R * Math.sin(t), 0, AB_R * Math.cos(t)));
  }

  /** slider value shown by a ball (0 when no slider reference is held) */
  val(id) { return this.reducer.ref ? this.reducer.values[id] : 0; }

  /** place the group at the reference pose (frozen while a ball is dragged); call every frame */
  update() {
    if (!this.drag) {
      const r = this.reducer.ref, D = this.sim.D;
      const q = r ? r.q : D.q, pos = r ? r.pos : D.pos;
      this.M.makeRotationFromQuaternion(q);
      const o = D.origin.clone().applyQuaternion(q);
      this.M.setPosition(pos.clone().sub(o));
      this.group.matrix.copy(this.M);
      this.group.matrixWorldNeedsUpdate = true;
    }
    this.balls.traction.position.copy(this.trPoint(this.val('traction')));
    this.balls.rot.position.copy(this.rotPoint(this.val('rot')));
    this.balls.abd.position.copy(this.abPoint(this.val('abd')));
  }

  /** hand (patient frame, mm) -> raw parameter for a ball, in its own units */
  param(id, handLocal) {
    const p = handLocal.clone().applyMatrix4(this.Minv);
    if (id === 'traction') return p.sub(this.tr0).dot(this.trDir) / TR_SCALE;
    if (id === 'rot') { const d = p.sub(this.A); return Math.atan2(d.dot(this.w0), d.dot(this.u0)) * 180 / Math.PI; }
    const d = p.sub(this.abC);
    return -Math.atan2(d.x, d.z) * 180 / Math.PI / AB_K;
  }

  grabbables(poseLocal, slider, xr) {
    const ids = { traction: [0, 60], rot: [-60, 60], abd: [-20, 30] };
    return Object.entries(ids).map(([id, [min, max]]) => {
      const g = {
        id: 'handle-' + id, radius: 0.06,
        worldPos: out => {
          this.balls[id].updateWorldMatrix(true, false);
          return out.setFromMatrixPosition(this.balls[id].matrixWorld);
        },
        grab: (pose, s) => {
          const red = this.reducer;
          red.anim = null;
          if (!red.ref) { for (const k of Object.keys(red.values)) red.values[k] = 0; red.captureRef(); this.drag = null; this.update(); }
          this.drag = id;
          this.Minv = this.M.clone().invert();
          const p0 = this.param(id, poseLocal(pose).pos);
          g.start = { p0, v0: red.values[id], last: p0, acc: 0 };
          g.atLimit = false;
          xr.pulse(s, 0.3, 30);
        },
        move: (pose, s) => {
          const st = g.start;
          let p = this.param(id, poseLocal(pose).pos);
          let d = p - st.last;               // unwrap arcs
          if (id !== 'traction') { if (d > 180) d -= 360; if (d < -180) d += 360; }
          st.acc += d; st.last = p;
          const raw = st.v0 + st.acc;
          const v = Math.min(max, Math.max(min, raw));
          const lim = raw !== v;
          if (lim && !g.atLimit) xr.pulse(s, 0.8, 60);
          g.atLimit = lim;
          if (Math.abs(v - this.reducer.values[id]) > 0.05) slider(id, v);
        },
        release: () => { this.drag = null; this.app.refreshAfterHandle?.(); },
        highlight: on => {
          this.balls[id].material.emissive.setHex(on ? 0x5a8aff : 0x000000);
          this.balls[id].scale.setScalar(on ? 1.25 : 1);
        },
      };
      return g;
    });
  }
}
