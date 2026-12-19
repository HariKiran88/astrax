/* Studio scene engine: renders SCENE_SPEC (JSON) with the 2D canvas inside p5 global mode. */
const SceneEngine = (() => {
  const W = 960, H = 640;
  let ctx = null;

  function mulberry(a) {
    return () => {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function hex2rgb(c) {
    if (typeof c !== 'string' || c[0] !== '#') return [128, 128, 128];
    let h = c.slice(1);
    if (h.length === 3) h = h.split('').map(x => x + x).join('');
    return [0, 2, 4].map(i => parseInt(h.substr(i, 2), 16) || 0);
  }
  function mix(a, b, k) {
    const A = hex2rgb(a), B = hex2rgb(b);
    return 'rgb(' + A.map((v, i) => Math.round(v + (B[i] - v) * k)).join(',') + ')';
  }
  function rgba(c, a) { const r = hex2rgb(c); return 'rgba(' + r[0] + ',' + r[1] + ',' + r[2] + ',' + a + ')'; }
  const ss = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };

  /* Tracks: number | keyframes | oscillator | lin | spin | sum */
  function val(tr, t, D, def) {
    if (tr == null) return def;
    if (typeof tr === 'number') return tr;
    if (Array.isArray(tr)) {
      if (!tr.length) return def;
      const k = tr.map(a => [+a[0], +a[1]]).sort((a, b) => a[0] - b[0]);
      if (k.length === 1) return k[0][1];
      let tt = t; if (tt < k[0][0]) tt += D;
      for (let i = 0; i < k.length; i++) {
        const a = k[i], b = k[i + 1] || [k[0][0] + D, k[0][1]];
        if (tt >= a[0] && tt <= b[0]) { const u = (tt - a[0]) / Math.max(1e-6, b[0] - a[0]); return a[1] + (b[1] - a[1]) * u * u * (3 - 2 * u); }
      }
      return k[k.length - 1][1];
    }
    if (typeof tr === 'object') {
      if (tr.sum) return tr.sum.reduce((s, q) => s + val(q, t, D, 0), 0);
      if (tr.lin) return tr.lin[0] + (tr.lin[1] - tr.lin[0]) * t / D;
      if (tr.spin != null) return 360 * tr.spin * t / D;
      let w = 1;
      if (tr.from != null || tr.to != null) { const f = tr.from ?? 0, e = tr.to ?? D; w = ss(f, f + .3, t) * (1 - ss(e - .3, e, t)); }
      return (tr.base || 0) + w * (tr.amp || 0) * Math.sin(2 * Math.PI * ((Math.round(tr.cycles || 1)) * t / D + (tr.phase || 0)));
    }
    return def;
  }

  /* Node renderer */
  function drawShape(n) {
    const s = n.shape; if (!s) return;
    const w = +n.w || 0, h = +n.h || 0, ax = n.ax ?? .5, ay = n.ay ?? .5;
    if (s === 'emoji') {
      ctx.font = (+n.size || 80) + 'px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(n.text || '').slice(0, 8), 0, 0); return;
    }
    if (s === 'text') {
      ctx.font = '600 ' + (+n.size || 28) + 'px Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = 8; ctx.fillStyle = n.fill || '#fff';
      ctx.fillText(String(n.text || '').slice(0, 80), 0, 0); ctx.shadowBlur = 0; return;
    }
    ctx.beginPath();
    if (s === 'rect') { const x = -w * ax, y = -h * ay; if (n.r && ctx.roundRect) ctx.roundRect(x, y, w, h, Math.min(n.r, w / 2, h / 2)); else ctx.rect(x, y, w, h); }
    else if (s === 'ellipse') ctx.ellipse((.5 - ax) * w, (.5 - ay) * h, Math.max(.1, w / 2), Math.max(.1, h / 2), 0, 0, 7);
    else if (s === 'circle') ctx.arc(0, 0, Math.max(.1, n.r || 10), 0, 7);
    else if ((s === 'poly' || s === 'path' || s === 'line') && Array.isArray(n.pts) && n.pts.length > 1) {
      const P = n.pts, m = P.length;
      if (s === 'path') {
        const mid = i => [(P[i % m][0] + P[(i + 1) % m][0]) / 2, (P[i % m][1] + P[(i + 1) % m][1]) / 2];
        const a = mid(m - 1); ctx.moveTo(a[0], a[1]);
        for (let i = 0; i < m; i++) { const b = mid(i); ctx.quadraticCurveTo(P[i][0], P[i][1], b[0], b[1]); }
        ctx.closePath();
      } else {
        ctx.moveTo(P[0][0], P[0][1]);
        for (let i = 1; i < m; i++) ctx.lineTo(P[i][0], P[i][1]);
        if (s === 'poly') ctx.closePath();
      }
    } else return;
    const hasS = !!n.stroke && n.lw !== 0; let f = n.fill;
    if (s === 'line') f = null; else if (!f && !hasS) f = '#888';
    if (n.glow) { ctx.shadowBlur = n.glow; ctx.shadowColor = f || n.stroke || '#fff'; }
    if (f) { ctx.fillStyle = f; ctx.fill(); }
    if (hasS || s === 'line') { ctx.strokeStyle = n.stroke || '#000'; ctx.lineWidth = n.lw || 2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke(); }
    ctx.shadowBlur = 0;
  }
  function drawNode(n, t, D, depth) {
    if (!n || typeof n !== 'object' || depth > 14) return;
    if (n.type) { const f = TEMPLATES[n.type]; if (f) drawNode(f(n), t, D, depth + 1); return; }
    ctx.save();
    const x = val(n.x, t, D, 0), y = val(n.y, t, D, 0), r = val(n.rot, t, D, 0);
    const sc = +n.scale || 1, sx = val(n.sx, t, D, 1) * sc, sy = val(n.sy, t, D, 1) * sc, al = val(n.alpha, t, D, 1);
    ctx.translate(x, y); ctx.rotate(r * Math.PI / 180); ctx.scale(sx * (n.flip ? -1 : 1), sy);
    ctx.globalAlpha *= Math.max(0, Math.min(1, al));
    drawShape(n);
    if (Array.isArray(n.children)) for (const c of n.children) drawNode(c, t, D, depth + 1);
    ctx.restore();
  }

  /* Character and prop templates */
  const root = (p, ch) => ({ x: p.x, y: p.y, rot: p.rot, sx: p.sx, sy: p.sy, alpha: p.alpha, scale: p.scale, flip: p.flip, children: ch });
  /* Pose verbs for humanoid beats: rot offsets per part (degrees, facing right: forward = negative), hip y offset */
  const arms = (f, fo) => ({ armF: { rot: f }, armB: { rot: f + 4 }, foreF: { rot: fo }, foreB: { rot: fo - 4 } });
  const VERBS = {
    stand: {},
    walk: { move: 1 }, run: { move: 1.9 },
    pray: Object.assign({ hip: { rot: 6 }, head: { rot: 10 } }, arms(-62, -92)),
    bow: Object.assign({ hip: { rot: 32 }, head: { rot: 14 } }, arms(-50, -90)),
    kneel: Object.assign({ hip: { rot: 34, y: 28 }, head: { rot: 22 }, legF: { rot: -82 }, shinF: { rot: 96 }, legB: { rot: -24 }, shinB: { rot: 118 } }, arms(-116, -72)),
    sit: Object.assign({ hip: { y: 52 }, legF: { rot: -88 }, shinF: { rot: 6 }, legB: { rot: -80 }, shinB: { rot: 10 } }, arms(-18, -40)),
    wave: { armF: { rot: -150 }, foreF: { rot: -25 } },
    point: { armF: { rot: -88 }, foreF: { rot: 0 }, head: { rot: -4 } },
    jump: Object.assign({ hip: { y: -42 }, legF: { rot: -40 }, shinF: { rot: 60 }, legB: { rot: 10 }, shinB: { rot: 40 } }, arms(-140, -10)),
    dance: Object.assign({ hip: { rot: 8 }, head: { rot: -8 } }, arms(-125, -30)),
    cheer: Object.assign({ head: { rot: -12 } }, arms(-160, -5)),
    fall: Object.assign({ hip: { rot: 82, y: 40 }, head: { rot: 20 }, legF: { rot: -30 }, legB: { rot: 20 } }, arms(-130, -20)),
    lift: Object.assign({ hip: { rot: 14 } }, arms(-70, -50))
  };
  const STYLES = {
    pilgrim: { shirt: '#e8781e', pants: '#efe3c8', hair: '#1c1410', skin: '#c98d62', shoes: '#5a4632' },
    monk: { shirt: '#b5451b', pants: '#9a3a16', hair: '#1c1410', skin: '#c98d62', shoes: '#3a2a1a' },
    runner: { shirt: '#2a9d8f', pants: '#264653', hair: '#2a1a12', shoes: '#f4f0e0' },
    child: { shirt: '#f2c14e', pants: '#4a6fa5', hair: '#3b2418' },
    warrior: { shirt: '#4a4e69', pants: '#22223b', hair: '#111', shoes: '#111' },
    explorer: { shirt: '#8a9a5b', pants: '#6b4f2a', hair: '#4a3322', shoes: '#3a2a1a' },
    elder: { shirt: '#6d597a', pants: '#3d3a4b', hair: '#d9d9d9' },
    villager: { shirt: '#c8553d', pants: '#3a5a40', hair: '#2a1a12' }
  };
  function carryProp(kind) {
    if (kind === 'torch') return [{ shape: 'rect', w: 4, h: 70, x: 4, y: 14, ax: .5, ay: .85, r: 2, fill: '#6b4a2b' }, { shape: 'circle', x: 4, y: -48, r: 8, fill: '#ffb347', glow: 30 }];
    if (kind === 'lantern') return [{ shape: 'rect', w: 12, h: 16, x: 4, y: 18, r: 3, fill: '#ffd98a', glow: 26 }];
    if (kind === 'bag') return [{ shape: 'rect', w: 18, h: 22, x: 4, y: 20, r: 5, fill: '#7a5230' }];
    return [{ shape: 'rect', w: 4, h: 105, x: 4, y: 20, ax: .5, ay: .85, r: 2, fill: '#6b4a2b' }];
  }
  function humanoid(p) {
    p = Object.assign({}, STYLES[p.style] || {}, p);
    const sk = p.skin || '#e0ac82', sh = p.shirt || '#d5532d', pa = p.pants || '#2c3f66', ha = p.hair || '#2a1a12', so = p.shoes || '#222';
    const g0 = p.gait || 'idle';
    const D = (typeof SCENE_SPEC !== 'undefined' && SCENE_SPEC.duration) || 8;
    let beats = Array.isArray(p.beats) ? p.beats : null;
    if (!beats && p.story && typeof p.story === 'object') {
      const s = p.story, a = Math.min(Math.max(+s.arrive || D * .45, 1), D - 3);
      beats = [{ t: 0, do: 'walk', x: s.to ?? 480 }, { t: a, do: s.then || 'pray' }]; p.from = s.from ?? -60; p.fade = true;
    }
    beats = beats ? beats.filter(b => b && typeof b === 'object').map(b => ({ t: Math.max(0, Math.min(D - 1, +b.t || 0)), do: String(b.do || 'stand'), x: b.x })).sort((a, b) => a.t - b.t) : null;
    if (beats && !beats.length) beats = null;
    const g = beats ? 'walk' : g0, C = beats ? Math.max(2, Math.round(D * .9)) : Math.round(p.cycles || (g === 'run' ? 8 : g === 'walk' ? 4 : 2));
    const A = g === 'run' ? 55 : g === 'walk' ? 28 : 3, ov = p.override || {};
    let moves = [];
    const mk = (n, o) => {
      if (beats) {
        const rk = [[0, 0]], yk = [[0, 0]]; let pr = {}, py = 0, hasR = false, hasY = false;
        beats.forEach((b, i) => {
          const V = VERBS[b.do] || VERBS.stand, q = V[n] || {}, ts = b.t, nr = q.rot || 0, ny = q.y || 0;
          rk.push([ts, pr.rot || 0], [Math.min(D - .8, ts + .7), nr]); yk.push([ts, py], [Math.min(D - .8, ts + .7), ny]);
          pr = { rot: nr }; py = ny; hasR = hasR || nr !== 0; hasY = hasY || ny !== 0;
        });
        rk.push([D - .8, pr.rot || 0], [D, 0]); yk.push([D - .8, py], [D, 0]);
        const uniq = k => k.filter((a, i) => !i || a[0] > k[i - 1][0] + .001);
        if (hasR) o.rot = { sum: [o.rot || 0, uniq(rk)] };
        if (hasY && n === 'hip') o.y = { sum: [o.y == null ? 0 : o.y, uniq(yk)] };
      }
      return Object.assign(o, ov[n] || {});
    };
    if (beats) {
      beats.forEach((b, i) => {
        const V = VERBS[b.do]; if (!V || !V.move) return;
        const te = i + 1 < beats.length ? beats[i + 1].t : D - 1;
        moves.push({ from: b.t, to: te, k: V.move });
      });
      let cur = p.from != null ? +p.from : (+p.x || 480); const xk = [[0, cur]];
      beats.forEach((b, i) => {
        const te = i + 1 < beats.length ? beats[i + 1].t : D - 1;
        xk.push([b.t, cur]); if (b.x != null && isFinite(+b.x)) cur = +b.x; if (te > b.t) xk.push([te, cur]);
      });
      xk.push([D, cur]);
      p.x = xk.filter((a, i) => !i || a[0] > xk[i - 1][0] + .001);
      if (p.fade) p.alpha = [[0, 0], [.5, 1], [D - .7, 1]];
    }
    const osc = (b, a, ph) => beats
      ? { sum: [b].concat(moves.map(m => ({ base: 0, amp: a * m.k, cycles: Math.round(C * m.k), phase: ph, from: m.from, to: m.to }))) }
      : ({ base: b, amp: a, cycles: C, phase: ph });
    const kb = g === 'run' ? 35 : g === 'walk' ? 12 : 2, ka = g === 'run' ? 30 : g === 'walk' ? 12 : 0;
    const dark = mixc(sh, '#000', .25), skd = mixc(sk, '#000', .18);
    const leg = (s, ph) => mk('leg' + s, { rot: osc(0, A, ph), children: [
      { shape: 'rect', w: 11, h: 33, ax: .5, ay: 0, r: 4, fill: pa },
      mk('shin' + s, { y: 32, rot: osc(kb, ka, ph + .25), children: [
        { shape: 'rect', w: 9.5, h: 31, ax: .5, ay: 0, r: 4, fill: pa },
        { shape: 'ellipse', x: 5, y: 32, w: 18, h: 8, fill: so }] })] });
    const ab = g === 'run' ? -70 : g === 'walk' ? -14 : -5;
    const arm = (s, ph) => mk('arm' + s, { y: -32, rot: (g0 === 'wave' && s === 'F') ? osc(-150, 15, 0) : osc(0, -A * .9, ph), children: [
      { shape: 'rect', w: 9, h: 24, ax: .5, ay: 0, r: 4, fill: s === 'B' ? dark : sh },
      mk('fore' + s, { y: 23, rot: (g0 === 'wave' && s === 'F') ? osc(-20, 25, .25) : osc(ab, 0, 0), children: [
        { shape: 'rect', w: 8, h: 22, ax: .5, ay: 0, r: 4, fill: s === 'B' ? skd : sk },
        { shape: 'circle', y: 23, r: 5, fill: s === 'B' ? skd : sk }].concat(s === 'F' && p.carry ? carryProp(p.carry) : []) })] });
    const hip = mk('hip', {
      y: { base: -63, amp: g === 'run' ? -3 : -1.2, cycles: C * 2, phase: .25 },
      rot: { base: g === 'run' ? 12 : g === 'walk' ? 4 : 0 },
      children: [
        leg('B', .5), arm('B', .5),
        { shape: 'rect', w: 22, h: 38, ax: .5, ay: 1, r: 6, fill: sh },
        { shape: 'rect', w: 22, h: 5, y: -1, ay: 1, fill: '#f2e6c8' },
        { shape: 'poly', pts: [[-11, -36], [8, -36], [11, -14], [-11, -10]], fill: dark, alpha: .5 },
        mk('head', { y: -37, rot: { base: g === 'run' ? -6 : 0, amp: 2, cycles: C * 2 }, children: [
          { shape: 'rect', w: 6, h: 6, y: -3, fill: sk },
          { shape: 'circle', r: 11, y: -13, fill: sk },
          { shape: 'ellipse', w: 25, h: 15, x: -2, y: -19, fill: ha },
          { shape: 'rect', w: 24, h: 3, x: -1, y: -17, fill: p.band || '#c0392b' },
          { shape: 'circle', r: 3, x: -10, y: -12, fill: skd },
          { shape: 'circle', r: 2.2, x: 6, y: -13, fill: '#fff' },
          { shape: 'circle', r: 1.3, x: 6.6, y: -13, fill: '#111' },
          { shape: 'line', pts: [[3, -17], [9, -16]], stroke: ha, lw: 1.6 },
          { shape: 'poly', pts: [[10, -13], [14, -10], [10, -9]], fill: skd },
          { shape: 'line', pts: [[5, -6], [10, -6.5]], stroke: '#6b2d2d', lw: 1.3 },
          { shape: 'circle', r: 1.2, x: 9, y: -19, fill: '#d62828' }] }),
        leg('F', 0), arm('F', 0)] });
    return root(p, [hip]);
  }
  function mixc(a, b, k) { const A = hex2rgb(a), B = hex2rgb(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * k).toString(16).padStart(2, '0')).join(''); }
  function shivling(p) {
    const st = p.stone || '#3b3b46', fl = p.flame || '#ffb347';
    return root(p, [
      { shape: 'circle', y: -40, r: 90, fill: rgba('#ffd9a0', .16), glow: 50, alpha: { base: .8, amp: .2, cycles: 3 } },
      { shape: 'ellipse', w: 150, h: 26, y: -8, fill: '#8c8a82' }, { shape: 'ellipse', w: 120, h: 22, y: -16, fill: '#a9a79d' },
      { shape: 'rect', w: 50, h: 62, y: -20, ay: 1, r: 22, fill: st },
      { shape: 'ellipse', w: 36, h: 18, y: -66, fill: mixc(st, '#ffffff', .12) },
      { shape: 'rect', w: 50, h: 5, y: -42, fill: '#e8e0d0' }, { shape: 'rect', w: 50, h: 5, y: -52, fill: '#e8e0d0' },
      { shape: 'circle', x: -46, y: -22, r: 8, fill: '#e8651c' }, { shape: 'circle', x: -34, y: -26, r: 7, fill: '#f2b134' }, { shape: 'circle', x: 38, y: -20, r: 7, fill: '#e8651c' },
      { shape: 'path', pts: [[-52, -18], [-30, -34], [0, -28], [30, -34], [52, -18], [30, -14], [0, -20], [-30, -14]], stroke: '#3c7a5a', lw: 3 },
      { shape: 'rect', w: 10, h: 8, x: 72, y: -8, ay: 1, r: 2, fill: '#c98a3a' },
      { shape: 'ellipse', x: 72, y: -22, w: 8, h: { base: 14, amp: 3, cycles: 7 }, fill: fl, glow: 24 }]);
  }
  function label(p) {
    return root(p, [{ shape: 'text', text: p.text, size: p.size, fill: p.color }]);
  }
  function quad(p) {
    const T = { dog: { bw: 70, bh: 30, ll: 30, hr: 14, sn: 14, tl: 26, lw: 7 }, horse: { bw: 100, bh: 42, ll: 62, hr: 18, sn: 30, tl: 44, lw: 9 }, croc: { bw: 120, bh: 20, ll: 12, hr: 12, sn: 58, tl: 80, lw: 9 } };
    const K = T[p.kind] || T.dog, hk = p.kind === 'horse', cr = p.kind === 'croc';
    const c = p.color || (cr ? '#4c6e36' : '#8a6b4a'), c2 = p.color2 || (cr ? '#2f4a24' : '#6a4f35');
    const g = p.gait || 'idle', C = Math.round(p.cycles || (g === 'run' ? 6 : g === 'walk' ? 3 : 1)), A = g === 'run' ? 38 : g === 'walk' ? 22 : 2, ov = p.override || {};
    const mk = (n, o) => Object.assign(o, ov[n] || {});
    const leg = (x, ph, col) => ({ x: x, y: -K.ll, rot: { base: 0, amp: A, cycles: C, phase: ph }, children: [{ shape: 'rect', w: K.lw, h: K.ll + 1, ax: .5, ay: 0, r: 3, fill: col }] });
    const ridges = []; if (cr) for (let i = 0; i < 10; i++) ridges.push({ shape: 'poly', x: -K.bw * .42 + i * K.bw * .085, y: -K.bh * .46, pts: [[-4, 1], [0, -7], [4, 1]], fill: c2 });
    const teeth = []; if (cr) for (let i = 0; i < 7; i++) teeth.push({ shape: 'poly', x: 6 + i * 7, pts: [[0, 0], [3, -6], [6, 0]], fill: '#f4f0e0' });
    const ear = cr ? [] : [{ shape: 'poly', x: -K.hr * .3, y: -K.hr * .8, pts: [[0, 0], [-5, -12], [6, -5]], fill: c2 }];
    const head = mk('head', { x: K.bw / 2 - 4, y: hk ? -K.bh * .9 : -K.bh * .1, rot: hk ? { base: 25, amp: 3, cycles: C } : { base: 0, amp: 2, cycles: C }, children: [
      { shape: 'ellipse', w: K.hr * 2.4, h: K.hr * 2, fill: c },
      { shape: 'rect', x: K.hr * .6, w: K.sn, h: K.hr * .75, ax: 0, ay: 1, r: 3, fill: c },
      mk('jaw', { x: K.hr * .6, rot: 3, children: [{ shape: 'rect', w: K.sn * .95, h: K.hr * .5, ax: 0, ay: 0, r: 3, fill: c2 }].concat(teeth) }),
      { shape: 'circle', x: K.hr * .35, y: -K.hr * .5, r: Math.max(2, K.hr * .22), fill: '#f1c232' },
      { shape: 'circle', x: K.hr * .35, y: -K.hr * .5, r: 1.3, fill: '#111' }].concat(ear) });
    const tail = mk('tail', { x: -K.bw / 2 + 4, rot: { base: 0, amp: 12, cycles: 2 }, children: [{ shape: 'poly', pts: [[0, -K.bh * .35], [-K.tl, 0], [0, K.bh * .35]], fill: c }] });
    const neck = hk ? [{ shape: 'poly', pts: [[K.bw / 2 - 22, -K.bh * .4], [K.bw / 2 + 2, -K.bh * .95], [K.bw / 2 + 14, -K.bh * .7], [K.bw / 2 - 2, K.bh * .2]], fill: c }] : [];
    const body = { y: -K.ll - K.bh / 2, children: [tail, { shape: 'ellipse', w: K.bw, h: K.bh, fill: c }].concat(ridges, neck, [head]) };
    return root(p, [leg(-K.bw * .32, .5, c2), leg(K.bw * .32, .5, c2), body, leg(-K.bw * .32, 0, c), leg(K.bw * .32, 0, c)]);
  }
  function bird(p) {
    const c = p.color || '#e9e4d6', c2 = p.color2 || '#9a9484', C = Math.round(p.cycles || 6);
    const wing = (ph, col) => ({ y: -4, rot: { base: -8, amp: 42, cycles: C, phase: ph }, children: [{ shape: 'poly', pts: [[4, 0], [-10, -26], [-38, -34], [-30, -6]], fill: col }] });
    return root(p, [wing(0, c2), { shape: 'ellipse', w: 46, h: 20, fill: c }, { shape: 'poly', pts: [[-20, -2], [-42, -6], [-40, 6]], fill: c2 },
      { shape: 'circle', x: 23, y: -6, r: 7.5, fill: c }, { shape: 'poly', pts: [[29, -8], [40, -5], [29, -3]], fill: '#e7a83a' },
      { shape: 'circle', x: 25, y: -8, r: 1.6, fill: '#111' }, wing(.05, c)]);
  }
  function fish(p) {
    const c = p.color || '#e8863a', c2 = p.color2 || c, C = Math.round(p.cycles || 3);
    return root(p, [{ x: -26, rot: { base: 0, amp: 18, cycles: C }, children: [{ shape: 'poly', pts: [[0, 0], [-22, -14], [-22, 14]], fill: c2 }] },
      { shape: 'ellipse', w: 60, h: 28, fill: c }, { shape: 'poly', pts: [[-6, -12], [8, -24], [14, -12]], fill: c2 },
      { shape: 'circle', x: 18, y: -3, r: 3.5, fill: '#fff' }, { shape: 'circle', x: 19, y: -3, r: 1.8, fill: '#111' }]);
  }
  function car(p) {
    const c = p.color || '#c0392b', sp = p.spin || 4;
    const wheel = x => ({ x: x, y: -13, rot: { spin: sp }, children: [{ shape: 'circle', r: 13, fill: '#1d1d1d' }, { shape: 'circle', r: 6, fill: '#9aa' },
      { shape: 'line', pts: [[-9, 0], [9, 0]], stroke: '#ccc', lw: 2 }, { shape: 'line', pts: [[0, -9], [0, 9]], stroke: '#ccc', lw: 2 }] });
    return root(p, [{ shape: 'rect', w: 130, h: 30, y: -18, r: 8, fill: c }, { shape: 'poly', pts: [[-30, -32], [-18, -52], [24, -52], [40, -32]], fill: c },
      { shape: 'poly', pts: [[-24, -34], [-15, -48], [2, -48], [2, -34]], fill: '#bfe3f2' }, { shape: 'poly', pts: [[7, -34], [7, -48], [21, -48], [33, -34]], fill: '#bfe3f2' },
      wheel(-40), wheel(40), { shape: 'circle', x: 63, y: -22, r: 4, fill: '#fff3b0', glow: 20 }]);
  }
  function tree(p) {
    const c = p.color || '#2f6a3e';
    return root(p, [{ shape: 'rect', w: 18, h: 80, ay: 1, fill: p.trunk || '#4a3322' },
      { y: -70, rot: { base: 0, amp: 1.5, cycles: 2, phase: p.phase || 0 }, children: [
        { shape: 'circle', r: 46, y: -30, fill: c }, { shape: 'circle', r: 34, x: -34, y: -10, fill: c }, { shape: 'circle', r: 34, x: 34, y: -10, fill: c }, { shape: 'circle', r: 30, y: -62, fill: p.color2 || c }] }]);
  }
  function house(p) {
    return root(p, [{ shape: 'rect', w: 110, h: 72, ay: 1, fill: p.color || '#b5896a' }, { shape: 'poly', pts: [[-68, -72], [0, -122], [68, -72]], fill: p.roof || '#6e3b2a' },
      { shape: 'rect', w: 20, h: 38, x: -22, ay: 1, fill: '#3a2418' }, { shape: 'rect', w: 22, h: 22, x: 26, y: -48, fill: p.light || '#ffd98a', glow: 18 }]);
  }
  function sun(p) { return root(p, [{ shape: 'circle', r: p.r || 40, fill: p.color || '#ffd27a', glow: p.glow ?? 50 }]); }
  function moon(p) {
    return root(p, [{ shape: 'circle', r: p.r || 34, fill: p.color || '#f1f1e6', glow: 45 }, { shape: 'circle', x: -10, y: -8, r: 6, fill: '#d9d9cc' }, { shape: 'circle', x: 12, y: 10, r: 8, fill: '#d9d9cc' }]);
  }
  function temple(p) {
    const c = p.color || '#b9a58a', c2 = p.color2 || '#8f7a60', lit = p.light || '#ffcf7a';
    return root(p, [
      { shape: 'rect', w: 230, h: 16, ay: 1, fill: c2 }, { shape: 'rect', w: 200, h: 16, y: -16, ay: 1, fill: c }, { shape: 'rect', w: 170, h: 16, y: -32, ay: 1, fill: c2 },
      { shape: 'rect', w: 120, h: 70, y: -32, ay: 1, fill: c },
      { shape: 'poly', pts: [[-70, -102], [-48, -150], [-24, -186], [0, -214], [24, -186], [48, -150], [70, -102]], fill: c2 },
      { shape: 'poly', pts: [[-50, -102], [-34, -140], [0, -205], [34, -140], [50, -102]], fill: c },
      { shape: 'circle', y: -222, r: 9, fill: lit, glow: 25 },
      { shape: 'line', pts: [[0, -231], [0, -262]], stroke: '#5a4632', lw: 2.5 },
      { y: -262, rot: { base: 0, amp: 6, cycles: 3 }, children: [{ shape: 'poly', pts: [[0, 0], [26, 6], [0, 14]], fill: p.flag || '#e8651c' }] },
      { shape: 'rect', w: 26, h: 44, y: -32, ay: 1, r: 12, fill: '#2a1a12' },
      { shape: 'ellipse', w: 18, h: 30, y: -52, fill: lit, glow: 30, alpha: { base: .85, amp: .15, cycles: 5 } }]);
  }
  function deity(p) {
    const sk = p.skin || '#b9c4d6', glow = p.glow || '#9fd0ff';
    return root(p, [
      { shape: 'circle', y: -95, r: 86, fill: rgba(glow, .18), glow: 60, alpha: { base: .8, amp: .2, cycles: 2 } },
      { shape: 'ellipse', w: 130, h: 22, y: -8, fill: '#e9a8c4' }, { shape: 'ellipse', w: 96, h: 16, y: -12, fill: '#f4c3d8' },
      { shape: 'poly', pts: [[-44, -12], [-24, -92], [24, -92], [44, -12]], fill: sk },
      { shape: 'rect', w: 46, h: 60, y: -92, ay: 1, r: 14, fill: sk },
      { shape: 'circle', y: -110, r: 17, fill: sk },
      { shape: 'poly', pts: [[-20, -118], [-14, -150], [0, -136], [14, -150], [20, -118]], fill: '#1b1b2a' },
      { shape: 'circle', x: -16, y: -148, r: 7, fill: '#f4f0e0', glow: 12 },
      { shape: 'line', pts: [[-22, -96], [-34, -58]], stroke: sk, lw: 9 }, { shape: 'line', pts: [[22, -96], [34, -58]], stroke: sk, lw: 9 },
      { x: 62, rot: { base: 0, amp: 2, cycles: 2 }, children: [{ shape: 'line', pts: [[0, -4], [0, -170]], stroke: '#caa24a', lw: 3.5 },
        { shape: 'poly', pts: [[-12, -170], [-12, -196], [-8, -190], [0, -204], [8, -190], [12, -196], [12, -170]], fill: '#caa24a' }] }]);
  }
  function boat(p) {
    const c = p.color || '#7a4a2a';
    return root(p, [{ rot: { base: 0, amp: 3, cycles: 2 }, y: { base: 0, amp: 2, cycles: 2 }, children: [
      { shape: 'poly', pts: [[-70, -22], [70, -22], [48, 6], [-48, 6]], fill: c },
      { shape: 'line', pts: [[0, -22], [0, -120]], stroke: '#3a2a1a', lw: 4 },
      { shape: 'poly', pts: [[4, -116], [52, -40], [4, -40]], fill: p.sail || '#f3ead6' }, { shape: 'poly', pts: [[-4, -100], [-36, -40], [-4, -40]], fill: '#e5d8b8' }] }]);
  }
  function whale(p) {
    const c = p.color || '#3f5f86', c2 = p.color2 || '#8fb3d1';
    return root(p, [{ rot: { base: 0, amp: 4, cycles: 2 }, children: [
      { x: -96, rot: { base: 0, amp: 16, cycles: 2, phase: .15 }, children: [{ shape: 'poly', pts: [[0, 0], [-40, -34], [-52, -14], [-30, 0], [-52, 14], [-40, 34]], fill: c }] },
      { shape: 'ellipse', w: 210, h: 84, fill: c }, { shape: 'ellipse', w: 170, h: 40, y: 20, fill: c2 },
      { shape: 'poly', x: 10, y: 30, rot: { base: 0, amp: 10, cycles: 3 }, pts: [[0, 0], [34, 34], [44, 22], [18, -4]], fill: c },
      { shape: 'circle', x: 72, y: -8, r: 4, fill: '#fff' }, { shape: 'circle', x: 73, y: -8, r: 2, fill: '#111' }] }]);
  }
  function campfire(p) {
    return root(p, [{ shape: 'circle', y: -28, r: 60, fill: rgba('#ffb347', .18), glow: 40, alpha: { base: .8, amp: .2, cycles: 7 } },
      { shape: 'line', pts: [[-22, 0], [20, -8]], stroke: '#4a2f1a', lw: 7 }, { shape: 'line', pts: [[22, 0], [-18, -8]], stroke: '#5a3a22', lw: 7 },
      { shape: 'poly', y: -6, pts: [[-16, 0], [0, { base: -44 }.base], [16, 0]], fill: '#e8651c', glow: 22 },
      { shape: 'ellipse', y: -10, w: 12, h: { base: 26, amp: 5, cycles: 9 }, fill: '#ffd27a' }]);
  }
  function lamp(p) {
    return root(p, [{ shape: 'rect', w: 6, h: 110, ay: 1, fill: '#2a2a33' }, { shape: 'rect', w: 22, h: 6, y: -112, fill: '#2a2a33' },
      { shape: 'circle', y: -122, r: 9, fill: p.color || '#ffe08a', glow: 40, alpha: { base: .9, amp: .1, cycles: 11 } }]);
  }
  function tent(p) {
    return root(p, [{ shape: 'poly', pts: [[-70, 0], [0, -80], [70, 0]], fill: p.color || '#c8553d' }, { shape: 'poly', pts: [[-18, 0], [0, -46], [18, 0]], fill: '#2a1a12' },
      { shape: 'line', pts: [[0, -80], [0, -98]], stroke: '#3a2a1a', lw: 3 }]);
  }
  function lighthouse(p) {
    return root(p, [{ shape: 'poly', pts: [[-26, 0], [-16, -150], [16, -150], [26, 0]], fill: '#f1ece0' }, { shape: 'poly', pts: [[-22, -40], [-20, -62], [20, -62], [22, -40]], fill: '#c0392b' },
      { shape: 'rect', w: 30, h: 22, y: -160, fill: '#ffe08a', glow: 50, alpha: { base: .85, amp: .15, cycles: 3 } }, { shape: 'poly', pts: [[-22, -172], [0, -196], [22, -172]], fill: '#3a3a4a' }]);
  }
  function bench(p) {
    return root(p, [{ shape: 'rect', w: 90, h: 8, y: -30, fill: '#7a5230' }, { shape: 'rect', w: 90, h: 24, y: -58, fill: '#6b4526' }, { shape: 'rect', w: 6, h: 30, x: -36, ay: 1, fill: '#3a2a1a' }, { shape: 'rect', w: 6, h: 30, x: 36, ay: 1, fill: '#3a2a1a' }]);
  }
  function creature(p) {
    const c = p.color || '#3d6b4f', c2 = p.color2 || '#27463a', belly = p.belly || '#d9c27a', fire = p.breath !== 'none' && p.breath !== false;
    const D = (typeof SCENE_SPEC !== 'undefined' && SCENE_SPEC.duration) || 8, C = Math.max(3, Math.round(p.flap || 6));
    const a = Math.max(.5, Math.min(D - 2.5, +p.breathFrom || D * .3)), b = Math.max(a + 1, Math.min(D - .5, +p.breathTo || D * .72));
    const hot = p.breath === 'ice' ? ['#bfe9ff', '#5ab4f0', '#ffffff'] : ['#d6290f', '#ff8a1f', '#fff1a8'];
    const osc = (B, A, ph, cy) => ({ base: B, amp: A, cycles: cy || C, phase: ph || 0 });
    const chain = (n, len, w0, w1, amp, ph, col) => n === 0 ? [] : [{ rot: osc(0, amp, ph, 2), children: [
      { shape: 'poly', pts: [[0, -w0], [len, -w1], [len, w1], [0, w0]], fill: col }].concat(n > 1 ? [{ x: len, children: chain(n - 1, len, w1, w1 * .7, amp * 1.15, ph + .09, col) }] : [{ x: len, shape: 'poly', pts: [[0, -3], [16, -13], [30, 0], [16, 13]], fill: c2 }]) }];
    const wing = (ph, col, mem) => ({ x: -8, y: -26, rot: osc(4, 38, ph), children: [
      { shape: 'poly', pts: [[0, 0], [6, -62], [-30, -54], [-62, -30], [-74, 0], [-30, 16]], fill: mem, alpha: .96 },
      { shape: 'line', pts: [[0, 0], [6, -62]], stroke: col, lw: 6 },
      { x: 6, y: -62, rot: osc(8, 30, ph + .1), children: [
        { shape: 'poly', pts: [[0, 0], [8, -76], [-16, -52], [-40, -68], [-54, -38], [-82, -42], [-70, -4], [-30, 10]], fill: mem },
        { shape: 'line', pts: [[0, 0], [8, -76]], stroke: col, lw: 4 }, { shape: 'line', pts: [[0, 0], [-40, -68]], stroke: col, lw: 2.5 }, { shape: 'line', pts: [[0, 0], [-82, -42]], stroke: col, lw: 2.5 }] }] });
    const flames = fire ? [{ x: 40, y: 2, sx: [[0, 0], [a, 0], [a + .5, 1], [b - .3, 1], [b, 0]], alpha: [[0, 0], [a, 0], [a + .3, 1], [b - .3, 1], [b, 0]], children: [
      { shape: 'poly', pts: [[0, 0], [90, -34], [190, -22], [300, -4], [190, 22], [90, 36]], fill: hot[0], glow: 40, sy: osc(1, .12, 0, 15) },
      { shape: 'poly', pts: [[0, 0], [80, -22], [170, -12], [240, 0], [170, 14], [80, 24]], fill: hot[1], sy: osc(1, .15, .2, 19) },
      { shape: 'poly', pts: [[0, 0], [60, -10], [120, -4], [160, 0], [120, 6], [60, 12]], fill: hot[2], sy: osc(1, .2, .4, 23) }] }] : [];
    const head = { x: 26, rot: osc(14, 4, .3, 2), children: [
      { shape: 'poly', pts: [[-6, -10], [14, -12], [44, -6], [46, 4], [12, 10], [-8, 10]], fill: c },
      { shape: 'poly', pts: [[-8, -9], [-34, -22], [-14, -4]], fill: c2 }, { shape: 'poly', pts: [[-2, -11], [-22, -30], [4, -12]], fill: '#e8dcc0' },
      { x: 12, y: 4, rot: fire ? [[0, 3], [a, 3], [a + .4, 26], [b - .2, 26], [b, 3]] : 3, children: [
        { shape: 'poly', pts: [[0, 0], [32, 2], [30, 9], [0, 9]], fill: c2 }, { shape: 'poly', pts: [[10, 0], [14, -6], [18, 0]], fill: '#fff' }] },
      { shape: 'circle', x: 8, y: -4, r: 3.2, fill: '#ffd23a', glow: 10 }, { shape: 'circle', x: 8.6, y: -4, r: 1.4, fill: '#111' }, { shape: 'circle', x: 40, y: -2, r: 1.5, fill: '#111' }]
      .concat(flames) };
    const neck = { x: 58, y: -6, rot: osc(-30, 4, .1, 2), children: [
      { shape: 'poly', pts: [[0, -13], [30, -9], [30, 9], [0, 14]], fill: c },
      { x: 28, rot: osc(-10, 5, .2, 2), children: [{ shape: 'poly', pts: [[0, -9], [28, -7], [28, 7], [0, 9]], fill: c },
        { x: 26, rot: osc(14, 5, .3, 2), children: [{ shape: 'poly', pts: [[0, -7], [22, -5], [22, 5], [0, 7]], fill: c }, Object.assign(head, { x: 20 })] }] }] };
    const leg = x => ({ x: x, y: 16, rot: osc(26, 5, .2, 2), children: [{ shape: 'rect', w: 11, h: 28, ay: 0, r: 4, fill: c2 }, { shape: 'poly', y: 28, pts: [[-6, 0], [8, 0], [10, 8], [-8, 6]], fill: '#e8dcc0' }] });
    return root(p, [{ y: osc(0, 9, 0, 2), rot: osc(-4, 3, .1, 2), children: [
      wing(.08, c2, rgba(c2, .9)),
      { x: -58, y: 4, sx: -1, children: chain(5, 30, 13, 9, 9, 0, c) },
      leg(-30), leg(22),
      { shape: 'ellipse', w: 140, h: 56, fill: c }, { shape: 'ellipse', w: 120, h: 28, y: 16, fill: belly },
      { shape: 'path', pts: [[-50, -26], [-30, -34], [-10, -26], [10, -34], [30, -26]], stroke: c2, lw: 3 },
      neck, wing(0, c, rgba(mixc(c, '#000', .15), .92))] }]);
  }
  function kaiju(p) {
    const c = p.color || '#2c3a36', c2 = p.color2 || '#1a2421', belly = p.belly || '#5b6a5e', gl = p.glow || '#5ad2ff';
    const D = (typeof SCENE_SPEC !== 'undefined' && SCENE_SPEC.duration) || 8;
    const a = Math.max(.5, Math.min(D - 2.5, +p.roarFrom || D * .4)), b = Math.max(a + 1, Math.min(D - .5, +p.roarTo || D * .75));
    const win = (lo, hi) => [[0, lo], [a, lo], [a + .5, hi], [b - .3, hi], [b, lo]];
    const osc = (B, A, ph, cy) => ({ base: B, amp: A, cycles: cy || 2, phase: ph || 0 });
    const seg = (n, len, w0, w1, amp, ph) => n === 0 ? [] : [{ rot: osc(0, amp, ph), children: [
      { shape: 'poly', pts: [[0, -w0], [len, -w1], [len, w1], [0, w0]], fill: c }, { shape: 'poly', pts: [[len * .2, -w0], [len * .5, -w0 - 16], [len * .8, -w1]], fill: c2 }]
      .concat(n > 1 ? [{ x: len, children: seg(n - 1, len, w1, w1 * .7, amp * 1.2, ph + .08) }] : [{ x: len, shape: 'poly', pts: [[0, -4], [26, 0], [0, 4]], fill: c }]) }];
    const plates = [];
    for (let i = 0; i < 8; i++) { const t = i / 7, s = 1 - t * .35; plates.push({ shape: 'poly', x: -44 + t * 58, y: -104 - t * 190, rot: -28 + t * 12, sx: s, sy: s, pts: [[-13, 0], [0, -44], [13, 0]], fill: mixc(gl, '#0b1a2b', .35), glow: 18, alpha: { base: .75, amp: .25, cycles: 3, phase: t } }); }
    const beam = p.breath === 'atomic' ? [{ x: 54, y: 2, sx: win(0, 1), alpha: win(0, 1), children: [
      { shape: 'poly', pts: [[0, 0], [160, -26], [360, -14], [520, 0], [360, 14], [160, 26]], fill: gl, glow: 50, sy: osc(1, .12, 0, 17) },
      { shape: 'poly', pts: [[0, 0], [120, -12], [300, -6], [420, 0], [300, 6], [120, 12]], fill: '#ffffff', sy: osc(1, .2, .3, 21) }] }] : [];
    const head = { x: 26, y: -290, rot: win(8, -22), children: [
      { shape: 'poly', pts: [[-18, -16], [26, -20], [58, -6], [58, 6], [26, 14], [-16, 18]], fill: c },
      { shape: 'poly', pts: [[-6, -18], [24, -22], [48, -9], [30, -9]], fill: c2 },
      { x: 18, y: 8, rot: win(2, 34), children: [{ shape: 'poly', pts: [[0, 0], [38, 2], [34, 11], [0, 12]], fill: c2 },
        { shape: 'poly', pts: [[10, 0], [14, -8], [18, 0]], fill: '#f4f0e0' }, { shape: 'poly', pts: [[24, 1], [28, -7], [32, 1]], fill: '#f4f0e0' }] },
      { shape: 'poly', pts: [[40, -1], [58, -2], [56, 4], [40, 4]], fill: '#f4f0e0', alpha: win(0, 1) },
      { shape: 'circle', x: 14, y: -8, r: 3.4, fill: '#ffd23a', glow: 14 }, { shape: 'circle', x: 14.8, y: -8, r: 1.4, fill: '#111' },
      { shape: 'line', pts: [[8, -14], [22, -11]], stroke: c2, lw: 3 }].concat(beam) };
    const leg = (x, ph) => ({ x: x, y: -110, rot: osc(0, 3, ph), children: [{ shape: 'poly', pts: [[-24, 0], [24, 0], [30, 100], [-26, 100]], fill: c2 },
      { shape: 'poly', y: 100, pts: [[-28, 0], [34, 0], [58, 14], [-30, 14]], fill: c }, { shape: 'poly', y: 100, pts: [[40, 4], [46, 14], [52, 14]], fill: '#f4f0e0' }] });
    return root(p, [{ sy: [[0, 1], [a, 1], [a + .5, 1.04], [b - .3, 1.04], [b, 1]], children: [
      { x: -40, y: -110, sx: -1, children: seg(5, 40, 34, 24, 8, 0) }, leg(-24, .5),
      { shape: 'poly', pts: [[-48, -96], [-34, -230], [8, -296], [48, -276], [58, -200], [52, -96]], fill: c },
      { shape: 'poly', pts: [[18, -104], [30, -214], [50, -250], [54, -200], [48, -104]], fill: belly }].concat(plates, [
      { x: 40, y: -232, rot: win(-10, -45), children: [{ shape: 'rect', w: 9, h: 34, ay: 0, r: 4, fill: c }, { x: 0, y: 32, shape: 'circle', r: 6, fill: c2 }] },
      leg(26, 0), head]) }]);
  }
  const TEMPLATES = { humanoid, quadruped: quad, bird, fish, car, tree, house, sun, moon, temple, deity, boat, whale, shivling, label, campfire, lamp, tent, lighthouse, bench, creature, kaiju };

  /* Background generators */
  function per(seed, n) { const r = mulberry(seed); return Array.from({ length: n }, () => [r() * 6.2832, .5 + r()]); }
  function ridgeY(x, ph, k0) { let s = 0, a = 1, tot = 0; ph.forEach((p, i) => { s += a * p[1] * Math.sin(2 * Math.PI * (k0 + i) * x / W + p[0]); tot += a * p[1]; a *= .6; }); return s / tot; }
  function ridge(L, off, sharp) {
    const ph = per(L.seed || 1, 5), y0 = L.y ?? 420, amp = L.amp ?? 120, k0 = sharp ? 2 : 1;
    const f = x => { const v = ridgeY(x + off, ph, k0); return y0 - amp * (sharp ? 1 - Math.abs(v) : .5 + .5 * v); };
    const path = () => { ctx.beginPath(); ctx.moveTo(-8, H); for (let x = -8; x <= W + 8; x += 6) ctx.lineTo(x, f(x)); ctx.lineTo(W + 8, H); ctx.closePath(); };
    const g = ctx.createLinearGradient(0, y0 - amp, 0, H); g.addColorStop(0, L.color || '#667'); g.addColorStop(1, L.color2 || L.color || '#334');
    path(); ctx.fillStyle = g; ctx.fill();
    if (L.snow) { ctx.save(); path(); ctx.clip(); ctx.beginPath(); ctx.rect(0, 0, W, y0 - amp * .72); ctx.clip(); ctx.fillStyle = '#f4f7ff'; ctx.fillRect(0, 0, W, H); ctx.restore(); }
  }
  const IMG = {};
  function loadImg(url) {
    let e = IMG[url];
    if (!e) {
      e = IMG[url] = { img: new Image(), ok: false };
      e.img.crossOrigin = 'anonymous';
      e.img.onload = () => { e.ok = true; };
      e.img.onerror = () => { if (e.img.crossOrigin) { e.img = new Image(); e.img.onload = () => { e.ok = true; }; e.img.src = url; } };
      e.img.src = url;
    }
    return e;
  }
  const GEN = {
    /* AI-painted backdrop: any scene, any subject. url is added by the backend from "prompt". */
    image(L, t, D) {
      if (!L.url) return;
      const e = loadImg(L.url); if (!e.ok || !e.img.naturalWidth) return;
      const k = Math.max(1, +L.zoom || 1.12), z = k - (k - 1) * .5 * (1 + Math.sin(2 * Math.PI * t / D));
      const iw = e.img.naturalWidth, ih = e.img.naturalHeight, s = Math.max(W / iw, H / ih) * z;
      const dx = val(L.x, t, D, 0) + Math.sin(2 * Math.PI * t / D) * (+L.drift || 24), dy = val(L.y, t, D, 0);
      ctx.globalAlpha = Math.max(0, Math.min(1, val(L.alpha, t, D, 1)));
      ctx.drawImage(e.img, W / 2 - iw * s / 2 + dx, H / 2 - ih * s / 2 + dy, iw * s, ih * s);
      ctx.globalAlpha = 1;
    },
    mountains(L, t, D, off) { ridge(L, off, true); },
    hills(L, t, D, off) { ridge(L, off, false); },
    forest(L, t, D, off) {
      const r = mulberry(L.seed || 2), n = L.n || 14, y = L.y ?? 480, h = L.h ?? 200, round = L.style === 'round', items = [];
      for (let i = 0; i < n; i++) items.push([r() * W, .7 + r() * .6, r()]);
      items.sort((a, b) => a[1] - b[1]);
      for (const it of items) for (const o of [-W, 0, W]) {
        const x = it[0] - off + o; if (x < -h || x > W + h) continue;
        const th = h * it[1], sw = 1.6 * Math.sin(2 * Math.PI * (2 * t / D + it[2]));
        ctx.save(); ctx.translate(x, y); ctx.rotate(sw * Math.PI / 180);
        ctx.fillStyle = L.color2 || '#2b1d14'; ctx.fillRect(-th * .04, -th * .3, th * .08, th * .3);
        ctx.fillStyle = L.color || '#2f6048';
        if (round) { [[0, -.62, .2], [-.14, -.5, .16], [.14, -.5, .16], [0, -.8, .15]].forEach(b => { ctx.beginPath(); ctx.arc(b[0] * th, b[1] * th, b[2] * th, 0, 7); ctx.fill(); }); }
        else for (let k = 0; k < 3; k++) { const by = -th * .25 - k * th * .22, w = th * (.3 - k * .07); ctx.beginPath(); ctx.moveTo(0, by - th * .36); ctx.lineTo(-w, by); ctx.lineTo(w, by); ctx.fill(); }
        ctx.restore();
      }
    },
    city(L, t, D, off) {
      const r = mulberry(L.seed || 3), y = L.y ?? 520, amp = L.amp ?? 220, B = []; let x = 0;
      while (x < W) { const w = Math.min(W - x, 36 + r() * 60); B.push([x, w, 50 + r() * amp, r()]); x += w; }
      for (const o of [-W, 0]) for (const b of B) {
        const bx = b[0] - off + o; if (bx > W || bx + b[1] < 0) continue;
        ctx.fillStyle = mix(L.color || '#1a1f3a', L.color2 || '#2a3156', b[3]); ctx.fillRect(bx, y - b[2], b[1], b[2] + H);
        for (let wy = y - b[2] + 8; wy < y - 8; wy += 14) for (let wx = 6; wx < b[1] - 8; wx += 12) {
          const hs = Math.sin(wx * 12.9898 + wy * 78.233 + b[0]) * 43758.5453;
          if (hs - Math.floor(hs) > .55) { ctx.fillStyle = L.lit || '#ffd98a'; ctx.globalAlpha = .8; ctx.fillRect(bx + wx, wy, 5, 7); ctx.globalAlpha = 1; }
        }
      }
    },
    waves(L, t, D) {
      const rows = L.n || 6, y0 = L.y ?? 430, sp = (H - y0) / rows, amp = L.amp ?? 8, cy = Math.round(L.cycles || 2);
      for (let k = 0; k < rows; k++) {
        const y = y0 + k * sp, a = amp * (.4 + k / rows), dir = k % 2 ? 1 : -1;
        const f = x => y + a * Math.sin(2 * Math.PI * (3 * x / W + dir * cy * t / D + k * .13));
        ctx.beginPath(); ctx.moveTo(0, H); for (let x = 0; x <= W; x += 8) ctx.lineTo(x, f(x)); ctx.lineTo(W, H); ctx.closePath();
        ctx.fillStyle = mix(L.color || '#2a7d86', L.color2 || '#0e3446', k / Math.max(1, rows - 1)); ctx.fill();
        ctx.strokeStyle = L.line || '#cdf4ef'; ctx.globalAlpha = .35; ctx.lineWidth = 1.5; ctx.beginPath();
        for (let x = 0; x <= W; x += 8) { if (x) ctx.lineTo(x, f(x)); else ctx.moveTo(x, f(x)); }
        ctx.stroke(); ctx.globalAlpha = 1;
      }
    },
    clouds(L, t, D, off) {
      const r = mulberry(L.seed || 4), n = L.n || 6;
      for (let i = 0; i < n; i++) {
        const bx = r() * W, by = (L.y ?? 120) + r() * 60 - 30, s = .7 + r() * .8;
        for (const o of [-W, 0, W]) {
          const x = bx - off + o; if (x < -200 || x > W + 200) continue;
          ctx.fillStyle = L.color || '#fff'; ctx.globalAlpha = L.alpha ?? .7;
          [[0, 0, 50, 20], [-40, 8, 35, 15], [42, 6, 38, 16], [10, -12, 36, 18]].forEach(e => { ctx.beginPath(); ctx.ellipse(x + e[0] * s, by + e[1] * s, e[2] * s, e[3] * s, 0, 0, 7); ctx.fill(); });
        }
      }
      ctx.globalAlpha = 1;
    },
    stars(L, t, D) {
      const r = mulberry(L.seed || 5);
      for (let i = 0; i < (L.n || 80); i++) {
        const x = r() * W, y = r() * (L.y ?? 300), s = .6 + r() * 1.6, ph = r(), c = 1 + (i % 3);
        ctx.globalAlpha = .35 + .65 * (.5 + .5 * Math.sin(2 * Math.PI * (c * t / D + ph)));
        ctx.fillStyle = L.color || '#fff'; ctx.beginPath(); ctx.arc(x, y, s, 0, 7); ctx.fill();
      }
      ctx.globalAlpha = 1;
    },
    rocks(L, t, D, off) {
      const r = mulberry(L.seed || 6);
      for (let i = 0; i < (L.n || 8); i++) {
        const bx = r() * W, s = (L.amp || 30) * (.6 + r() * .8), m = 7, rs = [];
        for (let k = 0; k < m; k++) rs.push(.75 + r() * .35);
        for (const o of [-W, 0, W]) {
          const x = bx - off + o; if (x < -100 || x > W + 100) continue;
          ctx.beginPath();
          for (let k = 0; k < m; k++) { const a = Math.PI + k / (m - 1) * Math.PI, px = x + Math.cos(a) * s * 1.3 * rs[k], py = (L.y ?? 540) + Math.sin(a) * s * rs[k]; if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
          ctx.closePath(); ctx.fillStyle = L.color || '#6f6c66'; ctx.fill(); ctx.strokeStyle = L.color2 || '#2a2825'; ctx.lineWidth = 2; ctx.stroke();
        }
      }
    },
    grass(L, t, D, off) {
      const r = mulberry(L.seed || 7), y = L.y ?? 530;
      ctx.strokeStyle = L.color || '#3a6b3a'; ctx.lineWidth = 2; ctx.lineCap = 'round';
      for (let i = 0; i < (L.n || 60); i++) {
        const bx = r() * W, h = (L.h || 18) * (.5 + r()), ph = r();
        for (const o of [-W, 0, W]) {
          const x = bx - off + o; if (x < -20 || x > W + 20) continue;
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 3 * Math.sin(2 * Math.PI * (2 * t / D + ph)), y - h); ctx.stroke();
        }
      }
    },
    ground(L) {
      const y = L.y ?? 520, g = ctx.createLinearGradient(0, y, 0, H); g.addColorStop(0, L.color || '#4b3a2a'); g.addColorStop(1, L.color2 || L.color || '#251b13');
      ctx.fillStyle = g; ctx.fillRect(0, y, W, H - y);
    },
    fog(L) {
      const y = L.y ?? 380, h = L.h ?? 160, c = L.color || '#ffffff', a = L.alpha ?? .35, g = ctx.createLinearGradient(0, y, 0, y + h);
      g.addColorStop(0, rgba(c, 0)); g.addColorStop(.5, rgba(c, a)); g.addColorStop(1, rgba(c, 0));
      ctx.fillStyle = g; ctx.fillRect(0, y, W, h);
    },
    glow(L, t, D) {
      const x = val(L.x, t, D, W / 2), y = val(L.y, t, D, H / 3), r = Math.max(10, val(L.r, t, D, 180)), c = L.color || '#ffd9a0';
      const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, rgba(c, L.alpha ?? .6)); g.addColorStop(1, rgba(c, 0));
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
  };

  function particles(P, t, D) {
    const r = mulberry(P.seed || 9), n = Math.min(P.count || 50, 300), type = P.type || 'snow';
    for (let i = 0; i < n; i++) {
      const x0 = r() * W, y0 = r() * H, sz = (P.size || 3) * (.5 + r()), ph = r();
      const k = Math.max(1, Math.round((P.speed || 1) * (1 + i % 3) * (type === 'rain' ? 4 : 1)));
      const sway = P.sway ?? (type === 'rain' ? 0 : 12);
      let x, y, al = P.alpha ?? .8;
      if (type === 'fireflies') {
        x = x0 + 30 * Math.sin(2 * Math.PI * (t / D + ph)); y = y0 * .6 + H * .3 + 20 * Math.sin(2 * Math.PI * (2 * t / D + ph));
        al *= .3 + .7 * (.5 + .5 * Math.sin(2 * Math.PI * (3 * t / D + ph)));
      } else {
        const dir = (type === 'embers' || type === 'bubbles') ? -1 : 1;
        y = ((y0 + dir * k * H * t / D) % H + H) % H; x = x0 + sway * Math.sin(2 * Math.PI * (t / D * (1 + i % 2) + ph));
        if (type === 'embers') al *= .4 + .6 * Math.sin(Math.PI * y / H);
      }
      ctx.globalAlpha = al; ctx.fillStyle = ctx.strokeStyle = P.color || '#fff';
      if (type === 'rain') { ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 3, y + sz * 4); ctx.stroke(); }
      else {
        if (type === 'fireflies') { ctx.shadowBlur = 14; ctx.shadowColor = P.color || '#ffe9a0'; }
        ctx.beginPath(); ctx.arc(x, y, sz, 0, 7); ctx.fill(); ctx.shadowBlur = 0;
      }
    }
    ctx.globalAlpha = 1;
  }

  function render(s, t) {
    const D = s.duration;
    ctx.globalAlpha = 1; ctx.shadowBlur = 0; ctx.clearRect(0, 0, W, H);
    const sk = s.sky || {}, g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, sk.top || '#223'); if (sk.mid) g.addColorStop(.5, sk.mid); g.addColorStop(1, sk.bottom || '#889');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.save();
    if (s.camera) {
      const z = Math.max(1, val(s.camera.zoom, t, D, 1)), cx = val(s.camera.x, t, D, 0), cy = val(s.camera.y, t, D, 0);
      ctx.translate(W / 2, H / 2); ctx.scale(z, z); ctx.translate(-W / 2 - cx, -H / 2 - cy);
    }
    (s.scene || []).forEach(it => {
      try {
        ctx.save();
        if (it && it.gen) { const f = GEN[it.gen]; if (f) f(it, t, D, ((Math.round(it.scroll || 0)) * W * t / D) % W); }
        else drawNode(it, t, D, 0);
      } catch (e) { /* a bad item must never stop the animation */ }
      finally { ctx.restore(); }
    });
    try { ctx.save(); (s.particles || []).forEach(P => particles(P, t, D)); ctx.restore(); } catch (e) { /* ignore */ }
    ctx.restore();
    const o = s.overlay || {};
    if (o.tint && o.tint.color) { ctx.globalAlpha = o.tint.alpha ?? .15; ctx.fillStyle = o.tint.color; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
    if (o.vignette) { const v = ctx.createRadialGradient(W / 2, H / 2, H * .35, W / 2, H / 2, H * .95); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,' + o.vignette + ')'); ctx.fillStyle = v; ctx.fillRect(0, 0, W, H); }
    if (o.grain) { const r = mulberry(77); ctx.globalAlpha = o.grain; for (let i = 0; i < 500; i++) { ctx.fillStyle = r() < .5 ? '#000' : '#fff'; ctx.fillRect(r() * W, r() * H, 1.5, 1.5); } ctx.globalAlpha = 1; }
  }

  return {
    render(c, spec, t) { ctx = c; render(spec, t); },
    setup() { createCanvas(W, H); pixelDensity(Math.min(2, window.devicePixelRatio || 1)); },
    draw() {
      ctx = drawingContext;
      const pd = pixelDensity(); ctx.setTransform(pd, 0, 0, pd, 0, 0);
      const D = SCENE_SPEC.duration;
      render(SCENE_SPEC, (millis() / 1000) % D);
    }
  };
})();

function setup() { SceneEngine.setup(); }
function draw() { SceneEngine.draw(); }
