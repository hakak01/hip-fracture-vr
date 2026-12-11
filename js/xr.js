// WebXR: enter/exit VR, controllers and hands, laser pointers for panels, thumbstick movement.
import * as THREE from 'three';
import { XRControllerModelFactory } from 'three/addons/webxr/XRControllerModelFactory.js';
import { XRHandModelFactory } from 'three/addons/webxr/XRHandModelFactory.js';

export async function vrSupported() {
  try {
    return !!(navigator.xr && await navigator.xr.isSessionSupported('immersive-vr'));
  } catch (e) {
    return false;
  }
}

export async function arSupported() {
  try {
    return !!(navigator.xr && await navigator.xr.isSessionSupported('immersive-ar'));
  } catch (e) {
    return false;
  }
}

export class XRSystem {
  /**
   * @param renderer three.js renderer
   * @param rig Group that holds the camera; moved to walk/turn
   * @param camera the main camera (child of rig)
   * @param getPanels () => array of Panel objects that can be pointed at
   */
  constructor(renderer, rig, camera, getPanels, getGrabbables = () => [], getMovables = () => []) {
    this.renderer = renderer;
    this.rig = rig;
    this.camera = camera;
    this.getPanels = getPanels;
    this.getGrabbables = getGrabbables;
    this.getMovables = getMovables; // extra meshes that grip can move (userData.moveRoot = what moves)
    this.placing = null; // Vector3 (world table-top point) while waiting to touch the real table
    this.raycaster = new THREE.Raycaster();
    this.session = null;
    this.snapReady = [true, true];
    this.home = { position: new THREE.Vector3(), yaw: 0 };

    const cmf = new XRControllerModelFactory();
    const hmf = new XRHandModelFactory();
    const rayGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)]);
    const rayMat = new THREE.LineBasicMaterial({ color: 0x8fe3ff, transparent: true, opacity: 0.8 });
    const dotGeo = new THREE.SphereGeometry(0.006, 12, 8);
    const dotMat = new THREE.MeshBasicMaterial({ color: 0xffe08a });

    this.controllers = [0, 1].map(i => {
      const ctrl = renderer.xr.getController(i);
      const ray = new THREE.Line(rayGeo, rayMat);
      ray.scale.z = 1.5;
      ctrl.add(ray);
      const dot = new THREE.Mesh(dotGeo, dotMat);
      dot.visible = false;
      rig.add(dot);
      const grip = renderer.xr.getControllerGrip(i);
      const state = { ctrl, grip, ray, dot, source: null, hit: null, panel: null, held: null, heldBy: null, near: null, moving: null };
      ctrl.addEventListener('connected', e => { state.source = e.data; ray.visible = e.data.targetRayMode !== 'screen'; });
      ctrl.addEventListener('disconnected', () => { state.source = null; state.moving = null; this.leave(i, state); this.drop(state); });
      ctrl.addEventListener('selectstart', () => {
        if (state.held) return; // the trigger belongs to the object in the hand (e.g. the drill)
        if (this.placing && !state.hit) { this.placeAt(state); return; }
        if (this.toolcal && !state.hit && this.toolcal.onTrigger(state)) return;
        if (this.calib && this.calib.armed && !state.hit) { this.calib.start(state); return; }
        if (state.hit) state.hit.panel.pointerDown(i, state.hit.uv);
        else if (state.near) this.take(state, 'select');
      });
      ctrl.addEventListener('selectend', () => {
        if (state.panel) state.panel.pointerUp(i);
        if (state.heldBy === 'select') this.drop(state);
      });
      ctrl.addEventListener('squeezestart', () => {
        if (state.held || (this.toolcal && this.toolcal.mode)) return; // grip = coarse steps while nudging
        if (state.near) this.take(state, 'squeeze');
        else this.startMove(i, state);
      });
      ctrl.addEventListener('squeezeend', () => { if (state.heldBy === 'squeeze') this.drop(state); state.moving = null; });
      rig.add(ctrl);
      grip.add(cmf.createControllerModel(grip));
      rig.add(grip);
      const hand = renderer.xr.getHand(i);
      hand.add(hmf.createHandModel(hand, 'mesh'));
      rig.add(hand);
      return state;
    });

    renderer.xr.addEventListener('sessionstart', () => this.onStart && this.onStart());
    renderer.xr.addEventListener('sessionend', () => { this.session = null; this.onEnd && this.onEnd(); });
  }

  /** @param mode 'immersive-vr' (default) or 'immersive-ar' (passthrough) */
  async enter(mode = 'immersive-vr') {
    this.mode = mode;
    const session = await navigator.xr.requestSession(mode, {
      optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'],
    });
    this.renderer.xr.setReferenceSpaceType('local-floor');
    await this.renderer.xr.setSession(session);
    this.session = session;
  }

  exit() {
    if (this.session) this.session.end();
  }

  /** Where the user stands in VR, and which way they face. */
  setHome(position, yaw) {
    this.home.position.copy(position);
    this.home.yaw = yaw;
  }

  goHome() {
    this.rig.position.copy(this.home.position);
    this.rig.rotation.set(0, this.home.yaw, 0);
  }

  /** Grip while pointing at a menu or monitor: it sticks to the ray. Stick: up/down = farther/closer, left/right = size. */
  startMove(i, state) {
    const objs = [...this.getPanels().filter(p => p.mesh.visible).map(p => p.mesh), ...this.getMovables()];
    this.raycaster.setFromXRController(state.ctrl);
    const h = this.raycaster.intersectObjects(objs, false)[0];
    if (!h) return;
    const root = h.object.userData.moveRoot || h.object;
    state.ctrl.updateMatrixWorld();
    root.updateMatrixWorld();
    const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), sc = new THREE.Vector3();
    root.matrixWorld.decompose(pos, quat, sc);
    const m = new THREE.Matrix4().compose(pos, quat, new THREE.Vector3(1, 1, 1));
    state.moving = { root, offset: state.ctrl.matrixWorld.clone().invert().multiply(m) };
    this.leave(i, state);
    this.pulse(state, 0.3, 30);
  }

  updateMoves(dt) {
    const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), sc = new THREE.Vector3();
    for (const s of this.controllers) {
      const mv = s.moving;
      if (!mv || !s.source) continue;
      const gp = s.source.gamepad;
      if (gp && gp.axes.length >= 4) {
        const ax = gp.axes[2], ay = gp.axes[3];
        if (Math.abs(ay) > 0.2) {
          const t = new THREE.Vector3().setFromMatrixPosition(mv.offset);
          const d = t.length();
          const nd = THREE.MathUtils.clamp(d + ay * 1.2 * dt, 0.15, 5);
          if (d > 1e-3) mv.offset.setPosition(t.multiplyScalar(nd / d));
        }
        if (Math.abs(ax) > 0.2) {
          const k = THREE.MathUtils.clamp(mv.root.scale.x * (1 + ax * 1.2 * dt), 0.4, 4);
          mv.root.scale.setScalar(k);
        }
      }
      s.ctrl.updateMatrixWorld();
      const w = s.ctrl.matrixWorld.clone().multiply(mv.offset);
      if (mv.root.parent) { mv.root.parent.updateMatrixWorld(); w.premultiply(mv.root.parent.matrixWorld.clone().invert()); }
      w.decompose(pos, quat, sc);
      mv.root.position.copy(pos);
      mv.root.quaternion.copy(quat);
    }
  }

  /** MR: wait for a trigger press with the controller resting on the real table top. */
  startPlacing(tableTop, footDir) { this.placing = tableTop.clone(); this.placeFoot = footDir.clone(); }

  placeAt(state) {
    const target = this.placing;
    this.placing = null;
    const p = state.grip.position.clone(); // reference space (rig local)
    // turn so the controller's tip points the same way as the patient's feet
    const c = new THREE.Vector3(0, 0, -1).applyQuaternion(state.ctrl.quaternion);
    const yaw = Math.atan2(this.placeFoot.x, this.placeFoot.z) - Math.atan2(c.x, c.z);
    p.applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    this.rig.rotation.set(0, yaw, 0);
    this.rig.position.copy(target).sub(p);
    this.setHome(this.rig.position, yaw);
    this.pulse(state, 0.8, 120);
    if (this.onPlaced) this.onPlaced();
  }

  leave(i, state) {
    if (state.panel) state.panel.pointerLeave(i);
    state.panel = null;
    state.hit = null;
    state.dot.visible = false;
  }

  gripPose(state) {
    const g = state.grip;
    g.updateMatrixWorld();
    const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), sc = new THREE.Vector3();
    g.matrixWorld.decompose(pos, quat, sc);
    return { pos, quat };
  }

  take(state, by) {
    const g = state.near;
    if (!g) return;
    // one hand per object
    for (const o of this.controllers) if (o !== state && o.held === g) this.drop(o);
    state.held = g;
    state.heldBy = by;
    g.grab(this.gripPose(state), state);
    this.pulse(state, 0.4, 40);
  }

  drop(state) {
    if (!state.held) return;
    const g = state.held;
    state.held = null;
    state.heldBy = null;
    g.release();
  }

  /** controller vibration (intensity 0..1, duration ms) */
  pulse(state, intensity, ms) {
    const gp = state && state.source && state.source.gamepad;
    if (!gp || !gp.hapticActuators || !gp.hapticActuators[0]) return;
    try { gp.hapticActuators[0].pulse(Math.min(1, intensity), ms); } catch (e) { /* no haptics */ }
  }

  /** trigger value of a controller (1 for a pinching hand) */
  trigger(state) {
    const gp = state && state.source && state.source.gamepad;
    if (!gp) return state && state.heldBy === 'select' ? 1 : 0;
    return gp.buttons[0] ? gp.buttons[0].value : 0;
  }

  /** A / X button = X-ray foot pedal */
  checkPedal() {
    for (const s of this.controllers) {
      const gp = s.source && s.source.gamepad;
      const down = !!(gp && gp.buttons[4] && gp.buttons[4].pressed);
      if (down && !s.pedal && this.onPedal) this.onPedal();
      s.pedal = down;
    }
  }

  updateGrabs() {
    const grabs = this.getGrabbables();
    const wp = new THREE.Vector3();
    for (const s of this.controllers) {
      if (!s.source) continue;
      const pose = this.gripPose(s);
      if (s.held) { s.held.move(pose, s); continue; }
      let best = null, bd = 1e9;
      for (const g of grabs) {
        const d = g.worldPos(wp).distanceTo(pose.pos);
        if (d < g.radius && d < bd) { bd = d; best = g; }
      }
      if (s.near !== best) {
        if (s.near) s.near.highlight(false);
        if (best) best.highlight(true);
        s.near = best;
      }
    }
  }

  update(dt) {
    this.checkPedal();
    this.updateGrabs();
    const panels = this.getPanels().filter(p => p.mesh.visible);
    const meshes = panels.map(p => p.mesh);
    this.controllers.forEach((s, i) => {
      if (!s.source) return;
      s.ray.visible = !s.held && s.source.targetRayMode !== 'screen';
      if (s.held || s.moving) { if (s.panel) this.leave(i, s); return; }
      this.raycaster.setFromXRController(s.ctrl);
      const hits = this.raycaster.intersectObjects(meshes, false);
      const h = hits[0];
      if (h) {
        const panel = h.object.userData.panel;
        if (s.panel && s.panel !== panel) s.panel.pointerLeave(i);
        s.panel = panel;
        s.hit = { panel, uv: h.uv };
        panel.pointerMove(i, h.uv);
        s.ray.scale.z = h.distance;
        s.dot.visible = true;
        s.dot.position.copy(h.point);
        this.rig.worldToLocal(s.dot.position);
      } else {
        if (s.panel) this.leave(i, s);
        s.ray.scale.z = 1.5;
      }
    });
    this.updateMoves(dt);
    if (this.calib) this.calib.update(dt);
    if (this.toolcal) this.toolcal.update(dt);
    if (this.mode !== 'immersive-ar' && !(this.toolcal && this.toolcal.mode)) this.locomotion(dt); // MR: walk for real, keep the patient on the real table
  }

  locomotion(dt) {
    for (const s of this.controllers) {
      const src = s.source;
      if (!src || !src.gamepad || src.gamepad.axes.length < 4 || s.moving) continue;
      const ax = src.gamepad.axes[2], ay = src.gamepad.axes[3];
      if (src.handedness === 'left') {
        if (Math.abs(ax) + Math.abs(ay) < 0.15) continue;
        const fwd = new THREE.Vector3();
        this.camera.getWorldDirection(fwd);
        fwd.y = 0; fwd.normalize();
        const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
        const speed = 1.2 * dt;
        this.rig.position.addScaledVector(fwd, -ay * speed).addScaledVector(right, ax * speed);
      } else if (src.handedness === 'right') {
        const k = 1;
        if (Math.abs(ax) > 0.7 && this.snapReady[k]) {
          this.snapReady[k] = false;
          this.snapTurn(ax > 0 ? -Math.PI / 6 : Math.PI / 6);
        } else if (Math.abs(ax) < 0.3) {
          this.snapReady[k] = true;
        }
      }
    }
  }

  snapTurn(angle) {
    const head = new THREE.Vector3();
    this.camera.getWorldPosition(head);
    const p = this.rig.position.clone().sub(head).applyAxisAngle(new THREE.Vector3(0, 1, 0), angle).add(head);
    this.rig.position.copy(p);
    this.rig.rotation.y += angle;
  }
}
