"use client";

import { useId } from "react";
import type {
  DuckAccessory,
  DuckCosmetics,
  DuckFinish,
  DuckFrame,
  DuckTrail,
} from "@typing-game/shared";
import { resolveDuckCosmetics } from "@typing-game/shared";

interface DuckPalette {
  readonly label: string;
  readonly swatch: string;
  readonly head: string;
  readonly headShade: string;
  readonly body: string;
  readonly wing: string;
  readonly belly: string;
  readonly collar: string | null;
  readonly bill: string;
  readonly billShade: string;
  readonly isCyber?: boolean;
  readonly isHolo?: boolean;
  readonly isRoyal?: boolean;
}

const DUCK_PALETTES: Record<DuckFinish, DuckPalette> = {
  "mallard-teal": {
    label: "Mallard Teal",
    swatch: "#0d9488",
    head: "#0f766e",
    headShade: "#115e59",
    body: "#0d9488",
    wing: "#0f766e",
    belly: "#7c4a2d",
    collar: "#f8fafc",
    bill: "#f59e0b",
    billShade: "#d97706",
  },
  "classic-gold": {
    label: "Classic Gold",
    swatch: "#facc15",
    head: "#fde047",
    headShade: "#eab308",
    body: "#facc15",
    wing: "#eab308",
    belly: "#fef08a",
    collar: null,
    bill: "#f97316",
    billShade: "#ea580c",
  },
  "midnight-onyx": {
    label: "Midnight Onyx",
    swatch: "#334155",
    head: "#334155",
    headShade: "#1e293b",
    body: "#1e293b",
    wing: "#0f172a",
    belly: "#475569",
    collar: null,
    bill: "#f59e0b",
    billShade: "#d97706",
  },
  coral: {
    label: "Coral",
    swatch: "#fb7185",
    head: "#fb7185",
    headShade: "#e11d48",
    body: "#f43f5e",
    wing: "#e11d48",
    belly: "#fda4af",
    collar: null,
    bill: "#f59e0b",
    billShade: "#d97706",
  },
  "sakura-pink": {
    label: "Sakura Pink",
    swatch: "#f9a8d4",
    head: "#fbcfe8",
    headShade: "#f472b6",
    body: "#f9a8d4",
    wing: "#f472b6",
    belly: "#fce7f3",
    collar: null,
    bill: "#fb923c",
    billShade: "#ea580c",
  },
  "cyber-duck": {
    label: "Cyber Duck",
    swatch: "#22d3ee",
    head: "#1e293b",
    headShade: "#0f172a",
    body: "#1e293b",
    wing: "#0e7490",
    belly: "#334155",
    collar: "#22d3ee",
    bill: "#38bdf8",
    billShade: "#0284c7",
    isCyber: true,
  },
  "royal-obsidian": {
    label: "Royal Obsidian",
    swatch: "#111827",
    head: "#111827",
    headShade: "#030712",
    body: "#111827",
    wing: "#facc15",
    belly: "#1f2937",
    collar: "#facc15",
    bill: "#fbbf24",
    billShade: "#d97706",
    isRoyal: true,
  },
  "iridescent-holo": {
    label: "Iridescent Holo",
    swatch: "#a78bfa",
    head: "#a78bfa",
    headShade: "#6366f1",
    body: "#38bdf8",
    wing: "#f472b6",
    belly: "#fde047",
    collar: "#e0f2fe",
    bill: "#fbbf24",
    billShade: "#f59e0b",
    isHolo: true,
  },
};

export const DUCK_FINISH_OPTIONS: readonly {
  id: DuckFinish;
  label: string;
  swatch: string;
  supporterOnly?: boolean;
}[] = [
  { id: "classic-gold", label: "Classic Gold", swatch: "#facc15" },
  { id: "mallard-teal", label: "Mallard Teal", swatch: "#0d9488" },
  { id: "coral", label: "Coral", swatch: "#fb7185" },
  { id: "midnight-onyx", label: "Midnight Onyx", swatch: "#334155" },
  { id: "sakura-pink", label: "Sakura Pink", swatch: "#f9a8d4" },
  { id: "cyber-duck", label: "Cyber Duck", swatch: "#22d3ee" },
  {
    id: "royal-obsidian",
    label: "Royal Obsidian",
    swatch: "#111827",
    supporterOnly: true,
  },
  {
    id: "iridescent-holo",
    label: "Iridescent Holo",
    swatch: "#a78bfa",
    supporterOnly: true,
  },
];

