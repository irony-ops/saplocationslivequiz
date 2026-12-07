import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type PointerEvent } from "react";
import { DRAW_COLORS, compressDrawing } from "./draw";

type Stroke = { color: string; size: number; erase: boolean; points: { x: number; y: number }[] };

export type DrawCanvasHandle = { submit: () => Promise<void> };

export const DrawCanvas = forwardRef<DrawCanvasHandle, {
  disabled?: boolean;
  submitted?: boolean;
  onSubmit: (dataUrl: string) => void;
}>(function DrawCanvas({ disabled, submitted, onSubmit }, ref) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokes = useRef<Stroke[]>([]);
  const current = useRef<Stroke | null>(null);
  const [color, setColor] = useState<(typeof DRAW_COLORS)[number]["value"]>(DRAW_COLORS[0].value);
  const [size, setSize] = useState<"s" | "l">("l");
  const [erase, setErase] = useState(false);
  const [dirty, setDirty] = useState(0);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const parent = canvas.parentElement;
    const cssW = Math.min(parent?.clientWidth || 360, 560);
    const cssH = Math.min(Math.round(cssW * 0.72), 380);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    redraw();
  }, []);

  function redraw() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const scale = canvas.width / canvas.clientWidth;
    for (const stroke of strokes.current) paint(ctx, stroke, scale);
    if (current.current) paint(ctx, current.current, scale);
  }

  function paint(ctx: CanvasRenderingContext2D, stroke: Stroke, scale: number) {
    if (stroke.points.length === 0) return;
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = stroke.size * scale;
    ctx.strokeStyle = stroke.erase ? "#ffffff" : stroke.color;
    ctx.beginPath();
    ctx.moveTo(stroke.points[0].x * scale, stroke.points[0].y * scale);
    for (let i = 1; i < stroke.points.length; i += 1) {
      ctx.lineTo(stroke.points[i].x * scale, stroke.points[i].y * scale);
    }
    if (stroke.points.length === 1) {
      ctx.lineTo(stroke.points[0].x * scale + 0.1, stroke.points[0].y * scale);
    }
    ctx.stroke();
    ctx.restore();
  }

  function point(event: PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const box = canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  function onDown(event: PointerEvent<HTMLCanvasElement>) {
    if (disabled || submitted) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    current.current = {
      color,
      size: size === "l" ? 14 : 5,
      erase,
      points: [point(event)],
    };
    redraw();
  }

  function onMove(event: PointerEvent<HTMLCanvasElement>) {
    if (!current.current) return;
    event.preventDefault();
    current.current.points.push(point(event));
    redraw();
  }

  function onUp() {
    if (!current.current) return;
    strokes.current.push(current.current);
    current.current = null;
    setDirty((n) => n + 1);
    redraw();
  }

  function undo() {
    if (disabled || submitted) return;
    strokes.current.pop();
    setDirty((n) => n + 1);
    redraw();
  }

  function clear() {
    if (disabled || submitted) return;
    strokes.current = [];
    current.current = null;
    setDirty((n) => n + 1);
    redraw();
  }

  async function submit() {
    const canvas = canvasRef.current;
    if (!canvas || sending || submitted) return;
    setSending(true);
    try {
      const dataUrl = await compressDrawing(canvas);
      onSubmit(dataUrl);
    } finally {
      setSending(false);
    }
  }

  useImperativeHandle(ref, () => ({ submit }));

  return (
    <div className="draw-tools" data-testid="draw-canvas">
      <div className="draw-frame">
        <canvas
          ref={canvasRef}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        />
      </div>
      <div className="draw-palette" role="group" aria-label="Colors">
        {DRAW_COLORS.map((item) => (
          <button
            key={item.value}
            type="button"
            className={"swatch" + (color === item.value && !erase ? " on" : "")}
            style={{ background: item.value }}
            aria-label={item.name}
            disabled={disabled || submitted}
            onClick={() => {
              setColor(item.value);
              setErase(false);
            }}
          />
        ))}
      </div>
      <div className="draw-actions">
        <button type="button" className={"btn ghost" + (size === "s" && !erase ? " on" : "")} disabled={disabled || submitted} onClick={() => { setSize("s"); setErase(false); }}>
          Fine
        </button>
        <button type="button" className={"btn ghost" + (size === "l" && !erase ? " on" : "")} disabled={disabled || submitted} onClick={() => { setSize("l"); setErase(false); }}>
          Bold
        </button>
        <button type="button" className={"btn ghost" + (erase ? " on" : "")} disabled={disabled || submitted} onClick={() => setErase(true)}>
          Eraser
        </button>
        <button type="button" className="btn ghost" disabled={disabled || submitted || dirty === 0} onClick={undo}>
          Undo
        </button>
        <button type="button" className="btn ghost" disabled={disabled || submitted} onClick={clear}>
          Clear
        </button>
      </div>
      <button type="button" className="btn dark" data-testid="draw-submit" disabled={disabled || submitted || sending} onClick={() => void submit()}>
        {submitted ? "Submitted" : sending ? "Sending…" : "Submit"}
      </button>
    </div>
  );
});

export function DrawGallery({ images }: { images: string[] }) {
  const many = images.length > 24;
  if (images.length === 0) {
    return <p className="waiting">No drawings arrived.</p>;
  }
  return (
    <div className={"draw-gallery" + (many ? " many" : "")} data-testid="draw-gallery">
      {images.map((src, index) => (
        <img key={index} src={src} alt="" />
      ))}
    </div>
  );
}
