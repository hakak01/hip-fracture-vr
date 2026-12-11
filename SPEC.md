# Hip Fracture VR Trainer — Spec

## About me
Orthopaedic surgeon, no programming experience. Phone and Meta Quest 3 only, no laptop.
Simple English, short replies, tell me exactly what to tap.

## Goal
Realistic VR trainer for a trochanteric fracture: reduce it, then place the DHS guidewire.

## Platform
- One web app (three.js + WebXR) on GitHub Pages (public repo hakak01/hip-fracture-vr).
- Works in phone/laptop browser (touch/mouse) and on Quest 3 (Enter VR / Exit VR).
- Runs smoothly on Quest 3 standalone. Keep downloads small.
- Finished work goes to main so Pages updates.

## Anatomy
- One real open-licence CT (now autoPET PETCT_d3dac0d1cd, CC BY 4.0; neck-shaft angle 130°).
  Ask me before changing the CT.
- Pelvis, femur and skin from that CT. Skin on/off + fade. Left/right choice (mirror).

## C-arm
- Monitor with AP, lateral and 30° oblique; images are DRRs from the CT.
- Each fragment's bone moves in the images. C-arm can be moved freely.

## Fracture and physics
- AO 31A1 two-part fracture; lesser trochanter on the distal fragment.
- Muscles are springs between real attachments, plus gravity. Rigid fragments, no
  pass-through. Deformity comes from forces, not a script.
- Muscle lines coloured by stretch. Hidden tuning panel (stiffness, rest length) so I can
  say "too much varus" and you adjust `js/muscles.js`.

## Controls
- VR: grab foot (traction, rotation, ab/adduction), Schanz pin, ball spike, bone lever.
- Browser: on-screen sliders that do the same.
- Auto-reduce: good, or a mistake (leftover varus, posterior sag, gap).

## Guidewire
- DHS guidewire with 135° angle guide; drill in, withdraw fully, re-insert.
- Check on AP and lateral. Score TAD (aim < 25 mm) and Cleveland zone.

## MR tool calibration
- Three tool profiles (PFN awl straight/curved, PFN 3.2 mm wire, DHS wire Ø editable): tip (mm), pitch/yaw/roll, length, Ø, hand; localStorage per tool, reset to default.
- Manual fine-tune (sticks, B/Y axis, grip = coarse), pivot (tip, RMS ≤ 3 mm), axis (slide in hole, line fit).
- Checks: touch test, angle test (135°), wobble test, live readout. Bone nudge (MR only), saved separately.
- Tracked tool shows on AP/lateral X-rays. No change to reduction / C-arm outside this.

## Later (not now)
PFN entry point, AO 31A2 and 31A3, then a separate lumbar spine trainer.
