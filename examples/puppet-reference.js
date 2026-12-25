const STUDIO_LOOP_SECONDS = 12;
// Reference sketch: one reusable vector puppet, three 9:16 shots (dusk silhouette, divine close-up, four-armed cosmic form).
const W = 720, H = 1280;
const SHOT = STUDIO_LOOP_SECONDS / 3;
const C = {
  skin: ['#6fb4ee', '#3f7fd0', '#24549c'], skinRim: '#bfe4ff',
  hair: ['#2a2140', '#120d22', '#07050f'], hairRim: '#7a6bb8',
  gold: ['#fff0a8', '#e9b53c', '#94601a'], goldRim: '#fff8d0',
  silk: ['#ffd23f', '#f09a1a', '#a85410'], silkRim: '#ffe9a0',
  red: ['#f0524a', '#b8202e', '#6a0e1e'], green: ['#5fe0b0', '#149a78', '#0a4a46'],
  cream: ['#fffaf0', '#efe2c8', '#bfae90'], wood: ['#f3cd84', '#c28a3e', '#754a1c'],
};

let ctx, mode = 'paint';
const cache = new Map();
let stars = [], motes = [], sparks = [];

function seeded(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function setup() {
  createCanvas(W, H);
  pixelDensity(1);
  const r = seeded(7);
  stars = Array.from({ length: 170 }, () => [r() * W, r() * H, 0.5 + r() * 1.8, r()]);
  motes = Array.from({ length: 70 }, () => [r() * W, r() * H, 1 + r() * 3.5, r()]);
  sparks = Array.from({ length: 90 }, () => [-240 + r() * 480, -1000 + r() * 900, 1.5 + r() * 4, r()]);
}

/* ---------- drawing helpers ---------- */
const P = (d) => cache.get(d) || cache.set(d, new Path2D(d)).get(d);
const wave = (t, cycles, phase = 0) => Math.sin(TAU * ((cycles * t) / STUDIO_LOOP_SECONDS + phase));
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const ease = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };

function linear(x0, y0, x1, y1, stops) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c));
  return g;
}

function glow(x, y, r, color, alpha = 1) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save();
  ctx.globalAlpha *= alpha; ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
  ctx.restore();
}

// Every puppet part goes through here, so one rig can be painted, silhouetted or made cosmic.
function part(d, tones, rim, box = [-160, 160]) {
  const path = typeof d === 'string' ? P(d) : d;
  ctx.save();
  if (mode === 'silhouette') {
    ctx.fillStyle = '#160a12'; ctx.fill(path);
    ctx.strokeStyle = 'rgba(255,170,70,.55)'; ctx.lineWidth = 2.5; ctx.stroke(path);
  } else if (mode === 'cosmic') {
    ctx.fillStyle = 'rgba(70,95,225,.30)'; ctx.fill(path);
    ctx.shadowColor = '#7fd8ff'; ctx.shadowBlur = 10;
    ctx.strokeStyle = 'rgba(200,235,255,.75)'; ctx.lineWidth = 2; ctx.stroke(path);
  } else {
    ctx.fillStyle = linear(box[0], 0, box[1], 0, tones); ctx.fill(path);
    if (rim) { ctx.clip(path); ctx.strokeStyle = rim; ctx.lineWidth = 7; ctx.globalAlpha *= 0.7; ctx.stroke(path); }
  }
  ctx.restore();
}

function ink(d, color, width) {
  if (mode === 'silhouette') return;
  ctx.save();
  ctx.strokeStyle = mode === 'cosmic' ? 'rgba(215,240,255,.8)' : color;
  ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.stroke(typeof d === 'string' ? P(d) : d);
  ctx.restore();
}

function oval(x, y, rx, ry, rot = 0) {
  const p = new Path2D();
  p.ellipse(x, y, rx, ry, rot, 0, TAU);
  return p;
}

function limb(a, b, r0, r1, tones, rim) {
  const an = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const p = new Path2D();
  p.arc(a[0], a[1], r0, an + Math.PI / 2, an - Math.PI / 2);
  p.arc(b[0], b[1], r1, an - Math.PI / 2, an + Math.PI / 2);
  p.closePath();
  part(p, tones, rim, [Math.min(a[0], b[0]) - r0, Math.max(a[0], b[0]) + r0]);
}

