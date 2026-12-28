"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Check, Pencil, User, X } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { ResearchCopilot } from "@/components/ResearchCopilot";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useStockMind } from "@/context/StockMindContext";

interface WorkspaceShellProps {
  children: React.ReactNode;
  maxWidthClass?: string;
}

const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/report", label: "Report" },
  { href: "/compare", label: "Compare" },
  { href: "/lab", label: "Lab" },
  { href: "/history", label: "History & Watchlist" },
  { href: "/settings", label: "Settings" },
];

export function WorkspaceShell({
  children,
  maxWidthClass = "max-w-none",
}: WorkspaceShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, signOut, updateDisplayName, selectedTicker } = useStockMind();
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [savingName, setSavingName] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);

  const handleSignOut = async () => {
    await signOut();
    router.push("/login");
  };

  const openNameEditor = () => {
    if (!user) return;
    setDraftName(user.name);
    setNameError(null);
    setEditingName(true);
  };

  const handleSaveHeaderName = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingName(true);
    setNameError(null);
    const res = await updateDisplayName(draftName);
    setSavingName(false);
    if (!res.ok) {
      setNameError(res.error || "Invalid name");
      return;
    }
    setEditingName(false);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#0B0F14] text-[#F1F5F9]">
      {/* Shared Authenticated App Shell Header */}
      <header className="sticky top-0 z-30 bg-[#0B0F14] border-b border-[#273244]">
        <div className="w-full px-4 sm:px-8 lg:px-10 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-6 lg:gap-8">
            <Link
              href="/"
              aria-label="Lucid Trade AI home"
              className="inline-flex items-center text-[#F1F5F9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706] rounded"
            >
              <BrandLogo size="md" />
            </Link>

            <nav
              aria-label="Workspace navigation"
              className="hidden md:flex items-center gap-1.5"
            >
              {NAV_ITEMS.map((item) => {
                const isActive = pathname === item.href;
                const href =
                  item.href === "/report" || item.href === "/compare" || item.href === "/lab"
                    ? `${item.href}?ticker=${encodeURIComponent(selectedTicker)}`
                    : item.href;

                return (
                  <Link
                    key={item.href}
                    href={href}
                    aria-current={isActive ? "page" : undefined}
                    className={`px-4 py-2 rounded-full font-body text-[14px] font-bold tracking-[0.25px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706] ${
                      isActive
                        ? "bg-[#B45309] text-white"
                        : "text-[#94A3B8] hover:bg-[#1F2937] hover:text-[#F1F5F9]"
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-3 relative">
            <ThemeToggle />
            {user ? (
              editingName ? (
                <form
                  onSubmit={handleSaveHeaderName}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#121821] border border-[#D97706]"
                >
                  <input
                    type="text"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    minLength={2}
                    maxLength={60}
                    required
                    autoFocus
                    aria-label="Edit display name"
                    className="w-32 sm:w-40 bg-transparent font-body text-[13px] font-medium text-[#F1F5F9] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={savingName}
                    aria-label="Save display name"
                    className="cursor-pointer p-1 rounded-full bg-[#B45309] text-white hover:bg-[#92400E] disabled:opacity-60"
                  >
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingName(false);
                      setNameError(null);
                    }}
                    aria-label="Cancel editing display name"
                    className="cursor-pointer p-1 rounded-full text-[#94A3B8] hover:bg-[#1F2937]"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={openNameEditor}
                  title="Click to set or edit your display name"
                  className="inline-flex cursor-pointer items-center gap-2 px-3 py-1.5 rounded-full bg-[#171F2B] border border-[#273244] hover:bg-[#1F2937] hover:border-[#D97706] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706]"
                >
                  <User
                    className="w-3.5 h-3.5 text-[#22D3EE]"
                    aria-hidden="true"
                  />
                  <span className="font-label text-[12px] font-bold tracking-[0.4px] text-[#F1F5F9] max-w-[130px] sm:max-w-[180px] truncate">
                    {user.name}
                  </span>
                  <Pencil
                    className="w-3 h-3 text-[#94A3B8]"
                    aria-hidden="true"
                  />
                </button>
              )
            ) : (
              <span className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#171F2B] border border-[#273244]">
                <User className="w-3.5 h-3.5 text-[#22D3EE]" aria-hidden="true" />
                <span className="font-label text-[12px] font-bold tracking-[0.4px] text-[#F1F5F9]">
                  Demo Guest
                </span>
              </span>
            )}
            {nameError && (
              <span
                role="alert"
                className="absolute right-0 top-full mt-1 px-2.5 py-1 rounded bg-[#450A0A] border border-[#F87171]/30 text-[11px] font-medium text-[#FCA5A5] whitespace-nowrap"
              >
                {nameError}
              </span>
            )}

            {user ? (
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex cursor-pointer items-center justify-center gap-2 px-4 py-2 rounded-full bg-[#121821] text-[#F1F5F9] border border-[#273244] font-body text-[14px] font-bold transition-colors duration-150 hover:bg-[#1F2937] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706]"
              >
                Sign out
              </button>
            ) : (
              <Link
                href="/login"
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-full bg-[#B45309] text-white font-body text-[14px] font-bold transition-colors duration-150 hover:bg-[#92400E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706]"
              >
                Sign in
              </Link>
            )}
          </div>
        </div>

        {/* Mobile Workspace Nav */}
        <nav
          aria-label="Mobile workspace navigation"
          className="flex md:hidden items-center gap-1.5 overflow-x-auto px-4 pb-3"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = pathname === item.href;
            const href =
              item.href === "/report" || item.href === "/compare" || item.href === "/lab"
                ? `${item.href}?ticker=${encodeURIComponent(selectedTicker)}`
                : item.href;
            return (
              <Link
                key={item.href}
                href={href}
                aria-current={isActive ? "page" : undefined}
                className={`shrink-0 px-3.5 py-1.5 rounded-full font-body text-[13px] font-bold transition-colors ${
                  isActive
                    ? "bg-[#B45309] text-white"
                    : "bg-[#171F2B] text-[#94A3B8] border border-[#273244]"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </header>

      {/* Main Content */}
      <main
        className={`flex-1 ${maxWidthClass} w-full px-4 sm:px-8 lg:px-10 py-8 sm:py-10 flex flex-col gap-8`}
      >
        {children}
      </main>

      {/* Shared Authenticated App Shell Footer */}
      <footer className="border-t border-[#273244] bg-[#171F2B]">
        <div className="w-full px-4 sm:px-8 lg:px-10 py-6 flex flex-wrap items-center justify-between gap-4">
          <p className="font-body text-[14px] text-[#94A3B8]">
            Educational stock research only. Not investment advice, buy/sell
            recommendations, or price targets.
          </p>
          <span className="font-mono text-[12px] text-[#94A3B8]">
            Lucid Trade AI · Archival Intelligence · No Trading
          </span>
        </div>
      </footer>
      <ResearchCopilot />
    </div>
  );
}
