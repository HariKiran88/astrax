import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { applyEdits, probeCode, readEdits, type Edit, type Edits } from "../lib/sceneEdits";

type Limb = "handL" | "handR" | "footL" | "footR";
type Hit = { label: string; joints: Record<Limb, [number, number]> | null };
type Drag = { limb: Limb | null; from: [number, number]; to: [number, number] };

const title = (label: string) => label.replace("drawHuman:", "Character: ");

export function SceneEditor({ code, onSave, onClose }: { code: string; onSave: (code: string) => void; onClose: () => void }) {
  const [edits, setEdits] = useState<Edits>(() => readEdits(code));
  const [hits, setHits] = useState<Hit[]>([]);
  const [selected, setSelected] = useState("");
  const [drag, setDrag] = useState<Drag | null>(null);
  const [error, setError] = useState("");
  const [zoom, setZoom] = useState(1);
  const stage = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setZoom(entry.contentRect.width / 960));
    if (stage.current) observer.observe(stage.current);
    return () => observer.disconnect();
  }, []);
  const frame = useRef<HTMLIFrameElement>(null);
  const loaded = useRef(false);
  const point = useRef<[number, number] | null>(null);
  const pick = useRef(true);
  const latest = useRef(edits);
  latest.current = edits;

  const send = (message: object) => frame.current?.contentWindow?.postMessage(message, "*");
  const run = () => send({ channel: "p5-brush-run", type: "run", code: probeCode(applyEdits(code, latest.current)) });
  const probe = () => {
    if (point.current) send({ channel: "astrax-probe", id: 1, x: point.current[0], y: point.current[1] });
  };

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      if (event.data?.type === "loaded") {
        loaded.current = true;
        run();
      }
      if (event.data?.type === "ready") {
        setError("");
        send({ channel: "p5-brush-run", type: "pause" });
        probe();
      }
      if (event.data?.type === "error") setError(String(event.data.message));
      if (event.data?.channel === "astrax-hits") {
        const found = event.data.hits as Hit[];
        setHits(found);
        // Prefer a character over the background or effects drawn above it.
        if (pick.current) setSelected((found.find((hit) => hit.joints) ?? found[0])?.label ?? "");
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => { if (loaded.current) run(); }, [edits]);

  const change = (label: string, update: (edit: Edit) => Edit) => {
    pick.current = false;
    setEdits((all) => ({ ...all, [label]: update(all[label] ?? {}) }));
  };

  const at = (event: ReactPointerEvent): [number, number] => {
    const box = event.currentTarget.getBoundingClientRect();
    return [((event.clientX - box.left) / box.width) * 960, ((event.clientY - box.top) / box.height) * 640];
  };

  const joints = hits.find((hit) => hit.label === selected)?.joints;

  const down = (event: ReactPointerEvent<HTMLDivElement>) => {
    const from = at(event);
    const limb = (Object.keys(joints ?? {}) as Limb[]).find((key) => Math.hypot(joints![key][0] - from[0], joints![key][1] - from[1]) < 14) ?? null;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({ limb, from, to: from });
  };

  const up = (event: ReactPointerEvent) => {
    if (!drag) return;
    const to = at(event), dx = to[0] - drag.from[0], dy = to[1] - drag.from[1];
    setDrag(null);
    if (Math.hypot(dx, dy) < 4) {
      pick.current = true;
      point.current = to;
      probe();
      return;
    }
    if (!selected) return;
    if (drag.limb) {
      const limb = drag.limb;
      change(selected, (edit) => {
        const [x, y] = edit.limbs?.[limb] ?? [0, 0];
        return { ...edit, limbs: { ...edit.limbs, [limb]: [Math.round(x + dx), Math.round(y + dy)] } };
      });
    } else {
      if (point.current) point.current = [point.current[0] + dx, point.current[1] + dy];
      change(selected, (edit) => ({ ...edit, dx: Math.round((edit.dx ?? 0) + dx), dy: Math.round((edit.dy ?? 0) + dy) }));
    }
  };

  const resize = (factor: number) =>
    change(selected, (edit) => ({ ...edit, scale: Math.round((edit.scale ?? 1) * factor * 100) / 100, anchor: edit.anchor ?? point.current ?? undefined }));

  const reset = (label: string) => {
    pick.current = false;
    setEdits((all) => Object.fromEntries(Object.entries(all).filter(([key]) => key !== label)));
  };

  return createPortal(
    <div role="dialog" aria-label="Scene editor" style={{ position: "fixed", inset: 0, zIndex: 1000, overflow: "auto", background: "rgb(8,10,18)", color: "#fff", display: "flex", flexWrap: "wrap", alignContent: "flex-start", gap: 16, padding: 16 }}>
      <div style={{ flex: "999 1 480px", minWidth: 0 }}>
        <div ref={stage} style={{ position: "relative", width: "min(100%, calc((100vh - 32px) * 1.5))", aspectRatio: "3 / 2", margin: "0 auto", overflow: "hidden" }}>
          {/* The preview draws its canvas at 960x640, so scale the whole frame to keep clicks aligned. */}
          <iframe ref={frame} src="/preview.html?v=3" title="scene editor preview" sandbox="allow-scripts" style={{ position: "absolute", left: 0, top: 0, width: 960, height: 640, border: 0, transformOrigin: "0 0", transform: `scale(${zoom})` }} />
          <div data-testid="editor-canvas" onPointerDown={down} onPointerMove={(event) => { if (drag) setDrag({ ...drag, to: at(event) }); }} onPointerUp={up} style={{ position: "absolute", inset: 0, cursor: "crosshair", touchAction: "none" }} />
          <svg viewBox="0 0 960 640" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}>
            {joints && Object.entries(joints).map(([key, [x, y]]) => <circle key={key} cx={x} cy={y} r={9} fill="rgba(255,205,60,.75)" stroke="#000" strokeWidth={2} />)}
            {drag && <line x1={drag.from[0]} y1={drag.from[1]} x2={drag.to[0]} y2={drag.to[1]} stroke="#ffcd3c" strokeWidth={3} strokeDasharray="6 4" />}
          </svg>
        </div>
      </div>
      <aside style={{ flex: "1 1 240px", display: "flex", flexDirection: "column", gap: 10 }}>
        <strong>Scene editor</strong>
        <small>Click something to select it. Drag to move it. Drag a yellow dot to move a hand or foot.</small>
        {error && <small style={{ color: "#ff9a8a" }}>{error}</small>}
        {hits.length > 0 && <small>Under your click:</small>}
        {hits.map((hit) => (
          <button key={hit.label} className={`button compact ${hit.label === selected ? "primary" : "secondary"}`} onClick={() => setSelected(hit.label)}>{title(hit.label)}</button>
        ))}
        {selected && (
          <>
            <button className="button secondary compact" onClick={() => resize(1.1)}>Bigger</button>
            <button className="button secondary compact" onClick={() => resize(1 / 1.1)}>Smaller</button>
            <button className="button secondary compact" onClick={() => change(selected, (edit) => ({ ...edit, hidden: true }))}>Remove</button>
          </>
        )}
        {Object.keys(edits).length > 0 && <small>Changed (click to reset):</small>}
        {Object.entries(edits).map(([label, edit]) => (
          <button key={label} className="button secondary compact" onClick={() => reset(label)}>{title(label)} {edit.hidden ? "(removed)" : ""} ↺</button>
        ))}
        <button className="button primary" onClick={() => onSave(applyEdits(code, edits))}>Save changes</button>
        <button className="button secondary" onClick={onClose}>Cancel</button>
      </aside>
    </div>,
    document.body,
  );
}
