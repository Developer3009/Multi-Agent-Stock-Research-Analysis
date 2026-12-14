import React from "react";

interface BrandLogoProps {
  size?: "sm" | "md" | "lg";
  showWordmark?: boolean;
  subtitle?: string;
}

const ICON_SIZES = {
  sm: "w-7 h-7",
  md: "w-8 h-8",
  lg: "w-10 h-10",
};

const TEXT_SIZES = {
  sm: "text-[18px] leading-6",
  md: "text-[21px] leading-7",
  lg: "text-[25px] leading-8",
};

export function BrandLogo({
  size = "md",
  showWordmark = true,
  subtitle,
}: BrandLogoProps) {
  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <svg
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
        className={`${ICON_SIZES[size]} shrink-0 rounded-[9px] shadow-sm`}
      >
        <rect x="0" y="0" width="64" height="64" rx="14" fill="#C96814" />
        <polygon
          points="0,0 64,0 0,64"
          fill="#FFFFFF"
          opacity="0.06"
        />
        <polygon points="32,12 13,52 32,45" fill="#9E4A0B" />
        <polygon points="32,12 51,52 32,45" fill="#7D3706" />
        <polygon points="13,52 32,45 51,52" fill="#632B04" opacity="0.55" />
        <path
          d="M4 47 L22 30 L31 37 L50 18"
          stroke="#FFFFFF"
          strokeWidth="5.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <polygon points="41,14 55,13 52,27" fill="#FFFFFF" />
      </svg>

      {showWordmark && (
        <span className="flex flex-col">
          <span
            className={`inline-flex items-baseline gap-1.5 tracking-[-0.015em] ${TEXT_SIZES[size]}`}
          >
            <span className="font-display font-semibold text-[#F8FAFC]">
              Lucid Trade
            </span>
            <span className="font-body font-extrabold tracking-tight text-[#C96814]">
              AI
            </span>
          </span>
          {subtitle && (
            <span className="text-[11px] font-body text-[#94A3B8] leading-tight">
              {subtitle}
            </span>
          )}
        </span>
      )}
    </span>
  );
}
