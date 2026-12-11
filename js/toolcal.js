// MR tool calibration: makes a virtual instrument match the real rod fixed to a controller.
// Three tool profiles (PFN awl, PFN 3.2 mm wire, DHS wire), each saved in localStorage.
// Tool frame: origin at the tip, +Z runs from the tip back up the shaft to the handle.
// Profile: tip (controller grip frame, mm), rot (pitch/yaw/roll, degrees, order YXZ), len, dia (mm), hand.
// Modes: manual nudge (tool or bone), pivot calibration (tip), axis calibration (direction), checks.
import * as THREE from 'three';
import { Panel } from './panel.js';
import { gauss } from './calib.js';

const DEG = Math.PI / 180;
const BEND = 40; // mm: curved part of a curved awl, near the tip
const DEFAULTS = {
  awl: { name: 'PFN entry awl', tip: [0, 0, -180], rot: [0, 0, 0], len: 180, dia: 8, hand: 'right', curved: false, curve: [10, 0] },
  pfn: { name: 'PFN 3.2 mm wire', tip: [0, 0, -250], rot: [0, 0, 0], len: 250, dia: 3.2, hand: 'right' },
  dhs: { name: 'DHS guide wire', tip: [0, 0, -250], rot: [0, 0, 0], len: 250, dia: 2.5, hand: 'right' },
};
const TOUCH = ['greater trochanter tip', 'piriformis fossa', 'lesser trochanter', 'lateral cortex at DHS level'];
const T_AX = ['X', 'Y', 'Z', 'curve X', 'curve Y'];
const R_AX = ['pitch', 'yaw', 'roll'];
const B_T = ['X (+left)', 'Y (+ant)', 'Z (+distal)'];
const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } };
const clone = o => JSON.parse(JSON.stringify(o));
const f1 = v => v.toFixed(1);

