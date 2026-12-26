/*
 * Astrax human rig. Exposes window.drawHuman and window.HUMAN_LOOKS.
 * Usage is documented in shared/human-rig-prompt.txt, which is also what Claude is given.
 */
(() => {

/* ---------- body shapes ---------- */
const BODIES = {
  adult: { head: 62, shoulder: 128, chest: 114, depth: 66, waist: 72, hips: 80, torso: 215, thigh: 235, shin: 230, upper: 150, fore: 142, arm: 29, leg: 40, eye: 1, jaw: 0, brow: 0, abs: false },
  child: { head: 76, shoulder: 76, chest: 72, depth: 48, waist: 62, hips: 64, torso: 145, thigh: 132, shin: 128, upper: 96, fore: 90, arm: 23, leg: 31, eye: 1.3, jaw: -1, brow: 0, abs: false },
  menace: { head: 62, shoulder: 168, chest: 158, depth: 84, waist: 80, hips: 84, torso: 240, thigh: 240, shin: 232, upper: 168, fore: 158, arm: 48, leg: 54, eye: 0.62, jaw: 1, brow: 1, abs: true },
  woman: { head: 60, shoulder: 98, chest: 88, depth: 56, waist: 56, hips: 94, torso: 205, thigh: 228, shin: 222, upper: 142, fore: 134, arm: 21, leg: 34, eye: 1.18, jaw: -1, brow: 0, abs: false },
  heavy: { head: 66, shoulder: 150, chest: 138, depth: 100, waist: 140, hips: 116, torso: 220, thigh: 222, shin: 215, upper: 150, fore: 138, arm: 40, leg: 56, eye: 0.95, jaw: 0, brow: 0, abs: false, belly: 28 },
  thin: { head: 60, shoulder: 106, chest: 86, depth: 48, waist: 50, hips: 62, torso: 220, thigh: 245, shin: 240, upper: 158, fore: 150, arm: 20, leg: 29, eye: 1, jaw: 0, brow: 0, abs: false },
};

// Jaw width and chin length multipliers.
const FACES = { oval: [1, 1], round: [1.14, 0.92], square: [1.16, 1.02], long: [0.92, 1.14] };

/* ---------- colours and attire ---------- */
const LOOKS = {
  krishna: { skin: '#4a8ad8', hair: '#17102a', hairStyle: 'long', bottom: '#f2a81d', trim: '#ffd968', sash: '#c22a35', scarf: '#f7c531', top: null, style: 'dhoti', divine: true, garland: true },
  villager: { skin: '#c4875a', hair: '#1c120c', bottom: '#eadfc4', trim: '#b98a3c', sash: '#8a2f24', scarf: null, top: '#2f8f7d', style: 'dhoti' },
  traveller: { skin: '#d8a075', hair: '#2a180e', bottom: '#2f4068', trim: '#d9c089', sash: '#5a3a22', scarf: null, top: '#c95a2e', style: 'pants', shoes: '#4a2e1c' },
  child: { body: 'child', skin: '#cf9268', hair: '#24140c', bottom: '#3f7a46', trim: '#f0cf6a', sash: '#d5532d', scarf: null, top: '#f0b83a', style: 'pants', shoes: '#4a2e1c' },
  asura: { body: 'menace', skin: '#8a4a42', hair: '#0c0708', hairStyle: 'long', bottom: '#3a1420', trim: '#c8912c', sash: '#7a0f16', scarf: null, top: null, style: 'dhoti', beard: true },
  elder: { skin: '#b98560', hair: '#d8d4cc', hairStyle: 'long', bottom: '#7a3248', trim: '#e0b450', sash: '#e0b450', scarf: '#e8dcc0', top: '#8d3a52', style: 'robe', beard: true, stoop: 10 },
  sage: { skin: '#c98f66', hair: '#15100e', hairStyle: 'topknot', bottom: '#d9731f', trim: '#f2c14e', sash: '#8a2f18', scarf: null, top: null, style: 'dhoti', strap: '#e0671f', beard: true },
  king: { skin: '#a96a48', hair: '#120c0a', bottom: '#5b1f6e', trim: '#f0c24a', sash: '#9c1f2c', scarf: '#9c1f2c', top: null, style: 'dhoti', crown: true, armor: '#d9a636', beard: true },
  demon: { body: 'menace', skin: '#5d3d63', hair: '#0a0608', hairStyle: 'long', bottom: '#2a0d12', trim: '#b9772a', sash: '#6e0c12', scarf: null, top: null, style: 'dhoti', horns: true, fangs: true, glowEyes: '#ffc21f', armor: '#5a4a3a', aura: '#ff2a12' },
  woman: { body: 'woman', skin: '#c88a62', hair: '#160e0a', hairStyle: 'braid', bottom: '#b22a55', trim: '#f0c24a', sash: '#d9a636', scarf: null, top: '#2f7a6a', style: 'sari', earrings: true, bindi: true },
  grandmother: { body: 'woman', skin: '#bd8763', hair: '#d9d5cd', hairStyle: 'bun', bottom: '#e8e0cc', trim: '#9c2f3a', sash: '#9c2f3a', scarf: null, top: '#8a3b46', style: 'sari', earrings: true, bindi: true, stoop: 16 },
  girl: { body: 'child', skin: '#cf9268', hair: '#1c100a', hairStyle: 'braid', bottom: '#d8467a', trim: '#ffd36a', sash: '#f0b83a', scarf: null, top: '#3f8fbf', style: 'skirt', earrings: true },
  merchant: { body: 'heavy', skin: '#c99068', hair: '#1a110c', bottom: '#efe2c4', trim: '#c4953c', sash: '#2f5d4a', scarf: null, top: '#8a5a9c', style: 'dhoti', turban: '#d8552e', moustache: true, face: 'round' },
  lakshmi: { body: 'woman', skin: '#e2a878', hair: '#140c0a', hairStyle: 'long', bottom: '#c81e3c', trim: '#ffcf4d', sash: '#e9b53c', scarf: null, top: '#d98a12', style: 'sari', crown: true, earrings: true, bindi: true },
};

let ctx;

/* ---------- helpers ---------- */
const rad = (d) => (d * Math.PI) / 180;
const beat = (t, hz, phase = 0) => Math.sin(2 * Math.PI * (t * hz + phase));

const longHex = (hex) => (hex.length === 4 ? '#' + [...hex.slice(1)].map((v) => v + v).join('') : hex);

function toneHex(hex, k) {
  const n = parseInt(longHex(hex).slice(1), 16), target = k > 0 ? 255 : 0, a = Math.abs(k);
  const mixed = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (target - v) * a));
  return '#' + mixed.map((v) => v.toString(16).padStart(2, '0')).join('');
}

function part(path, color, x0, x1, rim = 0.35) {
  const g = ctx.createLinearGradient(x0, 0, x1, 0);
  g.addColorStop(0, toneHex(color, 0.18));
  g.addColorStop(0.5, color);
  g.addColorStop(1, toneHex(color, -0.28));
  ctx.save();
  ctx.fillStyle = g;
  ctx.fill(path);
  if (rim) {
    ctx.clip(path);
    ctx.strokeStyle = toneHex(color, rim);
    ctx.lineWidth = 6;
    ctx.stroke(path);
  }
  ctx.restore();
}

function ink(path, color, width) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke(typeof path === 'string' ? new Path2D(path) : path);
  ctx.restore();
}

function oval(x, y, rx, ry, rot = 0) {
  const p = new Path2D();
  p.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, Math.PI * 2);
  return p;
}

function poly(points) {
  const p = new Path2D();
  points.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y)));
  p.closePath();
  return p;
}