function at(x, y, rot, fn) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot); fn(); ctx.restore();
}

function gem(x, y, r) {
  part(oval(x, y, r + 4, r + 4), C.gold, C.goldRim, [x - r, x + r]);
  part(oval(x, y, r, r), C.red, '#ff9a90', [x - r, x + r]);
  if (mode === 'paint') { ctx.fillStyle = '#fff'; ctx.fill(oval(x - r * 0.35, y - r * 0.35, r * 0.25, r * 0.25)); }
}

function beads(x0, y0, cx, cy, x1, y1, n, r, tones) {
  for (let i = 0; i <= n; i++) {
    const u = i / n, v = 1 - u;
    const x = v * v * x0 + 2 * v * u * cx + u * u * x1, y = v * v * y0 + 2 * v * u * cy + u * u * y1;
    part(oval(x, y, r, r), tones, '#ffffff', [x - r, x + r]);
  }
}

/* ---------- puppet (origin between the feet, about 1150 units tall) ---------- */
function hairBack(t) {
  const s = wave(t, 4) * 14, s2 = wave(t, 4, 0.2) * 20;
  part(`M -82 -872 C -175 -820 -135 -720 ${-175 + s} -650 C ${-205 + s2} -590 ${-150 + s2} -560 ${-120 + s2} -590
    C -100 -640 -70 -650 -60 -720 L 60 -720 C 70 -650 100 -640 ${120 + s} -590 C ${160 + s2} -560 ${200 + s2} -600 ${170 + s} -655
    C 135 -725 175 -820 82 -872 Z`, C.hair, C.hairRim, [-200, 200]);
}

function legs() {
  [-1, 1].forEach((k) => {
    limb([k * 58, -340], [k * 100, -195], 50, 34, C.skin, C.skinRim);
    limb([k * 100, -195], [k * 128, -36], 36, 21, C.skin, C.skinRim);
    part(`M ${k * 104} -40 Q ${k * 108} 0 ${k * 122} 6 L ${k * 196} 8 Q ${k * 190} -16 ${k * 150} -42 Z`, C.skin, C.skinRim, [k * 150 - 50, k * 150 + 50]);
    ink(oval(k * 126, -48, 27, 9, k * 0.1), C.gold[1], 11);
  });
}

// Uttariya: the silk scarf draped behind the shoulders, its loose ends lifting in the wind.
function uttariya(t) {
  const a = wave(t, 4) * 26, b = wave(t, 4, 0.25) * 34;
  [[-1, a, b], [1, b, a]].forEach(([k, p, q]) => {
    part(`M ${k * 92} -700 C ${k * 190} -660 ${k * 150} -500 ${k * 200} -420 C ${k * 250} -350 ${k * (290 + p * 0.5)} -340 ${k * (300 + q)} -190
      L ${k * (262 + q)} -215 L ${k * (240 + p)} -170 C ${k * (250 + p * 0.5)} -300 ${k * 190} -320 ${k * 148} -400
      C ${k * 100} -490 ${k * 140} -620 ${k * 60} -670 Z`, C.silk, C.silkRim, [-310, 310]);
    ink(`M ${k * 92} -700 C ${k * 190} -660 ${k * 150} -500 ${k * 200} -420 C ${k * 250} -350 ${k * (290 + p * 0.5)} -340 ${k * (300 + q)} -190`, C.red[1], 7);
  });
}

