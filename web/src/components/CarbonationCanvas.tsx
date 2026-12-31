import { useEffect, useRef } from "react";

interface Bubble {
  x: number;
  y: number;
  r: number;
  speed: number;
  wobbleAmp: number;
  wobbleFreq: number;
  phase: number;
  pink: boolean;
  alpha: number;
}

interface CarbonationCanvasProps {
  enabled: boolean;
}

/**
 * Simple-shapes procedural carbonation bubbles rendered on a lightweight canvas.
 * Zero raster/AI images; pauses automatically when hidden or toggled off.
 */
export function CarbonationCanvas({ enabled }: CarbonationCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !enabled) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const count = Math.min(44, Math.max(18, Math.floor(width / 34)));
    const makeBubble = (randomY: boolean): Bubble => ({
      x: Math.random() * width,
      y: randomY ? Math.random() * height : height + 10 + Math.random() * 40,
      r: 2.2 + Math.random() * 7.5,
      speed: 14 + Math.random() * 28,
      wobbleAmp: 4 + Math.random() * 14,
      wobbleFreq: 0.4 + Math.random() * 0.9,
      phase: Math.random() * Math.PI * 2,
      pink: Math.random() < 0.58,
      alpha: 0.08 + Math.random() * 0.16,
    });

    const bubbles: Bubble[] = Array.from({ length: count }, () => makeBubble(true));
    let lastTime = performance.now();

    const render = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < bubbles.length; i++) {
        const b = bubbles[i];
        b.y -= b.speed * dt;
        const t = now * 0.001;
        const drawX = b.x + Math.sin(t * b.wobbleFreq + b.phase) * b.wobbleAmp;

        if (b.y < -b.r * 3) {
          bubbles[i] = makeBubble(false);
          continue;
        }

        const color = b.pink ? "246, 182, 207" : "136, 208, 184";

        // Soft geometric circle fill
        ctx.beginPath();
        ctx.arc(drawX, b.y, b.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${color}, ${b.alpha * 0.42})`;
        ctx.fill();

        // Crisp rim
        ctx.lineWidth = 1.1;
        ctx.strokeStyle = `rgba(${color}, ${b.alpha * 1.15})`;
        ctx.stroke();

        // Simple geometric highlight dot
        if (b.r > 4.2) {
          ctx.beginPath();
          ctx.arc(drawX - b.r * 0.32, b.y - b.r * 0.32, b.r * 0.22, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(255, 244, 248, ${b.alpha * 1.5})`;
          ctx.fill();
        }
      }

      animId = window.requestAnimationFrame(render);
    };

    animId = window.requestAnimationFrame(render);
    window.addEventListener("resize", resize);

    return () => {
      window.cancelAnimationFrame(animId);
      window.removeEventListener("resize", resize);
    };
  }, [enabled]);

  if (!enabled) return null;

  return <canvas ref={canvasRef} className="carbonation-canvas" aria-hidden="true" />;
}
