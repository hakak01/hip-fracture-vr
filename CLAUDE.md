# Session start
@SPEC.md
@PROGRESS.md
I clear the chat after every message. These files are your memory.
I work only from my phone and Quest 3. Simple English, short replies,
tell me exactly what to tap.

# After every build or code change (always)
- Update PROGRESS.md (Done, Current task, Known bugs, Next step).
  Keep it under 60 lines; squeeze old items into one line.
- Update CLAUDE.md only if files or structure changed.
- Commit and push to main so GitHub Pages updates.
- End with: "Pushed. Files updated. Safe to /clear."

# Token-saving rules
- Read only the files the task needs. Use the file map; don't
  explore. Ask before reading anything else.
- Never read lib/, assets/, CT/model files (.glb .gz .bin) or
  tools/ (Python) unless I ask.
- Use grep to find the right lines instead of reading whole files.
- For changes over ~30 lines, give a 3-line plan and wait for OK.
- Edit only what's needed. Never rewrite or re-show whole files.
- One small step at a time, then stop so I can test on Quest.
- Don't touch README.md unless a feature or control changes.

# Patient frame
Millimetres, +x patient left, +y anterior, +z inferior, origin midway between
the femoral head centres. Data is a right hip; left is shown by mirroring.

# File map
- `PLAN.md` — plan for the current big feature (now: PFNA-II curved awl).
- `index.html` — menu page, one button per simulator.
- `trainer.html`, `css/` — VR trainer page and styles.
- `js/main.js` — trainer start-up (guess from name).
- `js/assets.js` — loads `assets/ct/`; `V` = cache-bust version, bump on asset change.
- `js/room.js` — operating room scene (guess from name).
- `js/patient.js` — patient bones/skin, side mirroring (guess from name).
- `js/xr.js` — WebXR, Enter/Exit VR (guess from name).
- `js/drr.js` — X-ray (DRR) images from the CT volume (guess from name).
- `js/monitor.js` — C-arm monitor screens (guess from name).
- `js/carm.js` — C-arm movements, laser.
- `js/hud.js`, `js/panel.js` — on-screen / in-VR UI panels (guess from name).
- `js/physics.js` — fragments, contacts, holds.
- `js/muscles.js` — muscle and soft-tissue settings (default tuning values).
- `js/fracture.js` — fragment display, muscle lines, skin.
- `js/reduce.js` — reduction sliders, Auto-reduce.
- `js/handles.js` — 3 white VR balls (traction, rotation, abduction) on lines by the boot; drive foot sliders.
- `js/tools.js` — VR instruments (Schanz pin, ball spike, lever).
- `js/tuning.js` — hidden tuning panel.
- `js/dhs.js` — angle guide, guidewire, drill.
- `js/awl.js` — PFNA-II cannulated curved awl: shape, bone cutting, twist/steer, over-wire, lever + warnings.
- `js/entry.js` — PFN entry wire (tray, stays in bone, X-ray, PFN-tab sliders).
- `js/calib.js` — MR rod-tip pivot calibration (localStorage); exports `gauss`.
- `js/toolcal.js` — MR tool calibration: 3 tool profiles, fine-tune/bone nudge, pivot+axis fit, tests, readout, tool on X-ray.
- `js/inspect.js` — grab pelvis + femur out of the body to inspect (blue ring on thigh), snaps back.
- `js/score.js` — TAD and Cleveland scoring.
- `js/audio.js` — sounds.
- `lateral-viewer/` — separate lateral malreduction viewer (own js/, assets/, tools/).
- `assets/ct/` — anatomy.glb, volume.bin.gz, fracture.bin.gz, meta.json. Don't read.
- `lib/three/` — three.js r176. Don't read.
- `tools/` — Python to rebuild assets/ct/. Don't read.