function dhoti(t) {
  const s = wave(t, 4, 0.1) * 12;
  part(`M -86 -505 C -100 -440 -132 -330 ${-125 + s} -205 Q -80 -180 -18 -215 L 0 -320 L 22 -215
    Q 85 -170 ${132 + s} -215 C 138 -330 102 -440 86 -505 Z`, C.silk, C.silkRim, [-140, 140]);
  ink(`M ${-124 + s} -220 Q -80 -194 -19 -229 M 21 -229 Q 85 -186 ${130 + s} -231`, C.gold[0], 11);
  ink('M -60 -490 Q -92 -380 -90 -250 M -30 -485 Q -55 -360 -45 -240 M 45 -488 Q 75 -370 80 -235', '#b96510', 4);
  part(`M -30 -490 L 30 -490 L ${48 + s} -235 L ${22 + s} -262 L ${s} -228 L ${-22 + s} -262 L ${-46 + s} -235 Z`, C.red, '#ff8f7a', [-50, 50]);
  ink('M -12 -480 L -24 -262 M 12 -480 L 26 -262', C.gold[1], 4);
}

function torso(breath) {
  part(`M -36 -736 C -56 -712 -112 -714 ${-134 - breath} -674 C -132 -624 -92 -596 -72 -500 L 72 -500
    C 92 -596 132 -624 ${134 + breath} -674 C 112 -714 56 -712 36 -736 Z`, C.skin, C.skinRim, [-135, 135]);
  ink('M -80 -644 Q -48 -616 -10 -634 M 10 -634 Q 48 -616 80 -644', 'rgba(20,50,110,.25)', 4);
  ink(oval(0, -540, 4, 6), 'rgba(20,50,110,.55)', 3);
  part('M -88 -515 Q 0 -490 88 -515 L 90 -478 Q 0 -448 -90 -478 Z', C.gold, C.goldRim, [-90, 90]);
  [-58, -29, 29, 58].forEach((x) => gem(x, -480 + (1 - Math.abs(x) / 60) * 12, 6));
  gem(0, -478, 13);
  part('M -52 -726 Q 0 -672 52 -726 L 42 -704 Q 0 -642 -42 -704 Z', C.gold, C.goldRim, [-52, 52]);
  gem(0, -668, 12);
  beads(-72, -712, 0, -500, 72, -712, 26, 6, C.cream);
}

function garland(t) {
  const s = wave(t, 4, 0.3) * 10;
  [-1, 1].forEach((side) => {
    for (let i = 0; i <= 20; i++) {
      const u = i / 20;
      const x = side * (96 - 88 * u * u) + s * u, y = -705 + 380 * u;
      part(oval(x, y, 13, 11), i % 3 === 0 ? C.red : i % 3 === 1 ? C.cream : C.silk, null, [x - 13, x + 13]);
    }
  });
  part(oval(s, -318, 24, 30), C.red, '#ff9a90', [s - 24, s + 24]);
}

