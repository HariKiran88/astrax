const STUDIO_LOOP_SECONDS = 8;
const W = 960;
const H = 640;
const KEYS = ['lean', 'hl', 'tF', 'sF', 'tB', 'sB', 'aF', 'fF', 'aB', 'fB'];

let treeLayers = [];
let bushes = [];
let rocks = [];
let fgLeaves = [];
let nearBlobs = [];
let seedV = 20260;

const POSE = {
  crouch:  { lean: 42, hl: 6,  tF: 78, sF: -8,  tB: 70, sB: -28, aF: -60, fF: -45, aB: -70, fB: -55 },
  crouch2: { lean: 52, hl: 8,  tF: 82, sF: -12, tB: 74, sB: -30, aF: -75, fF: -60, aB: -85, fB: -70 },
  take:    { lean: 22, hl: 0,  tF: 15, sF: 10,  tB: -30, sB: -34, aF: 125, fF: 150, aB: 105, fB: 135 },
  apex:    { lean: 12, hl: 0,  tF: 78, sF: 58,  tB: -38, sB: -80, aF: 95,  fF: 110, aB: -100, fB: -110 },
  pre:     { lean: 18, hl: 0,  tF: 38, sF: 12,  tB: 18,  sB: -4,  aF: 75,  fF: 85,  aB: 50,  fB: 60 },
  absorb:  { lean: 48, hl: 6,  tF: 88, sF: -2,  tB: 80,  sB: -20, aF: 65,  fF: 80,  aB: 45,  fB: 60 },
  stand:   { lean: 6,  hl: 0,  tF: 12, sF: 5,   tB: -8,  sB: -12, aF: 100, fF: 114, aB: -95, fB: -105 },
  slip:    { lean: -12, hl: -3, tF: 55, sF: 35,  tB: 5,   sB: -25, aF: 150, fF: 165, aB: -140, fB: -150 },
  fall:    { lean: -55, hl: -10, tF: 100, sF: 70, tB: 80, sB: 45,  aF: -130, fF: -150, aB: -150, fB: -165 },
  lie:     { lean: -92, hl: -8, tF: 140, sF: 40, tB: 125, sB: 35,  aF: -95, fF: -110, aB: -88, fB: -80 }
};

