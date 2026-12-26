import {
  SANDBOX_HEIGHT,
  SANDBOX_WIDTH,
  scaleSandboxCoords,
  type HudShape,
} from "@cloud-skydive/shared";

/**
 * Renders transparent click-through HUD annotations on a HiDPI HTML5 <canvas>
 * scaled cleanly from the sandbox's fixed 1280x800 framebuffer.
 * Keeping overlays client-side prevents polluting vision-model screenshots.
 */
export function renderHudFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  shapes: readonly HudShape[],
  nowMs: number
): void {
  ctx.clearRect(0, 0, width, height);

  const scaleX = width / SANDBOX_WIDTH;
  const scaleY = height / SANDBOX_HEIGHT;
  const avgScale = (scaleX + scaleY) / 2;

  for (const shape of shapes) {
    if (shape.type === "clear") continue;
    const age = shape.createdAt ? nowMs - shape.createdAt : 0;
    const remaining = shape.ttl_ms - age;
    if (remaining <= 0) continue;

    const fade = remaining < 700 ? Math.max(0, remaining / 700) : 1;
    const color = shape.color ?? "#22d3ee";

    ctx.save();
    ctx.globalAlpha = fade;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = Math.max(2, 2.5 * avgScale);

    if (shape.type === "circle") {
      const pt = scaleSandboxCoords(shape.x, shape.y, width, height);
      const r = shape.r * avgScale;
      const pulse = 1 + Math.sin(nowMs / 240) * 0.06;

      ctx.beginPath();
      ctx.arc(pt.x, pt.y, r * pulse, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = fade * 0.14;
      ctx.fill();
      ctx.globalAlpha = fade;

      if (shape.label) {
        drawPillLabel(ctx, pt.x, pt.y - r - 12, shape.label, color);
      }
    } else if (shape.type === "highlight") {
      const pt = scaleSandboxCoords(shape.x, shape.y, width, height);
      const w = shape.width * scaleX;
      const h = shape.height * scaleY;
      ctx.globalAlpha = fade * 0.12;
      ctx.fillRect(pt.x, pt.y, w, h);
      ctx.globalAlpha = fade;
      ctx.strokeRect(pt.x, pt.y, w, h);
      if (shape.label) {
        drawPillLabel(ctx, pt.x + w / 2, pt.y - 10, shape.label, color);
      }
    } else if (shape.type === "arrow") {
      const p1 = scaleSandboxCoords(shape.x1, shape.y1, width, height);
      const p2 = scaleSandboxCoords(shape.x2, shape.y2, width, height);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();

      const angle = Math.atan2(p2.y - p1.y, p2.x - p1.x);
      const head = 12 * avgScale;
      ctx.beginPath();
      ctx.moveTo(p2.x, p2.y);
      ctx.lineTo(p2.x - head * Math.cos(angle - Math.PI / 6), p2.y - head * Math.sin(angle - Math.PI / 6));
      ctx.lineTo(p2.x - head * Math.cos(angle + Math.PI / 6), p2.y - head * Math.sin(angle + Math.PI / 6));
      ctx.closePath();
      ctx.fill();

      if (shape.label) {
        drawPillLabel(ctx, (p1.x + p2.x) / 2, (p1.y + p2.y) / 2 - 12, shape.label, color);
      }
    } else if (shape.type === "note") {
      const pt = scaleSandboxCoords(shape.x, shape.y, width, height);
      drawPillLabel(ctx, pt.x + 90, pt.y + 18, shape.text, color);
    }

    ctx.restore();
  }
}

function drawPillLabel(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  text: string,
  accent: string
): void {
  ctx.font = "600 12px ui-sans-serif, system-ui, -apple-system, sans-serif";
  const metrics = ctx.measureText(text);
  const padX = 10;
  const h = 24;
  const w = metrics.width + padX * 2;
  const x = Math.max(8, centerX - w / 2);
  const y = Math.max(8, centerY - h / 2);

  ctx.fillStyle = "rgba(11, 16, 32, 0.92)";
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 999);
  ctx.fill();

  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.25;
  ctx.stroke();

  ctx.fillStyle = "#f1f5f9";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x + padX, y + h / 2);
}
