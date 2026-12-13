# Progress

## Done
- M1–M3 (Nov 2026): room, CT bones + skin, side choice, C-arm DRR views, VR; fracture, muscle springs, controls, Auto-reduce; DHS guidewire + scoring, movable C-arm, screens, laser, pedal, sounds, vibration, metal on X-ray.
- Dec 2026: bones swapped to lateral viewer's CT (autoPET, NSA 130°); legs straightened; lower leg + foot added.
- Dec 2026: starting deformity retuned (~10° varus, 14 mm short, 11° ER, 9 mm sag); gluteus maximus added.
- Dec 2026: "Modified lateral" (AO axial) preset: beam ⟂ neck in neck-shaft plane; buttons in browser bar + VR C-arm panel.
- Dec 2026: C-arm rolls under the table for lateral views (as AO); orbit 0–90°, LAT 90°, MOD LAT ~73°; oblique removed.
- Dec 2026: Schanz pin now starts on the instrument tray (5th slot). VR: grab it, drop tip near front of hip → goes into neck. "Remove pin" button (VR panel) puts it back on tray. Browser pin sliders insert it automatically. Auto-reduce leaves the pin on the tray (holds the head fragment without it).
- Dec 2026: MR: "Enter MR" passthrough (virtual room hidden); "Place on table" moves table/hip to real table and turns patient to controller (xr.placeAt); no stick walking in MR. Feet point where the controller tip points.
- Dec 2026: Grip (side button) while pointing at a menu or monitor screen = move it; while holding, stick up/down = farther/closer, left/right = size (xr.startMove/updateMoves). Monitor screens+buttons are one movable `monitor.head`; side change resets it.
- Dec 2026: PFN step 1: orange-handle 3.2 mm entry wire on tray (6th slot). VR: drop tip within 10 cm of greater trochanter tip → stays in bone, moves with head fragment, shows on X-ray; grab again to move. Browser: PFN tab sliders (ML/AP shift, tilts) + Remove. Reduction panel: "Remove PFN entry wire".
- Dec 2026: MR rod calibration step 1: "Calibrate rod" (VR panel): tip in dent, trigger, rotate 5 s → least-squares pivot fit (js/calib.js), saved per hand in localStorage, yellow ball at tip. Rejects error > 3 mm.
- Dec 2026: Tool calibration (js/toolcal.js): "Tool calib" button → panel. Awl/PFN wire/DHS wire profiles (saved per tool), fine-tune with sticks, pivot (10 s) + axis (slide 5 s) fits, touch/angle/wobble tests, live readout, bone nudge (MR only). Tracked tool shows on X-rays. Solvers checked with fake data, not yet on Quest.
- Dec 2026: Fine-tune easier (step C): coloured arrows at tool tip (red X, green Y, blue Z; bright = active, stick up = along it), white ring = active turn axis; plain words on panel (sideways, up/down, back/forward; tilt, swing, twist). Step B: in Fine-tune tool, other hand holds trigger (not on menu) = drag yellow tool, wrist twist turns it; let go = saved. Sticks still for the last mm. Fine-tune tool now thick bright see-through tube + 5 mm tip ball (was too hard to see).
- Dec 2026: Held tools follow calibration (tip, angle, length) in the calibrated hand: PFN entry wire = PFN-wire profile, DHS drill wire = DHS profile. New magenta awl on tray (far end) = awl profile, straight or curved, any hand. Held calibrated wire/awl are magenta (to compare with real rod).
- Dec 2026: Block calibration (Tool calib panel, new row): "Calibrate block" → touch tool tip on top corners A (head end outer), B (head end inner), C (foot end outer), trigger each. Femur moves into the 13.5×8.5×14 cm block: shaft along long side, front up, GT tip at middle of head-end face. Shows width/length/corner error, cyan box outline. "Block ON/OFF", "Reset block". MR only, this session only (not saved). Bone nudge works on top. Fix: real room re-aligned (not patient), turns only about vertical, table/C-arm drop to block height.
- Dec 2026: LIVE fluoroscopy button (monitor strip in VR + browser C-arm tab): keeps taking images where the C-arm is, adds real screening time; press again to stop. "Instant C-arm" button: AP/LAT/MOD LAT jump at once, no swing.
- Dec 2026: "In hand" button (VR C-arm menu, bottom): tap = next tool in the calibrated hand: none → Guidewire (DHS) → Curved awl → Schanz pin. Real straight rod = shaft; virtual bent tip on it. New Schanz profile in Tool calib. Held awl/pin tip pushes the bone fragments; held awl (bent part too) shows on X-ray.
- Dec 2026: Curved awl: pointed tip (like PFNA awl) sits exactly at real rod tip; bent part, then shaft along the rod. Not yet awl-calibrated = uses DHS rod calibration.
- Dec 2026: Bone inspect (js/inspect.js): blue ring over distal thigh. VR grip = lift a copy of pelvis + femur out (real ones hidden), move/turn freely, let go = stays in air. Bring back within 12 cm of body = snaps back. Pins/wires in bone and held tools touching bone come out too.
- Dec 2026: PFN entry wire in VR: free on the bone surface (angle follows hand); once tip is 2 mm in bone the angle is locked, only in/out. VR panel button "PFN wire: Hand / Trigger": Hand = wire moves with hand; Trigger = harder pull drills faster, slower in hard bone, B/Y pulls back. Pull out fully = free again. Let go in bone = stays. Also in "In hand" list (PFN wire). Fix: Trigger is now the default; trigger with tip on bone surface (≤3 mm) locks angle and drills in (no hand push needed).
- Dec 2026: Look: leg skin has soft blotches + faint veins (made in code, warmer colour). Foot holder: L-shaped padded boot (leg sleeve, rounded heel bend, upright foot part, padded rims, flat dark Velcro straps incl. diagonal ankle strap, metal D-rings), sole plate. Boot now joined to a traction frame (bar from sole → clamp → upright post → leg spar from a pivot near the perineal post → caster leg to floor); frame follows the foot. Old fixed room spar removed.
- Dec 2026: VR foot balls (js/handles.js): 3 white balls on white lines by the boot. Grip + slide: straight line under calf = traction (0–60 mm), arc over boot = int/ext rotation (±60°), arc beside boot = abd/add (−20…30°). Drive the browser foot sliders; buzz at line ends. VR + MR. Fix: lines now follow the boot (rotation ball stays on boot top, abd arc = real swing about the hip); tested in browser, no errors.
- Dec 2026: DHS power drill remodelled from photo: black cannulated drill, blue band, silver wire attachment + bent lever, slanted grip, 2 triggers, battery. Drill picked up in either hand now puts its wire along the rod, tip at the real wire tip (DHS profile).
- Dec 2026: Skin smoothed at load (js/fracture.js smoothSkin, polishSkin, roundButtock): thigh round incl. back, groin/hip/lower belly polished, right buttock/hip rolls rounded.
- Dec 2026: Biplane button (monitor strip in VR + browser C-arm tab): tap = OFF → AP+LAT → AP+MOD LAT → OFF. Each X-ray/pedal/Live/preset gives both images from virtual C-arms; real C-arm does not move. Tested in browser.
- Dec 2026: Boot fix: foot stuck out medially. Boot centred on the leg and straight (like a real traction boot); scanned foot (turned out 22°) skin + bones turned straight at load (straightenFoot). Checked in browser: foot inside boot. Rotation ball arc re-centred: ball over middle of boot top.
- Dec 2026: PFNA-II curved awl step 1 (js/awl.js, PLAN.md): real shape: cutting point with 3 flutes + 3.2 mm hole, Ø 14 mm bent head, Ø 10 shaft, black T-handle in the bend plane, hole at top. Lies on tray (far end, handle out); grab by the handle. Handle sits at your hand. X-ray: thinner point, Ø 14 head, Ø 10 shaft. Old saved awl profile upgraded (keeps calibration).
- Dec 2026: C-arm restyled like user's photo: thick silver C + blue cable, dark detector drum with silver rim, round tube, light cart with rounded front, blue stripe, keypad, grey base, wheels, tan brake. Same sizes/moves.
- Dec 2026: Awl step 2 (AwlCut in js/awl.js): tip 2 mm in bone = angle locked, only in/out. Bone hardness from CT (density²); push must beat the bone: soft GT/canal easy, cortex stops it. Lags behind hand, red line = gap. 1 mm cut grid: tunnel stays easy. Pull back = out, free again. Let go in bone = stays, moves with head fragment, shows on X-ray. Browser test: enters at GT, stops at cortex ~106 mm.
- Dec 2026: Awl step 3a (twisting): in bone, wrist roll about the shaft turns the awl (slower in hard bone); bent tip sweeps and cuts a wider hole; twisting makes pushing easier in cancellous bone, cortex still stops it. Crunch + buzz while turning. Fix: hardness now read just ahead of the cut (before, it read bone already cut, so cortex barely stopped it). Browser test (fake bone): gentle push stops at 28 mm, with twist 36 mm; hard push stops at cortex either way. Trainer loads, no errors.
- Dec 2026: Awl step 3b (steering): awl goes where its bent tip points, so turn the handle to aim the bend, then push (before: always the first direction). Glancing off hard cortex, tip slides toward softer bone (canal). Fake-bone test: turned 180° = path goes the other way; side cortex wall = slides along it; cortex ahead = stops. Trainer loads, no errors.
- Dec 2026: Awl step 3c (over the wire): PFN entry wire left in bone → bring awl tip within 8 mm of the wire, pointing along it (±20°) → snaps on (small buzz). Then only slides in/out and turns about the wire (no steering); stops at the wire tip. Move away > 15 mm / 30° = comes off. Browser test: snaps, comes off, goes in to wire tip (40 mm), stays on wire while twisting.

