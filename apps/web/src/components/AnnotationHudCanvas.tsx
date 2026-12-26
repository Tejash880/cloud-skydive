"use client";

import { useEffect, useRef } from "react";
import type { HudShape } from "@cloud-skydive/shared";
import { renderHudFrame } from "@/lib/hud-renderer";

interface AnnotationHudCanvasProps {
  shapes: readonly HudShape[];
}

/**
 * Transparent click-through HTML5 <canvas> mounted directly over the remote desktop.
 * Uses CSS pointer-events: none so keyboard/mouse/S-Pen events flow straight through
 * to the E2B noVNC stream while keeping Skydive-style overlays out of model screenshots.
 */
export function AnnotationHudCanvas({ shapes }: AnnotationHudCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    const tick = () => {
      const rect = canvas.getBoundingClientRect();
      renderHudFrame(ctx, rect.width, rect.height, shapes, Date.now());
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [shapes]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
}
