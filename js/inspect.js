// Take the pelvis + femur out of the body to inspect them (VR grab). A copy is moved; the real
// bones are hidden meanwhile. Released near the body, the copy snaps back and the bones reappear.
import * as THREE from 'three';

const PARTS = ['pelvis', 'femur_prox', 'femur_dist'];
const SNAP = 0.12; // m: release this close to the body = put back

export class BoneInspect {
  constructor(patient, scene) {
    this.patient = patient;
    this.scene = scene;
    const L = patient.meta.landmarks;
    const h = new THREE.Vector3().fromArray(L.headCenter), k = new THREE.Vector3().fromArray(L.kneeCenter);
    this.iconPt = h.lerp(k, 0.75); // distal thigh, patient frame (mm)
    this.iconPt.y += 120;          // above the anterior skin
    this.mat = new THREE.MeshBasicMaterial({ color: 0x33ddff, transparent: true, opacity: 0.85, depthTest: false });
    this.icon = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(22, 5, 10, 32), this.mat);
    const dot = new THREE.Mesh(new THREE.SphereGeometry(10, 16, 12), this.mat);
    ring.rotation.x = Math.PI / 2;
    this.icon.add(ring, dot);
    this.icon.renderOrder = 5;
    this.icon.traverse(o => { o.renderOrder = 5; });
    this.icon.position.copy(this.iconPt);
    patient.local.add(this.icon);
    this.copy = null; // copied bones when out of the body
    this.attached = () => []; // set by main: tool objects in / touching the bone (come out with it)
    this.hidden = [];         // originals hidden while their copies are out
  }

  get out() { return !!this.copy; }

  takeOut() {
    const p = this.patient;
    p.root.updateMatrixWorld(true);
    const inv = p.local.matrixWorld.clone().invert();
    const g = new THREE.Group();
    g.matrixAutoUpdate = false;
    g.matrix.copy(p.local.matrixWorld);
    for (const n of PARTS) {
      const m = p.meshes[n];
      if (!m) continue;
      const c = new THREE.Mesh(m.geometry, m.material);
      c.matrixAutoUpdate = false;
      c.matrix.multiplyMatrices(inv, m.matrixWorld);
      g.add(c);
      m.visible = false;
    }
    // wires / awl / pin in or touching the bone come out with it (copies; originals hidden)
    this.scene.updateMatrixWorld(true);
    this.hidden = [];
    for (const o of this.attached()) {
      if (!o || !o.visible) continue;
      const c = o.clone();
      c.matrixAutoUpdate = false;
      c.matrix.multiplyMatrices(inv, o.matrixWorld);
      g.add(c);
      o.visible = false;
      this.hidden.push(o);
    }
    this.icon.removeFromParent();
    this.icon.position.copy(this.iconPt);
    g.add(this.icon);
    this.scene.add(g);
    g.updateMatrixWorld(true);
    this.copy = g;
  }

  putBack() {
    if (!this.copy) return;
    for (const n of PARTS) if (this.patient.meshes[n]) this.patient.meshes[n].visible = true;
    for (const o of this.hidden) o.visible = true;
    this.hidden = [];
    this.copy.removeFromParent();
    this.copy = null;
    this.icon.removeFromParent();
    this.patient.local.add(this.icon);
  }

  /** grabbable for the VR system: the blue ring over the distal thigh */
  grabbable() {
    const self = this, pm = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1);
    const g = {
      id: 'bones', radius: 0.08,
      worldPos: out => self.icon.getWorldPosition(out),
      grab: pose => {
        if (!self.out) self.takeOut();
        pm.compose(pose.pos, pose.quat, one);
        g.off = pm.clone().invert().multiply(self.copy.matrix);
      },
      move: pose => {
        if (!self.copy) return;
        pm.compose(pose.pos, pose.quat, one);
        self.copy.matrix.multiplyMatrices(pm, g.off);
        self.copy.matrixWorldNeedsUpdate = true;
      },
      release: () => { // stays where let go, unless back at the body
        if (!self.copy) return;
        const a = new THREE.Vector3().setFromMatrixPosition(self.copy.matrix);
        const b = new THREE.Vector3().setFromMatrixPosition(self.patient.local.matrixWorld);
        if (a.distanceTo(b) < SNAP) self.putBack();
      },
      highlight: on => self.mat.color.setHex(on ? 0xffee55 : 0x33ddff),
    };
    return g;
  }
}
