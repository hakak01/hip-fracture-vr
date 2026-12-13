// Shows the physics: fragment meshes, Schanz pin, traction boot, muscle lines (coloured by stretch)
// and a skin that follows the leg. Everything here lives in the patient frame (mm).
import * as THREE from 'three';
import { TABLE_TOP } from './room.js';

// cheap 3D value noise for the skin pattern (GLSL)
const SKIN_NOISE = `
float skHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float skNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(skHash(i), skHash(i + vec3(1,0,0)), f.x), mix(skHash(i + vec3(0,1,0)), skHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(skHash(i + vec3(0,0,1)), skHash(i + vec3(1,0,1)), f.x), mix(skHash(i + vec3(0,1,1)), skHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
`;

const UPV = new THREE.Vector3(0, 1, 0);
const smoothstep = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
const SLACK = new THREE.Color(0x6f8896);

// Thigh skin smoothing: the CT skin has lumps and folds (old patient lying on a table). Each point keeps its
// level and direction from the thigh's centre line; only its distance from that line (radius) is averaged
// with its neighbours, so bulges go but the thigh does not shrink. M: mesh -> patient frame. wFn(q) = 0..1.
function smoothSkin(geo, M, H, shaft, sLT, wFn, iters = 300) {
  const pos = geo.attributes.position, n = pos.count;
  const q = [], sd = new Float32Array(n), W = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(M);
    sd[i] = v.clone().sub(H).dot(shaft);
    W[i] = wFn(v, sd[i]);
    // posterior thigh sagged in the scan (lay flat on the table): pull skin > 50 mm behind the femur up
    const back = H.y + sd[i] * shaft.y - v.y - 50;
    if (back > 0 && W[i]) v.y += back * 0.7 * W[i] * smoothstep(sLT - 80, sLT + 20, sd[i]);
    q.push(v);
  }
  // centre line: mean of the smoothed points in 10 mm slices along the shaft
  const bins = new Map(), BIN = 10;
  for (let i = 0; i < n; i++) if (W[i] > 0.01) {
    const b = Math.floor(sd[i] / BIN);
    const e = bins.get(b) || { c: new THREE.Vector3(), k: 0 };
    e.c.add(q[i].clone().addScaledVector(shaft, -sd[i])); e.k++; bins.set(b, e);
  }
  const keys = [...bins.keys()].sort((a, b) => a - b);
  if (!keys.length) return;
  const cen = b => {
    const bb = Math.min(keys[keys.length - 1], Math.max(keys[0], b)), c = new THREE.Vector3(); let k = 0;
    for (let d = -3; d <= 3; d++) { const e = bins.get(bb + d); if (e) { c.add(e.c); k += e.k; } }
    return c.divideScalar(k);
  };
  const r = new Float32Array(n), u = [];
  for (let i = 0; i < n; i++) {
    if (!W[i]) { u.push(null); continue; }
    const d = q[i].clone().addScaledVector(shaft, -sd[i]).sub(cen(Math.floor(sd[i] / BIN)));
    r[i] = d.length(); u.push(d.divideScalar(r[i] || 1));
  }
  // leave out deep inner points (scan leftovers) so they do not pull the skin inward
  const rs = new Map();
  for (let i = 0; i < n; i++) if (u[i]) { const b = Math.floor(sd[i] / BIN); (rs.get(b) || rs.set(b, []).get(b)).push(r[i]); }
  for (const a of rs.values()) a.sort((x, y) => x - y);
  for (let i = 0; i < n; i++) if (u[i]) {
    const a = rs.get(Math.floor(sd[i] / BIN));
    if (r[i] < 0.6 * a[a.length >> 1] && !(u[i].y < -0.3 && sd[i] > sLT - 80)) { u[i] = null; W[i] = 0; }
  }
  // round the back of the thigh (flat where it lay on the table): back-facing points move toward the slice's median radius
  for (let i = 0; i < n; i++) if (u[i]) {
    const a = rs.get(Math.floor(sd[i] / BIN)), k = 0.85 * W[i] * smoothstep(-0.1, -0.6, u[i].y) * smoothstep(sLT - 80, sLT + 20, sd[i]);
    r[i] += k * (a[a.length >> 1] - r[i]);
  }
  // neighbours from the triangles
  const idx = geo.index ? geo.index.array : null, nt = (idx ? idx.length : n) / 3, tv = t => (idx ? idx[t] : t);
  const deg = new Int32Array(n + 1);
  for (let t = 0; t < 3 * nt; t++) deg[tv(t) + 1] += 2;
  for (let i = 0; i < n; i++) deg[i + 1] += deg[i];
  const nb = new Int32Array(deg[n]), fill = deg.slice(0, n);
  for (let t = 0; t < nt; t++) for (let e = 0; e < 3; e++) {
    const a = tv(3 * t + e);
    nb[fill[a]++] = tv(3 * t + (e + 1) % 3); nb[fill[a]++] = tv(3 * t + (e + 2) % 3);
  }
  const r2 = new Float32Array(n);
  for (let it = 0; it < iters; it++) {
    for (let i = 0; i < n; i++) {
      if (!W[i]) { r2[i] = r[i]; continue; }
      let sum = 0, k = 0;
      for (let j = deg[i]; j < deg[i + 1]; j++) if (u[nb[j]]) { sum += r[nb[j]]; k++; }
      r2[i] = k ? r[i] + 0.5 * W[i] * (sum / k - r[i]) : r[i];
    }
    r.set(r2);
  }
  const Minv = M.clone().invert(), out = new Float32Array(3 * n), v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    if (u[i]) v.copy(shaft).multiplyScalar(sd[i]).add(cen(Math.floor(sd[i] / BIN))).addScaledVector(u[i], r[i]).applyMatrix4(Minv);
    else v.copy(q[i]).applyMatrix4(Minv);
    out[3 * i] = v.x; out[3 * i + 1] = v.y; out[3 * i + 2] = v.z;
  }
  // light polish (Taubin: smooths small wrinkles without shrinking)
  const D = new Float32Array(3 * n);
  const pass = f => {
    for (let i = 0; i < n; i++) {
      D[3 * i] = D[3 * i + 1] = D[3 * i + 2] = 0;
      const k0 = deg[i], k = deg[i + 1] - k0;
      if (!W[i] || !k) continue;
      let x = 0, y = 0, z = 0;
      for (let j = k0; j < k0 + k; j++) { const o = 3 * nb[j]; x += out[o]; y += out[o + 1]; z += out[o + 2]; }
      const c = f * W[i];
      D[3 * i] = c * (x / k - out[3 * i]); D[3 * i + 1] = c * (y / k - out[3 * i + 1]); D[3 * i + 2] = c * (z / k - out[3 * i + 2]);
    }
    for (let i = 0; i < 3 * n; i++) out[i] += D[i];
  };
  for (let it = 0; it < 60; it++) { pass(0.5); pass(-0.53); }
  geo.setAttribute('position', new THREE.BufferAttribute(out, 3));   // decimals (CT skin is stored as whole numbers)
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
}