function face(t, look) {
  const blink = (t % 3.1) > 2.95 ? 0.12 : 1;
  part('M -50 -780 L -58 -704 Q 0 -684 58 -704 L 50 -780 Z', C.skin, null, [-58, 58]);
  [-1, 1].forEach((s) => {
    part(oval(s * 82, -810, 15, 25, s * 0.2), C.skin, C.skinRim, [s * 82 - 15, s * 82 + 15]);
    at(s * 86, -786, wave(t, 6, s * 0.1) * 0.14, () => {
      ink(oval(0, 17, 15, 17), C.gold[1], 8);
      gem(0, 37, 6);
    });
  });
  part('M -80 -864 C -84 -808 -72 -766 -48 -738 C -30 -718 -14 -710 0 -710 C 14 -710 30 -718 48 -738 C 72 -766 84 -808 80 -864 C 66 -918 -66 -918 -80 -864 Z', C.skin, C.skinRim, [-88, 88]);
  [-1, 1].forEach((s) => {
    at(s * 48, -782, 0, () => { ctx.scale(1.5, 1); glow(0, 0, 18, 'rgba(255,130,180,.28)', mode === 'paint' ? 1 : 0); });
  });

  [-1, 1].forEach((s) => {
    ctx.save();
    ctx.translate(s * 38, -826);
    ctx.scale(s, 1);
    const open = P('M -27 2 C -15 -14 12 -17 33 -7 C 18 11 -11 13 -27 2 Z');
    ctx.save();
    ctx.scale(1, blink);
    part(open, C.cream, null, [-27, 31]);
    ctx.clip(open);
    part(oval(s * look * 4, -2, 11, 11), ['#8a4a20', '#2a1006'], null, [-11, 11]);
    if (mode !== 'silhouette') {
      ctx.fillStyle = '#05030a'; ctx.fill(oval(s * look * 4, -2, 5.5, 5.5));
      ctx.fillStyle = '#fff'; ctx.fill(oval(s * look * 4 - s * 3.5, -5.5, 2.8, 2.8));
    }
    ctx.restore();
    ink(blink < 1 ? 'M -28 2 Q 2 8 33 -6' : 'M -29 3 C -16 -15 12 -20 38 -9', '#1a0e2c', 4.5);
    ink('M -26 -23 Q 4 -42 37 -26', '#1a1030', 5);
    ctx.restore();
  });

  ink('M 6 -824 Q 4 -800 13 -784 Q 4 -776 -9 -783', 'rgba(18,45,100,.7)', 4);
  part('M -26 -755 Q -12 -766 0 -759 Q 12 -766 26 -755 Q 13 -751 0 -753 Q -13 -751 -26 -755 Z', ['#c0567c', '#8f345a'], null, [-26, 26]);
  part('M -23 -752 Q 0 -749 23 -752 Q 12 -737 0 -737 Q -12 -737 -23 -752 Z', ['#d9749a', '#ab4a70'], null, [-23, 23]);
  ink('M -30 -758 Q -20 -750 0 -751 Q 20 -750 30 -758', '#4a1634', 2.5);
  ink('M -18 -900 C -16 -862 -9 -846 0 -840 C 9 -846 16 -862 18 -900', '#fff6dd', 7);
  ink('M 0 -894 L 0 -848', '#e0242c', 6);
  ink('M -84 -848 C -98 -812 -76 -794 -92 -762 M 84 -848 C 98 -812 76 -794 92 -762', C.hair[1], 9);
}

function feather(t) {
  at(34, -988, 0.28 + wave(t, 3) * 0.06, () => {
    ink('M 0 0 Q -4 -60 4 -112', C.gold[1], 4);
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * TAU;
      ink(`M 4 -112 q ${Math.cos(a) * 30} ${Math.sin(a) * 45} ${Math.cos(a) * 52} ${Math.sin(a) * 82 + 8}`, '#3fae70', 2.5);
    }
    part(oval(4, -116, 36, 52), C.green, '#b8ffd8', [-32, 40]);
    part(oval(4, -108, 23, 33), C.gold, null, [-20, 28]);
    part(oval(4, -101, 16, 22), ['#4fd0ff', '#1560c8'], null, [-12, 20]);
    part(oval(4, -96, 9, 12), ['#241a70', '#0c0830'], null, [-6, 14]);
  });
}

function crown() {
  part('M -92 -880 C -100 -912 -56 -924 0 -924 C 56 -924 100 -912 92 -880 C 60 -900 -60 -900 -92 -880 Z', C.hair, C.hairRim, [-95, 95]);
  part('M -86 -902 L -98 -986 L -60 -952 L -54 -1040 L -28 -1018 L -20 -1080 L 0 -1126 L 20 -1080 L 28 -1018 L 54 -1040 L 60 -952 L 98 -986 L 86 -902 Q 0 -924 -86 -902 Z', C.gold, C.goldRim, [-98, 98]);
  gem(0, -1040, 11);
  part('M -84 -906 Q 0 -930 84 -906 L 84 -880 Q 0 -904 -84 -880 Z', C.gold, C.goldRim, [-84, 84]);
  ink('M -60 -930 Q 0 -950 60 -930 M -28 -962 Q 0 -972 28 -962', C.gold[2], 4);
  gem(0, -950, 14);
  [-50, 50].forEach((x) => gem(x, -925, 8));
  beads(-70, -891, 0, -916, 70, -891, 14, 4.5, C.cream);
  gem(0, -1116, 7);
}