function rnd() {
  seedV = (seedV * 1664525 + 1013904223) % 4294967296;
  return seedV / 4294967296;
}
function rr(a, b) { return a + (b - a) * rnd(); }
function sstep(a, b, x) {
  const k = constrain((x - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
}
function bump(t, a, b) { return sin(PI * constrain((t - a) / (b - a), 0, 1)); }
function rgbOf(h) {
  return [parseInt(h.substr(1, 2), 16), parseInt(h.substr(3, 2), 16), parseInt(h.substr(5, 2), 16)];
}
function fa(h, a) {
  const c = rgbOf(h);
  noStroke();
  fill(c[0], c[1], c[2], a === undefined ? 255 : a);
}
function sa(h, a, w) {
  const c = rgbOf(h);
  noFill();
  stroke(c[0], c[1], c[2], a === undefined ? 255 : a);
  strokeWeight(w || 1);
}
function gradQuad(x, y, w, h, c1, a1, c2, a2) {
  const A = rgbOf(c1), B = rgbOf(c2);
  noStroke();
  beginShape(TRIANGLE_STRIP);
  fill(A[0], A[1], A[2], a1); vertex(x, y); vertex(x + w, y);
  fill(B[0], B[1], B[2], a2); vertex(x, y + h); vertex(x + w, y + h);
  endShape();
}
function nativeBlock(f) { push(); translate(-W / 2, -H / 2); f(); pop(); }
function polyN(pts) {
  beginShape();
  for (const p of pts) vertex(p[0], p[1]);
  endShape(CLOSE);
}
function bLine(x1, y1, x2, y2) { brush.line(x1 - W / 2, y1 - H / 2, x2 - W / 2, y2 - H / 2); }
function bPoly(pts) { brush.polygon(pts.map(q => [q[0] - W / 2, q[1] - H / 2])); }
function bCirc(x, y, r) { brush.circle(x - W / 2, y - H / 2, r); }

function setup() {
  pixelDensity(1);
  createCanvas(W, H, WEBGL);
  brush.load();
  frameRate(60);
  buildScene();
}

function buildScene() {
  const defs = [
    { n: 26, base: 452, trunk: '#86ab9b', leaf: '#98c0ab', leaf2: '#7fa994', amp: 14, hMin: 300, hMax: 410, wMin: 9, wMax: 16, r0: 26, r1: 44, sw: 1 },
    { n: 15, base: 490, trunk: '#2d5442', leaf: '#3f7d58', leaf2: '#356b49', amp: 34, hMin: 340, hMax: 470, wMin: 20, wMax: 34, r0: 44, r1: 72, sw: 1.8 }
  ];
  treeLayers = defs.map(d => {
    const trees = [];
    for (let i = 0; i < d.n; i++) {
      const x = -60 + (W + 120) * (i + 0.5) / d.n + rr(-18, 18);
      const top = d.base - rr(d.hMin, d.hMax);
      const blobs = [];
      for (let k = 0; k < 8; k++) {
        blobs.push([rr(-1, 1) * d.r1 * 1.1, rr(-0.4, 2.2) * d.r1, rr(d.r0, d.r1), k % 2]);
      }
      trees.push({ x: x, w: rr(d.wMin, d.wMax), top: top, lean: rr(-8, 8), blobs: blobs, ph: rr(0, TWO_PI) });
    }
    return Object.assign({}, d, { trees: trees });
  });

  const bc = ['#2f5e3c', '#3a7048', '#274f35'];
  for (let i = 0; i < 26; i++) {
    const left = i < 14;
    const x = left ? rr(0, 390) : rr(660, 960);
    bushes.push({ x: x, y: rr(472, 500), r: rr(22, 42), c: bc[i % 3] });
  }
  for (let i = 0; i < 8; i++) {
    bushes.push({ x: rr(405, 650), y: rr(455, 478), r: rr(12, 22), c: '#4a7d5a' });
  }

  const rdef = [[705, 508, 52, 20], [780, 506, 46, 18], [655, 508, 30, 20], [840, 507, 40, 19],
    [730, 540, 56, 24], [810, 552, 50, 26], [640, 566, 30, 18], [900, 528, 46, 30]];
  const angs = [-105, -75, -30, 10, 50, 90, 130, 170, 210];
  rocks = rdef.map(r => {
    const pts = angs.map((a, i) => {
      const f = (i < 2) ? 1 / 0.966 : rr(0.86, 1.04);
      return [r[0] + r[2] * cos(radians(a)) * f, r[1] + r[3] * sin(radians(a)) * f];
    });
    return { cx: r[0], cy: r[1], rx: r[2], ry: r[3], pts: pts, moss: rnd() };
  });

  const lc = ['#1f4a2c', '#2a5f36', '#183b24', '#34703f'];
  const spec = [[10, 640, 190, 34, -70], [60, 650, 160, 30, -35], [150, 655, 140, 26, -10],
    [930, 650, 200, 36, -110], [880, 655, 150, 30, -150], [800, 660, 130, 26, -170],
    [0, 0, 170, 30, 70], [40, -5, 130, 26, 30], [960, 0, 180, 32, 110], [925, -5, 130, 26, 150]];
  fgLeaves = spec.map((s, i) => ({ x: s[0], y: s[1], len: s[2], w: s[3], ang: s[4], col: lc[i % 4], ph: rr(0, TWO_PI) }));

  const nb = ['#16301f', '#1f3f29', '#12281a'];
  for (let i = 0; i < 16; i++) {
    nearBlobs.push({ x: -60 + i * 70 + rr(-15, 15), y: rr(-20, 55), r: rr(50, 90), c: nb[i % 3] });
  }
}

function runPose(ph) {
  const s = sin(ph), c = cos(ph), s2 = sin(ph + PI), c2 = cos(ph + PI);
  const tF = 48 * s, tB = 48 * s2;
  const aF = -48 * s, aB = 48 * s;
  return {
    lean: 18, hl: 0,
    tF: tF, sF: tF - (12 + 70 * max(0, c)),
    tB: tB, sB: tB - (12 + 70 * max(0, c2)),
    aF: aF, fF: aF + 85, aB: aB, fB: aB + 85
  };
}
function mixP(a, b, k) {
  const r = {};
  for (const key of KEYS) r[key] = lerp(a[key], b[key], k);
  return r;
}
function landPose(t) {
  let P;
  if (t < 5.6) P = mixP(POSE.pre, POSE.absorb, sstep(5.2, 5.6, t));
  else P = mixP(POSE.absorb, POSE.stand, sstep(5.6, 6.0, t));
  const w = sstep(5.6, 6.1, t);
  const aF = 100 + 30 * sin(14 * (t - 5.6));
  const aB = -95 + 30 * sin(14 * (t - 5.6) + 1.6);
  P.aF = lerp(P.aF, aF, w);
  P.fF = lerp(P.fF, aF + 14, w);
  P.aB = lerp(P.aB, aB, w);
  P.fB = lerp(P.fB, aB - 10, w);
  P.lean += 9 * sin(11 * (t - 5.6)) * w;
  return P;
}
function personState(t) {
  let P, hx, lift = 0, gy = 500;
  if (t < 3.3) {
    const R = runPose(TWO_PI * 1.6 * min(t, 2.8));
    P = t < 2.6 ? R : mixP(R, POSE.crouch, sstep(2.6, 3.3, t));
  } else if (t < 3.8) {
    P = mixP(POSE.crouch, POSE.crouch2, sstep(3.3, 3.8, t));
  } else if (t < 4.0) {
    P = mixP(POSE.crouch2, POSE.take, sstep(3.8, 4.0, t));
  } else if (t < 5.2) {
    const u = (t - 4.0) / 1.2;
    P = u < 0.5 ? mixP(POSE.take, POSE.apex, sstep(0, 0.5, u)) : mixP(POSE.apex, POSE.pre, sstep(0.5, 1, u));
    lift = 175 * 4 * u * (1 - u);
  } else if (t < 6.5) {
    P = landPose(t);
  } else if (t < 6.9) {
    P = mixP(landPose(6.5), POSE.slip, sstep(6.5, 6.9, t));
  } else if (t < 7.2) {
    P = mixP(POSE.slip, POSE.fall, sstep(6.9, 7.2, t));
  } else if (t < 7.5) {
    P = mixP(POSE.fall, POSE.lie, sstep(7.2, 7.5, t));
  } else {
    P = mixP(POSE.lie, POSE.lie, 0);
  }
  if (t < 2.5) hx = -90 + 420 * t / 2.5;
  else if (t < 3.5) { const u = t - 2.5; hx = 330 + 42 * (1 - (1 - u) * (1 - u)); }
  else if (t < 4.0) hx = 372;
  else if (t < 5.2) { const u = (t - 4.0) / 1.2; hx = 372 + 328 * (0.35 * u + 0.65 * sstep(0, 1, u)); }
  else if (t < 6.5) hx = 700 + 12 * sstep(5.2, 6.0, t);
  else hx = 712 + 36 * sstep(6.5, 7.5, t);
  gy = t < 4.0 ? 500 : (t < 5.2 ? lerp(500, 488, sstep(4, 5.2, t)) : 488);
  return { P: P, hx: hx, lift: lift, gy: gy };
}

function joints(P, hx, hy) {
  const r = a => radians(a);
  const lean = r(P.lean), ha = r(P.lean + P.hl);
  const hip = [hx, hy];
  const sh = [hx + 46 * sin(lean), hy - 46 * cos(lean)];
  const head = [sh[0] + 21 * sin(ha), sh[1] - 21 * cos(ha)];
  const kF = [hx + 32 * sin(r(P.tF)), hy + 32 * cos(r(P.tF))];
  const fF = [kF[0] + 32 * sin(r(P.sF)), kF[1] + 32 * cos(r(P.sF))];
  const kB = [hx + 32 * sin(r(P.tB)), hy + 32 * cos(r(P.tB))];
  const fB = [kB[0] + 32 * sin(r(P.sB)), kB[1] + 32 * cos(r(P.sB))];
  const eF = [sh[0] + 25 * sin(r(P.aF)), sh[1] + 25 * cos(r(P.aF))];
  const hF = [eF[0] + 24 * sin(r(P.fF)), eF[1] + 24 * cos(r(P.fF))];
  const eB = [sh[0] + 25 * sin(r(P.aB)), sh[1] + 25 * cos(r(P.aB))];
  const hB = [eB[0] + 24 * sin(r(P.fB)), eB[1] + 24 * cos(r(P.fB))];
  const toeF = [fF[0] + 10 * cos(r(P.sF)), fF[1] - 10 * sin(r(P.sF))];
  const toeB = [fB[0] + 10 * cos(r(P.sB)), fB[1] - 10 * sin(r(P.sB))];
  return { hip: hip, sh: sh, head: head, kF: kF, fF: fF, kB: kB, fB: fB, eF: eF, hF: hF, eB: eB, hB: hB, toeF: toeF, toeB: toeB };
}
function lowestPt(J) {
  return max(J.fF[1] + 5, J.fB[1] + 5, J.toeF[1] + 4, J.toeB[1] + 4, J.head[1] + 13, J.hip[1] + 8,
    J.sh[1] + 8, J.eF[1] + 4, J.eB[1] + 4, J.hF[1] + 4, J.hB[1] + 4, J.kF[1] + 6, J.kB[1] + 6);
}
function limb(a, b, w, col) {
  sa(col, 255, w);
  line(a[0], a[1], b[0], b[1]);
  fa(col);
  circle(b[0], b[1], w);
  circle(a[0], a[1], w);
}
function shoe(f, s, col) {
  const r = radians(s);
  const heel = [f[0] - 3 * cos(r), f[1] + 3 * sin(r)];
  const toe = [f[0] + 10 * cos(r), f[1] - 10 * sin(r)];
  sa(col, 255, 8);
  line(heel[0], heel[1], toe[0], toe[1]);
  sa('#2a1d14', 255, 3);
  line(heel[0] + 3 * sin(r), heel[1] + 3 * cos(r), toe[0] + 3 * sin(r), toe[1] + 3 * cos(r));
}
function outline(a, b, w) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l = sqrt(dx * dx + dy * dy);
  if (l < 0.5) return;
  const nx = -dy / l * w / 2, ny = dx / l * w / 2;
  bLine(a[0] + nx, a[1] + ny, b[0] + nx, b[1] + ny);
  bLine(a[0] - nx, a[1] - ny, b[0] - nx, b[1] - ny);
}

function drawPerson(t) {
  const S = personState(t);
  const P = S.P;
  let J = joints(P, S.hx, 0);
  const hy = S.gy - lowestPt(J) - S.lift;
  J = joints(P, S.hx, hy);
  const ang = radians(P.lean + P.hl);
  const fx = cos(ang), fy = sin(ang), ux = sin(ang), uy = -cos(ang);
  const ld = radians(P.lean);
  const dx = sin(ld), dy = -cos(ld), px = cos(ld), py = sin(ld);
  const torso = [
    [J.hip[0] - px * 7.5, J.hip[1] - py * 7.5], [J.hip[0] + px * 7.5, J.hip[1] + py * 7.5],
    [J.sh[0] + px * 9, J.sh[1] + py * 9], [J.sh[0] - px * 9, J.sh[1] - py * 9]
  ];
  const pc = [J.hip[0] + dx * 24 - px * 13, J.hip[1] + dy * 24 - py * 13];
  const pack = [
    [pc[0] - dx * 13 - px * 6, pc[1] - dy * 13 - py * 6], [pc[0] - dx * 13 + px * 6, pc[1] - dy * 13 + py * 6],
    [pc[0] + dx * 13 + px * 6, pc[1] + dy * 13 + py * 6], [pc[0] + dx * 13 - px * 6, pc[1] + dy * 13 - py * 6]
  ];
  const hc = J.head;
  nativeBlock(() => {
    const shAlpha = 70 * max(0, 1 - S.lift / 45);
    if (shAlpha > 1) { fa('#06130d', shAlpha); ellipse(S.hx + 6, S.gy + 2, 84, 10); }
    limb(J.hip, J.kB, 13, '#1f2d4a');
    limb(J.kB, J.fB, 10.5, '#1f2d4a');
    shoe(J.fB, P.sB, '#cfc5b4');
    limb(J.sh, J.eB, 9, '#a63c20');
    limb(J.eB, J.hB, 7, '#b9825d');
    fa('#6b4a2a'); polyN(pack);
    fa('#d5532d'); polyN(torso);
    circle(J.sh[0], J.sh[1], 18);
    fa('#a63c20'); circle(J.sh[0] - px * 3, J.sh[1] - py * 3, 8);
    fa('#2c3f66'); circle(J.hip[0], J.hip[1], 15);
    limb(J.hip, J.kF, 14, '#2c3f66');
    limb(J.kF, J.fF, 11, '#2c3f66');
    shoe(J.fF, P.sF, '#f2eadf');
    limb(J.sh, hc, 9, '#e4b088');
    fa('#2a1a12'); circle(hc[0] - 2 * fx + 2.5 * ux, hc[1] - 2 * fy + 2.5 * uy, 29);
    fa('#e4b088'); circle(hc[0] + 3 * fx - 1.5 * ux, hc[1] + 3 * fy - 1.5 * uy, 24);
    fa('#c4452b');
    circle(hc[0] - 3 * fx + 7 * ux, hc[1] - 3 * fy + 7 * uy, 6);
    fa('#1b120b'); circle(hc[0] + 7 * fx + 0.5 * ux, hc[1] + 7 * fy + 0.5 * uy, 3.4);
    sa('#8a4a34', 255, 1.4);
    line(hc[0] + 7 * fx - 5 * ux, hc[1] + 7 * fy - 5 * uy, hc[0] + 10 * fx - 5.5 * ux, hc[1] + 10 * fy - 5.5 * uy);
    limb(J.sh, J.eF, 10, '#d5532d');
    limb(J.eF, J.hF, 8, '#e4b088');
    fa('#e4b088'); circle(J.hF[0], J.hF[1], 9);
  });
  brush.set('2B', '#1b120b', 0.9);
  brush.noFill();
  bPoly(torso);
  outline(J.hip, J.kF, 14);
  outline(J.kF, J.fF, 11);
  outline(J.sh, J.eF, 10);
  outline(J.eF, J.hF, 8);
  bCirc(hc[0] + 3 * fx - 1.5 * ux, hc[1] + 3 * fy - 1.5 * uy, 12);
  brush.hatchStyle('HB', '#7a2a14', 0.8);
  brush.hatch(5, 55);
  brush.noStroke();
  brush.noFill();
  bPoly(torso);
  brush.noHatch();
}

function drawTrees(L, shift, t) {
  for (const tr of L.trees) {
    const sw = 2 * L.sw * sin(TWO_PI * 2 * t / STUDIO_LOOP_SECONDS + tr.ph);
    const x = tr.x + shift;
    fa(L.trunk);
    beginShape();
    vertex(x - tr.w / 2, L.base + 10);
    vertex(x + tr.w / 2, L.base + 10);
    vertex(x + tr.w * 0.32 + tr.lean + sw * 0.4, tr.top + 40);
    vertex(x - tr.w * 0.32 + tr.lean + sw * 0.4, tr.top + 40);
    endShape(CLOSE);
    for (const b of tr.blobs) {
      fa(b[3] ? L.leaf2 : L.leaf);
      circle(x + tr.lean + sw + b[0], tr.top + b[1], b[2] * 2);
    }
  }
}

function drawLeaf(x, y, len, w, angDeg, col, t, ph) {
  push();
  translate(x, y);
  rotate(radians(angDeg + 3 * sin(TWO_PI * 2 * t / STUDIO_LOOP_SECONDS + ph)));
  fa(col);
  beginShape();
  for (let i = 0; i <= 12; i++) { const s = i / 12; vertex(len * s, -w * sin(PI * pow(s, 0.8)) * (1 - 0.25 * s)); }
  for (let i = 12; i >= 0; i--) { const s = i / 12; vertex(len * s, w * 0.8 * sin(PI * pow(s, 0.8)) * (1 - 0.25 * s)); }
  endShape(CLOSE);
  sa('#6fae62', 150, 1.6);
  line(0, 0, len * 0.95, 0);
  pop();
}

function drawCroc(cx, cy, d, sc, openDeg, ph, t) {
  const bob = 2.5 * sin(TWO_PI * 2 * t / STUDIO_LOOP_SECONDS + ph);
  const Y = cy + bob;
  const tp = (x, y) => [cx + d * sc * x, Y + sc * y];
  const map = a => a.map(p => tp(p[0], p[1]));
  const body = [[-72, 3], [-50, -5], [-20, -11], [8, -13], [28, -12], [42, -9], [60, -8], [76, -6], [78, -2], [60, 0], [36, 1], [8, 6], [-20, 7], [-50, 6]];
  const op = radians(openDeg), cs = cos(op), sn = sin(op);
  const rot = (x, y) => [34 + (x - 34) * cs - (y - 2) * sn, 2 + (x - 34) * sn + (y - 2) * cs];
  const jaw = [[34, 1], [78, 0], [73, 5], [36, 7]].map(p => rot(p[0], p[1]));
  const ridges = [[-62, -1], [-48, -5], [-35, -8], [-22, -11], [-9, -12.5], [4, -13.5], [17, -13.5]];
  nativeBlock(() => {
    for (let k = 0; k < 3; k++) {
      const q = ((t / 4) + k / 3) % 1;
      const w = (70 + q * 110) * sc;
      sa('#d6f6f2', 130 * (1 - q), 1.4);
      ellipse(cx, cy + 10, w, w * 0.22);
    }
    fa('#8a2f35'); polyN(map([[34, 1], [76, -1], rot(78, 0)]));
    fa('#d2cc9c'); polyN(map(jaw));
    fa('#4c6e36'); polyN(map(body));
    fa('#385427'); polyN(map([[-72, 3], [-50, -5], [-20, -11], [8, -13], [28, -12], [42, -9], [42, -5], [8, -6], [-20, -4], [-50, 0]]));
    fa('#40602f');
    polyN(map([[-16, 3], [-4, 3], [-8, 15], [-19, 13]]));
    polyN(map([[18, 4], [30, 4], [28, 16], [17, 14]]));
    fa('#2b4220');
    for (const r of ridges) polyN(map([[r[0] - 4, r[1]], [r[0], r[1] - 7], [r[0] + 4, r[1]]]));
    fa('#f4f0e0');
    for (let i = 0; i < 5; i++) { const x = 46 + i * 6; polyN(map([[x, 0.2], [x + 3, 0.2], [x + 1.5, 4]])); }
    const e = tp(30, -12.5);
    fa('#f1c232'); circle(e[0], e[1], 8 * sc);
    sa('#111111', 255, 1.5 * sc); line(e[0], e[1] - 3 * sc, e[0], e[1] + 3 * sc);
    const n = tp(73, -7);
    fa('#1b2a14'); circle(n[0], n[1], 3 * sc);
    fa('#2a6c74', 150);
    polyN(map([[-80, 3], [30, 3], [30, 22], [-80, 22]]));
  });
  brush.set('2B', '#13200f', 0.9);
  brush.noFill();
  bPoly(map(body));
  bPoly(map(jaw));
}

function burst(x, y, te, t, n, sp) {
  const q = (t - te) / 1.0;
  if (q < 0 || q > 1) return;
  for (let i = 0; i < n; i++) {
    const a = -PI / 2 + (i / (n - 1) - 0.5) * 2.2;
    const v = sp * (0.6 + 0.4 * ((i * 7) % 5) / 4);
    const px = x + cos(a) * v * q * 60;
    const py = y + sin(a) * v * q * 60 + 90 * q * q;
    fa('#e6fbff', 210 * (1 - q));
    circle(px, py, 2 + ((i * 3) % 3) * 1.2);
  }
}

function draw() {
  let progress = (millis() / 1000) % STUDIO_LOOP_SECONDS;
  const t = progress;
  const gl = drawingContext;
  gl.disable(gl.DEPTH_TEST);
  background(18, 36, 30);
  brush.seed(5);
  brush.noHatch();
  const pan = (1 - cos(TWO_PI * t / STUDIO_LOOP_SECONDS)) / 2;

  nativeBlock(() => {
    gradQuad(0, 0, W, 420, '#d8e8a4', 255, '#78a886', 255);
    gradQuad(0, 420, W, 220, '#78a886', 255, '#3d6a52', 255);
    for (let i = 0; i < 5; i++) {
      const x0 = 150 + i * 170 + 10 * sin(TWO_PI * t / STUDIO_LOOP_SECONDS + i);
      fa('#fff3b0', 22);
      polyN([[x0, 0], [x0 + 60, 0], [x0 - 60, 500], [x0 - 140, 500]]);
    }
    drawTrees(treeLayers[0], -pan * treeLayers[0].amp, t);
    gradQuad(0, 330, W, 160, '#cfe6c0', 0, '#cfe6c0', 150);
    drawTrees(treeLayers[1], -pan * treeLayers[1].amp, t);
    for (const b of bushes) {
      fa(b.c);
      circle(b.x - pan * 22, b.y, b.r * 2);
      fa('#5f9a5a', 90);
      circle(b.x - pan * 22 - b.r * 0.25, b.y - b.r * 0.3, b.r * 1.2);
    }
    // river
    noStroke();
    beginShape(TRIANGLE_STRIP);
    fill(52, 122, 120); vertex(398, 478); vertex(660, 478);
    fill(22, 66, 78); vertex(350, 640); vertex(700, 640);
    endShape();
    for (let i = 0; i < 26; i++) {
      const q = (((i * 37) % 160) + (t / 8) * 320) % 160;
      const y = 480 + q;
      const k = (y - 478) / 162;
      const xl = lerp(398, 350, k) + 14, xr = lerp(660, 700, k) - 14;
      const x = lerp(xl, xr, (i * 0.6180339) % 1);
      const a = 200 * sin(PI * q / 160);
      sa(i % 3 ? '#c5f0ea' : '#0f3a46', a * 0.8, 1.6 + k * 1.4);
      line(x, y, x + 8 + k * 8, y + 16 + k * 26);
    }
  });
  for (let i = 0; i < 7; i++) {
    const q = (((i * 53) % 160) + (t / 8) * 320) % 160;
    const y = 480 + q;
    const k = (y - 478) / 162;
    const x = lerp(lerp(398, 350, k) + 20, lerp(660, 700, k) - 20, (i * 0.7548) % 1);
    brush.set('2B', '#e0fbf5', max(0.05, 1.8 * sin(PI * q / 160)));
    brush.noFill();
    bLine(x, y, x + 14 + k * 10, y + 30 + k * 30);
  }

  // banks
  nativeBlock(() => {
    fa('#5b4630');
    polyN([[0, 498], [120, 502], [260, 500], [380, 500], [402, 506], [392, 560], [372, 640], [0, 640]]);
    polyN([[650, 498], [690, 490], [780, 488], [960, 486], [960, 640], [700, 640], [672, 590], [655, 540]]);
    fa('#4f7d3a');
    polyN([[0, 498], [120, 502], [260, 500], [380, 500], [402, 506], [400, 520], [380, 516], [260, 516], [120, 518], [0, 514]]);
    polyN([[650, 498], [690, 490], [780, 488], [960, 486], [960, 502], [780, 504], [690, 506], [656, 514]]);
    gradQuad(0, 520, 340, 120, '#000000', 0, '#000000', 140);
    gradQuad(700, 520, 260, 120, '#000000', 0, '#000000', 140);
    for (let x = 0; x < 395; x += 12) {
      sa('#3d6a2c', 255, 1.6);
      line(x, 502 - (x % 5), x + 3 * sin(t * 2 + x), 490 - (x % 7));
    }
    for (let x = 662; x < 960; x += 12) {
      sa('#3d6a2c', 255, 1.6);
      line(x, 494 - (x % 3), x + 3 * sin(t * 2 + x), 482 - (x % 7));
    }
  });
  brush.hatchStyle('HB', '#2c2014', 0.8);
  brush.hatch(10, 20);
  brush.noStroke();
  brush.noFill();
  bPoly([[0, 520], [340, 520], [340, 640], [0, 640]]);
  bPoly([[700, 520], [960, 520], [960, 640], [700, 640]]);
  brush.noHatch();

  // rocks
  nativeBlock(() => {
    for (const r of rocks) {
      fa('#6f6c66'); polyN(r.pts);
      fa('#8f8b82', 170);
      polyN(r.pts.map(p => [lerp(r.cx, p[0], 0.7) - 3, lerp(r.cy, p[1], 0.7) - 4]));
      if (r.moss > 0.4) { fa('#4c6b3a', 190); circle(r.cx - r.rx * 0.3, r.cy - r.ry * 0.7, 12); }
    }
  });
  for (const r of rocks) {
    brush.set('2B', '#1c1a17', 1);
    brush.noFill();
    bPoly(r.pts);
    brush.hatchStyle('HB', '#2b2926', 0.7);
    brush.hatch(6, 125);
    brush.noStroke();
    bPoly(r.pts.map(p => [lerp(r.cx, p[0], 0.9), lerp(r.cy + r.ry * 0.3, p[1], 0.9)]));
    brush.noHatch();
  }

  // crocodiles
  drawCroc(612, 514, -1, 0.6, 4 + 36 * bump(t, 4.6, 5.6), 2.0, t);
  drawCroc(480, 538, 1, 1.0, 4 + 36 * bump(t, 3.9, 5.0), 0.0, t);
  drawCroc(590, 572, -1, 1.15, 4 + 36 * bump(t, 4.2, 5.3), 1.0, t);

  nativeBlock(() => {
    burst(556, 530, 4.8, t, 12, 1.0);
    burst(505, 565, 5.1, t, 14, 1.1);
    burst(565, 508, 5.4, t, 9, 0.7);
    burst(662, 518, 5.25, t, 8, 0.6);
  });

  drawPerson(t);

  // near trees, canopy, vines
  const ns = -pan * 70;
  nativeBlock(() => {
    for (const nb of nearBlobs) { fa(nb.c); circle(nb.x + ns + 6 * sin(TWO_PI * 2 * t / 8 + nb.x), nb.y, nb.r * 2); }
    for (const tx of [70, 905]) {
      const x = tx + ns;
      fa('#1b2c22'); polyN([[x - 27, 700], [x + 27, 700], [x + 20, 40], [x - 20, 40]]);
      fa('#2f4a38'); polyN([[x - 27, 700], [x - 12, 700], [x - 8, 40], [x - 20, 40]]);
    }
  });
  for (const tx of [70, 905]) {
    const x = tx + ns;
    brush.set('2B', '#0e1a13', 1.6);
    brush.noFill();
    for (let k = 0; k < 5; k++) {
      bLine(x - 18 + k * 9, 640, x - 14 + k * 8, 70 + k * 12);
    }
  }
  const vines = [[120, 100], [300, 130], [520, 90], [760, 140]];
  for (let i = 0; i < vines.length; i++) {
    const vx = vines[i][0] + ns * 0.9 + 4 * sin(TWO_PI * 2 * t / 8 + i);
    brush.set('2B', '#101d14', 1.6);
    brush.noFill();
    bLine(vx, 40, vx + 5 * sin(TWO_PI * t / 8 + i), 40 + vines[i][1]);
  }

  // foreground leaves, mist, vignette, loop fade
  nativeBlock(() => {
    for (const l of fgLeaves) drawLeaf(l.x - pan * 110, l.y, l.len, l.w, l.ang, l.col, t, l.ph);
    for (let i = 0; i < 16; i++) {
      const q = ((t / 8) * 2 + i / 16) % 1;
      const x = 410 + ((i * 53) % 240);
      fa('#e8fbff', 90 * sin(PI * q));
      circle(x + 6 * sin(TWO_PI * q * 2 + i), 600 - q * 110, 2.2);
    }
    gradQuad(0, 0, W, 120, '#04100a', 90, '#04100a', 0);
    gradQuad(0, 530, W, 110, '#04100a', 0, '#04100a', 110);
    const fade = max(sstep(7.6, 8.0, t), 1 - sstep(0.0, 0.5, t));
    if (fade > 0.001) { fa('#0f1f19', 255 * fade); rect(0, 0, W, H); }
  });
}