'use client';
import { useEffect, useRef } from 'react';

const COLORS = ['#6fa8ff', '#2a3fa8', '#16226b', '#8fbdff', '#ffffff'];

/** Krátke, decentné konfety po uzavretí obchodu (~1,6 s, 60 kúskov v farbách značky). Raz na obrazovku, nie pri „obmedziť pohyb“. */
export function Confetti({ id }: { id: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    try {
      if (sessionStorage.getItem(`confetti:${id}`)) return;
      sessionStorage.setItem(`confetti:${id}`, '1');
    } catch { /* bez úložiska sa len môže zopakovať */ }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = innerWidth * dpr;
    cv.height = innerHeight * dpr;
    const cx = cv.getContext('2d');
    if (!cx) return;
    let ps = Array.from({ length: 60 }, () => ({
      x: cv.width / 2, y: cv.height * 0.35,
      vx: (Math.random() - 0.5) * 16 * dpr, vy: -(5 + Math.random() * 9) * dpr,
      r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3, w: (6 + Math.random() * 5) * dpr,
      c: COLORS[Math.floor(Math.random() * COLORS.length)]!,
    }));
    const t0 = performance.now();
    let raf = 0;
    const frame = (now: number) => {
      cx.clearRect(0, 0, cv.width, cv.height);
      ps.forEach((p) => {
        p.vy += 0.4 * dpr; p.x += p.vx; p.y += p.vy; p.vx *= 0.99; p.r += p.vr;
        cx.save(); cx.translate(p.x, p.y); cx.rotate(p.r); cx.globalAlpha = Math.max(0, 1 - (now - t0) / 1800);
        cx.fillStyle = p.c; cx.fillRect(-p.w / 2, -p.w / 4, p.w, p.w / 2); cx.restore();
      });
      ps = ps.filter((p) => p.y < cv.height + 40);
      if (ps.length && now - t0 < 1800) raf = requestAnimationFrame(frame);
      else cx.clearRect(0, 0, cv.width, cv.height);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [id]);
  return <canvas ref={ref} aria-hidden className="pointer-events-none fixed inset-0 z-50 size-full" />;
}
