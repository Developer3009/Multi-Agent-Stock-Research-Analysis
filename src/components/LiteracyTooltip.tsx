"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { HelpCircle, X } from "lucide-react";
import { getLiteracyTopicById } from "@/lib/education";

interface LiteracyTooltipProps {
  topicId: string;
  align?: "left" | "right" | "center";
  className?: string;
}

const CATEGORY_LABEL: Record<string, string> = {
  valuation: "VALUATION",
  fundamental: "FUNDAMENTAL",
  technical: "TECHNICAL",
  risk: "RISK",
  ml_stats: "QUANT / STATS",
};

/**
 * Click-to-explain progressive disclosure literacy tooltip powered by
 * `src/lib/education.ts`. Works smoothly in both dark and light modes,
 * closes on Escape or outside click, and stays fully keyboard-accessible.
 */
export function LiteracyTooltip({
  topicId,
  align = "center",
  className = "",
}: LiteracyTooltipProps) {
  const topic = getLiteracyTopicById(topicId);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement | null>(null);
  const dialogId = useId();

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!topic) return null;

  const posClass =
    align === "left"
      ? "left-0"
      : align === "right"
        ? "right-0"
        : "left-1/2 -translate-x-1/2";

  return (
    <span ref={wrapRef} className={`relative inline-flex items-center ${className}`}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        aria-label={`Explain ${topic.term}`}
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        className="cursor-pointer inline-flex items-center justify-center rounded-full p-0.5 text-[#94A3B8] hover:text-[#22D3EE] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706]"
      >
        <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
      </button>

      {open && (
        <div
          id={dialogId}
          role="dialog"
          aria-label={topic.term}
          onClick={(e) => e.stopPropagation()}
          className={`absolute top-full mt-2 z-50 w-[min(86vw,300px)] p-4 rounded-xl bg-[#121821] border border-[#273244] shadow-2xl text-left flex flex-col gap-2 lucid-fade-in ${posClass}`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex flex-col gap-0.5">
              <span className="font-mono text-[9.5px] font-bold tracking-[0.8px] text-[#22D3EE]">
                {CATEGORY_LABEL[topic.category] ?? "GUIDE"}
              </span>
              <span className="font-title text-[13.5px] font-bold text-[#F1F5F9] leading-snug">
                {topic.term}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close explanation"
              className="cursor-pointer p-0.5 rounded text-[#94A3B8] hover:text-[#F1F5F9]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="font-body text-[12px] leading-[18px] text-[#CBD5E1]">
            {topic.shortDefinition}
          </p>
          <div className="pt-1.5 border-t border-[#273244] flex flex-col gap-1">
            <p className="font-body text-[11.5px] leading-[17px] text-[#94A3B8]">
              <strong className="text-[#34D399] font-bold">How to read:</strong>{" "}
              {topic.howToRead}
            </p>
            <p className="font-body text-[11.5px] leading-[17px] text-[#94A3B8]">
              <strong className="text-[#F59E0B] font-bold">Caveat:</strong>{" "}
              {topic.caveat}
            </p>
          </div>
        </div>
      )}
    </span>
  );
}