## Current task
Quest: awl over wire: put PFN wire in GT, let go. Grab awl, bring tip onto wire top → snaps (buzz)? Push → slides down wire, stops at wire tip? Twist OK? Pull away → comes off?
Quest: awl steering: in GT, turn handle so bend points medial, push → path goes medial? Turn back → goes lateral? Hits side cortex → slides along into canal (not through)?
Quest: awl twist: in GT, turn wrist back and forth — awl turns? Goes deeper more easily? Crunch/buzz? Still stops at cortex (stops sooner than before = fix)?
Quest: awl step 2: push awl into GT tip. Goes in? Speed/resistance OK? Stops at cortex? Red line when hand goes ahead? Buzz + sound? Let go = stays? Pull back = comes out?
Quest: awl on tray looks real? Grab by handle; handle in hand? Bend size OK? In hand → Curved awl too.
Quest: new C-arm look OK vs your photo? Anything to change (colours, size)?
Quest: boot straight now, foot fully inside (no skin showing)? Ankle looks natural? Rotation ball in middle of boot top, still turns the leg right?
Quest: buttock/hip side rounder now (view from side, like your photo)? Still lumpy anywhere? Load time OK?
Quest: test Biplane (monitor strip, bottom right): both screens update? Live smooth enough with 2 images?
Quest: thigh incl. back of thigh normal now? Bone showing anywhere? Load OK? Back of thigh round? Groin/pelvis still lumpy.
Quest: grab drill from tray (either hand): wire along rod, tip at real tip? Check drill look.
Quest: 3 white foot balls (easy to grab? right way?); leg skin, boot + traction frame follow foot?
Quest: PFN wire: tip on bone, pull trigger → wire drills in by itself, hand still? Speed OK? B/Y back? Hand mode still works?
Quest: In hand → Curved awl: awl tip at real rod tip? Bend direction OK (Tool calib → Awl → curve X/Y to turn it)?
Quest: bone inspect ring (grab, snap back, wires come out?); "In hand" on real rod, Schanz profile, LIVE + Instant C-arm.
Quest: retest block calibration: table/C-arm level, near real floor? Box on femur, GT tip right? Numbers within ~5 mm / 3°?
Quest: held awl / entry wire / DHS wire on the real tool? Fine-tune drag + arrows/ring. Tool calib (MR): Pivot, Axis, Wobble, Touch test.

## Known bugs
- Muscle settings only partly retuned for the new CT.
- After "Place on table", C-arm/monitor bases may float or sink if real table height ≠ 92 cm.

## Next step
Awl step 4 (PLAN.md): levering moves fragments; crack + perforation warnings.
Quest: Tool calib → DHS wire → Pivot, Axis, Wobble, Touch test. Report numbers. Then block calibration, haptics.
Test entry wire on Quest. Then PFN: entry awl, entry-point scoring (tip / medial / lateral of GT), menu button. Other ideas: keep C-arm/monitor on real floor after placing; save menu positions.
