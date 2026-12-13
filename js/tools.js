// Hand-held instruments for VR: ball spike pusher, bone lever, Schanz pin and PFN entry wire, on an instrument tray.
// Pick one up with the grip button (or a pinch); its tip pushes bone fragments it touches.
import * as THREE from 'three';
import { TABLE_TOP } from './room.js';

const HELD = new THREE.MeshStandardMaterial({ color: 0xff30d0, roughness: 0.4 }); // magenta: calibrated tool in the hand

function cyl(r, len, mat, z0) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 16), mat);
  m.rotation.x = Math.PI / 2;      // along -z when held
  m.position.z = z0 - len / 2;
  return m;
}

function makeTool(kind) {
  const g = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0xcfd6db, metalness: 0.85, roughness: 0.25 });
  const grip = new THREE.MeshStandardMaterial({ color: kind === 'spike' ? 0x2d6fb0 : 0x3f8a55, roughness: 0.55 });
  let tip, radius;
  if (kind === 'entry') {
    // PFN entry guidewire, 3.2 mm, on an orange T-handle (handle across x, wire along -z)
    const grip2 = new THREE.MeshStandardMaterial({ color: 0xd9822b, roughness: 0.5 });
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.09, 16), grip2);
    bar.rotation.z = Math.PI / 2;
    g.add(bar);
    const rod = cyl(0.0016, 0.29, steel, -0.01);
    g.add(rod);
    return { kind, group: g, tip: new THREE.Vector3(0, 0, -0.30), radius: 0, grip: grip2, held: false, placed: false, bar, rod, steel, len: 0.29 };
  }
  if (kind === 'schanz') {
    // Schanz pin with a blue T-handle (handle across x, pin along -z)
    const grip2 = new THREE.MeshStandardMaterial({ color: 0x2d6fb0, roughness: 0.5 });
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.11, 16), grip2);
    bar.rotation.z = Math.PI / 2;
    g.add(bar);
    g.add(cyl(0.009, 0.034, steel, -0.008));
    g.add(cyl(0.0025, 0.175, steel, -0.01));
    return { kind, group: g, tip: new THREE.Vector3(0, 0, -0.185), radius: 3, grip: grip2, held: false };
  }
  g.add(cyl(0.016, 0.12, grip, 0.06));
  g.add(cyl(0.0035, 0.22, steel, -0.06));
  if (kind === 'spike') {
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.0055, 16, 12), steel);
    ball.position.z = -0.285;
    g.add(ball);
    tip = new THREE.Vector3(0, 0, -0.285);
    radius = 5.5;
  } else {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.004, 0.035), steel);
    blade.position.set(0, -0.006, -0.29);
    blade.rotation.x = 0.35;
    g.add(blade);
    tip = new THREE.Vector3(0, -0.01, -0.305);
    radius = 8;
  }
  return { kind, group: g, tip, radius, grip, held: false };
}

