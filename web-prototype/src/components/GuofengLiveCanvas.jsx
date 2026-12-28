import React, { memo, useEffect, useRef } from 'react';

/* Статичный 60fps-friendly холст Небесного Востока: лепестки, звёзды и золотые/ледяные искры ✦ */
const GuofengLiveCanvas = memo(function GuofengLiveCanvas({ newYearTheme = false }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const petals = Array.from({ length: 16 }, (_, i) => ({
      x: (i * 63) % 420,
      y: (i * 111) % 860,
      r: 2.5 + (i % 4) * 0.85,
      rot: i * 0.8,
      phase: i * 0.9,
      tint: i % 4 === 0 ? 'rgba(246, 220, 157, 0.82)' : 'rgba(171, 210, 250, 0.84)',
    }));

    const embers = Array.from({ length: 18 }, (_, i) => ({
      x: (i * 79) % 420,
      y: (i * 127) % 860,
      r: 1.15 + (i % 3) * 0.6,
      phase: i * 1.1,
      cyan: i % 2 === 0,
    }));

    const stars = Array.from({ length: 12 }, (_, i) => ({
      x: ((i * 97 + 24) % 380) + 20,
      y: ((i * 149 + 40) % 780) + 40,
      size: 4 + (i % 3) * 1.8,
      phase: i * 0.75,
    }));

    let lastPixelW = 0;
    let lastPixelH = 0;

    const drawStatic = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const width = Math.max(300, rect.width);
      const height = Math.max(500, rect.height);
      const pixelW = Math.floor(width * dpr);
      const pixelH = Math.floor(height * dpr);
      if (pixelW === lastPixelW && pixelH === lastPixelH) return;
      lastPixelW = pixelW;
      lastPixelH = pixelH;

      canvas.width = pixelW;
      canvas.height = pixelH;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      // Золотые и небесно-голубые светящиеся искры
      for (const e of embers) {
        const ex = (e.x / 420) * width;
        const ey = (e.y / 860) * height;
        const alpha = 0.28 + 0.5 * (0.5 + 0.5 * Math.sin(e.phase));
        ctx.beginPath();
        ctx.arc(ex, ey, e.r, 0, Math.PI * 2);
        ctx.fillStyle = e.cyan
          ? `rgba(0, 212, 255, ${alpha.toFixed(2)})`
          : `rgba(246, 220, 157, ${alpha.toFixed(2)})`;
        ctx.fill();
      }

      // Лепестки с золотой каймой
      for (const p of petals) {
        const px = (p.x / 420) * width;
        const py = (p.y / 860) * height;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(p.rot);
        ctx.beginPath();
        ctx.ellipse(0, 0, p.r * 1.4, p.r * 0.78, 0, 0, Math.PI * 2);
        ctx.fillStyle = p.tint;
        ctx.fill();
        ctx.strokeStyle = 'rgba(232, 200, 114, 0.55)';
        ctx.lineWidth = 0.65;
        ctx.stroke();
        ctx.restore();
      }

      // 4-лучевые звёздочки ✦
      for (const st of stars) {
        const pulse = 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(st.phase), 2);
        const r = st.size * (0.7 + 0.35 * pulse);
        const sx = (st.x / 420) * width;
        const sy = (st.y / 860) * height;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.beginPath();
        ctx.moveTo(0, -r);
        ctx.lineTo(r * 0.25, -r * 0.25);
        ctx.lineTo(r, 0);
        ctx.lineTo(r * 0.25, r * 0.25);
        ctx.lineTo(0, r);
        ctx.lineTo(-r * 0.25, r * 0.25);
        ctx.lineTo(-r, 0);
        ctx.lineTo(-r * 0.25, -r * 0.25);
        ctx.closePath();
        ctx.fillStyle = `rgba(246, 220, 157, ${(pulse * 0.82).toFixed(2)})`;
        ctx.fill();
        ctx.restore();
      }

      // Лёгкие зимние снежинки (только при включённом новогоднем оформлении)
      if (newYearTheme) {
        for (let i = 0; i < 20; i += 1) {
          const sx = (((i * 73 + 19) % 400) / 400) * width;
          const sy = (((i * 137 + 31) % 840) / 840) * height;
          const r = 1.2 + (i % 3) * 0.75;
          ctx.beginPath();
          ctx.arc(sx, sy, r, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(232, 244, 255, ${(0.34 + (i % 4) * 0.12).toFixed(2)})`;
          ctx.fill();
        }
      }
    };

    drawStatic();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(drawStatic) : null;
    if (ro && canvas.parentElement) ro.observe(canvas.parentElement);

    return () => {
      ro?.disconnect();
    };
  }, [newYearTheme]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        zIndex: 1,
      }}
    />
  );
});

export default GuofengLiveCanvas;
