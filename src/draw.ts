/** Drawing payload helpers: validate, chunk, and (in the browser) compress a canvas. */

export const DRAW_MS = 60_000;
export const DRAW_MAX_CHARS = 28_000;
export const DRAW_CHUNK = 8_000;
export const DRAW_EXPORT_PX = 320;

const DATA_URL = /^data:image\/(jpeg|jpg|webp);base64,[A-Za-z0-9+/]+=*$/;

export function isDrawingDataUrl(value: string): boolean {
  return typeof value === "string" && value.length > 32 && value.length <= DRAW_MAX_CHARS && DATA_URL.test(value);
}

export type DrawPart = { t: "draw-part"; id: string; part: number; parts: number; body: string };
export type DrawWhole = { t: "draw"; id: string; img: string };

export function chunkDrawing(id: string, img: string, chunkSize = DRAW_CHUNK): Array<DrawWhole | DrawPart> {
  if (!id || !img) return [];
  if (img.length <= chunkSize) return [{ t: "draw", id, img }];
  const parts = Math.ceil(img.length / chunkSize);
  const out: DrawPart[] = [];
  for (let i = 0; i < parts; i += 1) {
    out.push({ t: "draw-part", id, part: i, parts, body: img.slice(i * chunkSize, (i + 1) * chunkSize) });
  }
  return out;
}

export function makeAssembler() {
  const pending = new Map<string, { parts: string[]; got: number; total: number }>();
  return function addPart(id: string, part: number, parts: number, body: string): string | null {
    if (!id || parts < 2 || parts > 8 || part < 0 || part >= parts || typeof body !== "string") return null;
    if (body.length > DRAW_CHUNK + 64) return null;
    let slot = pending.get(id);
    if (!slot || slot.total !== parts) {
      slot = { parts: Array.from({ length: parts }, () => ""), got: 0, total: parts };
      pending.set(id, slot);
    }
    if (!slot.parts[part]) {
      slot.parts[part] = body;
      slot.got += 1;
    }
    if (slot.got < slot.total) return null;
    pending.delete(id);
    return slot.parts.join("");
  };
}

export async function compressDrawing(source: HTMLCanvasElement): Promise<string> {
  const max = DRAW_EXPORT_PX;
  const out = document.createElement("canvas");
  const ratio = source.width / Math.max(1, source.height);
  if (ratio >= 1) {
    out.width = max;
    out.height = Math.max(1, Math.round(max / ratio));
  } else {
    out.height = max;
    out.width = Math.max(1, Math.round(max * ratio));
  }
  const ctx = out.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(source, 0, 0, out.width, out.height);
  const qualities = [0.72, 0.6, 0.48, 0.36, 0.28];
  for (const quality of qualities) {
    const url = out.toDataURL("image/jpeg", quality);
    if (url.length <= DRAW_MAX_CHARS) return url;
  }
  const tiny = document.createElement("canvas");
  tiny.width = 240;
  tiny.height = Math.max(1, Math.round(240 / ratio));
  const tctx = tiny.getContext("2d");
  if (!tctx) throw new Error("no canvas");
  tctx.fillStyle = "#ffffff";
  tctx.fillRect(0, 0, tiny.width, tiny.height);
  tctx.drawImage(source, 0, 0, tiny.width, tiny.height);
  return tctx.canvas.toDataURL("image/jpeg", 0.28).slice(0, DRAW_MAX_CHARS);
}

export const DRAW_COLORS = [
  { name: "SAP blue", value: "#0070F2" },
  { name: "Navy", value: "#00144A" },
  { name: "Gold", value: "#F0AB00" },
  { name: "Red", value: "#AA0808" },
  { name: "Green", value: "#256F3A" },
  { name: "Black", value: "#111111" },
] as const;

export function makeDemoDrawing(seed: number, width = 320, height = 320): string {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  const colors = DRAW_COLORS.map((c) => c.value);
  const strokes = 4 + (seed % 4);
  for (let s = 0; s < strokes; s += 1) {
    ctx.strokeStyle = colors[(seed + s) % colors.length];
    ctx.lineWidth = 4 + ((seed * (s + 1)) % 10);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    const steps = 8;
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const x = width * (0.08 + t * 0.84);
      const y =
        height * (0.5 + 0.32 * Math.sin((t * 6 + seed * 0.4 + s) * 0.9) + 0.08 * Math.cos((seed + s) * t * 8));
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  return canvas.toDataURL("image/jpeg", 0.65);
}