// Buttock/hip rounding: the scan lay on the table, so the right hip/buttock bulges down in lumpy rolls with creases.
// Like smoothSkin, but around the body's long axis: in 10 mm slices each outer-side / back point keeps its level and
// direction from the slice centre; only its distance (radius) is averaged with its neighbours. wFn(q) = 0..1.
function roundButtock(geo, M, wFn, iters = 300) {
  const pos = geo.attributes.position, n = pos.count, q = [], W = new Float32Array(n), F = new Float32Array(n), BIN = 10;
  const bins = new Map();
  for (let i = 0; i < n; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(M);
    q.push(v); W[i] = v.x < -15 ? wFn(v) : 0;
    if (W[i] > 0.001) {
      const b = Math.floor(v.z / BIN), e = bins.get(b) || { x: 0, y: 0, k: 0 };
      e.x += v.x; e.y += v.y; e.k++; bins.set(b, e);
    }
  }
  const cen = z => {   // slice centre, averaged over ±3 slices
    const b0 = Math.floor(z / BIN); let x = 0, y = 0, k = 0;
    for (let d = -3; d <= 3; d++) { const e = bins.get(b0 + d); if (e) { x += e.x; y += e.y; k += e.k; } }
    return k ? [x / k, y / k] : null;
  };
  const r = new Float32Array(n), ux = new Float32Array(n), uy = new Float32Array(n), C = [], ok = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    C.push(null); if (W[i] <= 0.001) continue;
    const c = cen(q[i].z); if (!c) continue;
    const dx = q[i].x - c[0], dy = q[i].y - c[1]; r[i] = Math.hypot(dx, dy); if (r[i] < 1) continue;
    ux[i] = dx / r[i]; uy[i] = dy / r[i]; C[i] = c; ok[i] = 1;
    F[i] = W[i] * smoothstep(0.3, -0.2, ux[i]) * smoothstep(0.4, -0.1, uy[i]);   // outer side and back only
  }
  const idx = geo.index ? geo.index.array : null, nt = (idx ? idx.length : n) / 3, tv = t => (idx ? idx[t] : t);
  const nb = Array.from({ length: n }, () => []);
  for (let t = 0; t < nt; t++) for (let e = 0; e < 3; e++) nb[tv(3 * t + e)].push(tv(3 * t + (e + 1) % 3), tv(3 * t + (e + 2) % 3));
  const act = []; for (let i = 0; i < n; i++) if (F[i] > 0.001) act.push(i);
  const r2 = new Float32Array(n);
  for (let it = 0; it < iters; it++) {
    r2.set(r);
    for (const i of act) {
      let s = 0, k = 0; for (const j of nb[i]) if (ok[j]) { s += r[j]; k++; }
      if (k) r2[i] = r[i] + 0.5 * F[i] * (s / k - r[i]);
    }
    r.set(r2);
  }
  const Minv = M.clone().invert(), out = new Float32Array(3 * n), v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    if (F[i] > 0.001) v.set(C[i][0] + ux[i] * r[i], C[i][1] + uy[i] * r[i], q[i].z); else v.copy(q[i]);
    v.applyMatrix4(Minv); out[3 * i] = v.x; out[3 * i + 1] = v.y; out[3 * i + 2] = v.z;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(out, 3));
}