// Closed curve through the midpoints of the given points.
function curved(points) {
  const p = new Path2D(), n = points.length;
  const mid = (i) => [(points[i % n][0] + points[(i + 1) % n][0]) / 2, (points[i % n][1] + points[(i + 1) % n][1]) / 2];
  p.moveTo(...mid(n - 1));
  for (let i = 0; i < n; i++) p.quadraticCurveTo(points[i][0], points[i][1], ...mid(i));
  p.closePath();
  return p;
}

function capsulePath(p, a, b, r0, r1) {
  const an = Math.atan2(b[1] - a[1], b[0] - a[0]);
  p.moveTo(a[0] + r0 * Math.cos(an + Math.PI / 2), a[1] + r0 * Math.sin(an + Math.PI / 2));
  p.arc(a[0], a[1], r0, an + Math.PI / 2, an - Math.PI / 2);
  p.arc(b[0], b[1], r1, an - Math.PI / 2, an + Math.PI / 2);
  p.closePath();
}

// A whole limb as one shape: the outline goes on first, so the fill hides every joint seam.
function tube(points, radii, color, extra) {
  const p = new Path2D();
  for (let i = 0; i < points.length - 1; i++) capsulePath(p, points[i], points[i + 1], radii[i], radii[i + 1]);
  if (extra) {
    const area = extra.reduce((sum, [x, y], i) => { const [u, v] = extra[(i + 1) % extra.length]; return sum + x * v - u * y; }, 0);
    p.addPath(poly(area < 0 ? extra.slice().reverse() : extra));
  }
  const xs = points.map((q) => q[0]), r = Math.max(...radii);
  ink(p, toneHex(color, 0.35), 5);
  part(p, color, Math.min(...xs) - r, Math.max(...xs) + r, 0);
}

function capsule(a, b, r0, r1, color) {
  tube([a, b], [r0, r1], color);
}

const between = (a, b, u) => a.map((v, i) => v + (b[i] - v) * u);

/* ---------- faces: brow tilt (+ frowns), brow lift, eye opening, mouth curve, mouth open ---------- */
const MOODS = {
  calm: { tilt: 0, lift: 0, eye: 1, curve: 7, open: 0 },
  happy: { tilt: -3, lift: 4, eye: 0.8, curve: 14, open: 0.25 },
  angry: { tilt: 15, lift: -3, eye: 0.72, curve: -7, open: 0 },
  sad: { tilt: -13, lift: 1, eye: 0.75, curve: -9, open: 0 },
  fear: { tilt: -9, lift: 10, eye: 1.3, curve: -4, open: 0.45 },
  roar: { tilt: 17, lift: -2, eye: 0.85, curve: -6, open: 1.1 },
  sleep: { tilt: -2, lift: 0, eye: 0, curve: 9, open: 0 },
  divine: { tilt: -2, lift: 6, eye: 1.3, curve: 11, open: 0 },
};

/* ---------- poses: angles in degrees ---------- */
// arm = [spread, pitch, forearmSpread, forearmPitch]  0 = hanging, pitch 90 = forward, 180 = up
// leg = [thighPitch, kneeBend, spread]
function basePose() {
  return { armL: [9, 0, 6, 12], armR: [9, 0, 6, 12], legL: [0, 0, 3], legR: [0, 0, 3], lean: 0, headTurn: 0, mouth: 0, handL: 'open', handR: 'open' };
}

function stride(t, hz, swing, knee, arm, elbow) {
  const s = beat(t, hz), c = beat(t, hz, 0.25);
  return {
    legL: [swing * s, 6 + knee * Math.max(0, c), 3], legR: [-swing * s, 6 + knee * Math.max(0, -c), 3],
    armL: [9, -arm * s, 6, -arm * s + elbow], armR: [9, arm * s, 6, arm * s + elbow],
  };
}

const POSES = {
  stand: () => ({}),
  walk: (t) => ({ ...stride(t, 1, 27, 55, 24, 22), lean: 4 }),
  run: (t) => ({ ...stride(t, 1.5, 46, 100, 55, 85), lean: 14, handL: 'fist', handR: 'fist' }),
  talk: (t) => ({
    armL: [18, 4, 14, 40 + 12 * beat(t, 0.5)], armR: [24, 16, 34 + 8 * beat(t, 0.75), 72 + 16 * beat(t, 1)],
    mouth: Math.abs(beat(t, 1.75) * beat(t, 0.75, 0.2)), headTurn: 7 * beat(t, 0.5),
  }),
  wave: (t) => ({ armR: [56, 20, 164 + 16 * beat(t, 1.5), 12], mouth: 0.25 }),
  // Elbows out, palms meeting upright in front of the chest.
  namaste: (t, b) => {
    const reach = b.shoulder - b.arm * 1.25 + b.upper * Math.sin(rad(14));
    const inward = -(Math.asin(Math.min(0.96, reach / b.fore)) * 180) / Math.PI;
    return { armL: [14, 20, inward, 112], armR: [14, 20, inward, 112], handL: 'pray', handR: 'pray', lean: 3 + beat(t, 0.25) };
  },
  point: () => ({ armR: [20, 72, 8, 92], handR: 'point', armL: [16, -8, 4, 10], handL: 'fist', lean: 5 }),
  angry: (t) => ({
    armL: [28, -6, 18, 34], armR: [28, -6, 18, 34], handL: 'fist', handR: 'fist',
    legL: [4, 8, 13], legR: [4, 8, 13], lean: 9 + 2 * beat(t, 2), mouth: 0.5 + 0.2 * beat(t, 3),
  }),
  bless: () => ({ armR: [24, 26, 8, 164], handR: 'open' }),
  chakra: () => ({ armR: [62, 20, 8, 170], handR: 'point', armL: [34, -6, -52, 46], handL: 'fist', legL: [0, 0, 9], legR: [0, 0, 9] }),
  attack: (t) => ({
    armR: [30, 138 + 14 * beat(t, 1), 8, 190 + 20 * beat(t, 1)], armL: [28, 62, -8, 92], handL: 'fist', handR: 'fist',
    legL: [38, 40, 7], legR: [-32, 6, 7], lean: 16, mouth: 0.8,
  }),
  sit: (t) => ({ legL: [86, 86, 5], legR: [86, 86, 5], armL: [10, 30, -6, 74], armR: [10, 30, -6, 74], headTurn: 6 * beat(t, 0.25) }),
  hold: () => ({ armR: [20, 14, 14, 78] }),
  // Explicit joint positions: [elbow, wrist] from the shoulder, [knee, ankle] from the hip.
  // The left side is underneath when reclining: that hand cradles the head.
  recline: () => ({
    headX: -45, mouth: 0,
    points: { armL: [[-95, 75], [6, -72]], armR: [[46, 128], [-6, 222]], legL: [[0, 232], [6, 458]], legR: [[58, 196], [-52, 372]] },
  }),
  // Kneeling on the ground, both hands reaching to the left.
  serve: (t) => ({
    headX: -18,
    points: { armL: [[-50, 95], [-150, 128 + 8 * beat(t, 0.5)]], armR: [[-118, 92], [-236, 134 - 8 * beat(t, 0.5)]], legL: [[-70, 70], [-6, 96]], legR: [[86, 66], [24, 96]] },
  }),
  carry: () => ({ armR: [46, 24, -12, 172] }),
};

/* ---------- skeleton: local x = sideways, y = down, z = forward ---------- */
const bone = (from, length, spread, pitch, side) => [
  from[0] + side * length * Math.sin(rad(spread)),
  from[1] + length * Math.cos(rad(spread)) * Math.cos(rad(pitch)),
  from[2] + length * Math.cos(rad(spread)) * Math.sin(rad(pitch)),
];

