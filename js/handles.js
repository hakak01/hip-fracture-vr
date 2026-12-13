// Three white VR balls on the traction frame, each sliding along its own white line:
// traction (straight line), rotation (arc over the boot), abduction/adduction (arc beside the boot).
// They drive the same foot sliders as the browser (reducer.values), so physics, muscles and X-rays react.
// Built in the distal fragment's rest frame (mm, unmirrored); the group follows the slider reference pose.
import * as THREE from 'three';

const deg = d => d * Math.PI / 180;
const TR_SCALE = 3;    // ball travel per mm of traction
const Y = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Matrix4(), _b = new THREE.Matrix4();
/** rotation by angle a about an axis through point c (patient frame) */
function rotAt(axis, a, c) {
  return _b.makeTranslation(c.x, c.y, c.z).multiply(_a.makeRotationAxis(axis, a)).multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z)).clone();
}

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
    this.A.x = h.x + 23; // boot centre (as in fracture.js buildBoot): ball sits over the middle of the boot top
    this.u0 = new THREE.Vector3(0, 1, 0).addScaledVector(this.mech, -this.mech.y).normalize();
    this.w0 = new THREE.Vector3().crossVectors(this.mech, this.u0);
    this.Rr = yt + 35 - this.A.y;
    this.A.z = zf - this.Rr * this.u0.z; // ball (rot 0) right over the boot top, not toward the head
    // abduction: arc beside the boot, about the vertical through the hip (the real path of the boot)
    this.Hr = H.clone();
    this.ab0 = new THREE.Vector3(f.x - 145, ya, zf - 40);

    // each ball + line has its own group; its frame follows the foot but undoes the ball's own movement
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const tube = pts => new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 64, 2.2, 6), lineMat);
    const n = 32, arc = (fn, a, b) => Array.from({ length: n + 1 }, (_, i) => fn(a + (b - a) * i / n));
    const lines = {
      traction: [this.trPoint(-8), this.trPoint(68)],
      rot: arc(r => this.rotPoint(r), -60, 60),
      abd: arc(a => this.abPoint(a), -20, 30),
    };
    const ballGeo = new THREE.SphereGeometry(20, 24, 16);
    this.balls = {}; this.groups = {}; this.Ms = {};
    for (const id of ['traction', 'rot', 'abd']) {
      const g = new THREE.Group();
      g.matrixAutoUpdate = false;
      g.add(tube(lines[id]));
      const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25, metalness: 0.05, emissive: 0x000000 });
      const m = new THREE.Mesh(ballGeo, mat);
      g.add(m);
      patient.local.add(g);
      this.balls[id] = m; this.groups[id] = g; this.Ms[id] = new THREE.Matrix4();
    }
    this.F0 = new THREE.Matrix4();   // neutral pose: current distal pose with the foot sliders undone
    this.drag = null;
  }

  trPoint(t) { return this.tr0.clone().addScaledVector(this.trDir, t * TR_SCALE); }
  rotPoint(r) {
    const a = deg(r);
    return this.A.clone().addScaledVector(this.u0, this.Rr * Math.cos(a)).addScaledVector(this.w0, this.Rr * Math.sin(a));
  }
  abPoint(v) {
    return this.ab0.clone().sub(this.Hr).applyAxisAngle(Y, deg(-v)).add(this.Hr);
  }

  /** slider value shown by a ball (0 when no slider reference is held) */
  val(id) { return this.reducer.ref ? this.reducer.values[id] : 0; }

  /** the reducer's pieces: traction along the shaft, rotation about the hip->foot axis, abduction about the vertical */
  axes() {
    const r = this.reducer.ref, s = this.sim;
    if (!r) return null;
    const sr = this.reducer.shaft.clone().applyQuaternion(r.q);
    const mech = s.foot.clone().sub(s.D.origin).applyQuaternion(r.q).add(r.pos).sub(this.reducer.H).normalize();
    return { sr, mech, H: this.reducer.H };
  }

  /** place the ball groups; call every frame. F0 is frozen while a ball is dragged (no feedback). */
  update() {
    const t = this.val('traction'), rot = this.val('rot'), abd = this.val('abd'), ax = this.axes();
    if (!this.drag) {
      const D = this.sim.D, M = this.F0.makeRotationFromQuaternion(D.q);
      M.setPosition(D.pos.clone().sub(D.origin.clone().applyQuaternion(D.q)));
      if (ax) { // undo: pose = Abd(-abd) . Rot(rot) . Trac(t) . ref
        M.premultiply(rotAt(Y, deg(abd), ax.H));
        M.premultiply(rotAt(ax.mech, deg(-rot), ax.H));
        M.premultiply(_a.makeTranslation(-ax.sr.x * t, -ax.sr.y * t, -ax.sr.z * t));
      }
    }
    const abdM = ax ? rotAt(Y, deg(-abd), ax.H) : new THREE.Matrix4();
    const trM = ax ? new THREE.Matrix4().makeTranslation(ax.sr.x * t, ax.sr.y * t, ax.sr.z * t) : new THREE.Matrix4();
    this.Ms.traction.copy(this.F0).premultiply(abdM);                 // follows abduction, not rotation
    this.Ms.rot.copy(this.F0).premultiply(trM).premultiply(abdM);     // follows traction + abduction
    this.Ms.abd.copy(this.F0).premultiply(trM);                       // follows traction
    for (const id of ['traction', 'rot', 'abd']) {
      this.groups[id].matrix.copy(this.Ms[id]);
      this.groups[id].matrixWorldNeedsUpdate = true;
    }
    this.balls.traction.position.copy(this.trPoint(t));
    this.balls.rot.position.copy(this.rotPoint(rot));
    this.balls.abd.position.copy(this.abPoint(abd));
  }

  /** hand (patient frame, mm) -> raw parameter for a ball, in its own units */
  param(id, handLocal) {
    const p = handLocal.clone().applyMatrix4(this.Ms[id].clone().invert());
    if (id === 'traction') return p.sub(this.tr0).dot(this.trDir) / TR_SCALE;
    if (id === 'rot') { const d = p.sub(this.A); return Math.atan2(d.dot(this.w0), d.dot(this.u0)) * 180 / Math.PI; }
    const d = p.sub(this.Hr), d0 = this.ab0.clone().sub(this.Hr);
    return -(Math.atan2(d.x, d.z) - Math.atan2(d0.x, d0.z)) * 180 / Math.PI;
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
