(() => {
  let references = Object.freeze({});
  let referencesLoading = false;
  let referencesLoaded = false;
  const state = {
    seeded: 0,
    photos: new Map(),
    photoLoading: new Set(),
  };

  function polygon(points, colorValue, opacity = 255, edge = null) {
    brush.noStroke();
    if (edge) brush.set("rotring", edge, 0.8);
    brush.fill(colorValue, opacity);
    brush.polygon(points);
  }

  function paintedSky(options = {}) {
    const top = options.topColor || "#78b7d2";
    const bottom = options.bottomColor || "#e4eef0";
    const opacity = Math.max(0, Math.min(1, Number(options.opacity ?? 1)));
    noStroke();
    for (let y = -height / 2; y <= height / 2; y += 12) {
      const amount = map(y, -height / 2, height / 2, 0, 1);
      const strip = lerpColor(color(top), color(bottom), amount);
      strip.setAlpha(opacity * 255);
      fill(strip);
      rect(-width / 2, y, width, 14);
    }

    if (options.sunPosition) {
      const sun = options.sunPosition;
      brush.noStroke();
      brush.fill(options.sunColor || "#f2c46f", 210 * opacity);
      brush.circle(sun[0], sun[1], 65);
    }
    if (options.clouds) {
      const clouds = Math.max(0, Math.min(6, Number(options.clouds)));
      for (let i = 0; i < clouds; i++) {
        cloud(-width * 0.38 + i * width * 0.18, -height * 0.25 + (i % 2) * 65, 0.6 + (i % 3) * 0.15, opacity);
      }
    }
  }

  function photoBackground(id, options = {}) {
    loadReferences();
    const source = references[id]?.path;
    if (!source) return false;
    const loaded = state.photos.get(id);
    if (!loaded && !state.photoLoading.has(id)) {
      state.photoLoading.add(id);
      loadImage(source, (photo) => {
        state.photos.set(id, photo);
        state.photoLoading.delete(id);
      }, () => {
        state.photoLoading.delete(id);
      });
    }
    if (!loaded) return false;
    push();
    if (options.tint) tint(options.tint, options.opacity ?? 255);
    else if (options.opacity !== undefined) tint(255, options.opacity);
    image(
      loaded,
      options.x ?? -width / 2,
      options.y ?? -height / 2,
      options.width ?? width,
      options.height ?? height,
    );
    noTint();
    pop();
    return true;
  }

  function cloud(x, y, scaleValue = 1, opacity = 1) {
    brush.noStroke();
    brush.fill("#ffffff", 190 * opacity);
    brush.circle(x - 54 * scaleValue, y, 30 * scaleValue);
    brush.circle(x - 20 * scaleValue, y - 12 * scaleValue, 45 * scaleValue);
    brush.circle(x + 23 * scaleValue, y - 4 * scaleValue, 38 * scaleValue);
    brush.circle(x + 55 * scaleValue, y + 7 * scaleValue, 27 * scaleValue);
  }

  function harbor(options = {}) {
    const horizon = options.horizon ?? 40;
    const opacity = Math.max(0, Math.min(1, Number(options.opacity ?? 1)));
    brush.set("HB", options.cityColor || "#7698a3", 0.8);
    brush.noStroke();
    for (let i = -10; i <= 10; i++) {
      const x = i * 42;
      const h = 30 + abs(sin(i * 1.7)) * 75;
      brush.fill(options.cityColor || "#7698a3", 145 * opacity);
      brush.rect(x, horizon - h, 28, h);
    }
    brush.set("HB", options.waterColor || "#527f91", 0.65);
    for (let y = horizon + 28; y < height / 2; y += 22) {
      const span = 0.8 + ((y - horizon) / height) * 0.2;
      brush.line(-width * 0.5 * span, y, width * 0.5 * span, y + 3);
    }
  }

  function cockpit(options = {}) {
    const opacity = Math.max(0, Math.min(1, Number(options.opacity ?? 1)));
    push();
    rotateZ(options.bank || 0);
    polygon(
      [[-width / 2, -height / 2], [-width * 0.42, -height / 2], [-width * 0.29, height / 2], [-width / 2, height / 2]],
      "#071014",
      255 * opacity,
    );
    polygon(
      [[width / 2, -height / 2], [width * 0.42, -height / 2], [width * 0.29, height / 2], [width / 2, height / 2]],
      "#071014",
      255 * opacity,
    );
    polygon(
      [[-width / 2, -height / 2], [width / 2, -height / 2], [width * 0.38, -height * 0.42], [-width * 0.38, -height * 0.42]],
      "#071014",
      255 * opacity,
    );
    brush.noStroke();
    brush.fill("#172127", (options.shade ?? 255) * opacity);
    brush.rect(-width / 2, height * 0.33, width, height * 0.18);
    if (options.instruments !== false) {
      brush.set("rotring", options.hudColor || "#7de6bb", 0.8);
      brush.noFill();
      brush.circle(0, 12, 30);
      brush.line(-54, 12, -25, 12);
      brush.line(25, 12, 54, 12);
      brush.line(0, -42, 0, -18);
      brush.line(0, 42, 0, 66);
      for (const x of [-180, -110, 110, 180]) brush.circle(x, height * 0.42, 24);
    }
    pop();
  }

  function camera(id, progress, options = {}) {
    if (id === "flyover") {
      return {
        x: lerp(options.startX ?? -width * 0.38, options.endX ?? width * 0.38, progress),
        y: options.y ?? height * 0.08,
        scale: (options.scale ?? 0.8) + sin(progress * PI) * (options.approach ?? 0.16),
        bank: sin(progress * TWO_PI) * (options.bank ?? 0.06),
      };
    }
    return {
      x: options.x ?? 0,
      y: options.y ?? 0,
      scale: options.scale ?? 1,
      bank: 0,
    };
  }

  function mergeValues(base, update) {
    const result = { ...(base || {}) };
    for (const [key, value] of Object.entries(update || {})) {
      if (value && typeof value === "object" && !Array.isArray(value) &&
          result[key] && typeof result[key] === "object" && !Array.isArray(result[key])) {
        result[key] = mergeValues(result[key], value);
      } else {
        result[key] = value;
      }
    }
    return result;
  }

  function interpolate(from, to, progress) {
    if (typeof from === "number" && typeof to === "number") return from + (to - from) * progress;
    if (Array.isArray(from) && Array.isArray(to) && from.length === to.length) {
      return from.map((value, index) => interpolate(value, to[index], progress));
    }
    if (from && to && typeof from === "object" && typeof to === "object") {
      const result = { ...from };
      for (const key of Object.keys(to)) {
        result[key] = key in from ? interpolate(from[key], to[key], progress) : to[key];
      }
      return result;
    }
    return progress < 1 ? from : to;
  }

  function eased(progress, easing) {
    const value = Math.max(0, Math.min(1, progress));
    if (easing === "easeIn") return value * value;
    if (easing === "easeOut") return 1 - (1 - value) * (1 - value);
    if (easing === "easeInOut") return value < 0.5 ? 2 * value * value : 1 - Math.pow(-2 * value + 2, 2) / 2;
    if (easing === "smoothstep") return value * value * (3 - 2 * value);
    return value;
  }

  function timeline(source, seconds = 0) {
    const graph = source?.timeline ? source : { timeline: source || {} };
    const duration = Number(graph.timeline?.duration) || 0;
    const loopTime = duration > 0
      ? (Number(seconds) % duration + duration) % duration
      : Number(seconds) || 0;
    const tracks = graph.timeline?.tracks || graph.timeline?.clips || [];
    const states = {};
    for (const track of tracks) {
      const id = track?.layerId;
      const start = Number(track?.start) || 0;
      const end = Number(track?.end ?? duration);
      if (!id || end <= start) continue;
      if (loopTime < start || loopTime > end) continue;
      const progress = eased((loopTime - start) / (end - start), track.easing);
      states[id] = mergeValues(states[id], interpolate(track.from || {}, track.to || {}, progress));
    }
    return states;
  }

  const assetKinds = Object.freeze({
    "painted-sky": "background",
    "docklands-photo": "background",
    "harbor": "environment",
    "monument": "subject",
    "vehicle": "subject",
    "cockpit": "foreground",
    "flyover": "camera",
    "static": "camera",
  });

  function validate(scene) {
    const errors = [];
    const warnings = [];
    if (!scene || typeof scene !== "object") errors.push("Scene graph must be an object.");
    const layers = Array.isArray(scene?.layers) ? scene.layers : [];
    if (!layers.length) errors.push("Scene graph must contain at least one layer.");
    const ids = new Set();
    for (const layer of layers) {
      if (!layer?.id || typeof layer.id !== "string") {
        errors.push("Every layer needs a string id.");
        continue;
      }
      if (ids.has(layer.id)) errors.push(`Duplicate layer id '${layer.id}'.`);
      ids.add(layer.id);
      if (referencesLoaded && layer.type === "reference" && !references[layer.reference]) {
        errors.push(`Layer '${layer.id}' uses an unknown or unsafe reference.`);
      }
      if (referencesLoaded && layer.reference && !references[layer.reference]) {
        errors.push(`Layer '${layer.id}' uses an unknown or unsafe reference.`);
      }
      if (layer.asset && !assetKinds[layer.asset] && !references[layer.asset] && layer.type !== "paint") {
        errors.push(`Layer '${layer.id}' uses unknown asset '${layer.asset}'.`);
      }
      if (layer.reference && /^(?:https?:)?\/\//i.test(String(layer.reference))) {
        errors.push(`Layer '${layer.id}' cannot fetch remote references.`);
      }
    }
    const duration = Number(scene?.timeline?.duration);
    if (!Number.isFinite(duration) || duration <= 0) {
      errors.push("Timeline duration must be a positive number.");
    }
    for (const track of scene?.timeline?.tracks || scene?.timeline?.clips || []) {
      if (!ids.has(track?.layerId)) errors.push(`Timeline target '${track?.layerId}' does not exist.`);
      const end = Number(track?.end ?? duration);
      if (!(Number(track?.start) >= 0) || end <= Number(track?.start) || end > duration) {
        errors.push(`Timeline track '${track?.id || "untitled"}' has an invalid range.`);
      }
    }
    for (const id of scene?.references || []) {
      if (referencesLoaded && !references[id]) errors.push(`Scene references unknown or unsafe id '${id}'.`);
    }
    return { valid: errors.length === 0, errors, warnings };
  }

  function paintLayer(layer, state = {}) {
    if (!layer || layer.visible === false || state.visible === false) return false;
    const merged = mergeValues(layer, state);
    const options = mergeValues(layer.options, merged.options);
    const transform = mergeValues(layer.transform, merged.transform);
    const referenceId = merged.reference;
    const asset = merged.asset;
    const kind = layer.type === "paint" ? (assetKinds[asset] || layer.type) : layer.type;
    if (referenceId && !references[referenceId]) return false;
    push();
    translate(Number(transform?.x) || 0, Number(transform?.y) || 0);
    const requestedScale = Number(transform?.scale ?? 1);
    scale(Number.isFinite(requestedScale) ? requestedScale : 1);
    rotateZ(Number(transform?.rotation) || 0);
    let painted = false;
    const opacity = Math.max(0, Math.min(1, Number(merged.opacity ?? 1)));
    if (referenceId || kind === "reference" || references[asset]) {
      painted = photoBackground(referenceId || asset, { ...options, opacity: opacity * 255 });
    } else if (kind === "background") {
      globalThis.visual.background(asset, { ...options, opacity });
      painted = true;
    } else if (kind === "environment") {
      globalThis.visual.environment(asset, { ...options, opacity });
      painted = true;
    } else if (kind === "subject") {
      globalThis.visual.subject(asset, { ...options, opacity });
      painted = true;
    } else if (kind === "foreground") {
      globalThis.visual.foreground(asset, { ...options, opacity });
      painted = true;
    }
    pop();
    return painted;
  }

  function reference(id, options = {}) {
    loadReferences();
    if (referencesLoaded && !references[id]) return false;
    return photoBackground(id, options);
  }

  function loadReferences() {
    if (referencesLoaded || referencesLoading) return;
    referencesLoading = true;
    fetch("assets/visual-catalog.json")
      .then((response) => {
        if (!response.ok) throw new Error(`Reference catalog failed (${response.status})`);
        return response.json();
      })
      .then((catalog) => {
        references = Object.freeze(Object.fromEntries(
          (catalog.references || []).map((item) => [item.id, Object.freeze(item)]),
        ));
        referencesLoaded = true;
      })
      .catch(() => {
        referencesLoading = false;
      });
  }

  function paint(scene, seconds = ((typeof millis === "function" ? millis() : 0) / 1000)) {
    const report = validate(scene);
    if (!report.valid) return report;
    const states = timeline(scene, seconds);
    const layers = [...scene.layers].sort((left, right) => (left.depth || 0) - (right.depth || 0));
    for (const layer of layers) paintLayer(layer, states[layer.id]);
    return { ...report, painted: true, states };
  }

  globalThis.visual = {
    background(id, options) {
      if (photoBackground(id, options)) return;
      if (id === "painted-sky") return paintedSky(options);
    },
    environment(id, options) {
      if (id === "harbor") return harbor(options);
    },
    subject(id, options) {
      if (id === "monument") {
        const preset = options?.preset || "generic";
        const opacity = Math.max(0, Math.min(1, Number(options?.opacity ?? 1)));
        brush.set("HB", "#315f54", 1);
        brush.noStroke();
        brush.fill(options?.color || "#4e7b6a", 255 * opacity);
        brush.circle(options?.x || 0, (options?.y || 0) - 110, 28);
        polygon(
          [[-45, 40], [-32, -140], [-8, -205], [28, -145], [52, 40]],
          options?.color || "#4e7b6a",
          255 * opacity,
        );
        return;
      }
      if (id === "vehicle") {
        const opacity = Math.max(0, Math.min(1, Number(options?.opacity ?? 1)));
        polygon(
          [[-80, 0], [-20, -12], [70, 0], [-20, 12]],
          options?.color || "#34434a",
          255 * opacity,
        );
      }
    },
    foreground(id, options) {
      if (id === "cockpit") return cockpit(options);
    },
    camera,
    cloud,
    reference,
    layer: paintLayer,
    timeline,
    paint,
    validate,
    get references() {
      loadReferences();
      return references;
    },
  };
  loadReferences();
})();