function buildSkeleton(B, pose, t) {
  const legs = [['legL', -1], ['legR', 1]].map(([key, side]) => {
    const [pitch, knee, spread] = pose[key];
    const hip = [side * B.hips * 0.55, 0, 0];
    const at = pose.points && pose.points[key];
    const kneeP = at ? [hip[0] + at[0][0], at[0][1], 0] : bone(hip, B.thigh, spread, pitch, side);
    const ankle = at ? [hip[0] + at[1][0], at[1][1], 0] : bone(kneeP, B.shin, spread, pitch - knee, side);
    return { side, hip, knee: kneeP, ankle };
  });
  // Put whichever foot is lowest on the ground, which gives walk bob and sitting for free.
  const pelvisY = -(Math.max(legs[0].ankle[1], legs[1].ankle[1]) + 30);
  legs.forEach((l) => [l.hip, l.knee, l.ankle].forEach((p) => { p[1] += pelvisY; }));

  const breath = beat(t, 0.25) * 3;
  const lean = rad(pose.lean);
  const up = (x, height, z = 0) => [x, pelvisY - height * Math.cos(lean), z + height * Math.sin(lean)];
  const shoulderH = B.torso - 24 + breath;
  const arms = [['armL', 'handL', -1], ['armR', 'handR', 1]].map(([key, hand, side]) => {
    const [spread, pitch, foreSpread, forePitch] = pose[key];
    const shoulder = up(side * (B.shoulder - B.arm * 0.85), shoulderH);
    const at = pose.points && pose.points[key];
    const reach = (p) => [shoulder[0] + p[0], shoulder[1] + p[1], shoulder[2]];
    const elbow = at ? reach(at[0]) : bone(shoulder, B.upper, spread, pitch, side);
    const wrist = at ? reach(at[1]) : bone(elbow, B.fore, foreSpread, forePitch, side);
    return { side, shoulder, elbow, wrist, hand: pose[hand] };
  });
  const headX = pose.headX || 0;
  return { legs, arms, up, pelvisY, neck: up(headX * 0.6, B.torso + 14 + breath), head: up(headX, B.torso + 30 + B.head * 1.18 + breath, 4) };
}

