// Shows the physics: fragment meshes, Schanz pin, traction boot, muscle lines (coloured by stretch)
// and a skin that follows the leg. Everything here lives in the patient frame (mm).
import * as THREE from 'three';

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
    this.bootMat = new THREE.MeshStandardMaterial({ color: 0x1e2226, roughness: 0.85 });
    const strapMat = new THREE.MeshStandardMaterial({ color: 0x2c3237, roughness: 0.95 });
    const buckleMat = new THREE.MeshStandardMaterial({ color: 0x8d969c, roughness: 0.4, metalness: 0.5 });
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x3a3f44, roughness: 0.5, metalness: 0.6 });
    const g = new THREE.Group();
    // foot points up (+y), sole faces the foot end (+z); heel at h, forefoot towards f and beyond
    const x = f.x, yb = h.y - 15, yt = f.y + 160, cyy = (yb + yt) / 2, zc = h.z - 10, sz = h.z + 48;
    const add = (geo, mat, px, py, pz, rx = 0) => {
      const m = new THREE.Mesh(geo, mat); m.position.set(px, py, pz); m.rotation.x = rx; g.add(m); return m;
    };
    // rounded padded shell standing up along the foot
    const box = add(new THREE.CapsuleGeometry(68, yt - yb - 136, 6, 16), this.bootMat, x, cyy, zc + 4);
    box.scale.x = 1.08;
    // padding that fills the gap between the shell and the sole plate (covers the toes)
    add(new THREE.BoxGeometry(175, yt - yb - 40, sz - zc + 6), this.bootMat, x, cyy + 10, (zc + sz) / 2);
    // ankle cuff round the lower leg, soft rim at its top
    add(new THREE.CylinderGeometry(64, 60, 90, 20, 1, true), this.bootMat, x, h.y + 40, zc - 60, Math.PI / 2);
    add(new THREE.TorusGeometry(62, 8, 8, 24), this.bootMat, x, h.y + 40, zc - 105);
    // heel cup
    add(new THREE.SphereGeometry(55, 14, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), this.bootMat, x, yb + 50, zc);
    // Velcro straps with buckles: two across the foot, one round the ankle
    for (const dy of [0.45, 0.75]) {
      const y = yb + dy * (yt - yb);
      add(new THREE.TorusGeometry(71, 8, 6, 28), strapMat, x, y, zc, Math.PI / 2).scale.set(1, 1, 1.5);
      add(new THREE.BoxGeometry(26, 20, 12), buckleMat, x - 74, y, zc - 10);
    }
    add(new THREE.TorusGeometry(67, 8, 6, 28), strapMat, x, h.y + 40, zc - 60).scale.set(1, 1, 1.5);
    add(new THREE.BoxGeometry(12, 26, 20), buckleMat, x - 68, h.y + 40, zc - 60);
    // sole plate + clamp below it + traction bar to the table's traction unit
    add(new THREE.BoxGeometry(135, yt - yb + 20, 12), frameMat, x, cyy, sz);
    add(new THREE.BoxGeometry(24, 70, 24), this.steel, x, yb - 35, sz);
    add(new THREE.CylinderGeometry(18, 18, 44, 16), frameMat, x, yb - 80, sz);
    add(new THREE.CylinderGeometry(12, 12, 30, 12), buckleMat, x + 30, yb - 80, sz).rotation.z = Math.PI / 2;
    add(new THREE.CylinderGeometry(10, 10, 240, 12), this.steel, x, yb - 80, sz + 130, Math.PI / 2);
    this.D.add(g);
    this.footHandle = box.position.clone();
    this.boot = g;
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
    const pos = mesh.geometry.attributes.position;
    const w = new Float32Array(pos.count);
    const v = new THREE.Vector3();
    const sLT = s.attach.lt.clone().sub(s.H).dot(s.shaft);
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
