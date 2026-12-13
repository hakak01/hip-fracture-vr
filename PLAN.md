# Plan: PFNA-II cannulated curved awl (waiting for user OK)

## Facts found (sources in chat, Dec 2026)
- Awl: cannulated curved, Ø 14.0 mm, 3.2 mm cannulation (NCT07648719, PFNA set).
- PFNA-II guide: slide awl over 3.2 mm guide wire, "bi-directional turns" to make
  the cavity for the nail top (16.5 mm, ML angle 5°). Entry: GT tip or slightly lateral.
- Ostrum 2005 (JOT): GT tip = neutral; lateral start = varus + lateral gap; medial = valgus.
- Mallya 2020 (Adv Orthop, PFNA-II): lateral entry = more lateral cortex hits, varus collapse.
- Khan 1995 (Injury): forceful awl in wrong direction / many entry holes = neck fracture.
- Carter & Hayes 1977: bone strength ~ density². Morgan 2003: site-specific (incl. GT).
- Arbabtafti 2010: energy to remove a unit volume of bone is constant per material.
- Zilles & Salisbury: "god-object" = virtual tool stops at bone, hand pulls it by a spring.

## Model
- Awl = rigid curved centre line (tip, bend, shaft), real sizes; 3.2 mm hole.
- Bone hardness from CT HU (density -> strength ~ density²).
- Small cut grid (1 mm voxels) around GT: bone the awl passes is removed.
- Push force = spring from real hand to virtual awl. Awl moves only when force
  pays for the bone it removes. Hard cortex = stops; GT cancellous = slow; canal = easy.
- Twist (bi-directional turns) = bent tip sweeps a cone, widens hole more easily.
- Bent tip steers toward softer bone (canal). Shaft held by the tunnel it made.
- Over the wire: awl slides along the PFN entry wire (wire = rail).
- Levering in the tunnel pushes bone fragments (existing physics contacts).
- Too much force / wrong direction = GT or neck crack warning. Cortex breach = warning.
- Vibration + crunch sound grow with hardness. MR real rod can't be stopped:
  virtual awl lags, gap line shows.

## Steps (one at a time, test on Quest)
1. DONE: real awl shape (no photo; sizes from sources), tray + "In hand".
2. DONE: Hardness map + cut grid: awl enters bone, stops at cortex, lags behind hand, stays when let go.
3. 3a DONE twisting widens hole; 3b DONE curved tip steering; 3c DONE over-the-wire mode.
4. DONE: levering (tilt handle = joystick on head fragment), crack + perforation warnings.
5. DONE: X-ray: cut tunnel shows on AP/lateral (awl metal already shows).
6. Score: entry point vs GT tip, direction vs canal, depth, breaches, number of re-entries.

## Questions for user
- Photo of real awl next to a ruler (or: total length, handle, where bend starts, bend angle).
- Answer: both over the wire and free-hand.