// The scanned right foot is turned out ~22°. A traction boot holds it straight, so turn the foot skin
// (ankle down, blended over the ankle) back in about the leg axis (x0, y0). M: mesh -> patient frame.
function straightenFoot(geo, M, x0, y0, z0, z1, ang) {
  const pos = geo.attributes.position, Minv = M.clone().invert(), v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(M);
    if (v.x > -20) continue;
    const t = smoothstep(z0, z1, v.z);
    if (t <= 0) continue;
    const a = -ang * t, c = Math.cos(a), sn = Math.sin(a), dx = v.x - x0, dy = v.y - y0;
    v.x = x0 + c * dx - sn * dy; v.y = y0 + sn * dx + c * dy;
    v.applyMatrix4(Minv);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
}

// Groin/pelvis polish: the scan has deep folds and lumps here. Plain Taubin smoothing of the positions
// (both sides), weight wFn(q) = 0..1 in the patient frame. Many passes = larger lumps go, little shrinking.
function polishSkin(geo, M, wFn, iters = 500) {
  const pos = geo.attributes.position, n = pos.count, W = new Float32Array(n), out = new Float32Array(3 * n);
  const v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(M);
    W[i] = wFn(v); out[3 * i] = v.x; out[3 * i + 1] = v.y; out[3 * i + 2] = v.z;
  }
  const idx = geo.index ? geo.index.array : null, nt = (idx ? idx.length : n) / 3, tv = t => (idx ? idx[t] : t);
  const deg = new Int32Array(n + 1);
  for (let t = 0; t < 3 * nt; t++) deg[tv(t) + 1] += 2;
  for (let i = 0; i < n; i++) deg[i + 1] += deg[i];
  const nb = new Int32Array(deg[n]), fill = deg.slice(0, n);
  for (let t = 0; t < nt; t++) for (let e = 0; e < 3; e++) {
    const a = tv(3 * t + e);
    nb[fill[a]++] = tv(3 * t + (e + 1) % 3); nb[fill[a]++] = tv(3 * t + (e + 2) % 3);
  }
  const D = new Float32Array(3 * n), act = [];
  for (let i = 0; i < n; i++) if (W[i] > 0.001 && deg[i + 1] > deg[i]) act.push(i);   // only the groin area is worked on
  const pass = f => {
    for (const i of act) {
      const k0 = deg[i], k = deg[i + 1] - k0;
      let x = 0, y = 0, z = 0;
      for (let j = k0; j < k0 + k; j++) { const o = 3 * nb[j]; x += out[o]; y += out[o + 1]; z += out[o + 2]; }
      const c = f * W[i];
      D[3 * i] = c * (x / k - out[3 * i]); D[3 * i + 1] = c * (y / k - out[3 * i + 1]); D[3 * i + 2] = c * (z / k - out[3 * i + 2]);
    }
    for (const i of act) { out[3 * i] += D[3 * i]; out[3 * i + 1] += D[3 * i + 1]; out[3 * i + 2] += D[3 * i + 2]; }
  };
  for (let it = 0; it < iters; it++) { pass(0.5); pass(-0.53); }
  const Minv = M.clone().invert();
  for (let i = 0; i < n; i++) {
    v.set(out[3 * i], out[3 * i + 1], out[3 * i + 2]).applyMatrix4(Minv);
    out[3 * i] = v.x; out[3 * i + 1] = v.y; out[3 * i + 2] = v.z;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(out, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
}

export function strainColor(e, out = new THREE.Color()) {
  if (e <= 0) return out.copy(SLACK);
  const t = Math.min(1, e / 0.15);         // 0 = just taut (green) ... 15 % stretch = red
  return out.setHSL(0.33 * (1 - t), 0.85, 0.5);
}

export class FractureView {
  constructor(patient, sim) {
    this.patient = patient;
    this.sim = sim;
    const L = sim.meta.landmarks;
    this.P = new THREE.Group();
    this.D = new THREE.Group();
    for (const g of [this.P, this.D]) { g.matrixAutoUpdate = false; patient.local.add(g); }
    patient.local.updateMatrixWorld(true);
    this.P.attach(patient.parts.femur_prox);
    this.D.attach(patient.parts.femur_dist);
    this.D.attach(patient.parts.legbones_op);
    // foot bones straight in the boot too (same turn as the foot skin in setupSkin)
    const lb = patient.meshes.legbones_op, hl = sim.heel;
    if (lb) {
      patient.local.updateMatrixWorld(true);
      const Mb = patient.local.matrixWorld.clone().invert().multiply(lb.matrixWorld);
      straightenFoot(lb.geometry, Mb, hl.x + 23, hl.y, hl.z - 140, hl.z - 60, 0.38);
    }
    this.steel = new THREE.MeshStandardMaterial({ color: 0xc9d1d6, metalness: 0.85, roughness: 0.25 });
    this.buildPin(L);
    this.buildBoot();
    this.buildMuscles();
    this.setupSkin();
    this.mP = new THREE.Matrix4();
    this.mD = new THREE.Matrix4();
    this.update();
  }

  buildPin(L) {
    const s = this.sim;
    const tip = s.H.clone().addScaledVector(s.neckLat, L.headRadius * 0.9);
    const dir = new THREE.Vector3(-0.25, 1, -0.1).normalize(); // out through the anterior skin
    const len = 175;
    const g = new THREE.Group();
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.5, len, 12), this.steel);
    rod.position.copy(tip).addScaledVector(dir, len / 2);
    rod.quaternion.setFromUnitVectors(UPV, dir);
    const chuck = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 34, 16), this.steel);
    chuck.position.copy(tip).addScaledVector(dir, len - 12);
    chuck.quaternion.copy(rod.quaternion);
    const barDir = new THREE.Vector3(0, 0, 1).addScaledVector(dir, -dir.z).normalize();
    this.pinGrip = new THREE.MeshStandardMaterial({ color: 0x2d6fb0, roughness: 0.5 });
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 110, 16), this.pinGrip);
    bar.position.copy(tip).addScaledVector(dir, len + 4);
    bar.quaternion.setFromUnitVectors(UPV, barDir);
    g.add(rod, chuck, bar);
    this.P.add(g);
    this.pinHandle = bar.position.clone(); // rest-frame grab point
    // steel parts that show on the X-ray (the T-handle is plastic)
    this.pinMetal = [
      { a: tip.clone(), b: tip.clone().addScaledVector(dir, len), r: 2.5 },
      { a: tip.clone().addScaledVector(dir, len - 29), b: tip.clone().addScaledVector(dir, len + 5), r: 9 },
    ];
    this.pin = g;
    g.visible = false; // the pin starts on the instrument tray
    this.pinEntry = tip.clone().addScaledVector(dir, 60); // about where it crosses the skin
  }

  buildBoot() {
    // padded traction boot over the foot (the foot points distally and is cut by the scan edge; the boot covers it)
    const s = this.sim, f = s.foot, h = s.heel;
    this.bootMat = new THREE.MeshStandardMaterial({ color: 0x3a3e42, roughness: 0.55 });
    const strapMat = new THREE.MeshStandardMaterial({ color: 0x141618, roughness: 0.95, side: THREE.DoubleSide });
    const rimMat = new THREE.MeshStandardMaterial({ color: 0x4a4e52, roughness: 0.8 });
    const buckleMat = new THREE.MeshStandardMaterial({ color: 0xb4bcc2, roughness: 0.3, metalness: 0.8 });
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x3a3f44, roughness: 0.5, metalness: 0.6 });
    const g = new THREE.Group();
    // L-shaped boot: sleeve round the lower leg (along z), rounded heel bend, foot part standing up (+y);
    // sole faces the foot end (+z)
    // leg centre at the ankle is ~23 mm medial to the heel landmark; the foot is turned straight in setupSkin
    const x = h.x + 23, yb = h.y - 15, yt = f.y + 160, cyy = (yb + yt) / 2, sz = h.z + 48;
    const ya = h.y + 40, zf = h.z - 15, R = 75, r = 74, rl = 66;
    const add = (geo, mat, px, py, pz, rx = 0, parent = g) => {
      const m = new THREE.Mesh(geo, mat); m.position.set(px, py, pz); m.rotation.x = rx; parent.add(m); return m;
    };
    // foot part (open tube) with padded rim and a dark lining over the toes
    const footLen = yt - (ya + R);
    const box = add(new THREE.CylinderGeometry(r, r, footLen, 32, 1, true), this.bootMat, x, ya + R + footLen / 2, zf);
    add(new THREE.TorusGeometry(r, 9, 10, 32), rimMat, x, yt, zf, Math.PI / 2);
    add(new THREE.CircleGeometry(r, 32), strapMat, x, yt - 2, zf, -Math.PI / 2);
    // heel bend: quarter torus from the leg sleeve to the foot part
    const bend = new THREE.Group();
    bend.position.set(x, ya + R, zf - R);
    bend.rotation.y = -Math.PI / 2;
    add(new THREE.TorusGeometry(R, r, 16, 32, Math.PI / 2), this.bootMat, 0, 0, 0, 0, bend).rotation.z = -Math.PI / 2;
    g.add(bend);
    // leg sleeve with padded rim at its open end
    const legLen = 120;
    add(new THREE.CylinderGeometry(rl, r, legLen, 32, 1, true), this.bootMat, x, ya, zf - R - legLen / 2, -Math.PI / 2);
    add(new THREE.TorusGeometry(rl, 9, 10, 32), rimMat, x, ya, zf - R - legLen);
    // padding between the shell and the sole plate (hides the toes)
    add(new THREE.CapsuleGeometry(60, yt - yb - 150, 6, 16), this.bootMat, x, cyy + 2, (zf + sz) / 2).scale.set(1.5, 1, 0.85);
    // flat Velcro straps with metal D-rings on the outer side
    const strap = (px, py, pz, rx, rad) => {
      add(new THREE.CylinderGeometry(rad + 4, rad + 4, 40, 40, 1, true), strapMat, px, py, pz, rx);
      const ring = add(new THREE.TorusGeometry(9, 2.2, 8, 16), buckleMat, px - rad - 5, py, pz, rx);
      ring.rotation.y = Math.PI / 2;
    };
    strap(x, ya + R + footLen * 0.35, zf, 0, r);
    strap(x, ya + R + footLen * 0.75, zf, 0, r);
    strap(x, ya, zf - R - legLen * 0.45, Math.PI / 2, (r + rl) / 2);
    // diagonal strap over the ankle (middle of the bend)
    const c45 = Math.SQRT1_2 * R;
    strap(x, ya + R - c45, zf - R + c45, Math.PI / 4, r);
    // sole plate + traction bar out of its lower part + clamp block (all move with the foot)
    add(new THREE.BoxGeometry(135, yt - yb + 20, 12), frameMat, x, cyy, sz);
    // shell + sole plate in one group about the leg axis (tilt it here if the foot is turned)
    const shell = new THREE.Group();
    shell.position.set(x, ya, 0);
    shell.rotation.z = 0; // straight, like a real boot (the foot skin is turned straight in setupSkin)
    for (const c of [...g.children]) { c.position.x -= x; c.position.y -= ya; shell.add(c); }
    g.add(shell);
    shell.updateMatrix();
    add(new THREE.BoxGeometry(60, 40, 30), frameMat, x, yb + 60, sz + 20);
    add(new THREE.CylinderGeometry(11, 11, 150, 12), frameMat, x, yb + 60, sz + 100, Math.PI / 2);
    add(new THREE.BoxGeometry(40, 46, 40), this.steel, x, yb + 60, sz + 170);
    add(new THREE.CylinderGeometry(9, 9, 34, 12), buckleMat, x - 34, yb + 60, sz + 170).rotation.z = Math.PI / 2;
    this.clampRest = new THREE.Vector3(x, yb + 60, sz + 170);
    this.buildTractionFrame(frameMat, buckleMat);
    this.D.add(g);
    this.footHandle = box.position.clone().applyMatrix4(shell.matrix);
    this.boot = g;
  }

  // fixed-height traction frame: upright post under the clamp, leg spar from a pivot near the
  // perineal post, caster leg to the floor. Re-placed each update so it follows the foot.
  buildTractionFrame(frameMat, knobMat) {
    const b = this.patient.meta.body;
    this.sparY = b.tableY - 170;
    this.floorY = b.tableY - TABLE_TOP * 1000;
    this.sparPivot = new THREE.Vector3(this.clampRest.x * 0.6, this.sparY, 150);
    const g = new THREE.Group();
    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    const unitCyl = new THREE.CylinderGeometry(1, 1, 1, 12);
    this.tPost = new THREE.Mesh(unitCyl, this.steel);
    this.tSlide = new THREE.Mesh(new THREE.BoxGeometry(46, 40, 46), this.steel);
    this.tKnob = new THREE.Mesh(new THREE.CylinderGeometry(10, 14, 30, 12), knobMat);
    this.tSpar = new THREE.Mesh(unitBox, frameMat);
    this.tLeg = new THREE.Mesh(unitCyl, this.steel);
    this.tWheel = new THREE.Mesh(new THREE.CylinderGeometry(35, 35, 30, 16), frameMat);
    this.tPivot = new THREE.Mesh(new THREE.CylinderGeometry(35, 35, 60, 16), frameMat);
    this.tPivot.position.copy(this.sparPivot);
    g.add(this.tPost, this.tSlide, this.tKnob, this.tSpar, this.tLeg, this.tWheel, this.tPivot);
    this.patient.local.add(g);
  }

  updateTractionFrame() {
    const c = this.tmpC || (this.tmpC = new THREE.Vector3());
    c.copy(this.clampRest).applyMatrix4(this.mD);
    const sy = this.sparY, top = c.y + 30;
    this.tPost.position.set(c.x, (sy + top) / 2, c.z);
    this.tPost.scale.set(13, top - sy, 13);
    this.tSlide.position.set(c.x, sy + 30, c.z);
    this.tKnob.position.set(c.x, sy + 30, c.z + 38);
    this.tKnob.rotation.x = Math.PI / 2;
    // spar from the pivot to just past the post
    const p = this.sparPivot, dx = c.x - p.x, dz = c.z + 40 - p.z, L = Math.hypot(dx, dz);
    this.tSpar.position.set((p.x + c.x) / 2, sy, (p.z + c.z + 40) / 2);
    this.tSpar.rotation.set(0, Math.atan2(dx, dz), 0);
    this.tSpar.scale.set(55, 40, L);
    // caster leg under the spar end
    this.tLeg.position.set(c.x, (sy + this.floorY + 35) / 2, c.z + 20);
    this.tLeg.scale.set(18, sy - this.floorY - 35, 18);
    this.tWheel.position.set(c.x, this.floorY + 35, c.z + 20);
    this.tWheel.rotation.z = Math.PI / 2;
  }

  buildMuscles() {
    this.lineGroup = new THREE.Group();
    this.patient.local.add(this.lineGroup);
    const geo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true);
    geo.translate(0, 0.5, 0);
    const dot = new THREE.SphereGeometry(1, 10, 8);
    this.lineMeshes = this.sim.lines.map(l => {
      const mat = new THREE.MeshBasicMaterial({ color: SLACK });
      const m = new THREE.Mesh(geo, mat);
      const a = new THREE.Mesh(dot, mat);
      const b = new THREE.Mesh(dot, mat);
      a.scale.setScalar(4.5); b.scale.setScalar(4.5);
      a.position.copy(l.origin);
      this.lineGroup.add(m, a, b);
      return { line: l, mesh: m, end: b, mat };
    });
  }

  setupSkin() {
    const f = this.patient.fadeables.find(x => x.name === 'skin');
    if (!f) return;
    const mesh = f.mesh, s = this.sim;
    mesh.frustumCulled = false;
    f.pre.frustumCulled = false;
    this.patient.local.updateMatrixWorld(true);
    this.Mq = new THREE.Matrix4().copy(this.patient.local.matrixWorld).invert().multiply(mesh.matrixWorld);
    this.MqInv = this.Mq.clone().invert();
    let pos = mesh.geometry.attributes.position;
    const w = new Float32Array(pos.count);
    const v = new THREE.Vector3();
    const sLT = s.attach.lt.clone().sub(s.H).dot(s.shaft);
    // smooth the skin from the hip down to just above the knee (right side only); knee and leg stay as scanned
    const sKnee = new THREE.Vector3().fromArray(s.meta.landmarks.kneeCenter).sub(s.H).dot(s.shaft);
    smoothSkin(mesh.geometry, this.Mq, s.H, s.shaft, sLT,
      (q, sd) => smoothstep(sLT - 220, sLT - 120, sd) * smoothstep(sKnee - 40, sKnee - 120, sd) * smoothstep(40, -10, q.x));
    // round out the lumpy buttock/hip (right side, iliac crest to upper thigh), then polish groin,
    roundButtock(mesh.geometry, this.Mq, q => smoothstep(-200, -140, q.z) * smoothstep(300, 180, q.z));
    // then polish groin, hip and lower belly (both sides): z = patient inferior, 0 = level of the hip centres
    polishSkin(mesh.geometry, this.Mq, q => smoothstep(-200, -120, q.z) * smoothstep(sLT + 180, sLT + 60, q.z));
    // foot straight up in the boot (boot in buildBoot is straight)
    const hl = s.heel;
    straightenFoot(mesh.geometry, this.Mq, hl.x + 23, hl.y, hl.z - 140, hl.z - 60, 0.38);
    pos = mesh.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(this.Mq);
      const sd = v.clone().sub(s.H).dot(s.shaft);
      w[i] = smoothstep(sLT - 25, sLT + 100, sd) * smoothstep(20, -30, v.x);
    }
    mesh.geometry.setAttribute('aW', new THREE.BufferAttribute(w, 1));
    this.uDef = { value: new THREE.Matrix4() };
    const inject = mat => {
      mat.onBeforeCompile = sh => {
        sh.uniforms.uDef = this.uDef;
        sh.vertexShader = 'attribute float aW;\nuniform mat4 uDef;\n' + sh.vertexShader
          .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n  objectNormal = normalize(mix(objectNormal, mat3(uDef) * objectNormal, aW));')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed = mix(transformed, (uDef * vec4(transformed, 1.0)).xyz, aW);');
      };
      mat.needsUpdate = true;
    };
    inject(f.pre.material);
    // skin look: soft blotches + faint veins from 3D noise on the rest-pose position (no UVs, no textures)
    this.uMq = { value: this.Mq.clone() };
    const mat = mesh.material;
    mat.color.setHex(0xd09a80);
    mat.roughness = 0.55;
    mat.onBeforeCompile = sh => {
      sh.uniforms.uDef = this.uDef;
      sh.uniforms.uMq = this.uMq;
      sh.vertexShader = 'attribute float aW;\nuniform mat4 uDef;\nuniform mat4 uMq;\nvarying vec3 vSkP;\n' + sh.vertexShader
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n  objectNormal = normalize(mix(objectNormal, mat3(uDef) * objectNormal, aW));')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vSkP = (uMq * vec4(position, 1.0)).xyz;\n  transformed = mix(transformed, (uDef * vec4(transformed, 1.0)).xyz, aW);');
      sh.fragmentShader = 'varying vec3 vSkP;\n' + SKIN_NOISE + sh.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
  float bl = skNoise(vSkP * 0.025) * 0.6 + skNoise(vSkP * 0.08) * 0.4;
  float vn = 1.0 - smoothstep(0.0, 0.05, abs(skNoise(vSkP * 0.018 + 7.0) - 0.5));
  diffuseColor.rgb *= mix(vec3(0.93, 0.88, 0.88), vec3(1.05, 1.0, 0.97), bl);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.82, 0.84, 0.98), vn * 0.45);`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor *= 0.9 + 0.2 * bl;');
    };
    mat.needsUpdate = true;
  }

  setMusclesVisible(v) { this.lineGroup.visible = v; }

  /** world position of a rest-frame point on a fragment */
  worldPoint(body, p, out = new THREE.Vector3()) {
    out.copy(p).applyMatrix4(body === 'P' ? this.mP : this.mD);
    return this.patient.toWorld(out, out);
  }

  update() {
    const s = this.sim;
    s.matrixP(this.mP);
    s.matrixD(this.mD);
    this.P.matrix.copy(this.mP);
    this.D.matrix.copy(this.mD);
    this.P.matrixWorldNeedsUpdate = true;
    this.D.matrixWorldNeedsUpdate = true;
    if (this.tPost) this.updateTractionFrame();
    if (this.uDef) this.uDef.value.copy(this.MqInv).multiply(this.mD).multiply(this.Mq);
    if (this.lineGroup.visible) {
      const d = new THREE.Vector3();
      for (const lm of this.lineMeshes) {
        const l = lm.line;
        d.copy(l.x).sub(l.origin);
        const len = d.length();
        lm.mesh.position.copy(l.origin);
        lm.mesh.quaternion.setFromUnitVectors(UPV, d.divideScalar(len));
        lm.mesh.scale.set(2.6, len, 2.6);
        lm.end.position.copy(l.x);
        strainColor(l.strain, lm.mat.color);
      }
    }
  }

  setHighlight(name, on) {
    const mat = name === 'foot' ? this.bootMat : this.pinGrip;
    mat.emissive.setHex(on ? 0x335533 : 0x000000);
  }
}
