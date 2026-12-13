// PFNA-II cannulated curved awl (PLAN.md). Step 1: real shape.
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
  return g;
}
