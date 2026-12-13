# Hip Fracture VR Trainer

A browser and Meta Quest 3 (WebXR) trainer for a trochanteric hip fracture: reduce the fracture, then place the DHS guidewire.
Built with three.js. No install, no build step. See [SPEC.md](SPEC.md) and [PROGRESS.md](PROGRESS.md).

**Live site (menu):** https://hakak01.github.io/hip-fracture-vr/
- VR trainer: https://hakak01.github.io/hip-fracture-vr/trainer.html
- Lateral malreduction viewer: https://hakak01.github.io/hip-fracture-vr/lateral-viewer/

Not for clinical use.

## Status
- Milestone 1 — done: operating room, CT bones and skin, skin switch and fade, left/right side, C-arm with AP and lateral images computed from the CT (DRR), Enter/Exit VR.
- Milestone 2 — done: AO 31A1 two-part pertrochanteric fracture cut from the CT (lesser trochanter on the distal fragment); muscle springs between CT-derived attachment points (gluteus medius, minimus and maximus, short external rotators, iliopsoas, adductors, hamstrings, quadriceps) plus gravity; fragments collide with friction; deformity comes from the forces; muscle lines coloured by stretch; hidden tuning panel; foot, Schanz pin, ball spike and bone lever (VR) or sliders (browser); Auto-reduce (good, leftover varus, posterior sag, gap).
- Milestone 3 — done: freely movable C-arm (orbit, tilt, wig-wag, up/down, head/foot, in/out) with images computed from its actual position; two monitor screens (AP | lateral); laser cross; X-ray foot pedal and shot counter; 135° DHS angle guide, 2.5 mm guidewire and power drill (drill in, withdraw completely, re-insert); bone-density drilling resistance, head perforation warning, wire holds the reduction; steel visible on fluoroscopy; scoring by tip-apex distance and Cleveland zone; C-arm beep, drill sound, controller vibration.
- Later: PFN entry point, AO 31A2 and 31A3, lumbar spine trainer.

## Controls
- **Phone / laptop:** drag to turn the view, pinch or scroll to zoom, two fingers to pan. Tabs at the bottom: *C-arm* (AP, Lateral, Modified lateral (AO axial) presets, ☢ X-ray at the current position, ▶ Live = continuous fluoroscopy until pressed again, Instant C-arm = presets jump with no swing, Biplane = every shot gives AP + Lateral (or AP + Mod lat; tap again to switch, third tap off) without moving the C-arm, works with Live too, sliders to move the C-arm), *Reduce* (foot, Schanz pin and push sliders), *Auto* (Auto-reduce, Restart fracture), *Wire* (angle guide, press-and-hold Drill / Withdraw, Score), *PFN* (entry wire sliders: insert at trochanter tip, shift, tilt; Remove), *View* (skin, muscles, side). Tap the X-ray thumbnails to enlarge them.
- **Quest 3:** tap *Enter VR*. Point at a button and pull the trigger. Squeeze the grip button on the boot (foot), the blue T-handle (Schanz pin) or a tool on the tray (ball spike, bone lever, angle guide, drill). PFN entry: take the orange T-handle wire from the tray and let go with its tip at the greater trochanter; it stays in the bone and shows on the X-ray (grab it again to move it; *Remove PFN entry wire* on the Reduction panel). Let go of the boot and it stays locked; let go of the pin and an assistant holds it. C-arm: grip the blue ring on the image intensifier to rotate it, the blue bar on its arm to move it; the A or X button is the X-ray pedal. *▶ LIVE*, *Instant C-arm* and *Biplane* are under the monitor screens. DHS: carry the angle guide to the lateral thigh (it snaps onto the cortex; slide it up/down and around the thigh), bring the drill's wire tip to the guide sleeve (it snaps on), then hold the trigger and push to drill, pull back to withdraw. Bones: grip the blue ring over the distal thigh to lift the pelvis + femur out and look at them; let go and they stay in the air; bring them back to the body and they snap into place. Left stick walks, right stick turns. *Exit VR* is on the C-arm & view panel.
- **MR tool calibration (Quest):** *Tool calib* on the C-arm & view panel. Pick Awl / PFN wire / DHS wire, the hand that holds the rod, diameter and length (awl: straight or curved). *Pivot*: tip in a dent, trigger, swirl 10 s. *Axis*: wire in a snug hole, trigger, slide in/out 5 s. *Fine-tune tool* / *Nudge bone*: tool-hand stick up/down = move 1 mm, other stick = turn 0.5°, B/Y = change axis, hold grip = 5 mm / 2°. Checks: *Touch test* (4 points on the femur prop), *Angle test* (straight edge then 135° edge), *Wobble test* (spin in a tube). *Track ON* shows the tool on the rod and on the X-rays; *Readout* shows entry point, AP angle, anteversion and TAD above the controller. Each tool and the bone nudge are saved on the headset.
- **Tuning panel (hidden):** tap the *Hip VR* title three times (or add `?tune` to the address). Muscle stiffness and rest length, soft-tissue settings, live neck–shaft angle, shortening, rotation, sag and anteromedial support. *Copy settings* copies the numbers so they can be sent back. Default values live in `js/muscles.js`. Starting deformity with the defaults: about 10° varus, 14 mm shortening, 11° external rotation, 9 mm posterior sag.