/* ---------- hand-held props, drawn upright at the wrist; facing is -1..1 ---------- */
function drawProp(kind, [x, y], B, facing, t) {
  const wood = '#8a5a2e', steel = '#d9dee6', gold = '#e9b53c';
  const shaft = (x0, y0, x1, y1, w, color = wood) => capsule([x0, y0], [x1, y1], w, w, color);
  if (kind === 'staff' || kind === 'spear') {
    shaft(x, -6, x, y - B.torso, 9);
    if (kind === 'spear') part(poly([[x - 22, y - B.torso], [x, y - B.torso - 90], [x + 22, y - B.torso]]), steel, x - 22, x + 22);
  } else if (kind === 'sword') {
    const tip = [x + 70 * facing, y - 250];
    shaft(x, y, tip[0], tip[1], 11, steel);
    shaft(x - 34, y - 26, x + 34, y - 26, 8, gold);
  } else if (kind === 'axe') {
    shaft(x, y + 70, x, y - 230, 10);
    const side = facing < 0 ? -1 : 1;
    part(new Path2D(`M ${x} ${y - 215} Q ${x + side * 70} ${y - 270} ${x + side * 105} ${y - 250} Q ${x + side * 135} ${y - 185} ${x + side * 105} ${y - 120} Q ${x + side * 70} ${y - 100} ${x} ${y - 155} Z`), steel, x - 135, x + 135);
  } else if (kind === 'bow') {
    const bend = facing < 0 ? -90 : 90;
    ink(`M ${x} ${y - 210} Q ${x + bend * 2} ${y} ${x} ${y + 210}`, wood, 16);
    ink(`M ${x} ${y - 210} L ${x} ${y + 210}`, '#f4ead2', 3);
  } else if (kind === 'pot') {
    part(oval(x, y - 45, 62, 58), '#b8643a', x - 62, x + 62);
    part(poly([[x - 28, y - 96], [x + 28, y - 96], [x + 36, y - 122], [x - 36, y - 122]]), '#c9764a', x - 36, x + 36);
    ink(oval(x, y - 45, 60, 14), gold, 6);
  } else if (kind === 'lamp') {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(x, y - 55, 0, x, y - 55, 170);
    g.addColorStop(0, 'rgba(255,190,80,.6)');
    g.addColorStop(1, 'rgba(255,120,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - 170, y - 225, 340, 340);
    ctx.restore();
    const lick = beat(t, 3) * 6;
    part(new Path2D(`M ${x} ${y - 30} Q ${x - 18} ${y - 52} ${x + lick} ${y - 86} Q ${x + 18} ${y - 52} ${x} ${y - 30} Z`), '#ffb02e', x - 18, x + 18, 0);
    part(new Path2D(`M ${x - 42} ${y - 32} Q ${x} ${y + 24} ${x + 42} ${y - 32} Z`), '#b8643a', x - 42, x + 42);
  }
}

/* ---------- body parts ---------- */
function handShape(wrist, elbow, B, color, kind, side) {
  const r = B.arm * 0.72;
  ctx.save();
  ctx.translate(wrist[0], wrist[1]);
  ctx.rotate(kind === 'pray' ? -Math.PI / 2 : Math.atan2(wrist[1] - elbow[1], wrist[0] - elbow[0]));
  const finger = (x0, y0, x1, y1, w = r * 0.28) => capsule([x0, y0], [x1, y1], w, w * 0.78, color);
  part(oval(r * 0.8, 0, r * 1.05, r * 0.92), color, -r, r * 2);
  if (kind === 'fist') {
    for (let i = 0; i < 4; i++) finger(r * 0.9, -r * 0.6 + i * r * 0.42, r * 1.7, -r * 0.55 + i * r * 0.4);
    finger(r * 0.4, -r * 0.7 * side, r * 1.3, -r * 0.5 * side, r * 0.32);
  } else if (kind === 'point') {
    for (let i = 1; i < 4; i++) finger(r * 0.9, -r * 0.6 + i * r * 0.42, r * 1.5, -r * 0.55 + i * r * 0.4);
    finger(r, -r * 0.55, r * 3.1, -r * 0.55);
    finger(r * 0.4, r * 0.7, r * 1.3, r * 0.4, r * 0.32);
  } else {
    for (let i = 0; i < 4; i++) finger(r, -r * 0.6 + i * r * 0.4, r * 2.55 - Math.abs(i - 1.3) * r * 0.22, -r * 0.7 + i * r * 0.46, r * 0.24);
    finger(r * 0.4, -r * 0.6 * side, r * 1.5, -r * 1.3 * side, r * 0.3);
  }
  ctx.restore();
}

function drawArm(a, B, L, proj, prop) {
  const s = proj(a.shoulder), e = proj(a.elbow), w = proj(a.wrist);
  const skin = L.style === 'robe' ? L.top : L.skin;
  tube([s, e, w], [B.arm * (B.abs ? 1.12 : 1), B.arm * 0.76, B.arm * 0.52], skin);
  if (L.top && L.style !== 'robe') capsule(s, between(s, e, 0.62), B.arm * 1.1, B.arm * 0.9, L.top);
  if (L.divine) {
    [between(s, e, 0.55), between(e, w, 0.84)].forEach((p, i) => ink(oval(p[0], p[1], B.arm * (i ? 0.58 : 0.86), 4, Math.atan2(w[1] - e[1], w[0] - e[0]) + (i ? 1.57 : 0.6)), '#f0bd3c', 7));
  }
  if (prop) prop(w);
  handShape(w, e, B, L.skin, a.hand, a.side);
}

function drawLeg(l, B, L, proj) {
  const hip = proj(l.hip), knee = proj(l.knee), ankle = proj(l.ankle);
  tube([hip, knee, ankle], [B.leg * 1.05, B.leg * 0.72, B.leg * 0.45], L.skin);
  const toe = proj([l.ankle[0] + l.side * 14, l.ankle[1] + 16, l.ankle[2] + B.leg * 1.7]);
  capsule(ankle, toe, B.leg * 0.5, B.leg * 0.34, L.shoes || L.skin);
  if (L.style === 'pants') tube([hip, knee, between(knee, ankle, 0.93)], [B.leg * 1.2, B.leg * 0.88, B.leg * 0.66], L.bottom);
  if (L.divine) ink(oval(ankle[0], ankle[1], B.leg * 0.52, 6), '#f0bd3c', 8);
}

// One draped silhouette with a gathered front, so it never reads as trousers.
function drawDhoti(B, L, S, yaw, proj) {
  const waist = torsoRows(B, S, yaw, proj)[4];
  const legs = S.legs.map((l) => {
    const hip = proj(l.hip), knee = proj(l.knee), ankle = proj(l.ankle);
    return { hip, knee, hem: between(knee, ankle, 0.55) };
  }).sort((a, b) => a.hem[0] - b.hem[0]);
  const [a, b] = legs, w = B.leg;
  const low = Math.max(a.hem[1], b.hem[1]);
  // The split between the legs only climbs when they step apart.
  const rise = Math.min(B.shin * 0.8, Math.max(0, b.hem[0] - a.hem[0] - w * 2.6) * 0.9);
  const notch = [(a.hem[0] + b.hem[0]) / 2, low - 12 - rise];
  const cloth = [[waist.x - waist.half, waist.y], [waist.x + waist.half, waist.y], [b.knee[0] + w * 1.5, b.knee[1] - w], [b.hem[0] + w * 1.25, b.hem[1]],
    [b.hem[0] - w * 0.6, b.hem[1] + 8], notch, [a.hem[0] + w * 0.6, a.hem[1] + 8], [a.hem[0] - w * 1.25, a.hem[1]], [a.knee[0] - w * 1.5, a.knee[1] - w]];
  legs.forEach((l, i) => tube([l.hip, l.knee], [w * 1.25, w * 1.1], L.bottom, i ? null : cloth));
  part(poly(cloth), L.bottom, waist.x - waist.half * 1.6, waist.x + waist.half * 1.6, 0);
  ink(`M ${cloth[3]} L ${cloth[4]} L ${notch} L ${cloth[6]} L ${cloth[7]}`, L.trim, 11);
  const dark = toneHex(L.bottom, -0.28);
  legs.forEach((l, i) => ink(`M ${waist.x + (i ? 1 : -1) * waist.half * 0.6} ${waist.y + 16} Q ${l.knee[0]} ${l.knee[1] - 40} ${l.hem[0]} ${l.hem[1] - 6}`, dark, 4));
  if (Math.cos(rad(yaw)) > 0.2) {
    const x = notch[0], y = waist.y + 14, end = notch[1] - 4;
    part(poly([[x - 12, y], [x + 12, y], [x + w * 0.85, end], [x, end - 16], [x - w * 0.85, end]]), toneHex(L.bottom, 0.18), x - w, x + w, 0);
    [-0.5, 0, 0.5].forEach((k) => ink(`M ${x + k * 14} ${y} L ${x + k * w} ${end - 14}`, dark, 3));
  }
}

// Torso outline from elliptical cross-sections, so it narrows correctly as the body turns.
function torsoRows(B, S, yaw, proj) {
  const c = Math.cos(rad(yaw)), s = Math.sin(rad(yaw));
  return [
    [B.torso + 12, B.head * 0.5, B.head * 0.48, 0], [B.torso - 8, B.shoulder, B.depth * 0.7, 0],
    [B.torso - 62, B.chest, B.depth, 8], [B.torso * 0.5, B.chest * 0.76, B.depth * 0.85, 6],
    [B.torso * 0.24, B.waist, B.depth * (B.belly ? 1 : 0.72), B.belly || 0], [-6, B.hips, B.depth * 0.86, -4],
  ].map(([height, w, d, bulge]) => {
    const p = proj(S.up(0, height, bulge));
    return { x: p[0], y: p[1], half: Math.hypot(w * c, d * s) };
  });
}

function drawTorso(B, L, S, yaw, proj) {
  const rows = torsoRows(B, S, yaw, proj);
  const outline = [...rows.map((r) => [r.x + r.half, r.y]), ...rows.slice().reverse().map((r) => [r.x - r.half, r.y])];
  const shape = curved(outline), wide = rows[1].half;
  part(shape, L.top || L.skin, rows[1].x - wide, rows[1].x + wide);

  const front = Math.cos(rad(yaw));
  const at = (x, height, z = B.depth * 0.9) => proj(S.up(x, height, z));
  const stroke3 = (a, q, b, color, w) => ink(`M ${a[0]} ${a[1]} Q ${q[0]} ${q[1]} ${b[0]} ${b[1]}`, color, w);
  ctx.save();
  ctx.clip(shape);
  if (front > 0.05) {
    const dark = toneHex(L.top || L.skin, -0.32), h = B.torso;
    if (!L.top) {
      [-1, 1].forEach((k) => stroke3(at(k * B.chest * 0.78, h - 58), at(k * B.chest * 0.44, h - 108), at(k * 6, h - 82), dark, B.abs ? 7 : 4));
      ink(oval(...at(0, B.torso * 0.2), 4, 6), dark, 4);
    }
    if (B.abs && !L.top) {
      stroke3(at(0, h - 90), at(0, h * 0.4), at(0, h * 0.2), dark, 5);
      [0.46, 0.33, 0.21].forEach((u) => [-1, 1].forEach((k) => stroke3(at(k * 8, h * u), at(k * 25, h * u + 10), at(k * 42, h * u - 2), dark, 5)));
    }
    if (L.style === 'robe') stroke3(at(-B.head * 0.5, h), at(B.head * 0.2, h * 0.6), at(B.waist * 0.6, 0), L.trim, 11);
  } else {
    const dark = toneHex(L.top || L.skin, -0.3);
    stroke3(at(0, B.torso - 20, -B.depth), at(0, B.torso * 0.5, -B.depth * 0.8), at(0, 20, -B.depth * 0.8), dark, 4);
    [-1, 1].forEach((k) => stroke3(at(k * B.chest * 0.75, B.torso - 40, -B.depth), at(k * B.chest * 0.3, B.torso - 70, -B.depth), at(k * 24, B.torso - 135, -B.depth), dark, 4));
  }
  ctx.restore();

  if (L.style === 'sari' && front > -0.2) {
    const h = B.torso, pallu = curved([at(B.waist * 1.1, h * 0.26), at(B.waist * 0.7, -12), at(-B.chest * 0.15, h * 0.34), at(-B.shoulder * 0.85, h - 34),
      at(-B.shoulder * 0.42, h + 2), at(B.chest * 0.1, h * 0.66)]);
    part(pallu, L.bottom, rows[1].x - wide, rows[1].x + wide);
    stroke3(at(-B.shoulder * 0.42, h), at(B.chest * 0.2, h * 0.6), at(B.waist, h * 0.24), L.trim, 9);
  }
  if (L.strap) {
    const a = at(-B.shoulder * 0.66, B.torso - 14, B.depth * 0.6 * Math.sign(front || 1)), b = at(B.waist * 0.8, 12, B.depth * 0.6 * Math.sign(front || 1));
    ink(`M ${a} L ${b}`, L.strap, 26);
    ink(`M ${a} L ${b}`, L.trim, 5);
  }
  if (L.armor) {
    [-1, 1].forEach((k) => {
      const p = proj(S.up(k * (B.shoulder - B.arm * 0.7), B.torso - 22));
      part(oval(p[0], p[1], B.arm * 1.45, B.arm * 1.05, k * 0.35), L.armor, p[0] - B.arm * 1.5, p[0] + B.arm * 1.5);
      ink(oval(p[0], p[1], B.arm * 0.9, B.arm * 0.6, k * 0.35), L.sash, 5);
    });
    if (front > 0.1) {
      const plate = curved([at(-B.chest * 0.55, B.torso - 40), at(B.chest * 0.55, B.torso - 40), at(B.waist * 0.6, B.torso * 0.34), at(0, B.torso * 0.22), at(-B.waist * 0.6, B.torso * 0.34)]);
      part(plate, L.armor, rows[1].x - B.chest * 0.6, rows[1].x + B.chest * 0.6);
      part(oval(...at(0, B.torso * 0.6), 15, 15), L.sash, rows[1].x - 16, rows[1].x + 16);
    }
  }
  if (L.garland && front > -0.3) {
    [-1, 1].forEach((k) => {
      for (let i = 0; i <= 15; i++) {
        const u = i / 15;
        const p = at(k * B.shoulder * 0.62 * (1 - 0.88 * u * u), B.torso - 14 - (B.torso + 90) * u, B.depth * (0.5 + 0.6 * Math.min(1, u * 3)));
        part(oval(p[0], p[1], 12, 11), ['#c22a35', '#f7ecd2', '#f7b02c'][i % 3], p[0] - 12, p[0] + 12, 0);
      }
    });
  }
  if (L.divine) {
    for (let i = 0; i <= 22; i++) {
      const a = (i / 22) * Math.PI * 2;
      const x = Math.cos(a) * B.head * 0.62, z = Math.sin(a) * B.depth * 0.85;
      if (-x * Math.sin(rad(yaw)) + z * front < -6) continue;
      const p = proj(S.up(x, B.torso - 18 - Math.max(0, Math.sin(a)) * 78, z));
      part(oval(p[0], p[1], 6, 6), '#f7ecd2', p[0] - 6, p[0] + 6);
    }
  }
}

function drawWaist(B, L, S, yaw, proj) {
  const rows = torsoRows(B, S, yaw, proj), hip = rows[5], waist = rows[4];
  if (['robe', 'sari', 'skirt'].includes(L.style)) {
    const feet = S.legs.map((l) => proj(l.ankle)).sort((a, b) => a[0] - b[0]);
    const spread = Math.abs(Math.cos(rad(yaw))) * B.hips * 0.5 + B.leg;
    const mid = (feet[0][0] + feet[1][0]) / 2, low = Math.max(feet[0][1], feet[1][1]);
    // Cap the hem so a long stride does not stretch the cloth into a wide triangle.
    const hem = Math.min((feet[1][0] - feet[0][0]) / 2 + spread, B.hips * 1.5);
    const skirt = poly([[waist.x - waist.half, waist.y], [waist.x + waist.half, waist.y],
      [mid + hem, feet[1][1] - 4], [mid, low + 6], [mid - hem, feet[0][1] - 4]]);
    part(skirt, L.bottom, mid - hem, mid + hem);
    ink(skirt, L.trim, 6);
    [-0.45, 0, 0.45].forEach((k) => ink(`M ${waist.x + k * waist.half} ${waist.y + 16} L ${mid + k * hem * 1.4} ${low - 14}`, toneHex(L.bottom, -0.25), 3));
  } else if (L.style === 'dhoti') {
    drawDhoti(B, L, S, yaw, proj);
  } else {
    part(curved([[waist.x - waist.half - 2, waist.y], [waist.x + waist.half + 2, waist.y], [hip.x + hip.half + 8, hip.y],
      [hip.x, hip.y + 66], [hip.x - hip.half - 8, hip.y]]), L.bottom, hip.x - hip.half, hip.x + hip.half);
  }
}

function drawBelt(B, L, S, yaw, proj) {
  const rows = torsoRows(B, S, yaw, proj), w = rows[4], y = w.y + 8;
  part(poly([[w.x - w.half - 4, y - 14], [w.x + w.half + 4, y - 14], [w.x + w.half + 6, y + 14], [w.x - w.half - 6, y + 14]]), L.sash, w.x - w.half, w.x + w.half);
  ink(`M ${w.x - w.half - 4} ${y - 12} L ${w.x + w.half + 4} ${y - 12}`, L.trim, 6);
  const tie = proj(S.up(0, B.torso * 0.2, B.depth * 0.9));
  if (Math.cos(rad(yaw)) > -0.2 && (L.style === 'robe' || (L.style === 'dhoti' && L.divine))) {
    const x = tie[0] + w.half * 0.45;
    part(poly([[x - 14, y], [x + 14, y], [x + 22, y + B.thigh * 0.6], [x, y + B.thigh * 0.5], [x - 20, y + B.thigh * 0.6]]), L.sash, x - 24, x + 24);
  }
}

// A trailing length of cloth from one shoulder: scarf ends, or the free end of a sari.
function drawDrape(side, color, stripe, B, S, proj, t) {
  const flap = beat(t, 0.75, side * 0.13) * 22;
  const pts = [[B.shoulder * 0.75, B.torso - 2, 0], [B.shoulder * 1.45, B.torso * 0.45, -34], [B.shoulder * 1.25, -40, -56], [B.shoulder * 1.9 + flap, -B.thigh * 0.62, -76]]
    .map(([x, h, z]) => proj(S.up(side * x, h, z)));
  const path = `M ${pts[0]} C ${pts[1]} ${pts[2]} ${pts[3]}`;
  ink(path, toneHex(color, -0.35), 46);
  ink(path, color, 36);
  ink(path, stripe, 6);
}

/* ---------- head ---------- */
function drawHead(B, L, center, yaw, t, mouth, M) {
  const hw = B.head, c = Math.cos(rad(yaw)), s = Math.sin(rad(yaw));
  const tilt = M.tilt + B.brow * 9, curve = B.brow && M.curve === 7 ? -4 : M.curve, gape = Math.max(mouth * 0.6, M.open);
  const half = Math.hypot(hw * c, hw * 1.06 * s);
  const front = hw * 0.3 * s;
  const [wide, long] = FACES[L.face] || FACES.oval;
  const jawW = half * (B.jaw > 0 ? 0.82 : B.jaw < 0 ? 0.76 : 0.74) * wide;
  const chin = (B.jaw > 0 ? 1.2 : B.jaw < 0 ? 0.98 : 1.1) * long;
  const bald = L.hairStyle === 'bald';
  const shape = curved([
    [-half, -hw * 0.75], [-half * 0.6, -hw * 1.14], [half * 0.6, -hw * 1.14], [half, -hw * 0.75],
    [half * (1 - 0.04 * s), hw * 0.25], [jawW + front * 0.9, hw * (B.jaw > 0 ? 1.02 : 0.78)],
    [front * 1.5 + half * 0.22, hw * chin], [front * 1.5 - half * 0.22, hw * chin],
    [-jawW + front * 0.9, hw * (B.jaw > 0 ? 1.02 : 0.78)], [-half * (1 + 0.04 * s), hw * 0.25],
  ]);
  // A feature at longitude lon sits at hw*sin(lon+yaw) and is squashed by cos(lon+yaw).
  const place = (lon, radius = hw) => ({ x: radius * Math.sin(rad(lon + yaw)), k: Math.cos(rad(lon + yaw)) });
  const ears = () => [-92, 92].forEach((lon) => {
    const e = place(lon, hw * 1.02);
    if (e.k < -0.25) return;
    part(oval(e.x, hw * 0.08, hw * 0.13 + hw * 0.08 * Math.max(0, e.k), hw * 0.27), L.skin, e.x - hw * 0.2, e.x + hw * 0.2);
    if (L.divine || L.earrings) ink(oval(e.x, hw * 0.48, hw * 0.13, hw * 0.16), '#f0bd3c', 7);
  });

  ctx.save();
  ctx.translate(center[0], center[1]);
  if (c > 0) ears();

  // Whole skull in hair colour, then the face window: longitudes -78..78 that are in view.
  part(shape, bald ? L.skin : L.hair, -half, half, 0.2);
  const lo = Math.max(-90, yaw - 78), hi = Math.min(90, yaw + 78);
  if (lo < hi && !bald) {
    const x0 = lo <= -90 ? -hw * 2 : half * Math.sin(rad(lo)), x1 = hi >= 90 ? hw * 2 : half * Math.sin(rad(hi));
    ctx.save();
    ctx.clip(shape);
    // An edge inside the head is a hairline, so curve it like a temple and sideburn.
    const sweepL = lo > -90 ? Math.max(0, half + x0) * 0.6 : 0, sweepR = hi < 90 ? Math.max(0, half - x1) * 0.6 : 0;
    const face = new Path2D();
    face.moveTo(x0, hw * 2);
    face.bezierCurveTo(x0, hw * 0.9, x0 + sweepL, hw * 0.4, x0, -hw * 0.3);
    face.quadraticCurveTo(x0 + (x1 - x0) * 0.1, -hw * 0.82, (x0 + x1) / 2, -hw * 0.8);
    face.quadraticCurveTo(x1 - (x1 - x0) * 0.1, -hw * 0.82, x1, -hw * 0.3);
    face.bezierCurveTo(x1 - sweepR, hw * 0.4, x1, hw * 0.9, x1, hw * 2);
    face.closePath();
    part(face, L.skin, -half, half, 0);
    ctx.restore();
    ink(shape, toneHex(L.skin, -0.35), 2);
  }

  const blink = M.eye === 0 ? 0.04 : (t % 3.3) > 3.15 ? 0.12 : 1;
  [-27, 27].forEach((lon) => {
    const e = place(lon, hw * 0.93);
    if (e.k < 0.14) return;
    const side = Math.sign(lon), u = hw / 80;
    ctx.save();
    ctx.translate(e.x, -hw * 0.07);
    ctx.scale(side * e.k * u * 1.12, u * 1.12);
    const open = new Path2D(B.brow ? 'M -24 2 C -12 -9 10 -12 28 -8 C 17 8 -9 9 -24 2 Z' : 'M -24 2 C -13 -13 11 -16 28 -6 C 16 11 -10 12 -24 2 Z');
    ctx.save();
    ctx.scale(1, blink * Math.min(1.3, Math.max(0.65, B.eye * M.eye)));
    if (L.glowEyes) { ctx.shadowColor = L.glowEyes; ctx.shadowBlur = 18; }
    part(open, L.glowEyes || '#fbf5e8', -24, 28, 0);
    ctx.clip(open);
    part(oval(0, -1, 9.5 * Math.min(1.15, B.eye + 0.1), 10 * Math.min(1.15, B.eye + 0.1)), L.glowEyes || (B.brow ? '#b0601c' : '#5a2e14'), -10, 10, 0);
    ctx.fillStyle = '#08040c';
    ctx.fill(oval(0, -1, L.glowEyes ? 2.5 : 4.6, 4.8));
    ctx.fillStyle = '#fff';
    ctx.fill(oval(-side * 3.5, -5, 2.6, 2.6));
    ctx.restore();
    ink(blink < 1 ? 'M -25 2 Q 2 8 28 -5' : 'M -26 3 C -14 -14 11 -19 33 -8', '#160c24', B.brow ? 6 : 4.5);
    // Positive tilt drops the inner end of the brow (negative x) and raises the outer end.
    const lift = -M.lift;
    ink(`M -24 ${-22 + tilt + lift} Q 3 ${-38 + lift}     32 ${-25 - tilt * 0.6 + lift}`, toneHex(L.hair, -0.15), B.brow || tilt > 8 ? 9 : 5);
    ctx.restore();
        if (L.glasses) ink(oval(e.x, -hw * 0.07, hw * 0.25 * e.k, hw * 0.21), '#2a1c14', 4);
  });
  if (tilt > 8 && c > 0.3) [-1, 1].forEach((k) => ink(`M ${s * hw + k * 5 * c} ${-hw * 0.34} L ${s * hw + k * 9 * c} ${-hw * 0.17}`, toneHex(L.skin, -0.4), 3));

  // Nose, mouth and facial hair follow the face round as it turns.
  const mid = place(0, hw * 0.95);
  if (mid.k > -0.1) {
    const k = Math.max(0.12, mid.k), skinDark = toneHex(L.skin, -0.36), n = L.nose || 1;
    const nx = mid.x + s * hw * 0.16 * n, tipY = hw * (0.2 + 0.16 * n);
    if (L.glasses && c > 0.3) ink(`M ${mid.x - hw * 0.15 * k} ${-hw * 0.1} Q ${mid.x} ${-hw * 0.18} ${mid.x + hw * 0.15 * k} ${-hw * 0.1}`, '#2a1c14', 4);
    if (Math.abs(s) > 0.55) {
      const edge = Math.sign(s) * half * 0.94;
      part(curved([[edge - Math.sign(s) * 6, -hw * 0.1], [edge + Math.sign(s) * hw * 0.04, hw * 0.1], [edge + Math.sign(s) * hw * 0.17 * n, tipY - hw * 0.03], [edge - Math.sign(s) * 8, tipY + hw * 0.08]]), L.skin, edge - 14, edge + 14, 0);
    }
    ink(`M ${mid.x + 3 * k} ${-hw * 0.02} Q ${nx + 2} ${tipY - hw * 0.1} ${nx + hw * 0.1 * n * (s < 0 ? -1 : 1)} ${tipY} Q ${nx} ${tipY + hw * 0.08} ${mid.x - hw * 0.1 * n * k} ${tipY + hw * 0.03}`, skinDark, 3.5);
    if (L.bindi) part(oval(mid.x, -hw * 0.38, 5 * k, 6), '#c4182a', mid.x - 5, mid.x + 5, 0);
    if (L.beard) {
      part(curved([[mid.x - hw * 0.8 * k, hw * 0.3], [mid.x, hw * 0.5], [mid.x + hw * 0.8 * k, hw * 0.3], [mid.x + hw * 0.62 * k, hw * 1.15], [mid.x, hw * 1.75], [mid.x - hw * 0.62 * k, hw * 1.15]]), L.hair, mid.x - hw, mid.x + hw, 0.18);
    }
    // One mouth shape: the lower lip drops from the smile line, so no second line is left behind.
    // Turned sideways it stays inside the face instead of shrinking to a sliver on the edge.
    const my = hw * 0.63, mw = hw * (gape > 0.9 ? 0.42 : 0.3) * Math.max(k, Math.abs(s) * 0.55);
    const mx = mid.x - s * mw * 0.6, left = mx - mw, right = mx + mw, corner = my - 2;
    if (gape > 0.08) {
      const upper = my + curve * 0.5, lower = upper + 4 + gape * hw * 0.62;
      const mouthShape = new Path2D(`M ${left} ${corner} Q ${mx} ${upper} ${right} ${corner} Q ${mx} ${lower} ${left} ${corner} Z`);
      const teethTop = (corner + upper) / 2, depth = (lower - upper) / 2;
      ctx.save();
      ctx.fillStyle = '#3a0c18';
      ctx.fill(mouthShape);
      ctx.clip(mouthShape);
      if (L.fangs || gape > 0.9) [-1, 1].forEach((side) => part(poly([[mx + side * mw * 0.66, teethTop - 4], [mx + side * mw * 0.24, teethTop - 4], [mx + side * mw * 0.45, teethTop + depth * (L.fangs ? 0.95 : 0.6)]]), '#fff8e8', left, right, 0));
      ctx.restore();
      ink(mouthShape, '#8c2f52', 4);
    } else {
      ink(`M ${left} ${corner} Q ${mx} ${my + curve} ${right} ${corner}`, '#8c2f52', 5);
      ink(`M ${mx - mw * 0.55} ${my + 10} Q ${mx} ${my + 15} ${mx + mw * 0.55} ${my + 10}`, '#b85a7c', 5);
    }
    if (L.moustache) part(new Path2D(`M ${mx} ${my - 16} Q ${mx - mw} ${my - 20} ${mx - mw * 1.7} ${my + 6} Q ${mx - mw * 0.8} ${my - 2} ${mx} ${my - 6} Q ${mx + mw * 0.8} ${my - 2} ${mx + mw * 1.7} ${my + 6} Q ${mx + mw} ${my - 20} ${mx} ${my - 16} Z`), L.hair, mx - mw * 2, mx + mw * 2, 0);
    if (L.divine) {
      ink(`M ${mid.x} ${-hw * 0.8} L ${mid.x} ${-hw * 0.36}`, '#e0242c', 4);
    }
  }

  if (c <= 0) ears();
  if (L.hairStyle === 'topknot') [[-1.3, 0.62], [-1.85, 0.44], [-2.25, 0.3]].forEach(([y, r]) => {
    part(oval(0, y * hw, r * half, r * hw * 0.75), L.hair, -r * half, r * half, 0.3);
    ink(`M ${-r * half} ${(y + r * 0.35) * hw} Q 0 ${(y + r * 0.7) * hw} ${r * half} ${(y + r * 0.35) * hw}`, L.trim, 6);
  });
  if (L.horns) [-1, 1].forEach((k) => {
    const x = k * Math.max(hw * 0.35, half * 0.7);
    part(new Path2D(`M ${x - 14} ${-hw * 0.85} Q ${x + k * hw * 0.75} ${-hw * 1.2} ${x + k * hw * 0.55} ${-hw * 2} Q ${x + k * hw * 0.25} ${-hw * 1.35} ${x + 14} ${-hw * 1.02} Z`), '#e8d8b8', x - hw, x + hw);
  });
  if (L.turban) {
    const w = half * 1.1;
    part(new Path2D(`M ${-w} ${-hw * 0.58} C ${-w * 1.15} ${-hw * 1.45} ${-w * 0.5} ${-hw * 1.75} 0 ${-hw * 1.72} C ${w * 0.5} ${-hw * 1.75} ${w * 1.15} ${-hw * 1.45} ${w} ${-hw * 0.58} Q 0 ${-hw * 1.0} ${-w} ${-hw * 0.58} Z`), L.turban, -w, w);
    [0, 0.3, 0.58].forEach((d) => ink(`M ${-w * 0.95} ${-hw * (0.72 + d)} Q ${w * 0.1} ${-hw * (1.05 + d)} ${w * 0.8} ${-hw * (1.02 + d * 0.7)}`, toneHex(L.turban, -0.3), 4));
  }
  if (L.divine || L.crown) crown(hw, half, s, L.divine && L.feather !== false);
  ctx.restore();
}

function crown(hw, half, s, feather) {
  const base = -hw * 0.82, w = half * 1.03;
  const at = (x, y) => [x * w, base + y * hw];
  part(poly([at(-0.95, 0), at(-1.08, -0.9), at(-0.68, -0.55), at(-0.56, -1.45), at(-0.26, -1.2), at(0, -2.35), at(0.26, -1.2), at(0.56, -1.45), at(0.68, -0.55), at(1.08, -0.9), at(0.95, 0)]), '#e9b53c', -w, w);
  part(poly([at(-1, -0.04), at(0, -0.3), at(1, -0.04), at(1, 0.22), at(0, -0.02), at(-1, 0.22)]), '#f4c94e', -w, w);
  [[0, -0.55, 0.16], [-0.62, -0.4, 0.09], [0.62, -0.4, 0.09], [0, -1.35, 0.11]].forEach(([x, y, r]) => part(oval(...at(x, y), r * hw, r * hw), '#c22a35', x * w - r * hw, x * w + r * hw));
  if (!feather) return;
  ctx.save();
  ctx.translate(half * 0.35 - s * half * 0.5, base - hw * 1.2);
  ctx.rotate(0.3 - s * 0.6);
  ink(`M 0 0 L 0 ${-hw * 1.1}`, '#e9b53c', 4);
  [[0.42, 0.64, '#1f9d78'], [0.28, 0.42, '#e9b53c'], [0.19, 0.28, '#2a8fe0'], [0.1, 0.15, '#1c155c']]
    .forEach(([rx, ry, color]) => part(oval(0, -hw * 1.45 + (0.42 - rx) * hw * 0.5, rx * hw, ry * hw), color, -rx * hw, rx * hw));
  ctx.restore();
}

function backHair(B, L, center, yaw, t) {
  const hw = B.head, s = Math.sin(rad(yaw)), c = Math.cos(rad(yaw)), sway = beat(t, 0.5) * 7;
  const full = L.hairStyle === 'long';
  const x = center[0] - s * hw * 0.55, y = center[1], w = Math.hypot(hw * 1.5 * c, hw * 0.85 * s) * (full ? 1 : 0.78);
  const long = full ? 2.5 : 0.7;
  part(curved([[x - w * 0.7, y - hw * 0.8], [x, y - hw * 1.15], [x + w * 0.7, y - hw * 0.8], [x + w * 0.9, y + hw * 0.6],
    [x + w * 1.05 + sway, y + hw * long], [x + w * 0.4 + sway, y + hw * (long - 0.3)], [x + sway, y + hw * (long + 0.2)],
    [x - w * 0.4 + sway, y + hw * (long - 0.3)], [x - w * 1.05 + sway, y + hw * long], [x - w * 0.9, y + hw * 0.6]]), L.hair, x - w, x + w, 0.2);
  if (L.hairStyle === 'bun') {
    const bx = center[0] - s * hw * 1.1, by = y + hw * 0.7;
    part(oval(bx, by, hw * 0.66, hw * 0.55), L.hair, bx - hw * 0.66, bx + hw * 0.66);
    ink(oval(bx, by, hw * 0.34, hw * 0.28), toneHex(L.hair, -0.25), 4);
  }
}

// Plait from the nape; brought over one shoulder when seen from the front so it stays visible.
function braid(B, L, center, yaw, t) {
  const hw = B.head, s = Math.sin(rad(yaw)), c = Math.cos(rad(yaw)), sway = beat(t, 0.5) * 8;
  const x = center[0] - s * hw * 0.85 + Math.max(0, c) * hw * 1.05;
  for (let i = 0; i < 11; i++) {
    const u = i / 10, px = x + sway * u + (i % 2 ? 4 : -4), py = center[1] + hw * (0.55 + 3.4 * u), r = hw * (0.34 - 0.16 * u);
    part(oval(px, py, r, r * 1.25, i % 2 ? 0.5 : -0.5), L.hair, px - r, px + r, 0.3);
  }
  ink(oval(x + sway, center[1] + hw * 4.05, hw * 0.16, hw * 0.07), L.trim, 8);
}

/* ---------- chakra: a flat disc spinning horizontally above the finger ---------- */
function chakra(x, y, r, t) {
  ctx.save();
  ctx.translate(x, y);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 2);
  g.addColorStop(0, 'rgba(255,170,40,.55)');
  g.addColorStop(1, 'rgba(255,120,0,0)');
  ctx.scale(1, 0.55);
  ctx.fillStyle = g;
  ctx.fillRect(-r * 2, -r * 2, r * 4, r * 4);
  ctx.restore();
  const disc = (dy, color) => {
    ctx.save();
    ctx.translate(0, dy);
    ctx.scale(1, 0.3);
    ctx.rotate((t * Math.PI * 3) % (Math.PI * 2));
    const p = new Path2D();
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2, q = i % 2 ? r : r * 1.28;
      p.lineTo(Math.cos(a) * q, Math.sin(a) * q);
    }
    p.closePath();
    p.moveTo(r * 0.68, 0);
    p.arc(0, 0, r * 0.68, 0, Math.PI * 2, true);
    part(p, color, -r, r, 0.5);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      ink(`M 0 0 L ${Math.cos(a) * r * 0.7} ${Math.sin(a) * r * 0.7}`, color, 7);
    }
    part(oval(0, 0, r * 0.18, r * 0.18), '#c22a35', -r * 0.2, r * 0.2);
    ctx.restore();
  };
  disc(9, '#8a5a14');
  disc(0, '#f2c044');
  ctx.restore();
}

