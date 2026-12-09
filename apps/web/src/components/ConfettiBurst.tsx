"use client";

import type { CSSProperties } from "react";

const PARTICLES: readonly {
  tx: string;
  ty: string;
  rot: string;
  delay: string;
  color: string;
  size: string;
}[] = [
  { tx: "-82px", ty: "-58px", rot: "-140deg", delay: "0ms", color: "#facc15", size: "h-2 w-2" },
  { tx: "-56px", ty: "-86px", rot: "160deg", delay: "30ms", color: "#2dd4bf", size: "h-2.5 w-1.5" },
  { tx: "-24px", ty: "-98px", rot: "-200deg", delay: "60ms", color: "#fb7185", size: "h-2 w-2" },
  { tx: "18px", ty: "-102px", rot: "190deg", delay: "20ms", color: "#a78bfa", size: "h-2 w-2" },
  { tx: "54px", ty: "-84px", rot: "-170deg", delay: "50ms", color: "#facc15", size: "h-2.5 w-1.5" },
  { tx: "84px", ty: "-62px", rot: "150deg", delay: "10ms", color: "#38bdf8", size: "h-2 w-2" },
  { tx: "-96px", ty: "-18px", rot: "210deg", delay: "40ms", color: "#fde047", size: "h-1.5 w-2.5" },
  { tx: "98px", ty: "-20px", rot: "-220deg", delay: "35ms", color: "#2dd4bf", size: "h-1.5 w-2.5" },
  { tx: "-72px", ty: "26px", rot: "130deg", delay: "70ms", color: "#a78bfa", size: "h-2 w-2" },
  { tx: "74px", ty: "28px", rot: "-150deg", delay: "65ms", color: "#facc15", size: "h-2 w-2" },
  { tx: "-38px", ty: "-44px", rot: "110deg", delay: "45ms", color: "#fde047", size: "h-1.5 w-1.5" },
  { tx: "36px", ty: "-48px", rot: "-120deg", delay: "55ms", color: "#fb7185", size: "h-1.5 w-1.5" },
];

/**
 * Lightweight zero-dependency celebration confetti burst for Supporter PBs and
 * multiplayer podium finishes. Respects `prefers-reduced-motion`.
 */
export function ConfettiBurst({ active }: { active: boolean }) {
  if (!active) {
    return null;
  }

  return (
    <div
      data-testid="confetti-burst"
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-6 z-20 flex justify-center overflow-visible motion-reduce:hidden"
    >
      <div className="relative h-0 w-0">
        {PARTICLES.map((particle, idx) => {
          const style = {
            backgroundColor: particle.color,
            "--tx": particle.tx,
            "--ty": particle.ty,
            "--rot": particle.rot,
            animation: `confetti-pop 950ms cubic-bezier(0.16, 1, 0.3, 1) ${particle.delay} both`,
          } as CSSProperties;

          return (
            <span
              key={idx}
              className={`absolute rounded-xs ${particle.size}`}
              style={style}
            />
          );
        })}
      </div>
    </div>
  );
}
