import React, { useEffect, useRef } from 'react';

/* Lightweight crisp 16-bit static starfield & cloud canvas (drawn once on mount/resize, zero rAF loop) */
export default function PixelLiveCanvas() {
  const canvasRef = useRef(null);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return undefined;

    const CELL = 3;
    let width = 0;
    let height = 0;

    const stars = Array.from({ length: 28 }, (_, i) => ({
      x: (i * 53 + 17) % 100,
      y: (i * 37 + 11) % 85,
      bright: (i * 7) % 5 >= 2,
      cross: i % 5 === 0,
      color: i % 4 === 0 ? '#FFD24C' : i % 3 === 0 ? '#42D9F5' : '#6A77A6',
    }));

    const sparks = Array.from({ length: 14 }, (_, i) => ({
      x: (i * 71 + 9) % 100,
      y: 26 + ((i * 29) % 68),
      color: i % 2 === 0 ? 'rgba(76, 224, 138, 0.55)' : 'rgba(255, 210, 76, 0.45)',
    }));

    const clouds = [
      { xPct: 5, yPct: 12, w: 48 },
      { xPct: 48, yPct: 26, w: 60 },
      { xPct: 76, yPct: 16, w: 42 },
    ];

    const drawPixelCloud = (cx, cy, cw) => {
      const gx = Math.round(cx / CELL) * CELL;
      const gy = Math.round(cy / CELL) * CELL;
      const w = Math.round(cw / CELL) * CELL;
      ctx.fillStyle = 'rgba(37, 42, 66, 0.55)';
      ctx.fillRect(gx + CELL * 2, gy, w - CELL * 4, CELL * 2);
      ctx.fillRect(gx, gy + CELL * 2, w, CELL * 2);
      ctx.fillStyle = 'rgba(66, 217, 245, 0.08)';
      ctx.fillRect(gx + CELL * 2, gy, w - CELL * 4, CELL);
    };

    const renderStatic = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const nextWidth = Math.max(240, Math.floor(parent.clientWidth));
      const nextHeight = Math.max(360, Math.floor(parent.clientHeight));
      if (nextWidth === width && nextHeight === height) return;

      width = nextWidth;
      height = nextHeight;
      canvas.width = width;
      canvas.height = height;
      ctx.imageSmoothingEnabled = false;

      ctx.clearRect(0, 0, width, height);

      // 8-bit clouds
      for (let i = 0; i < clouds.length; i++) {
        const c = clouds[i];
        drawPixelCloud((c.xPct * width) / 100, (c.yPct * height) / 100, c.w);
      }

      // Crisp pixel stars
      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];
        const px = Math.round(((s.x * width) / 100) / CELL) * CELL;
        const py = Math.round(((s.y * height) / 100) / CELL) * CELL;
        ctx.fillStyle = s.color;
        ctx.globalAlpha = s.bright ? 0.78 : 0.42;
        if (s.cross && s.bright) {
          ctx.fillRect(px, py - CELL, CELL, CELL * 3);
          ctx.fillRect(px - CELL, py, CELL * 3, CELL);
        } else {
          ctx.fillRect(px, py, CELL, CELL);
        }
      }

      // Pixel phosphor embers
      ctx.globalAlpha = 1;
      for (let i = 0; i < sparks.length; i++) {
        const sp = sparks[i];
        const px = Math.round(((sp.x * width) / 100) / CELL) * CELL;
        const py = Math.round(((sp.y * height) / 100) / CELL) * CELL;
        ctx.fillStyle = sp.color;
        ctx.fillRect(px, py, CELL, CELL);
      }
    };

    renderStatic();
    window.addEventListener('resize', renderStatic);
    let ro = null;
    if (canvas.parentElement && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(renderStatic);
      ro.observe(canvas.parentElement);
    }

    return () => {
      window.removeEventListener('resize', renderStatic);
      if (ro) ro.disconnect();
    };
  }, []);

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
        zIndex: 0,
        imageRendering: 'pixelated',
      }}
    />
  );
}
