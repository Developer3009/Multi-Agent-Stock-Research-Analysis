"use client";

import React, { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

type ThemeMode = "dark" | "light";

const STORAGE_KEY = "stockmind_theme";

function applyTheme(next: ThemeMode) {
  const root = document.documentElement;
  if (next === "light") {
    root.setAttribute("data-theme", "light");
    root.classList.add("light");
    root.style.colorScheme = "light";
  } else {
    root.setAttribute("data-theme", "dark");
    root.classList.remove("light");
    root.style.colorScheme = "dark";
  }
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // ignore storage errors
  }
  document.cookie = `${STORAGE_KEY}=${next}; path=/; max-age=31536000; samesite=lax`;
}

export function ThemeToggle({ className = "" }: { className?: string }) {
  const [theme, setTheme] = useState<ThemeMode>("dark");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const attr = document.documentElement.getAttribute("data-theme");
    let initial: ThemeMode = attr === "light" ? "light" : "dark";
    if (!attr) {
      try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved === "light" || saved === "dark") {
          initial = saved;
        }
      } catch {
        // ignore storage errors
      }
    }
    applyTheme(initial);
    setTheme(initial);
    setMounted(true);
  }, []);

  const toggle = () => {
    const next: ThemeMode = theme === "dark" ? "light" : "dark";
    applyTheme(next);
    setTheme(next);
  };

  const isLight = mounted && theme === "light";

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={isLight ? "Switch to dark mode" : "Switch to light mode"}
      title={isLight ? "Switch to dark mode" : "Switch to light mode"}
      className={`cursor-pointer inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-full border font-body text-[13px] font-bold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706] ${
        isLight
          ? "bg-[#FFFFFF] text-[#0F172A] border-[#CBD5E1] hover:bg-[#E2E8F0]"
          : "bg-[#171F2B] text-[#F1F5F9] border-[#273244] hover:bg-[#1F2937]"
      } ${className}`}
    >
      {isLight ? (
        <>
          <Moon className="w-4 h-4 text-[#0E7490]" aria-hidden="true" />
          <span className="hidden sm:inline">Dark</span>
        </>
      ) : (
        <>
          <Sun className="w-4 h-4 text-[#F59E0B]" aria-hidden="true" />
          <span className="hidden sm:inline">Light</span>
        </>
      )}
    </button>
  );
}
