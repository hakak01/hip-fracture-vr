// MR tool calibration: makes a virtual instrument match the real rod fixed to a controller.
// Three tool profiles (PFN awl, PFN 3.2 mm wire, DHS wire), each saved in localStorage.
// Tool frame: origin at the tip, +Z runs from the tip back up the shaft to the handle.
// Profile: tip (controller grip frame, mm), rot (pitch/yaw/roll, degrees, order YXZ), len, dia (mm), hand.
// Modes: manual nudge (tool or bone), pivot calibration (tip), axis calibration (direction), checks.
import * as THREE from 'three';
import { Panel } from './panel.js';
import { gauss } from './calib.js';
import { makeAwl, AWL } from './awl.js';

const DEG = Math.PI / 180;
const BEND = AWL.head; // mm: curved part of a curved awl, near the tip
const DEFAULTS = {
  awl: { name: 'PFNA curved awl', tip: [0, 0, -180], rot: [0, 0, 0], len: 180, dia: 14, hand: 'right', curved: true, curve: [15, 0], v: 2 },
  pfn: { name: 'PFN 3.2 mm wire', tip: [0, 0, -250], rot: [0, 0, 0], len: 250, dia: 3.2, hand: 'right' },
  dhs: { name: 'DHS guide wire', tip: [0, 0, -250], rot: [0, 0, 0], len: 250, dia: 2.5, hand: 'right' },
  schanz: { name: 'Schanz pin', tip: [0, 0, -185], rot: [0, 0, 0], len: 185, dia: 5, hand: 'right' },
};
const BLOCK = { w: 135, h: 85, l: 140 }; // PFN practice block (mm): width, depth (height), length
const CORNER = ['A: head end, outer top corner', 'B: head end, inner top corner', 'C: foot end, outer top corner'];
const TOUCH = ['greater trochanter tip', 'piriformis fossa', 'lesser trochanter', 'lateral cortex at DHS level'];
const T_AX = ['X', 'Y', 'Z', 'curve X', 'curve Y'];
const R_AX = ['pitch', 'yaw', 'roll'];
const B_T = ['X (+left)', 'Y (+ant)', 'Z (+distal)'];
const T_WORD = ['sideways (X, red)', 'up/down (Y, green)', 'back/forward (Z, blue)', 'bend X', 'bend Y'];
const R_WORD = ['tilt up/down (pitch)', 'swing sideways (yaw)', 'twist (roll)'];
const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } };
const clone = o => JSON.parse(JSON.stringify(o));
const f1 = v => v.toFixed(1);

