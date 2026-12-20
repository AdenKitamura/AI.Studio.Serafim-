
import React, { useEffect, useRef } from 'react';

interface BackgroundGlowProps {
  className?: string;
}

const BackgroundGlow: React.FC<BackgroundGlowProps> = ({ className = '' }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const glowRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    const glowEl = glowRef.current;
    if (!container || !glowEl) return;

    let rafId: number | null = null;
    let isRunning = false;
    let targetX = 75;
    let targetY = 85;
    let currentX = 75;
    let currentY = 85;

    const updateGlowPosition = () => {
      const dx = targetX - currentX;
      const dy = targetY - currentY;

      // Smooth interpolation towards mouse/touch
      currentX += dx * 0.08;
      currentY += dy * 0.08;

      glowEl.style.transform = `translate3d(${(currentX - 75).toFixed(2)}%, ${(currentY - 85).toFixed(2)}%, 0)`;

      // Only continue loop if still moving significantly
      if (Math.abs(dx) > 0.02 || Math.abs(dy) > 0.02) {
        rafId = requestAnimationFrame(updateGlowPosition);
      } else {
        isRunning = false;
        rafId = null;
      }
    };

    const scheduleUpdate = () => {
      if (!isRunning) {
        isRunning = true;
        rafId = requestAnimationFrame(updateGlowPosition);
      }
    };

    const handleMouseMove = (e: MouseEvent) => {
      const xRatio = e.clientX / window.innerWidth;
      const yRatio = e.clientY / window.innerHeight;
      targetX = 65 + xRatio * 20; // 65% to 85%
      targetY = 75 + yRatio * 18; // 75% to 93%
      scheduleUpdate();
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length > 0) {
        const xRatio = e.touches[0].clientX / window.innerWidth;
        const yRatio = e.touches[0].clientY / window.innerHeight;
        targetX = 65 + xRatio * 20;
        targetY = 75 + yRatio * 18;
        scheduleUpdate();
      }
    };

    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    window.addEventListener('touchmove', handleTouchMove, { passive: true });

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('touchmove', handleTouchMove);
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className={`fixed inset-0 pointer-events-none overflow-hidden select-none -z-10 ${className}`}
      style={{
        backgroundColor: 'var(--bg-main)',
        contain: 'strict',
        transform: 'translate3d(0, 0, 0)',
        backfaceVisibility: 'hidden',
      }}
      aria-hidden="true"
    >
      {/* Deep Charcoal Foundation / Matte Soot Tone */}
      <div
        className="absolute inset-0"
        style={{
          background: `
            linear-gradient(
              180deg,
              rgba(0, 0, 0, 0.95) 0%,
              rgba(6, 8, 10, 0.88) 35%,
              rgba(10, 14, 18, 0.6) 70%,
              transparent 100%
            )
          `,
        }}
      />

      {/* Atmospheric Diffused Light - Primary Volumetric Bloom (GPU-accelerated transform, pre-smoothed gradient) */}
      <div
        ref={glowRef}
        className="absolute inset-[-20%] pointer-events-none will-change-transform"
        style={{
          background: `
            radial-gradient(
              ellipse 80% 65% at 75% 85%,
              var(--accent-glow) 0%,
              color-mix(in srgb, var(--accent) 45%, transparent) 18%,
              color-mix(in srgb, var(--accent) 22%, transparent) 38%,
              color-mix(in srgb, var(--accent) 8%, transparent) 58%,
              transparent 78%
            )
          `,
          opacity: 0.9,
          transform: 'translate3d(0, 0, 0)',
        }}
      />

      {/* Secondary Soft Atmospheric Haze - Pure gradient without heavy blur pass */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: `
            radial-gradient(
              ellipse 110% 70% at 55% 95%,
              color-mix(in srgb, var(--accent) 28%, transparent) 0%,
              color-mix(in srgb, var(--accent) 14%, transparent) 32%,
              transparent 65%
            )
          `,
          opacity: 0.75,
        }}
      />

      {/* Deep Top-Left Charcoal Vignette */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: `
            linear-gradient(
              145deg,
              rgba(2, 4, 6, 0.98) 0%,
              rgba(4, 7, 10, 0.85) 30%,
              rgba(8, 12, 16, 0.45) 55%,
              transparent 85%
            )
          `,
        }}
      />

      {/* Top Charcoal Void Protector */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: `
            linear-gradient(
              to bottom,
              var(--bg-main) 0%,
              color-mix(in srgb, var(--bg-main) 85%, transparent) 25%,
              transparent 55%
            )
          `,
        }}
      />

      {/* Lightweight Hardware-Accelerated Static Charcoal Stipple Texture (No CPU SVG Turbulence recalc) */}
      <div
        className="absolute inset-0 opacity-[0.12] mix-blend-overlay pointer-events-none"
        style={{
          backgroundImage: `
            radial-gradient(circle at 50% 50%, rgba(255, 255, 255, 0.4) 0.5px, transparent 1px),
            radial-gradient(circle at 20% 80%, rgba(0, 0, 0, 0.5) 0.5px, transparent 1px)
          `,
          backgroundSize: '4px 4px, 6px 6px',
        }}
      />

      {/* Bottom Horizon Diffused Ambient Lip */}
      <div
        className="absolute bottom-0 left-0 right-0 h-32 pointer-events-none"
        style={{
          background: `
            linear-gradient(
              to top,
              color-mix(in srgb, var(--accent) 15%, transparent) 0%,
              transparent 100%
            )
          `,
        }}
      />
    </div>
  );
};

export default React.memo(BackgroundGlow);