function flute() {
  at(-150, -445, -0.34, () => {
    const p = new Path2D();
    p.roundRect(0, -9, 385, 18, 9);
    part(p, C.wood, '#ffe6b0', [0, 385]);
    [296, 312, 344, 360].forEach((x) => ink(`M ${x} -11 L ${x} 11`, C.red[1], 7));
    for (let x = 100; x < 300; x += 34) ink(oval(x, -2, 4, 3), '#4a2a0c', 4);
    ink('M 366 6 q 14 36 4 66', C.red[0], 5);
    part(oval(368, 82, 9, 17), C.silk, null, [359, 377]);
  });
}

function arm(shoulder, elbow, hand) {
  limb(shoulder, elbow, 36, 26, C.skin, C.skinRim);
  limb(elbow, hand, 29, 18, C.skin, C.skinRim);
  [[shoulder, elbow, 0.55, 31], [elbow, hand, 0.82, 23]].forEach(([a, b, u, r]) => {
    const x = a[0] + (b[0] - a[0]) * u, y = a[1] + (b[1] - a[1]) * u;
    const across = Math.atan2(b[1] - a[1], b[0] - a[0]) + Math.PI / 2;
    const dx = Math.cos(across) * r, dy = Math.sin(across) * r;
    ink(`M ${x - dx} ${y - dy} L ${x + dx} ${y + dy}`, C.gold[1], 15);
  });
}

function fist(x, y) {
  part(oval(x, y, 31, 27), C.skin, C.skinRim, [x - 31, x + 31]);
  for (let i = 0; i < 4; i++) limb([x - 22 + i * 14, y - 12], [x - 20 + i * 14, y + 12], 8, 7, C.skin, C.skinRim);
}

// Sudarshana Chakra stays luminous even when the body is a silhouette.
function chakra(x, y, r, t) {
  const previous = mode;
  mode = 'paint';
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  glow(x, y, r * 2.4, 'rgba(255,150,30,.6)');
  ctx.restore();
  // The disc lies flat and spins horizontally, so it is squashed before it is rotated.
  at(x, y + r * 0.6, 0, () => {
    ctx.scale(1, 0.32);
    ctx.rotate((t / STUDIO_LOOP_SECONDS) * TAU * 14);
    const teeth = new Path2D();
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * TAU, q = i % 2 ? r : r * 1.28;
      teeth.lineTo(Math.cos(a) * q, Math.sin(a) * q);
    }
    teeth.closePath();
    teeth.moveTo(r * 0.72, 0);
    teeth.arc(0, 0, r * 0.72, 0, TAU, true);
    part(teeth, C.gold, '#ffffff', [-r, r]);
    for (let i = 0; i < 8; i++) at(0, 0, (i / 8) * TAU, () => part(`M -6 0 L 0 ${-r * 0.74} L 6 0 Z`, C.gold, null, [-6, 6]));
    gem(0, 0, r * 0.18);
  });
  mode = previous;
}

function cosmicArms(t) {
  const s = wave(t, 3) * 8;
  arm([-114, -672], [-264, -700 + s], [-290, -850 + s]);
  part(`M -290 ${-852 + s} C -350 ${-870 + s} -345 ${-950 + s} -290 ${-975 + s} C -265 ${-940 + s} -235 ${-900 + s} -257 ${-860 + s} Z`, C.cream, '#fff', [-345, -235]);
  fist(-290, -845 + s);
  arm([114, -672], [250, -540 - s], [296, -420 - s]);
  limb([296, -440 - s], [328, -200 - s], 12, 16, C.gold, C.goldRim);
  part(oval(334, -165 - s, 52, 60), C.gold, C.goldRim, [282, 386]);
  fist(296, -420 - s);
}

function krishna(x, y, s, t, look = 0) {
  const breath = wave(t, 4) * 4;
  const sway = wave(t, 2) * 0.012;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  uttariya(t);
  legs();
  dhoti(t);
  at(0, -500, sway, () => {
    ctx.translate(0, 500 - breath);
    const head = (angle, fn) => at(0, -720, angle, () => { ctx.scale(0.76, 0.76); ctx.translate(0, 720); fn(); });
    head(0, () => hairBack(t));
    if (mode === 'cosmic') cosmicArms(t);
    torso(breath);
    garland(t);
    flute();
    head(wave(t, 3) * 0.015, () => { face(t, look); crown(); feather(t); });
    arm([-120, -668], [-214, -548], [-108, -488]);
    fist(-104, -488);
    arm([120, -668], [228, -620], [214, -766]);
    fist(214, -772);
    limb([204, -780], [210, -832], 9, 7, C.skin, C.skinRim);
    [-1, 1].forEach((k) => part(oval(k * 118, -682, 27, 17, k * 0.6), C.gold, C.goldRim, [k * 118 - 27, k * 118 + 27]));
    chakra(211, -900, 62, t);
  });
  ctx.restore();
}