export const DUCK_ACCESSORY_OPTIONS: readonly {
  id: DuckAccessory;
  label: string;
  supporterOnly?: boolean;
}[] = [
  { id: "none", label: "None" },
  { id: "shades", label: "Shades" },
  { id: "crown", label: "Crown" },
  { id: "headphones", label: "Headphones" },
  { id: "beanie", label: "Beanie" },
  { id: "wizard-hat", label: "Wizard Hat" },
  { id: "golden-top-hat", label: "Golden Top Hat", supporterOnly: true },
];

export const DUCK_TRAIL_OPTIONS: readonly {
  id: DuckTrail;
  label: string;
  supporterOnly?: boolean;
}[] = [
  { id: "minimal-line", label: "Minimal Line" },
  { id: "subtle-ripple", label: "Subtle Ripple" },
  { id: "sparks", label: "Sparks" },
  { id: "gold-stardust", label: "Gold Stardust", supporterOnly: true },
];

export const DUCK_FRAME_OPTIONS: readonly {
  id: DuckFrame;
  label: string;
  supporterOnly?: boolean;
}[] = [
  { id: "default", label: "Standard" },
  { id: "supporter-gold", label: "Gold Frame", supporterOnly: true },
  { id: "supporter-holo", label: "Holo Frame", supporterOnly: true },
];

export interface DuckAvatarProps {
  duck?: Partial<DuckCosmetics> | null;
  finish?: DuckFinish;
  accessory?: DuckAccessory;
  size?: number;
  framed?: boolean;
  locked?: boolean;
  className?: string;
  label?: string;
  testId?: string;
}

/**
 * Modular, theme-independent 2D flat-shaded 3/4-profile vector duck avatar.
 * All colors are explicit hex values so page themes never alter the duck's look.
 */