## CT data and credits
- CT (since Dec 2026, the same scan as the lateral viewer): **autoPET / FDG-PET-CT-Lesions**, patient PETCT_d3dac0d1cd (woman, 75 years), whole-body CT,
  1 mm slices every 0.7 mm, 0.86 mm pixels; no bone lesion, implant, fracture or severe arthritis at the hips. Measured: neck-shaft angle 130°.
  Gatidis S, Hepp T, Früh M, et al. *A whole-body FDG-PET/CT dataset with manually annotated tumor lesions.* Sci Data 2022;9:601.
  [doi:10.1038/s41597-022-01718-3](https://doi.org/10.1038/s41597-022-01718-3). Downloaded from the NCI Imaging Data Commons. Licence: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
  Bone masks: TotalSegmentator (Wasserthal J, et al. Radiol Artif Intell 2023;5(5):e230024).
  **Changes made:** resampled to 1.5 mm and cropped; vessel contrast and the PET-CT table removed; both legs straightened (the patient lay with a knee cushion:
  each hip turned about 14° and each knee about 32° about the joint centres, bone moved rigidly, soft tissue following the nearest bone);
  the scan ends 14 cm below the knee, so the rest of the lower leg and the foot (turned out 20°) are a simple added shape (not in the X-ray volume);
  bone and skin surfaces extracted and simplified; the left leg is shown lowered and draped; volume quantised for the X-ray simulation.
- Earlier versions (until Dec 2026) used TotalSegmentator dataset v2.0.1 case s0774 (doi:10.5281/zenodo.10047292, CC BY 4.0), whose femur had a neck-shaft angle of 118°.
- [three.js](https://threejs.org) r176 (MIT licence), in `lib/three/`.
- Tip-apex distance: Baumgaertner MR, Curtin SL, Lindskog DM, Keggi JM. *The value of the tip-apex distance in predicting failure of fixation of peritrochanteric fractures of the hip.* J Bone Joint Surg Am 1995;77(7):1058-64.
- Cleveland zones: Cleveland M, Bosworth DM, Thompson FR, Wilson HJ, Ishizuka T. *A ten-year analysis of intertrochanteric fractures of the femur.* J Bone Joint Surg Am 1959;41-A:1399-408.

## Files
- `index.html` — menu page with a button for each simulator.
- `trainer.html`, `css/`, `js/` — the VR trainer.
- `assets/ct/` — `anatomy.glb` (bone and skin meshes), `volume.bin.gz` (CT volume for the X-ray images), `fracture.bin.gz` (fragment distance fields and contact points), `meta.json` (landmarks, muscle attachments, fracture plane).
- `js/carm.js` (C-arm movements, laser), `js/dhs.js` (angle guide, guidewire, drill), `js/score.js` (TAD, Cleveland), `js/audio.js` (sounds),
- `js/physics.js` (fragments, contacts, holds), `js/muscles.js` (muscle and soft-tissue settings), `js/reduce.js` (sliders, Auto-reduce), `js/fracture.js` (fragment display, muscle lines, skin), `js/tools.js` (VR instruments), `js/toolcal.js` (MR tool calibration), `js/tuning.js` (hidden panel).
- `tools/` — rebuild `assets/ct/` (Python: numpy, scipy, nibabel, scikit-image, trimesh, fast-simplification, pydicom, idc-index, TotalSegmentator):
  1. `python ../lateral-viewer/tools/fetch_ct.py <work>`, then TotalSegmentator on `<work>/ct15.nii.gz` into `<work>/segmentations` with `--roi_subset femur_left femur_right hip_left hip_right sacrum vertebrae_L5 vertebrae_L4 vertebrae_L3 vertebrae_S1`.
  2. `python prep_crop.py <work> <case>`, `python prep_straighten.py <case>`, `python prep_extend.py <case>`.
  3. `python build_assets.py <case> <out> <tmp>`, then `gltfpack -i <tmp>/anatomy_raw.glb -o <out>/anatomy.glb -cc -kn -km`; copy `<out>/*` into `assets/ct/` and change `V` in `js/assets.js`.

Patient frame used in the data: millimetres, +x patient left, +y anterior, +z inferior, origin midway between the femoral head centres. The data is a right hip; a left hip is shown by mirroring.
