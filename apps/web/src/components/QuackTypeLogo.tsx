"use client";

export interface QuackTypeLogoProps {
  showWordmark?: boolean;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const ICON_SIZE_PX = {
  sm: 28,
  md: 32,
  lg: 42,
} as const;

/**
 * Approved Concept A brand lockup: geometric keycap outline with duck silhouette
 * and golden bill, paired with the `QuackType|` wordmark.
 */
export function QuackTypeLogo({
  showWordmark = true,
  size = "md",
  className = "",
}: QuackTypeLogoProps) {
  const px = ICON_SIZE_PX[size];

  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <svg
        width={px}
        height={px}
        viewBox="0 0 48 48"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <path
          d="M11 9.5C11 7.8 12.3 6.5 14 6.5H34C35.7 6.5 37 7.8 37 9.5L40.5 34.5C40.8 37 38.9 39.5 36.2 39.5H11.8C9.1 39.5 7.2 37 7.5 34.5L11 9.5Z"
          fill="var(--surface)"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <rect
          x="12.5"
          y="9"
          width="23"
          height="20.5"
          rx="5"
          fill="var(--bg)"
          stroke="currentColor"
          strokeWidth="1.75"
        />
        <path
          d="M8.5 36.2L12.8 29.3M39.5 36.2L35.2 29.3"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <path
          d="M17.2 23.2C17.2 20.9 19.2 19.5 21.5 19.5H22.5C21.8 18.4 21.7 16.9 22.3 15.6C23.1 14 25.1 13.3 26.8 13.8C28.2 14.3 29.2 15.6 29.2 17.1C29.2 17.5 29.1 18 28.9 18.4C29.4 19.3 29.5 20.4 29.2 21.7C28.7 24 26.5 25.6 23.4 25.6H20.2C18.4 25.6 17.2 24.6 17.2 23.2Z"
          fill="currentColor"
        />
        <path
          d="M19.8 21.8C21.1 21.2 23.3 21.3 24.6 22.4C23.3 23.5 21.1 23.5 19.8 21.8Z"
          fill="var(--bg)"
        />
        <circle cx="26.7" cy="15.9" r="0.95" fill="var(--bg)" />
        <path
          d="M28.9 16.1C30.6 15.9 32.3 16.2 32.6 17C32.9 17.7 31.5 18.3 28.9 18.1Z"
          fill="#facc15"
        />
      </svg>

      {showWordmark ? (
        <span
          className={`inline-flex items-center font-bold tracking-tight text-[var(--text)] ${
            size === "lg"
              ? "text-xl"
              : size === "sm"
                ? "text-sm"
                : "text-[17px]"
          }`}
        >
          <span>QuackType</span>
          <span
            aria-hidden="true"
            className="ml-1 inline-block h-[1.05em] w-[2.5px] rounded-full bg-[#facc15]"
          />
        </span>
      ) : null}
    </span>
  );
}