export function DuckAvatar({
  duck,
  finish,
  accessory,
  size = 36,
  framed = false,
  locked = false,
  className = "",
  label,
  testId = "duck-avatar",
}: DuckAvatarProps) {
  const resolved = resolveDuckCosmetics(
    duck
      ? {
          finish: finish ?? duck.finish ?? "mallard-teal",
          accessory: accessory ?? duck.accessory ?? "shades",
          trail: duck.trail ?? "minimal-line",
          ...(duck.frame ? { frame: duck.frame } : {}),
        }
      : finish || accessory
        ? {
            finish: finish ?? "mallard-teal",
            accessory: accessory ?? "none",
            trail: "minimal-line",
          }
        : undefined,
  );

  const gradId = useId();
  const palette = DUCK_PALETTES[resolved.finish];
  const outline = "#090d14";
  const bodyFill = palette.isHolo ? `url(#holo-body-${gradId})` : palette.body;
  const headFill = palette.isHolo ? `url(#holo-head-${gradId})` : palette.head;

  const svg = (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-testid={testId}
      data-duck-finish={resolved.finish}
      data-duck-accessory={resolved.accessory}
      data-duck-frame={resolved.frame ?? "default"}
      className={`${locked ? "opacity-35 grayscale" : ""} ${framed ? "" : className}`}
    >
      {palette.isHolo ? (
        <defs>
          <linearGradient
            id={`holo-body-${gradId}`}
            x1="10"
            y1="30"
            x2="46"
            y2="54"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#38bdf8" />
            <stop offset="50%" stopColor="#a78bfa" />
            <stop offset="100%" stopColor="#f472b6" />
          </linearGradient>
          <linearGradient
            id={`holo-head-${gradId}`}
            x1="23"
            y1="13"
            x2="44"
            y2="34"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#67e8f9" />
            <stop offset="55%" stopColor="#c084fc" />
            <stop offset="100%" stopColor="#fde047" />
          </linearGradient>
        </defs>
      ) : null}

      {/* Subtle feet */}
      <path
        d="M27 53L25.5 57.5M25.5 57.5H29M25.5 57.5H23"
        stroke="#f59e0b"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M36 53L37.5 57.5M37.5 57.5H41M37.5 57.5H35"
        stroke="#f59e0b"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Body & tail */}
      <path
        d="M12 37C10.5 34.5 11.2 31.5 13.8 31.2C16.2 31 18.2 33 20.5 33.4C23.5 33.8 25.2 30.8 29.8 30.8C36.8 30.8 44.5 34.5 45.2 42.2C45.8 49 40.5 54 31.8 54C22.4 54 14.8 48.2 12 37Z"
        fill={bodyFill}
        stroke={palette.isRoyal ? "#facc15" : outline}
        strokeWidth="2.4"
        strokeLinejoin="round"
      />

      {/* Chest/belly accent */}
      <path
        d="M32 32.5C38.5 33.2 43.8 36.8 44.1 42.4C44.3 46.8 41.2 50.8 35.8 52.3C33.4 47.6 32.2 40.5 32 32.5Z"
        fill={palette.belly}
      />

      {/* Wing */}
      <path
        d="M17.5 37.8C22 35.2 30.2 36 33.2 40.2C34.8 42.4 33.4 46.4 28.8 47.2C23.2 48.1 17.8 44.4 16.5 40.2C16.1 39 16.6 38.3 17.5 37.8Z"
        fill={palette.wing}
        stroke={outline}
        strokeWidth="2"
        strokeLinejoin="round"
      />

      {/* Collar ring (Mallard / Cyber) */}
      {palette.collar ? (
        <path
          d="M27.6 32.5C30.8 33.6 35.2 33.5 38.2 32.1"
          stroke={palette.collar}
          strokeWidth="2.8"
          strokeLinecap="round"
        />
      ) : null}

      {/* Head */}
      <circle
        cx="33.5"
        cy="23.5"
        r="10.2"
        fill={headFill}
        stroke={palette.isRoyal ? "#facc15" : outline}
        strokeWidth="2.4"
      />
      {/* Head shade arc */}
      <path
        d="M25.5 27.5C28 31.4 33.5 33 38.2 30.8C34.2 31.4 29 29.8 25.5 27.5Z"
        fill={palette.headShade}
      />

      {/* Bill */}
      <path
        d="M41.2 22.8C45.8 21.8 51.8 23 52.5 25.3C53.1 27.2 49.6 28.8 44.6 28.6C42.2 28.5 40.5 27.6 40.2 26.2C40 24.8 40.3 23.2 41.2 22.8Z"
        fill={palette.bill}
        stroke={outline}
        strokeWidth="2.1"
        strokeLinejoin="round"
      />
      <path
        d="M42 26.2C45.5 26.6 49 26.4 51.2 25.7"
        stroke={palette.billShade}
        strokeWidth="1.4"
        strokeLinecap="round"
      />

      {/* Eye / Cyber Visor */}
      {palette.isCyber ? (
        <g>
          <rect
            x="29.5"
            y="19.5"
            width="13.5"
            height="5.5"
            rx="2.6"
            fill="#090d14"
            stroke="#22d3ee"
            strokeWidth="1.6"
          />
          <line
            x1="32"
            y1="22.2"
            x2="40.5"
            y2="22.2"
            stroke="#67e8f9"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </g>
      ) : (
        <g>
          <circle cx="37.2" cy="21.5" r="2.1" fill="#090d14" />
          <circle cx="37.9" cy="20.8" r="0.7" fill="#ffffff" />
        </g>
      )}

      {/* Accessory Layer */}
      {resolved.accessory === "shades" && !palette.isCyber ? (
        <g>
          <path
            d="M24.2 20.6L29.8 20.2"
            stroke="#090d14"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <rect
            x="29.6"
            y="18.6"
            width="6.4"
            height="4.8"
            rx="1.2"
            fill="#090d14"
            stroke="#1e293b"
            strokeWidth="1.2"
          />
          <rect
            x="36.6"
            y="18.6"
            width="6.4"
            height="4.8"
            rx="1.2"
            fill="#090d14"
            stroke="#1e293b"
            strokeWidth="1.2"
          />
          <line x1="35.6" y1="20.2" x2="37" y2="20.2" stroke="#090d14" strokeWidth="1.6" />
          <line x1="31" y1="20.2" x2="33" y2="21.8" stroke="#94a3b8" strokeWidth="1" strokeLinecap="round" />
          <line x1="38" y1="20.2" x2="40" y2="21.8" stroke="#94a3b8" strokeWidth="1" strokeLinecap="round" />
        </g>
      ) : null}

      {resolved.accessory === "crown" ? (
        <path
          d="M25.5 15.2L24.5 8.5L29.5 11.8L33.2 6.8L36.8 11.8L41.5 8.8L40.5 15.2Z"
          fill="#facc15"
          stroke={outline}
          strokeWidth="1.9"
          strokeLinejoin="round"
        />
      ) : null}

      {resolved.accessory === "headphones" ? (
        <g>
          <path
            d="M24.2 22.8C24.2 15.6 28.4 11.4 33.8 11.4C38.6 11.4 42.2 14.8 42.5 20.4"
            stroke="#334155"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          <rect
            x="21.4"
            y="20.2"
            width="5.2"
            height="8.6"
            rx="2.4"
            fill="#0f172a"
            stroke="#64748b"
            strokeWidth="1.5"
          />
        </g>
      ) : null}

      {resolved.accessory === "beanie" ? (
        <g>
          <circle cx="32.5" cy="7.5" r="2.8" fill="#ea580c" stroke={outline} strokeWidth="1.6" />
          <path
            d="M23.8 17.5C24.4 11.2 28.2 8.4 33.2 8.4C38 8.4 41.6 11 42.2 16.5Z"
            fill="#f97316"
            stroke={outline}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <rect
            x="23"
            y="14.6"
            width="20"
            height="4"
            rx="2"
            fill="#fb923c"
            stroke={outline}
            strokeWidth="1.8"
          />
        </g>
      ) : null}

      {resolved.accessory === "wizard-hat" ? (
        <g>
          <path
            d="M24.8 16.2L30.8 4.2L39.6 14.6Z"
            fill="#7c3aed"
            stroke={outline}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d="M20.2 16.5C26.5 14.4 38.5 14 44.8 15.5C41 17.6 25.5 18.2 20.2 16.5Z"
            fill="#6d28d9"
            stroke={outline}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path d="M31.6 9.8L32.8 11.2L34.2 10L33.2 11.7L34.4 13L32.5 12.2L31.4 13.5L31.8 11.7L30.2 11Z" fill="#facc15" />
        </g>
      ) : null}

      {resolved.accessory === "golden-top-hat" ? (
        <g>
          <path
            d="M25.8 15.2L27.2 4.5H39.8L41.2 15.2Z"
            fill="#111827"
            stroke={outline}
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <path
            d="M26.2 12.4H40.8L41.1 15.1H25.9Z"
            fill="#facc15"
            stroke={outline}
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          <rect
            x="21.5"
            y="14.5"
            width="24"
            height="3.1"
            rx="1.5"
            fill="#111827"
            stroke="#facc15"
            strokeWidth="1.5"
          />
          <line
            x1="29.5"
            y1="6.4"
            x2="28.9"
            y2="11.2"
            stroke="#475569"
            strokeWidth="1.3"
            strokeLinecap="round"
          />
        </g>
      ) : null}
    </svg>
  );

  if (!framed) {
    return svg;
  }

  const activeFrame = resolved.frame ?? "default";
  const frameClasses =
    activeFrame === "supporter-gold"
      ? "border-2 border-amber-400 bg-gradient-to-br from-[#1f1b10] to-[#12161d] shadow-[0_0_12px_rgba(250,204,21,0.28)]"
      : activeFrame === "supporter-holo"
        ? "border-2 border-cyan-300 bg-gradient-to-br from-[#162032] via-[#221836] to-[#13292b] shadow-[0_0_12px_rgba(56,189,248,0.28)]"
        : "border border-[#262f3f] bg-[#141923]";

  return (
    <span
      data-duck-frame={activeFrame}
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-xl ${frameClasses} ${className}`}
      style={{ width: size + 10, height: size + 10 }}
    >
      {svg}
    </span>
  );
}