/* ---------- environment ---------- */
function sky(colors) {
  ctx.fillStyle = linear(0, 0, 0, H, colors);
  ctx.fillRect(-W, -H, W * 3, H * 3);
}

function twinkle(t, alpha) {
  ctx.fillStyle = '#dceaff';
  stars.forEach(([x, y, r, ph]) => {
    ctx.globalAlpha = alpha * (0.45 + 0.55 * wave(t, 5, ph) ** 2);
    ctx.fill(oval(x, y, r, r));
  });
  ctx.globalAlpha = 1;
}

function drift(t, color) {
  ctx.save();
  ctx.fillStyle = color; ctx.shadowColor = color; ctx.shadowBlur = 12;
  motes.forEach(([x, y, r, ph]) => {
    const yy = (((y - (t / STUDIO_LOOP_SECONDS) * H * (1 + Math.floor(ph * 3))) % H) + H) % H;
    ctx.globalAlpha = 0.25 + 0.6 * wave(t, 6, ph) ** 2;
    ctx.fill(oval(x + wave(t, 2, ph) * 22, yy, r, r));
  });
  ctx.restore();
}

function mist(t, color, y) {
  for (let i = 0; i < 7; i++) {
    const x = i * 130 - 40 + wave(t, 1, i * 0.17) * 70;
    at(x, y + (i % 3) * 45, 0, () => { ctx.scale(2.2, 0.7); glow(0, 0, 130, color); });
  }
}

function halo(x, y, r, t, color) {
  glow(x, y, r * 1.9, color, 0.75);
  at(x, y, (t / STUDIO_LOOP_SECONDS) * TAU / 4, () => {
    ctx.strokeStyle = 'rgba(210,235,255,.55)';
    [r, r * 0.92, r * 1.16].forEach((q, i) => { ctx.lineWidth = i ? 1.5 : 4; ctx.stroke(oval(0, 0, q, q)); });
    ctx.fillStyle = 'rgba(200,230,255,.45)';
    for (let i = 0; i < 24; i++) at(0, 0, (i / 24) * TAU, () => ctx.fill(oval(0, -r * 1.3, 8, 34)));
  });
}