export class ToolCal {
  constructor({ xr, patient, sim, fracView, entry, scene }) {
    Object.assign(this, { xr, patient, sim, fracView, entry });
    this.p = {};
    for (const id in DEFAULTS) this.p[id] = Object.assign(clone(DEFAULTS[id]), load('toolcal.' + id, {}));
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
  path() {
    const pr = this.prof, V = (x, y, z) => new THREE.Vector3(x, y, z);
    if (!pr.curved) return [new THREE.LineCurve3(V(0, 0, 0), V(0, 0, pr.len))];
    const a = V(-pr.curve[0], -pr.curve[1], Math.min(BEND, pr.len * 0.5));
    return [new THREE.QuadraticBezierCurve3(V(0, 0, 0), V(-pr.curve[0], -pr.curve[1], a.z * 0.45), a),
      new THREE.LineCurve3(a, V(a.x, a.y, pr.len))];
  }

  build() {
    for (const c of [...this.inner.children]) { c.removeFromParent(); c.geometry.dispose(); }
    const pr = this.prof, fine = !!this.mode;
    const cp = new THREE.CurvePath();
    for (const c of this.path()) cp.add(c);
    if (fine) {
      const g = new THREE.BufferGeometry().setFromPoints(cp.getPoints(16));
      this.inner.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0x7fffd4, transparent: true, opacity: 0.6, depthTest: false })));
    } else {
      const g = new THREE.TubeGeometry(cp, pr.curved ? 24 : 1, pr.dia / 2, 10, false);
      this.inner.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xc7cfd4, metalness: 0.8, roughness: 0.3, transparent: true, opacity: 0.55 })));
    }
    const tip = new THREE.Mesh(new THREE.SphereGeometry(fine ? 2 : Math.max(1.2, pr.dia / 2), 12, 8),
      new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.8, depthTest: !fine }));
    this.inner.add(tip);
    this.pose();
  }

  pose() {
    const pr = this.prof;
    this.tool.position.fromArray(pr.tip).multiplyScalar(0.001);
    this.tool.quaternion.setFromEuler(new THREE.Euler(pr.rot[0] * DEG, pr.rot[1] * DEG, pr.rot[2] * DEG, 'YXZ'));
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
  metal(out) {
    const w = this.world();
    if (!w) return;
    const P = this.patient;
    if (this.prof.curved) {   // bend as 3 short pieces
      const c = this.path()[0], M = this.inner.matrixWorld;
      for (let i = 0; i < 3; i++) out.cyl.push({ a: P.toLocal(c.getPoint(i / 3).applyMatrix4(M)), b: P.toLocal(c.getPoint((i + 1) / 3).applyMatrix4(M)), r: this.prof.dia / 2, mu: 0.9 });
      out.cyl.push({ a: P.toLocal(w.segs[1][0]), b: P.toLocal(w.segs[1][1]), r: this.prof.dia / 2, mu: 0.9 });
    } else out.cyl.push({ a: P.toLocal(w.segs[0][0]), b: P.toLocal(w.segs[0][1]), r: this.prof.dia / 2, mu: 0.9 });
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
    this.msg3 = '';
    this.panel.items = this.simple;
    this.panel.mesh.visible = false;
  }

  setMode(m) {
    if (this.mode === m) m = null;
    if (this.mode === 'bone') save('toolcal.bone', this.bone);
    this.saveTool();
    this.mode = m;
    if (m) for (const s of this.xr.controllers) this.xr.drop(s); // no limb / pin / lever grabbing while nudging
    this.build();
    this.say(m === 'tool' ? `Tool hand stick = move tip, other stick = rotate; B/Y = axis; hold grip = coarse`
      : m === 'bone' ? 'Bone: tool-hand stick = move, other stick = rotate; B/Y = axis; grip = coarse' : 'Saved.');
  }

  say(m, m2) { this.msg = m; if (m2 !== undefined) this.msg2 = m2; if (this.panel) this.panel.draw(); }

  makePanel() {
    const btn = (x, y, w, label, onPress, active, size = 22) => ({ type: 'button', x, y, w, h: 52, label, onPress, active, size });
    const lab = (y, fn, color = '#c8d8dc', size = 18) => ({ type: 'label', x: 22, y, w: 560, h: 30, size, color, label: fn });
    const sel = i => (this.mode === 'tool' && this.tAx === i ? '▶' : '');
    const rsel = i => (this.mode === 'tool' && this.rAx === i ? '▶' : '');
    const tools = [
      btn(20, 56, 180, 'Awl', () => this.setTool('awl'), () => this.id === 'awl'),
      btn(210, 56, 180, 'PFN wire', () => this.setTool('pfn'), () => this.id === 'pfn'),
      btn(400, 56, 180, 'DHS wire', () => this.setTool('dhs'), () => this.id === 'dhs'),
    ];
    const big = (y, fn, color, size) => ({ type: 'label', x: 22, y, w: 560, h: 44, size, color, label: fn });
    const text = [big(300, () => this.msg, '#9fe3b0', 26), big(350, () => this.msg2, '#e8f0f2', 24), big(400, () => this.msg3 || '', '#e8f0f2', 24)];
    this.simple = [...tools,
      { type: 'button', x: 20, y: 136, w: 560, h: 110, label: 'CALIBRATE', size: 44, color: '#0a5f3f', onPress: () => this.startWizard() },
      ...text,
      btn(20, 680, 180, () => (this.track ? 'Show tool ON' : 'Show tool OFF'), () => { this.track = !this.track; save('toolcal.track', this.track); }, () => this.track, 20),
      btn(210, 680, 180, 'More…', () => this.showItems(this.full), null, 22),
      btn(400, 680, 180, 'Close', () => this.close(), null, 22),
    ];
    this.wiz = [...text,
      btn(20, 680, 270, 'Done ✓', () => this.wizDone(), () => this.task && this.task.step === 'check', 24),
      btn(310, 680, 270, 'Cancel', () => this.wizCancel(), null, 24),
    ];
    this.full = [
        btn(440, 6, 140, '◀ Simple', () => this.showItems(this.simple), null, 20),
        btn(20, 56, 180, 'Awl', () => this.setTool('awl'), () => this.id === 'awl'),
        btn(210, 56, 180, 'PFN wire', () => this.setTool('pfn'), () => this.id === 'pfn'),
        btn(400, 56, 180, 'DHS wire', () => this.setTool('dhs'), () => this.id === 'dhs'),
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
        lab(478, () => `${sel(0)}X ${f1(this.prof.tip[0])}  ${sel(1)}Y ${f1(this.prof.tip[1])}  ${sel(2)}Z ${f1(this.prof.tip[2])} mm` +
          (this.prof.curved ? `   ${sel(3)}cX ${f1(this.prof.curve[0])} ${sel(4)}cY ${f1(this.prof.curve[1])}` : ''), '#ffe08a', 20),
        lab(510, () => `${rsel(0)}pitch ${f1(this.prof.rot[0])}°  ${rsel(1)}yaw ${f1(this.prof.rot[1])}°  ${rsel(2)}roll ${f1(this.prof.rot[2])}°`, '#ffe08a', 20),
        lab(542, () => `Bone: ${this.bone.t.map(f1).join(' / ')} mm · ${this.bone.r.map(f1).join(' / ')}°` +
          (this.mode === 'bone' ? `  [move ${B_T[this.tAx % 3]}, turn ${R_AX[this.rAx]}]` : '')),
        lab(578, () => this.msg, '#9fe3b0', 19),
        lab(612, () => this.msg2, '#c8d8dc', 18),
        lab(644, () => this.live[0] + '  ' + this.live[1]),
        lab(674, () => this.live[2] + '  ' + this.live[3]),
        lab(706, 'Trigger (tool hand, not on menu) = start/record. Grip menu = move it.', '#7f959c', 15),
    ];
    return new Panel({ width: 0.6, height: 0.76, title: 'Tool calibration', items: this.simple });
  }

  showItems(items) { this.panel.items = items; this.panel.hover.clear(); this.panel.draw(); }

  // ---------- simple guided calibration ----------
  get wizOn() { return !!(this.task && this.task.kind === 'wiz'); }

  startWizard() {
    this.setMode(null);
    for (const s of this.xr.controllers) this.xr.drop(s);
    this.task = { kind: 'wiz', step: 'tip', samples: [], acc: 0, hand: null, maxAng: 0, pct: -1 };
    this.showItems(this.wiz);
    this.msg3 = 'It stops by itself. 1 buzz = done.';
    this.say('Step 1: put the rod tip in a dent.', 'HOLD the trigger and wiggle all ways.');
  }

  wizCancel() { this.task = null; this.msg3 = ''; this.showItems(this.simple); this.say('Cancelled.', ''); }

  wizDone() {
    if (!this.task || this.task.step !== 'check') return;
    this.task = null;
    this.msg3 = '';
    this.showItems(this.simple);
    this.say(`Saved ✓ ${this.prof.name} is ready.`, 'Press CALIBRATE again any time.');
  }

  wizRetry(why) {
    const k = this.task, s = k.hand;
    k.samples = []; k.maxAng = 0; k.hand = null; k.pct = -1;
    if (s) { this.xr.pulse(s, 1, 80); setTimeout(() => this.xr.pulse(s, 1, 80), 220); }
    this.msg3 = 'Tip in the dent, HOLD trigger, wiggle.';
    this.say('Try again.', why);
  }

  wizard(dt) {
    const k = this.task;
    if (k.step !== 'tip') return;
    const xr = this.xr;
    if (!k.hand) {
      const s = xr.controllers.find(c => c.source && c.source.gamepad && xr.trigger(c) > 0.6);
      if (!s) return;
      k.hand = s;                                  // the hand that pulls the trigger holds the rod
      if (s.source.handedness && s.source.handedness !== this.prof.hand) this.set(p => { p.hand = s.source.handedness; });
      xr.pulse(s, 0.3, 40);
    }
    const s = k.hand;
    if (xr.trigger(s) < 0.3) { this.wizRetry('Keep HOLDING the trigger while you wiggle.'); return; }
    k.acc += dt;
    if (k.acc < 1 / 30) return;
    k.acc = 0;
    const q = s.grip.quaternion.clone();
    if (k.samples.length) k.maxAng = Math.max(k.maxAng, q.angleTo(k.samples[0].q));
    k.samples.push({ q, p: s.grip.position.clone() });
    const pct = Math.floor(Math.min(1, k.samples.length / 150, k.maxAng / 0.6) * 10) * 10;
    if (pct !== k.pct) { k.pct = pct; this.say(`Wiggling… ${pct}%`, k.maxAng < 0.6 ? 'Tilt more — bigger circles.' : 'Good, keep going.'); }
    if (pct < 100) return;
    if (!this.pivotSolve(k.samples)) { this.wizRetry('The tip moved. Keep it still in the dent.'); return; }
    // direction: straight rod from the tip back toward the controller
    const t = this.tipOffset(), d = t.clone().negate().normalize();
    this.set(p => {
      p.rot = [+(Math.atan2(-d.y, Math.hypot(d.x, d.z)) / DEG).toFixed(2), +(Math.atan2(d.x, d.z) / DEG).toFixed(2), 0];
      p.len = Math.round(t.length() * 1000);
    });
    this.track = true; save('toolcal.track', true);
    xr.pulse(s, 1, 250);
    k.step = 'check';
    this.msg3 = 'Yes: press Done. No: Cancel, then CALIBRATE.';
    this.say(`Step 2: touch the table with the rod tip.`, 'Does the yellow ball touch it too?');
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
    }[kind], '');
  }

  /** trigger on the tool hand; returns true if used */
  onTrigger(state) {
    const k = this.task;
    if (k && k.kind === 'wiz') { if (k.step === 'check') this.wizDone(); return true; }
    if (!k || state !== this.handState()) return false;
    const w = this.world();
    if (k.kind === 'touch') { if (w) this.touch(w); return true; }
    if (k.kind === 'angle') { if (w) this.angle(w); return true; }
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
    if (a.cycle) { this.tAx = (this.tAx + 1) % nT; this.panel.draw(); }
    if (b.cycle) { this.rAx = (this.rAx + 1) % 3; this.panel.draw(); }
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

  /** bone nudge (MR only): move/turn the whole patient about the operated hip centre */
  applyBone(on) {
    const key = on ? `${this.patient.side}|${this.bone.t}|${this.bone.r}` : 'off';
    if (key === this.boneKey) return;
    this.boneKey = key;
    const P = this.patient, r = P.root;
    r.position.copy(this.base); r.quaternion.identity(); r.updateMatrixWorld(true);
    if (!on) return;
    const ax = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(e => P.dirToWorld(new THREE.Vector3(...e)));
    const h = P.toWorld(this.sim.H), q = new THREE.Quaternion();
    ax.forEach((a, i) => q.premultiply(new THREE.Quaternion().setFromAxisAngle(a, this.bone.r[i] * DEG)));
    r.position.copy(this.base).sub(h).applyQuaternion(q).add(h);
    ax.forEach((a, i) => r.position.addScaledVector(a, this.bone.t[i] * 0.001));
    r.quaternion.copy(q);
    r.updateMatrixWorld(true);
  }

  onEnd() { this.close(); this.applyBone(false); this.tool.removeFromParent(); this.ro.mesh.removeFromParent(); }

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
    if (show && this.tool.parent !== s.grip) { s.grip.add(this.tool); s.grip.add(this.ro.mesh); }
    this.tool.visible = show;
    this.ro.mesh.visible = show && this.readout;
    if (this.mode) this.nudge(dt);
    if (this.wizOn) this.wizard(dt); else this.capture(dt);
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
