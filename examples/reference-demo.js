const STUDIO_LOOP_SECONDS = 16;
// Preview sheets for the human rig. Load frontend/public/runtime/human-rig.js first.

function setup() {
  createCanvas(720, 1280);
  pixelDensity(1);
}

function caption(words, x, y, px = 22) {
  drawingContext.fillStyle = '#f7e8c4';
  drawingContext.font = `600 ${px}px Georgia, serif`;
  drawingContext.textAlign = 'center';
  drawingContext.fillText(words, x, y);
}

// Six characters in a 2 x 3 grid.
function grid(title, list, t) {
  caption(title, 360, 55, 30);
  list.forEach(([name, options], i) => {
    const x = 180 + (i % 2) * 360, y = 455 + Math.floor(i / 2) * 395;
    drawHuman({ x, y, size: 0.31, t, ...options });
    caption(name, x, y + 34);
  });
}

function closeUps(title, list, t) {
  caption(title, 360, 55, 30);
  list.forEach(([name, options], i) => {
    const x = 180 + (i % 2) * 360, y = 260 + Math.floor(i / 2) * 390;
    const child = name === 'girl', size = child ? 1.3 : 1.15;
    drawingContext.save();
    drawingContext.beginPath();
    drawingContext.rect(x - 175, y - 170, 350, 330);
    drawingContext.clip();
    drawHuman({ x, y: y + (child ? 540 : 800) * size, size, t, ...options });
    drawingContext.restore();
    caption(name, x, y + 190);
  });
}

const SHEETS = [
  (t) => grid('WOMEN AND CHILDREN', [
    ['woman', { look: 'woman' }], ['carrying a pot', { look: 'grandmother', pose: 'carry', yaw: 40 }],
    ['girl', { look: 'girl', pose: 'wave', mood: 'happy' }], ['walking', { look: 'woman', pose: 'walk', yaw: 80 }],
    ['namaste', { look: 'grandmother', pose: 'namaste' }], ['back', { look: 'woman', yaw: 180 }],
  ], t),
  (t) => grid('BODIES AND PROPS', [
    ['merchant, lamp', { look: 'merchant', pose: 'hold', hold: 'lamp' }], ['thin, staff', { look: 'elder', body: 'thin', hold: 'staff', pose: 'walk', yaw: 45 }],
    ['king, sword', { look: 'king', pose: 'hold', hold: 'sword', yaw: 20 }], ['sage, axe', { look: 'sage', pose: 'angry', hold: 'axe', mood: 'angry' }],
    ['villager, bow', { look: 'villager', pose: 'hold', hold: 'bow', yaw: 60 }], ['demon, spear', { look: 'demon', hold: 'spear', mood: 'roar' }],
  ], t),
  (t) => {
    HUMAN_LOOKS.scholar = { ...HUMAN_LOOKS.traveller, glasses: true, face: 'long', nose: 1.3, hairStyle: 'bald', moustache: true };
    HUMAN_LOOKS.cook = { ...HUMAN_LOOKS.villager, face: 'square', nose: 0.8, turban: '#f2efe6', beard: true };
    closeUps('FACES AND HAIR', ['woman', 'grandmother', 'girl', 'merchant', 'scholar', 'cook'].map((look) => [look, { look }]), t);
  },
  (t) => grid('ORIGINAL CAST', [
    ['krishna', { look: 'krishna', pose: 'chakra' }], ['sage', { look: 'sage', mood: 'angry', pose: 'angry' }],
    ['king', { look: 'king', pose: 'point', yaw: 40 }], ['demon', { look: 'demon', mood: 'roar', pose: 'angry' }],
    ['villager', { look: 'villager', mood: 'happy', pose: 'talk' }], ['child', { look: 'child', mood: 'happy', pose: 'wave' }],
  ], t),
];

function draw() {
  const t = (millis() / 1000) % STUDIO_LOOP_SECONDS;
  const bg = drawingContext.createLinearGradient(0, 0, 0, 1280);
  bg.addColorStop(0, '#14102e');
  bg.addColorStop(1, '#4a1c22');
  drawingContext.fillStyle = bg;
  drawingContext.fillRect(0, 0, 720, 1280);
  SHEETS[Math.min(3, Math.floor(t / 4))](t);
}