/* ---------- the one call you need ---------- */
function drawHuman({ x, y, size = 1, yaw = 0, pose = 'stand', t = 0, body, look = 'villager', mood = 'calm', hold, adjust }) {
  ctx = drawingContext;
  // Unknown names fall back to a default, so a typo never stops the film.
  const L = (typeof look === 'object' && look) || LOOKS[look] || LOOKS.villager;
  const B = BODIES[body || L.body] || BODIES.adult;
  const turn = ((((yaw + 180) % 360) + 360) % 360) - 180;
  const P = { ...basePose(), ...(POSES[pose] || POSES.stand)(t, B) };
  P.lean += L.stoop || 0;
  if (pose === 'carry') hold = hold || 'pot';
  if (hold && P.handR !== 'pray') P.handR = 'fist';
  const S = buildSkeleton(B, P, t);
  const c = Math.cos(rad(turn)), s = Math.sin(rad(turn));
  // 'dragged' is a hand or foot moved in the scene editor.
  const proj = (p) => [p[0] * c + p[2] * s + (p.dragged ? p.dragged[0] : 0), p[1] + (p.dragged ? p.dragged[1] : 0)];
  const depth = (p) => -p[0] * s + p[2] * c;
  const headYaw = turn + P.headTurn, head = proj(S.head);
  const prop = hold && ((w) => drawProp(hold, w, B, s, t));

  // A reclining figure lies head to the left, with x, y at its feet.
  let frame = ctx.getTransform().translate(x, y);
  if (pose === 'recline') frame = frame.rotate(-80);
  frame = frame.scale(size);
  const joints = { handL: [S.arms[0], 'wrist', 'elbow'], handR: [S.arms[1], 'wrist', 'elbow'], footL: [S.legs[0], 'ankle', 'knee'], footR: [S.legs[1], 'ankle', 'knee'] };
  const density = pixelDensity(), inverse = frame.inverse(), placed = {};
  Object.entries(joints).forEach(([name, [limb, end, mid]]) => {
    const move = adjust && adjust[name];
    if (move) {
      const local = [(inverse.a * move[0] + inverse.c * move[1]) * density, (inverse.b * move[0] + inverse.d * move[1]) * density];
      limb[end].dragged = local;
      limb[mid].dragged = [local[0] / 2, local[1] / 2];
    }
    const [px, py] = proj(limb[end]);
    placed[name] = [(frame.a * px + frame.c * py + frame.e) / density, (frame.b * px + frame.d * py + frame.f) / density];
  });

  const layers = [];
  const add = (z, fn) => layers.push([z, fn]);
  S.legs.forEach((l) => add(-1000 + depth(l.knee), () => drawLeg(l, B, L, proj)));
  add(-800, () => drawWaist(B, L, S, turn, proj));
  add(0, () => drawTorso(B, L, S, turn, proj));
  add(1, () => drawBelt(B, L, S, turn, proj));
  S.arms.forEach((a) => {
    const z = (depth(a.elbow) + depth(a.wrist) + depth(a.shoulder)) / 3 + 6;
    add(z < 0 ? -1200 + z : z, () => drawArm(a, B, L, proj, a.side > 0 && prop));
  });
  if (L.hairStyle !== 'bald') add(c > 0 ? -1100 : 30, () => backHair(B, L, head, headYaw, t));
  if (L.hairStyle === 'braid') add(c > 0 ? 40 : 45, () => braid(B, L, head, headYaw, t));
  add(c > 0 ? 3 : 25, () => capsule(proj(S.neck), [head[0], head[1] + B.head * 0.5], B.head * (B.abs ? 0.66 : 0.4), B.head * (B.abs ? 0.55 : 0.36), L.skin));
  add(c > 0 ? 4 : 35, () => drawHead(B, L, head, headYaw, t, P.mouth, MOODS[mood] || MOODS.calm));
  if (L.scarf) [-1, 1].forEach((side) => add(c > 0 ? -900 : 2, () => drawDrape(side, L.scarf, L.sash, B, S, proj, t)));
  if (L.style === 'sari') add(c > 0 ? -900 : 2, () => drawDrape(-1, L.bottom, L.trim, B, S, proj, t));

  ctx.save();
  ctx.setTransform(frame);
  if (L.aura) {
    const tall = B.torso + B.thigh + B.shin;
    const g = ctx.createRadialGradient(0, -tall * 0.6, 0, 0, -tall * 0.6, tall * 0.8);
    g.addColorStop(0, longHex(L.aura) + 'aa');
    g.addColorStop(1, longHex(L.aura) + '00');
    ctx.fillStyle = g;
    ctx.fillRect(-tall, -tall * 1.6, tall * 2, tall * 2);
  }
  ctx.fillStyle = 'rgba(0,0,0,.3)';
  // No ground shadow for a figure that is lying down.
  if (Math.abs(frame.b) < Math.abs(frame.a) * 0.3) ctx.fill(oval(0, 8, B.hips * 2, 20));
  if (pose === 'sit') part(poly([[-95, -B.shin], [95, -B.shin], [80, 0], [-80, 0]]), '#5a4634', -95, 95);
  layers.sort((a, b) => a[0] - b[0]).forEach(([, fn]) => fn());
  if (pose === 'chakra') {
    const hand = S.arms[1], w = proj(hand.wrist);
    chakra(w[0], w[1] - B.arm * 2.9, B.arm * 1.9, t);
  }
  ctx.restore();
  return placed;
}

window.drawHuman = drawHuman;
window.HUMAN_LOOKS = LOOKS;
})();
