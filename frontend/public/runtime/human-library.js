(function installHumanLibrary(global) {
  "use strict";

  const PRESETS = Object.freeze({
    "adult-a": {
      label: "Avery",
      skin: "#b86f4f",
      skinLight: "#d18a68",
      hair: "#241a18",
      hairStyle: "short",
      shirt: "#315b72",
      shirtDetail: "#86b7bd",
      trousers: "#24323f",
      shoes: "#302724",
      build: "regular",
    },
    "adult-b": {
      label: "Rina",
      skin: "#d29b78",
      skinLight: "#edbd97",
      hair: "#39251e",
      hairStyle: "bob",
      shirt: "#b05a46",
      shirtDetail: "#efc18d",
      trousers: "#263b52",
      shoes: "#382b2a",
      build: "slim",
    },
    "adult-c": {
      label: "Milo",
      skin: "#8d543c",
      skinLight: "#b87959",
      hair: "#171514",
      hairStyle: "crop",
      shirt: "#60734d",
      shirtDetail: "#d5bd72",
      trousers: "#34302d",
      shoes: "#171a1d",
      build: "broad",
    },
    "adult-d": {
      label: "Leena",
      skin: "#e0b08b",
      skinLight: "#f1c8a5",
      hair: "#6f4931",
      hairStyle: "long",
      shirt: "#765b8b",
      shirtDetail: "#d8b9d7",
      trousers: "#313d54",
      shoes: "#453331",
      build: "regular",
    },
    krishna: {
      label: "Krishna",
      skin: "#4e8fc6",
      skinLight: "#78b7df",
      hair: "#171511",
      hairStyle: "crop",
      shirt: "#d95d3f",
      shirtDetail: "#f1c85f",
      trousers: "#efc04f",
      shoes: "#b45b35",
      build: "slim",
      outfit: "dhoti",
      crown: true,
      flute: true,
    },
  });

  const JOINTS = Object.freeze({
    idle: [
      [-14, -118], [-10, -61], [-8, -7], [14, -118], [11, -61], [10, -7],
      [-31, -191], [-44, -152], [-45, -121], [31, -191], [43, -152], [45, -121],
    ],
  });

  function mergePreset(name, options) {
    return Object.assign({}, PRESETS[name] || PRESETS["adult-a"], options || {});
  }

  function clamp(value, low, high) {
    return Math.max(low, Math.min(high, Number(value) || 0));
  }

  function tint(value, amount) {
    const base = color(value);
    return lerpColor(base, color(amount >= 0 ? "#ffffff" : "#000000"), Math.abs(amount));
  }

  function polygon(points, fillColor) {
    noStroke();
    fill(fillColor);
    beginShape();
    for (const point of points) vertex(point[0], point[1]);
    endShape(CLOSE);
  }

  function capsule(a, b, width, fillColor) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);
    push();
    translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    rotate(angle);
    noStroke();
    fill(fillColor);
    rectMode(CENTER);
    rect(0, 0, length + width * 0.6, width, width * 0.48);
    fill(tint(fillColor, -0.12));
    arc(length / 2, 0, width, width, -HALF_PI, HALF_PI, CHORD);
    pop();
  }

  function limb(a, b, width, fillColor, highlightColor) {
    capsule(a, b, width, fillColor);
    if (highlightColor) capsule(
      [a[0] - width * 0.16, a[1] - width * 0.08],
      [b[0] - width * 0.16, b[1] - width * 0.08],
      width * 0.3,
      highlightColor,
    );
  }

  function pointsForPose(pose, phase, style) {
    const t = Number(phase) || 0;
    const points = JOINTS.idle[0] ? JOINTS.idle.map((point) => point.slice()) : [];
    const stride = Math.sin(t * TWO_PI);
    const counter = Math.sin(t * TWO_PI + PI);
    const lift = Math.max(0, Math.cos(t * TWO_PI));

    if (pose === "walk") {
      points[0] = [-14, -118];
      points[1] = [-10 + stride * 20, -61 + lift * 5];
      points[2] = [-8 + stride * 29, -7 - lift * 5];
      points[3] = [14, -118];
      points[4] = [11 + counter * 20, -61 + Math.max(0, -Math.cos(t * TWO_PI)) * 5];
      points[5] = [10 + counter * 29, -7 - Math.max(0, -Math.cos(t * TWO_PI)) * 5];
      points[7] = [-44 - stride * 11, -150 + Math.abs(stride) * 4];
      points[8] = [-45 - stride * 20, -121 + Math.abs(stride) * 5];
      points[10] = [43 + stride * 11, -150 + Math.abs(counter) * 4];
      points[11] = [45 + stride * 20, -121 + Math.abs(counter) * 5];
    } else if (pose === "run") {
      points[1] = [-18 + stride * 28, -67 + Math.abs(stride) * 5];
      points[2] = [-13 + stride * 38, -18 - lift * 10];
      points[4] = [18 + counter * 28, -67 + Math.abs(counter) * 5];
      points[5] = [13 + counter * 38, -18 - Math.max(0, -Math.cos(t * TWO_PI)) * 10];
      points[7] = [-56, -166];
      points[8] = [-66, -190];
      points[10] = [51, -159];
      points[11] = [54, -188];
    } else if (pose === "wave") {
      points[10] = [56, -188];
      points[11] = [62 + Math.sin(t * TWO_PI * 2) * 9, -226];
    } else if (pose === "point") {
      points[10] = [63, -179];
      points[11] = [94, -173];
    } else if (pose === "sit") {
      points[0] = [-16, -88];
      points[1] = [8, -54];
      points[2] = [10, -6];
      points[3] = [16, -88];
      points[4] = [40, -54];
      points[5] = [42, -6];
      points[6] = [-31, -165];
      points[7] = [-44, -132];
      points[8] = [-30, -108];
      points[9] = [31, -165];
      points[10] = [44, -132];
      points[11] = [34, -108];
    } else if (pose === "reach") {
      points[10] = [62, -183];
      points[11] = [96, -203 + Math.sin(t * TWO_PI) * 3];
    }

    if (style === "broad") {
      for (let index = 6; index < points.length; index += 3) points[index][0] *= 1.08;
    } else if (style === "slim") {
      for (let index = 6; index < points.length; index += 3) points[index][0] *= 0.9;
    }
    return points;
  }

  function drawFoot(ankle, direction, colorName) {
    push();
    translate(ankle[0], ankle[1]);
    scale(direction, 1);
    noStroke();
    fill(colorName);
    beginShape();
    vertex(-5, -5);
    vertex(8, -5);
    vertex(24, 2);
    vertex(23, 8);
    vertex(-7, 8);
    vertex(-9, 4);
    endShape(CLOSE);
    fill(tint(colorName, 0.12));
    rect(-4, 4, 26, 3, 1);
    pop();
  }

  function drawHair(style, hair, x, y, width, direction) {
    const dark = tint(hair, -0.13);
    const light = tint(hair, 0.15);
    noStroke();
    if (style === "long") {
      fill(dark);
      polygon([
        [x - width * 0.52, y - 8], [x - width * 0.57, y + 14],
        [x - width * 0.43, y + 29], [x - width * 0.36, y + 13],
        [x - width * 0.3, y - 8],
      ], dark);
      polygon([
        [x + width * 0.52, y - 8], [x + width * 0.57, y + 14],
        [x + width * 0.43, y + 32], [x + width * 0.34, y + 13],
        [x + width * 0.3, y - 8],
      ], dark);
      fill(hair);
      ellipse(x, y, width + 7, width * 0.57);
      polygon([
        [x - width * 0.47, y - 2], [x - width * 0.2, y - 10],
        [x - width * 0.05, y + 4], [x + width * 0.14, y - 8],
        [x + width * 0.43, y - 1], [x + width * 0.26, y + 7],
      ], hair);
      noFill();
      stroke(light);
      strokeWeight(1.2);
      bezier(x - 14, y - 3, x - 17, y + 8, x - 15, y + 20, x - 12, y + 27);
      bezier(x + 14, y - 3, x + 17, y + 8, x + 15, y + 20, x + 12, y + 27);
    } else if (style === "bob") {
      fill(dark);
      ellipse(x - width * 0.39, y + 9, width * 0.37, width * 0.82);
      ellipse(x + width * 0.39, y + 9, width * 0.37, width * 0.82);
      fill(hair);
      ellipse(x, y - 1, width + 8, width * 0.69);
      rectMode(CENTER);
      rect(x, y + 2, width + 5, 10, 5);
      polygon([
        [x - width * 0.45, y + 1], [x - width * 0.2, y - 8],
        [x - width * 0.08, y + 5], [x + width * 0.1, y - 7],
        [x + width * 0.36, y + 2],
      ], hair);
      noFill();
      stroke(light);
      strokeWeight(1.3);
      arc(x - width * 0.24, y + 5, width * 0.28, width * 0.44, -1.3, 1.25);
      arc(x + width * 0.24, y + 5, width * 0.28, width * 0.44, PI - 1.25, PI + 1.3);
    } else if (style === "crop") {
      fill(dark);
      ellipse(x, y - 1, width + 5, width * 0.58);
      fill(hair);
      ellipse(x, y - 4, width + 2, width * 0.45);
      stroke(light);
      strokeWeight(1.1);
      for (let index = -3; index <= 3; index += 1) {
        const sx = x + index * 4.5;
        line(sx - 2, y - 8, sx + 1, y - 13 + Math.abs(index));
      }
    } else {
      fill(hair);
      ellipse(x, y - 3, width + 4, width * 0.59);
      polygon([
        [x - width * 0.46, y - 3], [x - width * 0.34, y - 14],
        [x - width * 0.12, y - 19], [x + width * 0.02, y - 13],
        [x + width * 0.24, y - 17], [x + width * 0.45, y - 2],
        [x + width * 0.08, y - 7], [x - width * 0.16, y - 5],
      ], hair);
      noFill();
      stroke(light);
      strokeWeight(1.3);
      arc(x - 8, y - 12, 19, 9, PI + 0.2, TWO_PI - 0.1);
      arc(x + 10, y - 11, 18, 8, PI + 0.1, TWO_PI - 0.2);
    }
    noStroke();
  }

  function drawFace(options, bob) {
    const skin = options.skin;
    const light = options.skinLight || tint(skin, 0.18);
    const x = 0;
    const y = -250 - bob;
    const headWidth = options.build === "broad" ? 43 : options.build === "slim" ? 37 : 40;
    const direction = options.facing || 1;

    noStroke();
    fill(skin);
    ellipse(-headWidth * 0.52, y + 4, 9, 15);
    ellipse(headWidth * 0.52, y + 4, 9, 15);
    ellipse(x, y, headWidth, 54);
    fill(light);
    ellipse(-6 * direction, y - 1, headWidth * 0.58, 42);
    drawHair(options.hairStyle, options.hair, x, y - 20, headWidth, direction);

    noFill();
    stroke(tint(options.hair, 0.08));
    strokeWeight(1.8);
    arc(-9, y - 2, 10, 5, PI + 0.2, TWO_PI - 0.2);
    arc(9, y - 2, 10, 5, PI + 0.2, TWO_PI - 0.2);
    stroke("#322522");
    strokeWeight(1.1);
    point(-9, y + 1);
    point(9, y + 1);
    noFill();
    stroke(tint(skin, -0.3));
    strokeWeight(1.2);
    line(direction * 2, y + 1, direction * 4, y + 11);
    arc(0, y + 17, 12, 5, 0.2, PI - 0.2);
    stroke(tint(skin, -0.15));
    arc(-14, y + 8, 10, 7, -1.1, 1.1);
    arc(14, y + 8, 10, 7, PI - 1.1, PI + 1.1);

    if (options.crown) {
      noStroke();
      fill("#e3b444");
      polygon([
        [x - 18, y - 25], [x - 12, y - 51], [x - 2, y - 38],
        [x + 7, y - 56], [x + 17, y - 27], [x + 11, y - 20], [x - 11, y - 20],
      ], "#d8aa37");
      fill("#f4d96b");
      rectMode(CENTER);
      rect(x, y - 24, 34, 7, 3);
      fill("#aa4862");
      ellipse(x + 2, y - 29, 7, 7);
      noFill();
      stroke("#2a6d7e");
      strokeWeight(4);
      bezier(x + 2, y - 49, x - 8, y - 67, x + 16, y - 79, x + 9, y - 96);
      stroke("#7cb77c");
      strokeWeight(2);
      bezier(x + 4, y - 60, x - 11, y - 73, x + 2, y - 88, x + 9, y - 96);
      noStroke();
      fill("#2f7990");
      ellipse(x + 9, y - 96, 10, 22);
      fill("#b7d86d");
      ellipse(x + 9, y - 95, 4, 10);
    }
  }

  function drawTorso(options, points, bob) {
    const shoulderY = points[6][1] - bob;
    const hipY = points[0][1] - bob;
    const broad = options.build === "broad" ? 1.12 : options.build === "slim" ? 0.9 : 1;
    const left = -31 * broad;
    const right = 31 * broad;

    polygon([
      [left, shoulderY + 2], [-22 * broad, hipY + 3], [0, hipY + 12],
      [22 * broad, hipY + 3], [right, shoulderY + 2], [15, -216 - bob], [-15, -216 - bob],
    ], options.shirt);
    polygon([[left + 3, shoulderY + 8], [-19 * broad, hipY + 2], [0, hipY - 7],
      [2, shoulderY + 8]], tint(options.shirt, 0.1));
    polygon([[-3, -216 - bob], [5, -213 - bob], [2, hipY + 7], [-2, hipY + 6]], options.shirtDetail);
    noStroke();
    fill(tint(options.shirt, -0.14));
    ellipse(0, hipY - 1, 32, 7);
    if (options.outfit === "dhoti") {
      noStroke();
      fill(options.trousers);
      polygon([[-21, hipY - 2], [-28, -65 - bob], [0, -47 - bob],
        [28, -65 - bob], [21, hipY - 2], [0, hipY + 17]], options.trousers);
      fill(tint(options.trousers, 0.14));
      polygon([[-3, hipY - 1], [-7, -61 - bob], [5, -56 - bob], [4, hipY + 13]], tint(options.trousers, 0.14));
      fill(options.shirtDetail);
      polygon([[10, -201 - bob], [20, -194 - bob], [5, -119 - bob], [-4, -122 - bob]], options.shirtDetail);
      fill("#be7a35");
      rectMode(CENTER);
      rect(0, hipY + 2, 43, 6, 3);
    }
  }

  function drawJewelry(options, bob) {
    if (options.outfit !== "dhoti") return;
    noFill();
    stroke("#efcf72");
    strokeWeight(3);
    arc(0, -211 - bob, 25, 27, 0.05, PI - 0.05);
    circle(-21, -187 - bob, 5);
    circle(21, -187 - bob, 5);
    stroke("#f5dc88");
    strokeWeight(2);
    arc(0, -207 - bob, 31, 30, 0.12, PI - 0.12);
    noStroke();
    fill("#e3b444");
    circle(0, -201 - bob, 7);
  }

  function drawNeckAndCollar(options, bob) {
    noStroke();
    fill(options.skin);
    rectMode(CENTER);
    rect(0, -220 - bob, 20, 31, 8);
    polygon([[-18, -218 - bob], [0, -207 - bob], [18, -218 - bob],
      [11, -198 - bob], [0, -207 - bob], [-11, -198 - bob]], options.shirtDetail);
  }

  function drawOutfit(options, points, bob) {
    const skin = options.skin;
    const light = options.skinLight || tint(skin, 0.16);
    const trousers = options.trousers;
    const shoes = options.shoes;
    const farArm = [points[6], points[7], points[8]];
    const nearArm = [points[9], points[10], points[11]];
    const leftLeg = [points[0], points[1], points[2]];
    const rightLeg = [points[3], points[4], points[5]];

    noStroke();
    fill("rgba(13,20,25,0.18)");
    ellipse(0, 9, 102, 17);

    limb(
      [farArm[0][0], farArm[0][1] - bob],
      [farArm[1][0], farArm[1][1] - bob],
      22,
      tint(options.shirt, -0.12),
    );
    limb(
      [farArm[1][0], farArm[1][1] - bob],
      [farArm[2][0], farArm[2][1] - bob],
      14,
      tint(skin, -0.08),
      tint(light, -0.04),
    );

    limb([leftLeg[0][0], leftLeg[0][1] - bob], [leftLeg[1][0], leftLeg[1][1] - bob], options.outfit === "dhoti" ? 24 : 29, tint(trousers, -0.08));
    limb([leftLeg[1][0], leftLeg[1][1] - bob], [leftLeg[2][0], leftLeg[2][1] - bob], options.outfit === "dhoti" ? 18 : 22, trousers, tint(trousers, 0.08));
    drawFoot([leftLeg[2][0], leftLeg[2][1] - bob], -1, shoes);

    limb([rightLeg[0][0], rightLeg[0][1] - bob], [rightLeg[1][0], rightLeg[1][1] - bob], options.outfit === "dhoti" ? 24 : 29, trousers);
    limb([rightLeg[1][0], rightLeg[1][1] - bob], [rightLeg[2][0], rightLeg[2][1] - bob], options.outfit === "dhoti" ? 18 : 22, tint(trousers, -0.04), tint(trousers, 0.06));
    drawFoot([rightLeg[2][0], rightLeg[2][1] - bob], 1, shoes);

    drawTorso(options, points, bob);
    drawNeckAndCollar(options, bob);
    drawJewelry(options, bob);

    limb(
      [nearArm[0][0], nearArm[0][1] - bob],
      [nearArm[1][0], nearArm[1][1] - bob],
      23,
      options.shirt,
      tint(options.shirt, 0.08),
    );
    limb(
      [nearArm[1][0], nearArm[1][1] - bob],
      [nearArm[2][0], nearArm[2][1] - bob],
      15,
      skin,
      light,
    );
    noStroke();
    fill(skin);
    ellipse(nearArm[2][0], nearArm[2][1] - bob, 15, 19);
    fill(light);
    ellipse(nearArm[2][0] - 4, nearArm[2][1] - bob - 2, 5, 9);
    if (options.flute) {
      push();
      translate(nearArm[2][0], nearArm[2][1] - bob);
      rotate(-0.22);
      noStroke();
      fill("#bd7b3c");
      rectMode(CENTER);
      rect(0, 0, 72, 6, 3);
      fill("#e8b86d");
      rect(0, -1, 70, 2, 1);
      fill("#754629");
      for (const holeX of [-17, -7, 7, 17]) ellipse(holeX, 0, 2.5, 3);
      pop();
    }
  }

  function draw(options) {
    const settings = mergePreset(options && options.preset, options);
    const pose = settings.pose || "idle";
    const phase = pose === "idle" ? 0 : clamp(settings.phase, 0, 1);
    const points = pointsForPose(pose, phase, settings.build);
    const x = Number.isFinite(settings.x) ? settings.x : width * 0.5;
    const y = Number.isFinite(settings.y) ? settings.y : height * 0.86;
    const heightValue = Math.max(90, Number(settings.height) || 320);
    const scaleValue = heightValue / 300;
    const bob = pose === "walk" ? Math.sin(phase * TWO_PI * 2) * 1.8 : 0;

    push();
    translate(x, y);
    scale((settings.facing || 1) < 0 ? -scaleValue : scaleValue, scaleValue);
    drawOutfit(settings, points, bob);
    drawFace(settings, bob);
    pop();
    return { name: settings.label || settings.preset || "human", pose, height: heightValue };
  }

  function lineup(options) {
    const settings = options || {};
    const names = settings.presets || Object.keys(PRESETS);
    const spacing = settings.spacing || width / (names.length + 1);
    const start = Number.isFinite(settings.x) ? settings.x : spacing;
    const y = Number.isFinite(settings.y) ? settings.y : height * 0.86;
    return names.map((preset, index) => draw(Object.assign({}, settings, {
      preset,
      x: start + index * spacing,
      y,
      phase: Number(settings.phase) || 0,
    })));
  }

  global.human = Object.freeze({
    draw,
    lineup,
    presets: PRESETS,
    poses: Object.freeze(["idle", "walk", "run", "wave", "point", "reach", "sit"]),
    describe: () => "Fully clothed, poseable p5.js human assets with editable skin, hair, clothing, build, pose, phase and height.",
  });
})(globalThis);
