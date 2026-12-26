// Visual edits made in the scene editor. They are appended to the scene's own code,
// so preview, saving and video export all use them.

export type Edit = {
  hidden?: boolean;
  dx?: number;
  dy?: number;
  scale?: number;
  anchor?: [number, number];
  limbs?: Partial<Record<"handL" | "handR" | "footL" | "footR", [number, number]>>;
};
export type Edits = Record<string, Edit>;

const MARK = "\n// astrax-edits ";

export const baseCode = (code: string) => code.split(MARK)[0];

export function readEdits(code: string): Edits {
  const line = code.split(MARK)[1]?.split("\n")[0];
  try {
    return line ? (JSON.parse(line) as Edits) : {};
  } catch {
    return {};
  }
}

const sceneFunctions = (code: string) =>
  [...code.matchAll(/^function\s+(\w+)\s*\(/gm)].map((match) => match[1]).filter((name) => name !== "setup" && name !== "draw");

// Who a drawHuman call is, and its on-screen offset converted into the caller's coordinates.
const SHARED_HELPERS = `
  var astraxName = (o) => 'drawHuman:' + (typeof o.look === 'string' ? o.look : Object.keys(HUMAN_LOOKS).find((k) => HUMAN_LOOKS[k] === o.look) || 'person');
  var astraxLocal = (dx, dy) => { const m = drawingContext.getTransform().inverse(), d = pixelDensity(); return [(m.a * dx + m.c * dy) * d, (m.b * dx + m.d * dy) * d]; };`;

export function applyEdits(code: string, edits: Edits): string {
  const base = baseCode(code);
  const used = Object.fromEntries(Object.entries(edits).filter(([, edit]) => Object.keys(edit).length));
  if (!Object.keys(used).length) return base;
  const wrappers = sceneFunctions(base).filter((name) => used[name]).map((name) => `
  ${name} = ((original, e) => function (...args) {
    if (e.hidden) return undefined;
    const [x, y] = astraxLocal(e.dx || 0, e.dy || 0), [ax, ay] = e.anchor || [480, 320], k = e.scale || 1;
    push(); translate(x + ax, y + ay); scale(k); translate(-ax, -ay);
    const result = original.apply(this, args);
    pop();
    return result;
  })(${name}, ASTRAX_EDITS[${JSON.stringify(name)}]);`);
  return `${base}${MARK}${JSON.stringify(used)}
  var ASTRAX_EDITS = ${JSON.stringify(used)};${SHARED_HELPERS}
  var drawHuman = ((original) => (o) => {
    const e = ASTRAX_EDITS[astraxName(o)];
    if (!e) return original(o);
    if (e.hidden) return undefined;
    const [x, y] = astraxLocal(e.dx || 0, e.dy || 0);
    return original({ ...o, x: o.x + x, y: o.y + y, size: (o.size || 1) * (e.scale || 1), adjust: e.limbs });
  })(window.drawHuman);${wrappers.join("")}
`;
}

// Extra code used only inside the editor: reports what is drawn under a clicked point.
export function probeCode(code: string): string {
  const names = sceneFunctions(baseCode(code));
  return `${code}
;${SHARED_HELPERS}
  var astraxProbe = null, astraxDepth = 0;
  var astraxWatch = (label, call, person) => {
    if (!astraxProbe || (!person && astraxDepth > 0)) return call();
    const p = astraxProbe, d = pixelDensity(), read = () => drawingContext.getImageData(p.x * d, p.y * d, 1, 1).data;
    const before = read();
    astraxDepth++;
    const result = call();
    astraxDepth--;
    const after = read();
    if (Math.abs(before[0] - after[0]) + Math.abs(before[1] - after[1]) + Math.abs(before[2] - after[2]) > 24) {
      p.hits.delete(label);
      p.hits.set(label, person ? result : null);
    }
    return result;
  };
  var drawHuman = ((original) => (o) => astraxWatch(astraxName(o), () => original(o), true))(drawHuman || window.drawHuman);
${names.map((name) => `  ${name} = ((original) => function (...args) { return astraxWatch(${JSON.stringify(name)}, () => original.apply(this, args), false); })(${name});`).join("\n")}
  window.removeEventListener('message', window.astraxListener);
  window.astraxListener = (event) => {
    const data = event.data;
    if (!data || data.channel !== 'astrax-probe') return;
    astraxProbe = { x: data.x, y: data.y, hits: new Map() };
    redraw();
    setTimeout(() => {
      const hits = [...astraxProbe.hits].reverse().map(([label, joints]) => ({ label, joints }));
      astraxProbe = null;
      window.parent.postMessage({ channel: 'astrax-hits', id: data.id, hits }, '*');
    }, 250);
  };
  window.addEventListener('message', window.astraxListener);
`;
}