export class ToolCal {
  constructor({ xr, patient, sim, fracView, entry, scene }) {
    Object.assign(this, { xr, patient, sim, fracView, entry });
    this.p = {};
    for (const id in DEFAULTS) this.p[id] = Object.assign(clone(DEFAULTS[id]), load('toolcal.' + id, {}));
    const aw = this.p.awl; // old saved awl -> PFNA-II curved awl (keeps tip/angle calibration)
    if (!aw.v) { Object.assign(aw, { v: 2, name: DEFAULTS.awl.name, dia: 14, curved: true }); if (aw.curve[0] === 10 && !aw.curve[1]) aw.curve = [15, 0]; save('toolcal.awl', aw); }
    this.id = load('toolcal.active', 'dhs');
    this.track = load('toolcal.track', false);
    this.readout = load('toolcal.readout', true);
    this.bone = Object.assign({ t: [0, 0, 0], r: [0, 0, 0] }, load('toolcal.bone', {}));
    this.base = patient.root.position.clone();
    this.mode = null;      // null | 'tool' | 'bone' (manual nudge)
    this.task = null;      // running capture / test
    this.tAx = 0; this.rAx = 0;
    this.msg = 'Pick a tool, then calibrate.';
    this.msg2 = '';
    this.live = ['', '', '', ''];
    this.sticks = new Map();
    this.boneKey = '';
    this.redrawT = 0;

    this.tool = new THREE.Group();     // child of the tool hand's grip
    this.inner = new THREE.Group();    // mm scale
    this.inner.scale.setScalar(0.001);
    this.tool.add(this.inner);
    this.tool.visible = false;
    this.build();
    this.makeGuide();
    this.blk = null;       // block corners A, B, C in rig space (this MR session only)
    this.blkOn = true;
    this.box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(BLOCK.w / 1000, BLOCK.h / 1000, BLOCK.l / 1000)),
      new THREE.LineBasicMaterial({ color: 0x40ffd0, depthTest: false, transparent: true, opacity: 0.9 }));
    this.box.renderOrder = 9;
    this.box.visible = false;
    scene.add(this.box);

    this.panel = this.makePanel();
    this.panel.mesh.visible = false;
    scene.add(this.panel.mesh);
    this.ro = new Panel({ width: 0.3, height: 0.15, bg: '#101a20cc', items: [0, 1, 2, 3].map(i =>
      ({ type: 'label', x: 12, y: 8 + i * 34, w: 280, h: 32, size: 19, color: i ? '#c8d8dc' : '#ffe08a', label: () => this.live[i] })) });
    this.ro.mesh.position.set(0, 0.07, 0.03);
    this.ro.mesh.rotation.x = -0.6;
  }

  get prof() { return this.p[this.id]; }
  get busy() { return !!(this.mode || this.task); }
  shown() { return this.track || this.panel.mesh.visible; }

  // ---------- profiles ----------
  setTool(id) { this.saveTool(); this.id = id; save('toolcal.active', id); this.build(); this.say(`${this.prof.name} selected`); }
  saveTool() { save('toolcal.' + this.id, this.prof); }
  resetTool() { this.p[this.id] = clone(DEFAULTS[this.id]); this.saveTool(); this.build(); this.say(`${this.prof.name} reset to default`); }
  resetBone() { this.bone = { t: [0, 0, 0], r: [0, 0, 0] }; save('toolcal.bone', this.bone); this.say('Bone nudge reset'); }
  set(fn) { fn(this.prof); this.saveTool(); this.build(); }

  /** tool path in the tool frame (mm): list of curves */
  path(pr = this.prof) {
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const len = pr === this.p.awl ? this.awlLen() : pr.len; // awl: T-handle in the hand
    if (!pr.curved) return [new THREE.LineCurve3(V(0, 0, 0), V(0, 0, len))];
    const a = V(-pr.curve[0], -pr.curve[1], Math.min(BEND, len * 0.5));
    return [new THREE.QuadraticBezierCurve3(V(0, 0, 0), V(-pr.curve[0], -pr.curve[1], a.z * 0.45), a),
      new THREE.LineCurve3(a, V(a.x, a.y, len))];
  }

  /** awl length tip -> T-handle centre (mm) = where the hand (grip) is along the shaft */
  awlLen() {
    const g = new THREE.Vector3().applyMatrix4(this.frame('awl').invert());
    return THREE.MathUtils.clamp(g.z * 1000, 120, 400);
  }

  build() {
    for (const c of [...this.inner.children]) { c.removeFromParent(); c.geometry.dispose(); }
    const pr = this.prof, fine = !!this.mode;
    const cp = new THREE.CurvePath();
    for (const c of this.path()) cp.add(c);
    if (fine) {
      const g = new THREE.TubeGeometry(cp, pr.curved ? 24 : 1, Math.max(2.5, pr.dia / 2), 10, false); // thick, bright, seen through the real tool
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x40ffd0, transparent: true, opacity: 0.55, depthTest: false }));
      m.renderOrder = 9;
      this.inner.add(m);
    } else {
      const g = new THREE.TubeGeometry(cp, pr.curved ? 24 : 1, pr.dia / 2, 10, false);
      this.inner.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xc7cfd4, metalness: 0.8, roughness: 0.3, transparent: true, opacity: 0.55 })));
    }
    const tip = new THREE.Mesh(new THREE.SphereGeometry(fine ? 5 : Math.max(1.2, pr.dia / 2), 12, 8),
      new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.8, depthTest: !fine }));
    this.inner.add(tip);
    this.pose();
  }

  /** coloured arrows at the tip (grip frame): red X, green Y, blue Z = which way stick-up moves; white ring = active turn */
  makeGuide() {
    const g = this.guide = new THREE.Group();
    g.scale.setScalar(0.001);
    g.visible = false;
    this.arrows = [[1, 0, 0, 0xff4040], [0, 1, 0, 0x40ff60], [0, 0, 1, 0x4090ff]].map(([x, y, z, c]) => {
      const a = new THREE.ArrowHelper(new THREE.Vector3(x, y, z), new THREE.Vector3(), 35, c, 10, 6);
      a.traverse(o => { if (o.material) Object.assign(o.material, { depthTest: false, transparent: true }); o.renderOrder = 10; });
      g.add(a);
      return a;
    });
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(18, 0.8, 6, 32), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 0.8 }));
    this.ring.renderOrder = 10;
    g.add(this.ring);
  }

  poseGuide() {
    const on = this.mode === 'tool';
    this.guide.visible = on && this.tool.visible;
    if (!on) return;
    this.guide.position.copy(this.tipOffset());
    this.arrows.forEach((a, i) => {
      const act = i === this.tAx;
      a.setLength(act ? 45 : 25, act ? 12 : 7, act ? 8 : 4);
      a.traverse(o => { if (o.material) o.material.opacity = act ? 1 : 0.35; });
    });
    const ax = this.rAx === 0 ? new THREE.Vector3(1, 0, 0) : this.rAx === 1 ? new THREE.Vector3(0, 1, 0) : this.axisC();
    this.ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), ax);
  }

  pose() {
    const pr = this.prof;
    const m = this.frame(this.id);
    m.decompose(this.tool.position, this.tool.quaternion, this.tool.scale);
  }

  /** grip-frame matrix (m) of a tool: tip at origin, +z to handle. Awl tip = real rod tip; uncalibrated awl uses the DHS rod. */
  frame(id) {
    let pr = this.p[id];
    const awl = id === 'awl';
    const d = DEFAULTS.awl, plain = awl && pr.tip.every((v, i) => v === d.tip[i]) && pr.rot.every(v => v === 0);
    const src = plain ? this.p.dhs : pr;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(src.rot[0] * DEG, src.rot[1] * DEG, src.rot[2] * DEG, 'YXZ'));
    const m = new THREE.Matrix4().compose(new THREE.Vector3().fromArray(src.tip).multiplyScalar(0.001), q, new THREE.Vector3(1, 1, 1));
    return m;
  }

  /** held tool matched to the real one: grip-frame matrix (tip at origin, +z to handle) and length (m); null if not this hand */
  heldMatrix(id, state, anyHand) {
    const pr = this.p[id];
    if (!pr || !state || !state.source || (!anyHand && state.source.handedness !== pr.hand)) return null;
    return { m: this.frame(id), len: pr.len / 1000 };
  }

  /** solid copy of a tool's shape (metres, tip at origin, +z to handle), straight or curved */
  shape(id) {
    const pr = this.p[id], cp = new THREE.CurvePath();
    if (id === 'awl') { // real PFNA-II awl: cutting point, Ø 14 head, shaft, T-handle (js/awl.js)
      const g = makeAwl(this.path(pr), pr.dia / 2, pr.curved ? pr.curve : [1, 0]);
      g.scale.setScalar(0.001);
      return g;
    }
    for (const c of this.path(pr)) cp.add(c);
    const m = new THREE.Mesh(new THREE.TubeGeometry(cp, pr.curved ? 24 : 1, pr.dia / 2, 10, false));
    m.scale.setScalar(0.001);
    return m;
  }

  handState() { return this.xr.controllers.find(s => s.source && s.source.handedness === this.prof.hand) || null; }
  otherState() { return this.xr.controllers.find(s => s.source && s.source.handedness && s.source.handedness !== this.prof.hand) || null; }

  /** tip offset in the grip frame (m) */
  tipOffset() { return new THREE.Vector3().fromArray(this.prof.tip).multiplyScalar(0.001); }
  /** tool axis (tip -> handle) in the grip frame */
  axisC() { return new THREE.Vector3(0, 0, 1).applyQuaternion(this.tool.quaternion); }

  /** world tip + world points along the tool (for X-ray), or null */
  world() {
    if (!this.tool.parent || !this.tool.visible) return null;
    this.tool.updateMatrixWorld(true);
    const M = this.inner.matrixWorld;
    const segs = this.path().map(c => [c.getPoint(0).applyMatrix4(M), c.getPoint(1).applyMatrix4(M)]);
    const tip = new THREE.Vector3().applyMatrix4(M);
    const dir = this.axisC().transformDirection(this.tool.parent.matrixWorld);
    return { tip, dir, segs };
  }

  /** steel in the beam (patient frame, mm) */
  metal(out) { if (this.world()) this.cyls(this.prof, this.inner.matrixWorld, out); }
  /** held awl (tools.awl.group: metres, tip at origin) on the X-ray, bent tip included */
  metalAwl(g, out) { g.updateMatrixWorld(); this.cyls(this.p.awl, g.matrixWorld.clone().multiply(new THREE.Matrix4().makeScale(0.001, 0.001, 0.001)), out); }
  /** tool path (mm) under matrix M as short cylinders: bend as 3 pieces + shaft */
  cyls(pr, M, out) {
    const c = this.path(pr), P = this.patient, pts = [];
    for (let i = 0; i < (pr.curved ? 4 : 1); i++) pts.push(c[0].getPoint(i / 3));
    pts.push(c[c.length - 1].getPoint(1));
    const awl = pr === this.p.awl, R = pr.dia / 2, n = pts.length - 1; // awl: thinner point, Ø 14 head, Ø 10 shaft
    const r = i => !awl ? R : i === n - 1 ? Math.min(R, AWL.shaft / 2) : i === 0 ? R * 0.75 : R;
    for (let i = 0; i < n; i++) out.cyl.push({ a: P.toLocal(pts[i].clone().applyMatrix4(M)), b: P.toLocal(pts[i + 1].clone().applyMatrix4(M)), r: r(i), mu: 0.9 });
  }

  // ---------- panel ----------
  open() {
    const v = this.panel.mesh.visible = !this.panel.mesh.visible;
    if (!v) { this.close(); return; }
    const cam = this.xr.camera, p = new THREE.Vector3(), f = new THREE.Vector3();
    cam.getWorldPosition(p); cam.getWorldDirection(f);
    f.y = 0; f.normalize();
    this.panel.mesh.position.copy(p).addScaledVector(f, 0.6).add(new THREE.Vector3(0, -0.2, 0));
    this.panel.mesh.lookAt(p.x, p.y - 0.2, p.z);
    this.panel.draw();
  }

  close() {
    this.setMode(null);
    this.task = null;
    this.saveTool();
    this.panel.mesh.visible = false;
  }

  setMode(m) {
    if (this.mode === m) m = null;
    if (this.mode === 'bone') save('toolcal.bone', this.bone);
    this.drag = null;
    this.saveTool();
    this.mode = m;
    if (m) for (const s of this.xr.controllers) this.xr.drop(s); // no limb / pin / lever grabbing while nudging
    this.build();
    if (m === 'tool') this.say(`Move: ${T_WORD[this.tAx]} · Turn: ${R_WORD[this.rAx]}`, 'Other hand trigger = drag. Sticks: move (bright arrow), turn (ring). B/Y next, grip coarse');
    else this.say(m === 'bone' ? 'Bone: tool-hand stick = move, other stick = rotate; B/Y = axis; grip = coarse' : 'Saved.', '');
  }

  say(m, m2) { this.msg = m; if (m2 !== undefined) this.msg2 = m2; if (this.panel) this.panel.draw(); }

  makePanel() {
    const btn = (x, y, w, label, onPress, active, size = 22) => ({ type: 'button', x, y, w, h: 52, label, onPress, active, size });
    const lab = (y, fn, color = '#c8d8dc', size = 18) => ({ type: 'label', x: 22, y, w: 560, h: 30, size, color, label: fn });
    const sel = i => (this.mode === 'tool' && this.tAx === i ? '▶' : '');
    const rsel = i => (this.mode === 'tool' && this.rAx === i ? '▶' : '');
    return new Panel({
      width: 0.6, height: 0.82, title: 'Tool calibration',
      items: [
        btn(20, 56, 135, 'Awl', () => this.setTool('awl'), () => this.id === 'awl'),
        btn(162, 56, 135, 'PFN wire', () => this.setTool('pfn'), () => this.id === 'pfn'),
        btn(304, 56, 135, 'DHS wire', () => this.setTool('dhs'), () => this.id === 'dhs'),
        btn(446, 56, 135, 'Schanz', () => this.setTool('schanz'), () => this.id === 'schanz'),
        btn(20, 116, 180, () => `Hand: ${this.prof.hand}`, () => this.set(p => { p.hand = p.hand === 'right' ? 'left' : 'right'; })),
        btn(210, 116, 180, () => (this.id !== 'awl' ? '—' : this.prof.curved ? 'Curved' : 'Straight'), () => { if (this.id === 'awl') this.set(p => { p.curved = !p.curved; }); }, () => !!this.prof.curved),
        btn(400, 116, 180, () => (this.track ? 'Track ON' : 'Track OFF'), () => { this.track = !this.track; save('toolcal.track', this.track); }, () => this.track),
        btn(20, 176, 70, 'Ø−', () => this.set(p => { p.dia = Math.max(0.5, +(p.dia - 0.1).toFixed(1)); })),
        btn(95, 176, 70, 'Ø+', () => this.set(p => { p.dia = Math.min(20, +(p.dia + 0.1).toFixed(1)); })),
        { type: 'label', x: 172, y: 176, w: 130, h: 52, size: 21, color: '#ffe08a', label: () => `Ø ${f1(this.prof.dia)} mm` },
        btn(310, 176, 70, 'L−', () => this.set(p => { p.len = Math.max(20, p.len - 5); })),
        btn(385, 176, 70, 'L+', () => this.set(p => { p.len = Math.min(500, p.len + 5); })),
        { type: 'label', x: 462, y: 176, w: 130, h: 52, size: 21, color: '#ffe08a', label: () => `L ${this.prof.len} mm` },
        btn(20, 236, 275, 'Fine-tune tool', () => this.setMode('tool'), () => this.mode === 'tool'),
        btn(305, 236, 275, 'Nudge bone', () => this.setMode('bone'), () => this.mode === 'bone'),
        btn(20, 296, 180, 'Pivot (tip)', () => this.arm('pivot'), () => this.isTask('pivot')),
        btn(210, 296, 180, 'Axis (slide)', () => this.arm('axis'), () => this.isTask('axis')),
        btn(400, 296, 180, 'Reset tool', () => this.resetTool(), null, 21),
        btn(20, 356, 180, 'Touch test', () => this.arm('touch'), () => this.isTask('touch')),
        btn(210, 356, 180, 'Angle test', () => this.arm('angle'), () => this.isTask('angle')),
        btn(400, 356, 180, 'Wobble test', () => this.arm('wobble'), () => this.isTask('wobble')),
        btn(20, 416, 180, () => (this.readout ? 'Readout ON' : 'Readout OFF'), () => { this.readout = !this.readout; save('toolcal.readout', this.readout); }, () => this.readout, 21),
        btn(210, 416, 180, 'Reset bone', () => this.resetBone(), null, 21),
        btn(400, 416, 180, 'Close & save', () => this.close(), null, 21),
        btn(20, 476, 180, 'Calibrate block', () => this.arm('block'), () => this.isTask('block'), 20),
        btn(210, 476, 180, () => (this.blkOn ? 'Block ON' : 'Block OFF'), () => { this.blkOn = !this.blkOn; this.boneKey = ''; }, () => !!this.blk && this.blkOn, 21),
        btn(400, 476, 180, 'Reset block', () => { this.blk = null; this.boneKey = ''; this.say('Block reset: room back to table placement'); }, null, 21),
        lab(538, () => `${sel(0)}X ${f1(this.prof.tip[0])}  ${sel(1)}Y ${f1(this.prof.tip[1])}  ${sel(2)}Z ${f1(this.prof.tip[2])} mm` +
          (this.prof.curved ? `   ${sel(3)}cX ${f1(this.prof.curve[0])} ${sel(4)}cY ${f1(this.prof.curve[1])}` : ''), '#ffe08a', 20),
        lab(570, () => `${rsel(0)}pitch ${f1(this.prof.rot[0])}°  ${rsel(1)}yaw ${f1(this.prof.rot[1])}°  ${rsel(2)}roll ${f1(this.prof.rot[2])}°`, '#ffe08a', 20),
        lab(602, () => `Bone: ${this.bone.t.map(f1).join(' / ')} mm · ${this.bone.r.map(f1).join(' / ')}°` +
          (this.mode === 'bone' ? `  [move ${B_T[this.tAx % 3]}, turn ${R_AX[this.rAx]}]` : '')),
        lab(638, () => this.msg, '#9fe3b0', 19),
        lab(672, () => this.msg2, '#c8d8dc', 18),
        lab(704, () => this.live[0] + '  ' + this.live[1]),
        lab(734, () => this.live[2] + '  ' + this.live[3]),
        lab(766, 'Trigger (tool hand, not on menu) = start/record. Grip menu = move it.', '#7f959c', 15),
      ],
    });
  }

  // ---------- captures and tests ----------
  isTask(k) { return !!(this.task && this.task.kind === k); }

  arm(kind) {
    if (this.isTask(kind)) { this.task = null; this.say('Cancelled'); return; }
    this.setMode(null);
    this.task = { kind, armed: true, step: 0, samples: [], t: 0, acc: 0, res: [] };
    for (const s of this.xr.controllers) this.xr.drop(s);
    this.say({
      pivot: 'Put the tip in a fixed dent, press trigger, swirl the controller for 10 s.',
      axis: 'Put the wire/awl in a snug hole, press trigger, slide in and out for 5 s.',
      touch: `Touch the ${TOUCH[0]} on the prop, press trigger.`,
      angle: 'Lay the tool along the straight edge (tip away from corner), press trigger.',
      wobble: 'Put the tool in a tube, press trigger, spin it for 5 s.',
      block: `Block: touch corner ${CORNER[0]}, press trigger.`,
    }[kind], '');
  }

  /** trigger on the tool hand; returns true if used */
  onTrigger(state) {
    if (this.mode === 'tool' && state === this.otherState() && this.tool.parent) { this.startDrag(state); return true; }
    const k = this.task;
    if (!k || state !== this.handState()) return false;
    const w = this.world();
    if (k.kind === 'touch') { if (w) this.touch(w); return true; }
    if (k.kind === 'angle') { if (w) this.angle(w); return true; }
    if (k.kind === 'block') { if (w) this.blockPoint(w, state); return true; }
    if (!k.armed) return true;
    k.armed = false; k.t = 0; k.samples = [];
    this.xr.pulse(state, 0.5, 60);
    return true;
  }

  capture(dt) {
    const k = this.task, s = this.handState();
    if (!k || k.armed || !s || !['pivot', 'axis', 'wobble'].includes(k.kind)) return;
    const secs = k.kind === 'pivot' ? 10 : 5;
    k.t += dt; k.acc += dt;
    if (k.acc >= 1 / 30) { k.acc = 0; k.samples.push({ q: s.grip.quaternion.clone(), p: s.grip.position.clone() }); }
    const left = Math.ceil(secs - k.t);
    if (left !== k.left) { k.left = left; this.say(`Recording… ${left} s (${k.samples.length} poses)`); }
    if (k.t < secs) return;
    this.task = null;
    const ok = this[k.kind + 'Solve'](k.samples);
    this.xr.pulse(s, 1, ok ? 200 : 60);
  }

  pivotSolve(S) {
    const M = Array.from({ length: 6 }, () => new Array(7).fill(0));
    const R = new THREE.Matrix3(), m4 = new THREE.Matrix4();
    let maxAng = 0;
    for (const { q, p } of S) {
      maxAng = Math.max(maxAng, q.angleTo(S[0].q));
      const e = R.setFromMatrix4(m4.makeRotationFromQuaternion(q)).elements;
      const b = [-p.x, -p.y, -p.z];
      for (let k = 0; k < 3; k++) {          // R t - P = -p
        const a = [e[k], e[k + 3], e[k + 6], k === 0 ? -1 : 0, k === 1 ? -1 : 0, k === 2 ? -1 : 0];
        for (let i = 0; i < 6; i++) { for (let j = 0; j < 6; j++) M[i][j] += a[i] * a[j]; M[i][6] += a[i] * b[k]; }
      }
    }
    const x = S.length >= 60 && maxAng > 0.5 ? gauss(M) : null;
    if (!x) { this.say('Not enough swirl — press Pivot and redo.', ''); return false; }
    const t = new THREE.Vector3(x[0], x[1], x[2]), P = new THREE.Vector3(x[3], x[4], x[5]);
    let ss = 0;
    for (const { q, p } of S) ss += t.clone().applyQuaternion(q).add(p).distanceToSquared(P);
    const rms = Math.sqrt(ss / S.length) * 1000;
    if (!(rms <= 3) || t.length() > 0.7) { this.say(`RMS ${f1(rms)} mm — too high (> 3 mm). Redo.`, 'Keep the tip still in the dent.'); return false; }
    this.set(p => { p.tip = t.toArray().map(v => +(v * 1000).toFixed(1)); });
    this.say(`Tip saved. RMS ${f1(rms)} mm ✓ (${S.length} poses)`, `Tip ${this.prof.tip.join(', ')} mm`);
    return true;
  }

  tips(S) { const t = this.tipOffset(); return S.map(({ q, p }) => t.clone().applyQuaternion(q).add(p)); }

  axisSolve(S) {
    const pts = this.tips(S), fit = fitLine(pts);
    if (!fit || fit.range < 0.015) { this.say('Slide further (at least 2 cm). Redo.', ''); return false; }
    const d = new THREE.Vector3(), qi = new THREE.Quaternion();
    for (const { q } of S) d.add(fit.dir.clone().applyQuaternion(qi.copy(q).invert()));
    d.normalize();
    if (d.dot(this.tipOffset().negate()) < 0) d.negate();     // tip -> handle points back to the controller
    const rms = fit.rms * 1000, ang = Math.atan2(2 * fit.rms, fit.range) / DEG;
    this.set(p => {
      p.rot[0] = +(Math.atan2(-d.y, Math.hypot(d.x, d.z)) / DEG).toFixed(2);
      p.rot[1] = +(Math.atan2(d.x, d.z) / DEG).toFixed(2);
    });
    this.say(`Axis saved. Line RMS ${f1(rms)} mm, angle error ~${f1(ang)}°${rms > 1.5 ? ' — high, redo slower' : ' ✓'}`,
      `Slide ${(fit.range * 1000).toFixed(0)} mm · pitch ${f1(this.prof.rot[0])}° yaw ${f1(this.prof.rot[1])}°`);
    return true;
  }

  wobbleSolve(S) {
    const pts = this.tips(S), c = new THREE.Vector3();
    pts.forEach(v => c.add(v)); c.divideScalar(Math.max(1, pts.length));
    const mx = Math.max(...pts.map(v => v.distanceTo(c))) * 1000;
    this.say(`Wobble: tip moved up to ${f1(mx)} mm from centre (${f1(2 * mx)} mm across)`, mx > 2 ? 'Re-do Pivot, then Axis.' : 'Good.');
    return true;
  }

  touch(w) {
    const k = this.task, T = this.patient.toLocal(w.tip);
    if (!k.verts) k.verts = this.femurVerts();
    let best = 1e9;
    for (let i = 0; i < k.verts.length; i += 3) {
      const dx = k.verts[i] - T.x, dy = k.verts[i + 1] - T.y, dz = k.verts[i + 2] - T.z;
      best = Math.min(best, dx * dx + dy * dy + dz * dz);
    }
    let e = Math.sqrt(best), extra = '';
    if (k.step === 0 && this.entry) extra = ` (to GT tip ${f1(T.distanceTo(this.entry.gt.clone().applyMatrix4(this.fracView.mP)))} mm)`;
    k.res.push(e);
    const list = k.res.map((v, i) => `${i + 1}: ${f1(v)}`).join('  ');
    k.step++;
    if (k.step < TOUCH.length) this.say(`${TOUCH[k.step - 1]}: ${f1(e)} mm${extra}. Now touch the ${TOUCH[k.step]}.`, list + ' mm');
    else { this.task = null; this.say(`Touch test done. Mean ${f1(k.res.reduce((a, b) => a + b) / k.res.length)} mm`, list + ' mm (to nearest bone surface)'); }
  }

  femurVerts() {
    const inv = this.patient.local.matrixWorld.clone().invert(), v = new THREE.Vector3(), out = [];
    for (const n of ['femur_prox', 'femur_dist']) {
      const part = this.patient.parts[n];
      if (part) part.traverse(o => {
        if (!o.isMesh) return;
        o.updateMatrixWorld();
        const M = inv.clone().multiply(o.matrixWorld), pos = o.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(M); out.push(v.x, v.y, v.z); }
      });
    }
    return out;
  }

  angle(w) {
    const k = this.task;
    if (k.step === 0) { k.d1 = w.dir.clone(); k.step = 1; this.say('Now lay it along the 135° edge (tip away from corner), press trigger.', ''); return; }
    const th = k.d1.angleTo(w.dir) / DEG, a = Math.abs(th - 135) < Math.abs(180 - th - 135) ? th : 180 - th;
    this.task = null;
    this.say(`Angle test: measured ${f1(a)}°, error ${f1(Math.abs(a - 135))}°`, `Raw angle between the two directions ${f1(th)}°`);
  }

  // ---------- grab and drag (fine-tune): other hand holds trigger and moves the virtual tool onto the real one ----------
  startDrag(state) {
    this.tool.updateMatrixWorld(true); state.grip.updateMatrixWorld(true);
    this.drag = { state, rel: state.grip.matrixWorld.clone().invert().multiply(this.tool.matrixWorld) };
    this.xr.pulse(state, 0.4, 40);
    this.say('Dragging: move the yellow tool onto the real tool, twist to turn. Let go of trigger = keep.', '');
  }

  dragStep() {
    const d = this.drag, g = this.tool.parent;
    if (!g || this.mode !== 'tool' || this.xr.trigger(d.state) < 0.3) {
      this.drag = null; this.saveTool();
      this.say('Kept. Drag again, or use sticks for the last mm.', 'Other hand trigger = drag. Sticks: move (bright arrow), turn (ring). B/Y next, grip coarse');
      return;
    }
    d.state.grip.updateMatrixWorld(true); g.updateMatrixWorld(true);
    const M = g.matrixWorld.clone().invert().multiply(d.state.grip.matrixWorld).multiply(d.rel);
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    M.decompose(p, q, sc);
    const e = new THREE.Euler().setFromQuaternion(q, 'YXZ'), pr = this.prof;
    pr.tip = p.toArray().map(v => +(v * 1000).toFixed(1));
    pr.rot = [e.x, e.y, e.z].map(v => +(v / DEG).toFixed(1));
    this.pose();
  }

  // ---------- manual nudge ----------
  stick(state, id, dt) {
    const gp = state && state.source && state.source.gamepad;
    if (!gp || gp.axes.length < 4) return { n: 0, cycle: false, coarse: false };
    const y = -gp.axes[3], st = this.sticks.get(id) || { t: 0, b: false };
    let n = 0;
    if (Math.abs(y) > 0.7) { st.t -= dt; if (st.t <= 0) { n = Math.sign(y); st.t = st.held ? 0.12 : 0.45; st.held = true; } }
    else if (Math.abs(y) < 0.3) { st.t = 0; st.held = false; }
    const b = !!(gp.buttons[5] && gp.buttons[5].pressed), cycle = b && !st.b;
    st.b = b;
    this.sticks.set(id, st);
    return { n, cycle, coarse: !!(gp.buttons[1] && gp.buttons[1].pressed) };
  }

  nudge(dt) {
    const a = this.stick(this.handState(), 'a', dt), b = this.stick(this.otherState(), 'b', dt);
    const nT = this.mode === 'tool' && this.prof.curved ? 5 : 3;
    if (a.cycle) this.tAx = (this.tAx + 1) % nT;
    if (b.cycle) this.rAx = (this.rAx + 1) % 3;
    if ((a.cycle || b.cycle) && this.mode === 'tool') this.say(`Move: ${T_WORD[this.tAx]} · Turn: ${R_WORD[this.rAx]}`);
    else if (a.cycle || b.cycle) this.panel.draw();
    if (!a.n && !b.n) return;
    const mm = a.n * (a.coarse ? 5 : 1), deg = b.n * (b.coarse ? 2 : 0.5);
    if (this.mode === 'tool') {
      const pr = this.prof;
      if (a.n) { if (this.tAx < 3) pr.tip[this.tAx] = +(pr.tip[this.tAx] + mm).toFixed(1); else pr.curve[this.tAx - 3] = +(pr.curve[this.tAx - 3] + mm).toFixed(1); }
      if (b.n) pr.rot[this.rAx] = +(pr.rot[this.rAx] + deg).toFixed(1);
      if (a.n && this.tAx >= 3) this.build(); else this.pose();
    } else {
      if (a.n) this.bone.t[this.tAx % 3] = +(this.bone.t[this.tAx % 3] + mm).toFixed(1);
      if (b.n) this.bone.r[this.rAx] = +(this.bone.r[this.rAx] + deg).toFixed(1);
    }
    this.xr.pulse(a.n ? this.handState() : this.otherState(), 0.2, 15);
    this.panel.draw();
  }

  // ---------- block calibration (PFN practice block stands in for the proximal femur) ----------
  blockPoint(w, state) {
    const k = this.task;
    k.res.push(this.xr.rig.worldToLocal(w.tip.clone()));
    this.xr.pulse(state, 0.5, 60);
    if (k.res.length < 3) { this.say(`Corner ${k.res.length} saved. Now touch ${CORNER[k.res.length]}, press trigger.`); return; }
    this.task = null;
    this.blk = k.res; this.blkOn = true; this.boneKey = '';
    const [A, B, C] = k.res, ab = A.distanceTo(B) * 1000, ac = A.distanceTo(C) * 1000;
    const ang = B.clone().sub(A).angleTo(C.clone().sub(A)) / DEG;
    const bad = Math.abs(ab - BLOCK.w) > 10 || Math.abs(ac - BLOCK.l) > 10 || Math.abs(ang - 90) > 6;
    this.say(bad ? 'Block saved, but check: big error. Redo?' : 'Block calibrated. Femur is now in the block.',
      `Width ${f1(ab)} (${BLOCK.w}) · length ${f1(ac)} (${BLOCK.l}) mm · corner ${f1(ang)}° (90)`);
  }

  /** block frame: x across, y up (top normal), z head end -> foot end; G = GT tip spot. Rig space if local, else world. */
  blockFrame(local) {
    const R = this.xr.rig; R.updateMatrixWorld(true);
    const [A, B, C] = local ? this.blk.map(p => p.clone()) : this.blk.map(p => R.localToWorld(p.clone()));
    const n = B.clone().sub(A).cross(C.clone().sub(A)).normalize();
    if (n.y < 0) n.negate();
    const z = C.clone().sub(A); z.addScaledVector(n, -z.dot(n)).normalize();
    const x = n.clone().cross(z), mid = A.clone().add(B).multiplyScalar(0.5);
    const G = mid.clone().addScaledVector(n, -BLOCK.h / 2000);           // middle of the head-end face
    const ctr = G.clone().addScaledVector(z, BLOCK.l / 2000);
    return { M: new THREE.Matrix4().makeBasis(x, n, z), G, ctr };
  }

  /** bone nudge (MR only): move/turn the whole patient about the operated hip centre */
  applyBone(on) {
    const blk = on && this.blk && this.blkOn && this.entry;
    const key = on ? `${this.patient.side}|${this.bone.t}|${this.bone.r}|${blk ? this.blk[0].x : ''}` : 'off';
    this.box.visible = !!blk;
    if (key === this.boneKey) return;
    this.boneKey = key;
    const P = this.patient, r = P.root;
    r.position.copy(this.base); r.quaternion.identity(); r.updateMatrixWorld(true);
    if (!blk && this.rigMoved) { this.rigMoved = false; this.xr.goHome(); }
    if (!on) return;
    if (blk) {   // patient stays on the table; move the real world (rig) so the real block sits on the femur
      const F = this.blockFrame(true);                                   // block in rig (real room) space
      const s = this.sim.shaft.clone(); if (s.z < 0) s.negate();
      const zc = P.dirToWorld(s);
      // turn the room about the vertical only (yaw), so table, patient and C-arm stay level
      const bz = new THREE.Vector3().setFromMatrixColumn(F.M, 2);
      const yaw = Math.atan2(bz.x, bz.z) - Math.atan2(zc.x, zc.z);
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -yaw);
      const R = this.xr.rig;
      R.quaternion.copy(q);
      R.position.copy(P.toWorld(this.entry.gt)).sub(F.G.clone().applyQuaternion(q));
      R.updateMatrixWorld(true);
      const W = this.blockFrame();
      this.box.position.copy(W.ctr); this.box.quaternion.setFromRotationMatrix(W.M);
      this.rigMoved = true;
    }
    const base = r.position.clone(), q1 = r.quaternion.clone();
    const ax = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(e => P.dirToWorld(new THREE.Vector3(...e)));
    const h = P.toWorld(this.sim.H), q = new THREE.Quaternion();
    ax.forEach((a, i) => q.premultiply(new THREE.Quaternion().setFromAxisAngle(a, this.bone.r[i] * DEG)));
    r.position.copy(base).sub(h).applyQuaternion(q).add(h);
    ax.forEach((a, i) => r.position.addScaledVector(a, this.bone.t[i] * 0.001));
    r.quaternion.copy(q).multiply(q1);
    r.updateMatrixWorld(true);
  }

  onEnd() { this.close(); this.applyBone(false); this.box.visible = false; this.tool.removeFromParent(); this.guide.removeFromParent(); this.ro.mesh.removeFromParent(); }

  // ---------- live readout ----------
  measure() {
    const w = this.world();
    if (!w) { this.live = [this.prof.name, 'tool hand not tracked', '', '']; return; }
    const T = this.patient.toLocal(w.tip), Hd = this.patient.toLocal(w.tip.clone().add(w.dir));
    const into = T.clone().sub(Hd).normalize();                              // handle -> tip
    const mP = this.fracView.mP, mD = this.fracView.mD, sim = this.sim;
    const H = sim.H.clone().applyMatrix4(mP), r = sim.meta.landmarks.headRadius;
    const lat = Math.sign(sim.H.x) || -1;
    const L = [`${this.prof.name} · Ø ${f1(this.prof.dia)}`];
    if (this.entry && this.entry.gt) {
      const g = T.clone().sub(this.entry.gt.clone().applyMatrix4(mP));
      L.push(`Tip vs GT: lat ${f1(g.x * lat)} ant ${f1(g.y)} dist ${f1(g.z)} mm`);
    } else L.push('');
    const s = sim.shaft.clone().transformDirection(mD); if (s.z < 0) s.negate();
    const apW = new THREE.Vector2(into.x, into.z).normalize(), apS = new THREE.Vector2(s.x, s.z).normalize();
    const n = sim.neckLat.clone().negate().transformDirection(mP);
    const av = v => Math.atan2(v.y, Math.abs(v.x)) / DEG;
    L.push(`AP angle to shaft ${f1(Math.acos(THREE.MathUtils.clamp(apW.dot(apS), -1, 1)) / DEG)}° · AV ${f1(av(into))}° (neck ${f1(av(n))}°)`);
    if (T.distanceTo(H) < r) {
      const ap = v => new THREE.Vector2(v.x, v.z), axAP = ap(n).normalize();
      const eh = new THREE.Vector3(n.x, 0, n.z).normalize(), la = v => new THREE.Vector2(v.dot(eh), v.y), axL = la(n).normalize();
      const tad = ap(T).distanceTo(ap(H).addScaledVector(axAP, r)) + la(T).distanceTo(la(H).addScaledVector(axL, r));
      L.push(`Tip in head · TAD ${f1(tad)} mm`);
    } else L.push('Tip not in head');
    this.live = L;
  }

  // ---------- every frame (in XR) ----------
  update(dt) {
    const xr = this.xr, s = this.handState();
    this.applyBone(xr.mode === 'immersive-ar');
    const show = this.shown() && !!s;
    if (show && this.tool.parent !== s.grip) { s.grip.add(this.tool); s.grip.add(this.ro.mesh); s.grip.add(this.guide); }
    this.tool.visible = show;
    if (this.drag) this.dragStep();
    this.poseGuide();
    this.ro.mesh.visible = show && this.readout;
    if (this.mode) this.nudge(dt);
    this.capture(dt);
    this.redrawT -= dt;
    if (this.redrawT <= 0 && show) {
      this.redrawT = 0.25;
      this.measure();
      if (this.ro.mesh.visible) this.ro.draw();
      if (this.panel.mesh.visible) this.panel.draw();
    }
  }
}

/** best-fit 3D line (principal direction of the covariance); rms = perpendicular RMS (m) */
function fitLine(pts) {
  if (pts.length < 20) return null;
  const c = new THREE.Vector3();
  pts.forEach(p => c.add(p)); c.divideScalar(pts.length);
  const C = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (const p of pts) {
    const d = [p.x - c.x, p.y - c.y, p.z - c.z];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i * 3 + j] += d[i] * d[j];
  }
  let v = new THREE.Vector3(1, 1, 1).normalize();
  for (let it = 0; it < 60; it++) {
    const n = new THREE.Vector3(C[0] * v.x + C[1] * v.y + C[2] * v.z, C[3] * v.x + C[4] * v.y + C[5] * v.z, C[6] * v.x + C[7] * v.y + C[8] * v.z);
    if (n.lengthSq() < 1e-20) return null;
    v = n.normalize();
  }
  let ss = 0, lo = 1e9, hi = -1e9;
  for (const p of pts) {
    const d = p.clone().sub(c), s = d.dot(v);
    ss += d.lengthSq() - s * s; lo = Math.min(lo, s); hi = Math.max(hi, s);
  }
  return { dir: v, rms: Math.sqrt(Math.max(0, ss) / pts.length), range: hi - lo };
}