export class Tools {
  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'instruments';
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.02, 0.56),
      new THREE.MeshStandardMaterial({ color: 0xb7c2c8, metalness: 0.6, roughness: 0.35 }));
    top.position.y = TABLE_TOP;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, TABLE_TOP),
      new THREE.MeshStandardMaterial({ color: 0x9aa4aa, metalness: 0.6, roughness: 0.35 }));
    leg.position.y = TABLE_TOP / 2;
    const towel = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.004, 0.5), new THREE.MeshStandardMaterial({ color: 0x2c6f8e, roughness: 0.95 }));
    towel.position.y = TABLE_TOP + 0.012;
    this.tray = new THREE.Group();
    this.tray.add(top, leg, towel);
    this.root.add(this.tray);
    this.items = [makeTool('spike'), makeTool('lever')];
    this.schanz = makeTool('schanz'); // slot 4; hidden while it is in the bone
    this.onPinDrop = null;            // set by main: returns true if the pin went into the bone
    this.entry = makeTool('entry');   // slot 5: PFN entry guidewire; stays in the bone when dropped at the trochanter
    this.onEntryDrop = null;          // set by main: returns true if the wire stays in the bone
    // PFNA-II curved awl (js/awl.js), shaped by its calibration (main sets the mesh with setAwl); tip at the group origin
    this.awl = { kind: 'awl', group: new THREE.Group(), tip: new THREE.Vector3(), radius: 3, held: false,
      grip: new THREE.MeshStandardMaterial({ color: 0x2b2f33, roughness: 0.6 }), grabAt: new THREE.Vector3() };
    for (const it of this.items) this.root.add(it.group);
    this.root.add(this.schanz.group, this.entry.group, this.awl.group);
    this.place(1);
  }

  /** tray beside the surgeon, towards the foot end */
  place(sideSign) {
    this.tray.position.set(-0.78 * sideSign, 0, 0.42);
    // six places on the tray: ball spike, lever, angle guide, drill, Schanz pin, PFN entry wire
    this.slots = [-0.17, -0.09, 0.0, 0.08, 0.15, 0.205].map(dx => new THREE.Vector3(-0.78 * sideSign + dx * sideSign, TABLE_TOP + 0.03, 0.47));
    this.items.forEach((it, i) => {
      it.home = { pos: this.slots[i].clone(), quat: new THREE.Quaternion() }; // lying along the tray
      if (!it.held) this.goHome(it);
    });
    const sz = this.schanz;
    sz.home = { pos: this.slots[4].clone(), quat: new THREE.Quaternion() };
    if (!sz.held) this.goHome(sz);
    const en = this.entry;
    en.home = { pos: this.slots[5].clone(), quat: new THREE.Quaternion() };
    if (!en.held && !en.placed) this.goHome(en);
    // awl lies across the far end of the tray, handle outward, bend flat
    this.awl.home = { pos: new THREE.Vector3(-0.62 * sideSign, TABLE_TOP + 0.027, 0.62), quat: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2 * sideSign) };
    if (!this.awl.held) this.goHome(this.awl);
  }

  /** awl shape (mesh in metres, tip at origin, +z to handle) */
  setAwl(mesh) {
    const it = this.awl;
    for (const c of [...it.group.children]) { c.removeFromParent(); c.traverse(o => o.geometry && o.geometry.dispose()); }
    mesh.traverse(o => { if (o.isMesh && o.userData.handle) o.material = it.grip; }); // T-handle glows when in reach
    if (mesh.userData.grip) it.grabAt.copy(mesh.userData.grip).multiplyScalar(0.001); // grab it by the handle
    if (mesh.userData.tipDir) it.tipDir = mesh.userData.tipDir.clone();
    it.group.add(mesh);
  }

  /** Schanz pin back on the tray (true) or into the bone (false) */
  showSchanz(on) {
    this.schanz.group.visible = on;
    if (on) this.goHome(this.schanz);
  }

  goHome(it) {
    it.held = false;
    it.placed = false;
    it.group.matrixAutoUpdate = true;
    it.group.position.copy(it.home.pos);
    it.group.quaternion.copy(it.home.quat);
    this.setLen(it, null);
  }

  /** calibrated length (m) of a straight tool from its tip; no T-handle (the real tool is in the hand). null = default */
  setLen(it, len) {
    if (!it.rod) return;
    it.bar.visible = !len;
    it.rod.material = len ? HELD : it.steel;
    it.len = len || 0.29;
    it.rod.scale.y = it.len / 0.29;
    it.rod.position.z = it.tip.z + it.len / 2;
  }

  /** grabbable descriptions for the VR system */
  grabbables() {
    return [...this.items, this.schanz, this.entry, this.awl].map(it => ({
      id: it.kind,
      radius: 0.1,
      worldPos: (out = new THREE.Vector3()) => !it.group.visible ? out.set(1e3, 1e3, 1e3)
        : it.grabAt ? out.copy(it.grabAt).applyMatrix4(it.group.matrixWorld) : it.group.getWorldPosition(out),
      grab: () => {
        if (it.placed) { // lift out of the bone: keep its current pose
          it.group.matrix.decompose(it.group.position, it.group.quaternion, it.group.scale);
          it.group.scale.set(1, 1, 1);
          it.placed = false;
          it.group.matrixAutoUpdate = true;
        }
        if (it === this.awl && this.awlShape) this.setAwl(this.awlShape()); // latest calibration
        it.held = true;
      },
      move: (pose, s) => {
        const c = this.calib && this.calib(it, s); // calibrated real tool in this hand: tip, angle and length match it
        if (!c) { it.group.position.copy(pose.pos); it.group.quaternion.copy(pose.quat); }
        else {
          new THREE.Matrix4().compose(pose.pos, pose.quat, new THREE.Vector3(1, 1, 1)).multiply(c.m)
            .multiply(new THREE.Matrix4().makeTranslation(-it.tip.x, -it.tip.y, -it.tip.z))
            .decompose(it.group.position, it.group.quaternion, it.group.scale);
          this.setLen(it, c.len);
        }
        if (it === this.entry && this.onEntryMove) this.onEntryMove(pose, s); // in bone: angle held by the bone
        if (it === this.awl && this.onAwlMove) this.onAwlMove(pose, s);       // awl cuts bone, stops at cortex
      },
      release: () => {
        if (it === this.schanz && this.onPinDrop && this.onPinDrop(it)) { it.held = false; return; }
        if (it === this.entry && this.onEntryDrop && this.onEntryDrop(it)) { it.held = false; return; }
        if (it === this.awl && this.onAwlDrop && this.onAwlDrop()) return; // in bone: stays
        this.goHome(it);
      },
      highlight: on => it.grip.emissive.setHex(on ? 0x335533 : 0x000000),
    }));
  }

  /** tips of the instruments in hand, in the patient frame (mm), for the physics */
  tips(patient) {
    const out = [];
    for (const it of [...this.items, this.awl, this.schanz]) { // awl / pin: the (virtual) tip pushes the bone
      if (!it.held || it.inBone) continue; // awl in its tunnel: held by the bone (levering: js/awl.js)
      it.group.updateMatrixWorld();
      const w = it.tip.clone().applyMatrix4(it.group.matrixWorld);
      out.push({ tip: patient.toLocal(w), radius: it.radius });
    }
    return out;
  }
}