function ridge(base, amp, color, seed) {
  const r = seeded(seed);
  ctx.beginPath();
  ctx.moveTo(-W, H * 2);
  for (let x = -W; x <= W * 2; x += 80) ctx.lineTo(x, base - r() * amp);
  ctx.lineTo(W * 2, H * 2);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

function birds(t) {
  ctx.strokeStyle = '#5a1c14'; ctx.lineWidth = 3; ctx.lineCap = 'round';
  for (let i = 0; i < 11; i++) {
    const x = ((i * 97 + (t / STUDIO_LOOP_SECONDS) * W * 3) % (W + 80)) - 40;
    const y = 230 + (i % 4) * 55 + wave(t, 3, i * 0.1) * 14, f = wave(t, 18, i * 0.13) * 9;
    ctx.beginPath(); ctx.moveTo(x - 14, y - f); ctx.quadraticCurveTo(x - 6, y - 3, x, y + 2);
    ctx.quadraticCurveTo(x + 6, y - 3, x + 14, y - f); ctx.stroke();
  }
}

// Zoom around the centre of the frame.
function zoomed(z, dx, dy, fn) {
  ctx.save();
  ctx.translate(W / 2 + dx, H / 2 + dy);
  ctx.scale(z, z);
  ctx.translate(-W / 2, -H / 2);
  fn();
  ctx.restore();
}

function lightning(t) {
  const beat = Math.floor(t * 8);
  if (beat % 5 > 1) return;
  const r = seeded(beat - (beat % 5));
  ctx.save();
  ctx.strokeStyle = '#ffe9d0'; ctx.shadowColor = '#ff8a50'; ctx.shadowBlur = 30; ctx.lineWidth = 5;
  [80, 640].forEach((start) => {
    let x = start;
    ctx.beginPath(); ctx.moveTo(x, 0);
    for (let y = 70; y < 800; y += 70) { x += (r() - 0.5) * 100; ctx.lineTo(x, y); }
    ctx.stroke();
  });
  ctx.restore();
}

/* ---------- shots ---------- */
function duskShot(t, u) {
  zoomed(1 + 0.12 * ease(u), 0, 0, () => {
    sky(['#a8240e', '#ff7a14', '#ffc23c', '#3a140c']);
    glow(360, 610, 620, 'rgba(255,230,150,.95)');
    ctx.save(); ctx.shadowColor = '#fff2b0'; ctx.shadowBlur = 60; ctx.fillStyle = '#fffbe4'; ctx.fill(oval(360, 610, 275, 275)); ctx.restore();
    birds(t);
    ridge(900, 110, '#9a3a12', 3);
    ridge(1000, 80, '#4a1a10', 11);
    ridge(1130, 40, '#170906', 19);
    mode = 'silhouette';
    krishna(345, 1165, 0.82, t);
    mode = 'paint';
    mist(t, 'rgba(255,130,40,.16)', 1140);
  });
  drift(t, '#ffd27a');
}

function portraitShot(t, u) {
  sky(['#0c0204', '#4a0a10', '#a8260e', '#120304']);
  lightning(t);
  zoomed(1 + 0.11 * ease(u), 0, 0, () => {
    halo(320, 600, 270, t, 'rgba(255,150,50,.85)');
    krishna(320, 1735, 1.4, t);
  });
  mist(t, 'rgba(255,90,30,.2)', 1150);
  drift(t, '#ffb45a');
}

function cosmicShot(t, u) {
  sky(['#02030f', '#10165a', '#2b2e86', '#05040f']);
  twinkle(t, 1);
  zoomed(1.14 - 0.14 * ease(u), 0, 0, () => {
    halo(360, 590, 220, t, 'rgba(120,190,255,.9)');
    mode = 'cosmic';
    krishna(360, 1300, 0.88, t);
    mode = 'paint';
    at(360, 1300, 0, () => {
      ctx.scale(0.88, 0.88);
      ctx.fillStyle = '#fff'; ctx.shadowColor = '#9fdcff'; ctx.shadowBlur = 14;
      sparks.forEach(([x, y, r, ph]) => {
        const q = r * wave(t, 7, ph) ** 4 * 2.2;
        ctx.fill(oval(x, y, q * 0.3, q));
        ctx.fill(oval(x, y, q, q * 0.3));
      });
    });
    ridge(1190, 50, '#04030c', 23);
    for (let i = 0; i < 3; i++) {
      mode = 'silhouette';
      krishna(150 + i * 200, 1215, 0.14, t + i);
      mode = 'paint';
    }
  });
  drift(t, '#c9b8ff');
}

function draw() {
  ctx = drawingContext;
  const t = (millis() / 1000) % STUDIO_LOOP_SECONDS;
  const shot = Math.min(2, Math.floor(t / SHOT));
  const u = (t - shot * SHOT) / SHOT;
  ctx.save();
  mode = 'paint';
  [duskShot, portraitShot, cosmicShot][shot](t, u);
  ctx.restore();

  const vignette = ctx.createRadialGradient(W / 2, H / 2, H * 0.28, W / 2, H / 2, H * 0.68);
  vignette.addColorStop(0, 'rgba(0,0,0,0)');
  vignette.addColorStop(1, 'rgba(0,0,0,.6)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, W, H);

  const cut = shot === 0 ? 0 : 1 - clamp01((t - shot * SHOT) / 0.3);
  if (cut > 0) { ctx.fillStyle = `rgba(255,240,210,${cut * 0.8})`; ctx.fillRect(0, 0, W, H); }
}
