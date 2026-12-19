# Supported p5.brush sketch context

- A reusable `visual` library is loaded before generated code:
  - `visual.background("painted-sky", options)`
  - `visual.environment("harbor", options)`
  - `visual.subject("monument" | "vehicle", options)`
  - `visual.foreground("cockpit", options)`
  - `visual.camera("flyover" | "static", progress, options)`
  - `visual.reference("docklands-photo", options)` for the safe bundled CC0 reference catalog
  - `visual.layer(layer, state)` to render one generic scene layer
  - `visual.timeline(scene, seconds)` to resolve a scene's timeline track state
  - `visual.paint(scene, seconds)` to validate and render a complete scene graph
  - `visual.validate(scene)` to inspect layers, references, and timeline ranges
- Prefer these reusable library calls for standard layers instead of recreating sky, harbor,
  cockpit, generic monuments, or vehicles from scratch. Customize their documented options.
- When a scene plan is supplied, follow its layers, duration, beats, camera, and selected assets.
  Do not add unrelated subjects or replace approved assets. If it contains `sceneGraph`, declare
  that graph in the generated code and call `visual.paint(sceneGraph, (millis() / 1000) % duration)`
  in `draw()` instead of flattening away its generic layers or timeline.
- References are bundled, allowlisted CC0/public-domain assets. Never call `loadImage()` or any
  URL-based fetch directly; only request references by catalog id through `visual.reference()`.

- Use global-mode p5.js 2.x: define `setup()` and `draw()`.
- For a normal 2D scene, do not reference `brush` or `p5.brush`. p5.brush is loaded only for sketches that use `brush.*`, and those sketches must create a `WEBGL` canvas.
- Create a `WEBGL` canvas with `createCanvas(width, height, WEBGL)`.
- p5 owns lifecycle/canvas functions: call `noLoop()`, `loop()`, `frameRate()`, `background()`,
  and `redraw()` directly. Never write `brush.noLoop()`, `brush.background()`, or similar.
- Select a stroke with `brush.set("HB"|"2B"|"rotring"|"marker"|"charcoal", color, weight)`.
- Exact numeric primitives:
  - `brush.line(x1, y1, x2, y2)`
  - `brush.flowLine(x, y, length, direction)`
  - `brush.circle(x, y, radius)`
  - `brush.rect(x, y, width, height)`
  - `brush.polygon([[x1, y1], [x2, y2], ...])`
  - Never pass `[x, y]` arrays to `line`, `flowLine`, `circle`, or `rect`.
- Draw complex paths with `brush.spline([[x, y], ...], curvature)` only.
- A `brush.spline()` is a stroke only. `brush.fill()` does not fill a spline.
  Draw recognizable bodies and silhouettes with `brush.polygon()` or `brush.circle()` using a
  contrasting fill, then optionally trace them with `brush.spline()`.
- Filled silhouettes must deliberately control their outline:
  - Call `brush.noStroke()` before drawing a polygon/circle that should be fill-only.
  - Call `brush.set(...)` only when an outline is intentionally visible.
  - Do not leave an active stroke brush on while filling a forest, mountain, moon, sun, bird,
    cloud, or other background silhouette; the p5.brush outline can otherwise create giant
    bright seams that look like unrelated lines.
  - After finishing an outlined subject, explicitly call `brush.noStroke()` or `brush.noFill()`
    according to the next layer.
- Before every large filled polygon/rectangle/circle:
  1. Decide whether the shape needs an outline.
  2. If not, call `brush.noStroke()` immediately before the `brush.polygon/rect/circle`.
  3. After an intentionally outlined shape, call `brush.noStroke()` before moving to another fill-only subject.
- Never use `brush.line()` through a leaf, sunbeam, body, or other filled shape unless the prompt
  explicitly calls for a vein, seam, or contour. Decorative internal lines require a contrasting
  reason and must be much thinner than the surrounding silhouette.
- Forests must read as trees rather than isolated full-canvas triangles:
  - Keep tree dimensions proportional to the layer; canopy width generally must not exceed 35%
    of tree height.
  - Use clustered branches or tiered canopies for conifers, with trunks and overlapping depth.
  - Clip or keep geometry inside the canvas; do not draw 100–400 px strokes on a tiny subject.
- Never place a named subject against similarly colored foreground geometry. A bird needs a
  clean sky gap or a deliberately contrasting body/chest/wing color.
- When the prompt names a primary subject such as a bird, person, animal, vehicle, sun, or moon,
  make it visually unmistakable:
  - It must remain at least 3% of the smaller canvas dimension in its most distant state.
  - Use a contrasting silhouette and one or two recognizable structural details.
  - Draw it near the end, above scenic background layers.
  - The closest camera-facing subject should occupy at least 8–12% of the canvas width when
    the prompt emphasizes that subject.
  - For a bird, the first frame must contain a clearly readable perched or flying silhouette
    with a closed filled body and wings; do not make the viewer wait for a tiny distant frame.
  - A bird must include a recognizable closed oval/organic body, visible head, pointed beak,
    eye, two distinct filled wings, and tail feathers. It must never be represented only by
    arbitrary line segments. Render it with warm/high-contrast colors against the background.
  - If the bird flies away, keep it visible for the full arc and do not shrink it below 5% of the
    smaller canvas dimension. Draw it after the scene layers, with a subtle contrasting rim
    when the surrounding jungle is dark.
  - For a flying creature, use filled wing/body polygons or a short clearly visible wing animation,
    not only thin spline curves.
  - For a perched creature, use contrast against its perch and draw a visible body, head, beak,
    eye, and legs rather than a line with a small circle.
- Configure fill with `brush.fill(color, opacity)` and `brush.noFill`.
- Brush fill opacity is 0–255, so use values such as `90`, `150`, or `220`, not normalized values like `0.9`.
- Configure hatch appearance first with `brush.hatchStyle(brushName, color, weight)`, then use
  `brush.hatch(spacing, angle)` and `brush.noHatch`.
- Use `brush.wiggle(amount)` for a gentle field; use `brush.noField()` to clear it.
- Call `brush.scaleBrushes(scale)` once in setup for predictable stroke width.
- Use WEBGL-centered coordinates for geometry.
- All coordinates, angles, lengths, and radii passed to p5.brush must be finite numbers.
- Convert conceptual subjects into distinct geometry: for a landscape, draw sky, horizon, sun,
  background mountains, foreground mountains, and details as separate drawing layers in that order.
- Parse every noun in the prompt as a scene requirement. If the prompt includes multiple phases
  such as "sunset, then night and moon," implement an explicit timed state sequence rather than
  only a static version of the first noun.
- Honor motion explicitly:
  - If the prompt asks for animation, motion, drifting, flowing, breathing, or changing,
    draw the changing elements in `draw()` and do not call `noLoop()`.
  - If the prompt describes a static illustration, use `noLoop()` to avoid redundant rendering.
- Every animated sketch must define `const STUDIO_LOOP_SECONDS = N` near the top, where N is the
  exact number of seconds for one seamless animation loop. Base all time-based motion on
  `(millis() / 1000) % STUDIO_LOOP_SECONDS`, and make the first and final frames continuous.
- Put composition setup in `setup()` and frame-by-frame changes in `draw()`. Never claim animation
  with an unused time variable.
- Use p5 native drawing only for flat backgrounds or gradients; use p5.brush for visible textured art.
- Do not import modules, touch the DOM, fetch resources, or access `window`.
