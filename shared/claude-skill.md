---
name: astrax-characters
description: Source code and style rules for Astrax animated characters (Krishna and the drawHuman cast). Use when writing Astrax films or scenes, or when designing a new avatar such as Vishnu or Indra in the same style.
---

# Astrax characters

Read only the files the task needs. Never read all of `parts/` or `rig/` up front.

Scenes with no people or deities (landscapes, skies, objects) need none of these files: write them directly, with no character code.

## Task 1: write a film or scene

Read `using-characters.md`. Do not read any code: `drawHuman` is already loaded in Astrax.

Write scenes so the user can edit them by clicking:
- Every person is a `drawHuman` call with their own look name, passed as a string.
- Every object or background element has its own unindented top-level function with a clear name.
- `draw()` only calls these functions; it draws no shapes itself.

## Task 2: a character the drawHuman cast does not cover (Vishnu, Indra, animal heads)

First try `using-characters.md`: copy the closest look and override fields, then draw extras around it. If the character needs different shapes, draw it inside the scene code, modelled on these parts:

1. Read `parts/helpers.js` (colours and drawing helpers).
2. Read only the part files being changed:

| File | Contains |
|---|---|
| parts/face.js | face, eyes, brows, mouth, tilak, earrings |
| parts/crown.js, parts/feather.js | crown, peacock feather |
| parts/hairBack.js | long hair |
| parts/torso.js, parts/garland.js, parts/uttariya.js | chest and jewellery, garland, flying scarf |
| parts/dhoti.js, parts/legs.js | dhoti, legs and anklets |
| parts/arm.js, parts/fist.js | arms and hands |
| parts/flute.js, parts/chakra.js | held flute, spinning discus |
| parts/krishna.js | how the parts are assembled and layered (read only to move or add parts) |

3. Scene code cannot see these files, so copy the helpers and every part you call into the scene, then change them. Also declare `let ctx, mode = 'paint', eyesShut = false; const cache = new Map();`, set `ctx = drawingContext` in draw(), use `const TAU = Math.PI * 2`, and use the scene's STUDIO_LOOP_SECONDS.
   - Coordinates: feet y=0, waist y=-500, shoulders y=-668 (x about +-120), head is drawn at y -1125..-710 and scaled to 76% around y=-720. The figure is about 1150 units tall.
   - These parts are front view only. Use drawHuman for walking and side views.
   - Keep the character's code identical in every scene that shows it.

## Task 3: match or understand a drawHuman character

Read the one file needed: `rig/looks.js` (presets), `rig/head.js` (faces, hair, turbans, crowns), `rig/body.js` (torso, clothing, limbs), `rig/poses.js` (poses, moods, skeleton). These are for reference; scene code cannot call the rig's private helpers.
