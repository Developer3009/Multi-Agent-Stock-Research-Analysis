"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  Eye,
  EyeOff,
  Lock,
  Mail,
  UserCircle2,
} from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { useStockMind } from "@/context/StockMindContext";

function SignInContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { refreshWorkspace } = useStockMind();

  const oauthError = searchParams.get("error");
  const requestedTicker = searchParams.get("ticker")?.trim().toUpperCase() || "";
  const rawNext = searchParams.get("next")?.trim() || "";
  const internalOrigin = "https://lucidtrade.local";
  let safeNext = "";
  if (rawNext.startsWith("/")) {
    try {
      const parsedNext = new URL(rawNext, internalOrigin);
      if (parsedNext.origin === internalOrigin) {
        safeNext = `${parsedNext.pathname}${parsedNext.search}${parsedNext.hash}`;
      }
    } catch {
      safeNext = "";
    }
  }

  const postAuthTarget = (customNameSet?: boolean) => {
    if (safeNext && customNameSet) {
      return safeNext;
    }
    if (safeNext) {
      const dest = new URL(safeNext, internalOrigin);
      dest.searchParams.set("setName", "1");
      return `${dest.pathname}${dest.search}${dest.hash}`;
    }
    const qs = new URLSearchParams();
    if (!customNameSet) qs.set("setName", "1");
    if (requestedTicker) qs.set("ticker", requestedTicker);
    const query = qs.toString();
    return query ? `/dashboard?${query}` : "/dashboard";
  };
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(
    oauthError
      ? `Google sign-in returned: ${oauthError.replace(/_/g, " ")}. Verify your Google OAuth Authorized Redirect URI includes http://localhost:3000/api/auth/google/callback.`
      : null
  );
  const [resetNotice, setResetNotice] = useState(false);

  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const json = (await res.json()) as {
        user?: { customNameSet?: boolean };
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(json.error || "Sign in failed.");
        return;
      }
      await refreshWorkspace();
      router.push(postAuthTarget(json.user?.customNameSet));
    } catch {
      setErrorMsg("Network error while signing in. Please retry.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoSignIn = async () => {
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/auth/demo", { method: "POST" });
      if (!res.ok) {
        setErrorMsg("Could not initialize demo workspace.");
        return;
      }
      const json = (await res.json()) as {
        user?: { customNameSet?: boolean };
      };
      await refreshWorkspace();
      router.push(postAuthTarget(json.user?.customNameSet));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-between gap-12 bg-[#0B0F14] px-4 sm:px-8 py-8 text-[#F1F5F9]">
      <header className="w-full px-2 sm:px-4 flex items-center justify-between">
        <Link
          href="/"
          aria-label="Lucid Trade AI home"
          className="inline-flex items-center text-[#F1F5F9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706] rounded"
        >
          <BrandLogo size="md" />
        </Link>

        <Link
          href="/"
          className="inline-flex items-center gap-1.5 font-body text-[14px] text-[#94A3B8] hover:text-[#F1F5F9] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Back to overview</span>
        </Link>
      </header>

      <main className="w-full max-w-md mx-auto">
        <section className="p-8 rounded-2xl bg-[#121821] border border-[#273244] flex flex-col gap-6">
          <div className="flex flex-col gap-2">
            <h1 className="font-headline text-[28px] md:text-[34px] leading-[42px] text-[#F1F5F9]">
              Sign in to Lucid Trade AI
            </h1>
            <p className="font-body text-[16px] leading-6 text-[#94A3B8]">
              Pick up your saved stock dossiers and historical briefs.
            </p>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2 p-3.5 rounded-lg bg-[#450A0A] border border-[#F87171]/30 text-[13px] text-[#FCA5A5]"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Real Google OAuth 2.0 Redirect */}
          <a
            href="/api/auth/google"
            className="w-full inline-flex items-center justify-center gap-2.5 px-5 py-3 rounded-full bg-[#121821] text-[#F1F5F9] border border-[#273244] font-body text-[14px] font-bold transition-colors hover:bg-[#1F2937] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706]"
          >
            <UserCircle2 className="w-5 h-5 text-[#F59E0B]" aria-hidden="true" />
            <span>Continue with Google</span>
          </a>

          <div className="flex items-center gap-3">
            <div className="flex-1 h-px bg-[#273244]" />
            <span className="font-body text-[14px] text-[#94A3B8]">
              or sign in with email
            </span>
            <div className="flex-1 h-px bg-[#273244]" />
          </div>

          <form onSubmit={handleEmailSignIn} className="flex flex-col gap-5">
            <label className="flex flex-col gap-1.5 w-full">
              <span className="font-body text-[12px] font-bold tracking-[0.4px] text-[#F1F5F9]">
                Email address
              </span>
              <div className="relative flex items-center">
                <Mail
                  className="w-4 h-4 text-[#94A3B8] absolute left-3.5 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-lg bg-[#121821] border border-[#273244] font-body text-[16px] text-[#F1F5F9] placeholder:text-[#94A3B8]/60 focus:outline-none focus:border-[#D97706] focus:ring-1 focus:ring-[#D97706]"
                />
              </div>
            </label>

            <div className="flex flex-col gap-1.5 w-full">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="login-password"
                  className="font-body text-[12px] font-bold tracking-[0.4px] text-[#F1F5F9]"
                >
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => setResetNotice(true)}
                  className="cursor-pointer font-body text-[13px] text-[#F59E0B] hover:underline"
                >
                  Forgot password?
                </button>
              </div>
              <div className="relative flex items-center">
                <Lock
                  className="w-4 h-4 text-[#94A3B8] absolute left-3.5 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full pl-10 pr-11 py-2.5 rounded-lg bg-[#121821] border border-[#273244] font-body text-[16px] text-[#F1F5F9] placeholder:text-[#94A3B8]/60 focus:outline-none focus:border-[#D97706] focus:ring-1 focus:ring-[#D97706]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="cursor-pointer absolute right-2 w-8 h-8 rounded-full inline-flex items-center justify-center text-[#94A3B8] hover:bg-[#1F2937] hover:text-[#F1F5F9]"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            {resetNotice && (
              <div className="p-3 rounded-lg bg-[#171F2B] border border-[#273244] text-[13px] text-[#94A3B8]">
                Sign in with Google above or create a new local research account
                to reset credentials.
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full cursor-pointer inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full bg-[#B45309] text-white font-body text-[14px] font-bold transition-colors hover:bg-[#92400E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706] disabled:opacity-60"
            >
              {submitting ? "Signing in…" : "Sign in to Lucid Trade AI"}
            </button>
          </form>

          <button
            type="button"
            disabled={submitting}
            onClick={handleDemoSignIn}
            className="w-full cursor-pointer inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-[#171F2B] text-[#94A3B8] border border-[#273244] font-body text-[13px] font-bold hover:bg-[#1F2937] disabled:opacity-60"
          >
            Continue in isolated demo workspace (temporary guest session)
          </button>

          <p className="font-body text-[14px] text-[#94A3B8] text-center pt-2 border-t border-[#273244]">
            New to Lucid Trade AI?{" "}
            <Link
              href="/signup"
              className="text-[#F59E0B] font-bold hover:underline"
            >
              Create a research account
            </Link>
          </p>
        </section>
      </main>

      <footer className="w-full px-2 sm:px-4 text-center">
        <p className="font-body text-[14px] text-[#94A3B8]">
          Independent stock research for individual investors · No trading or
          brokerage links
        </p>
      </footer>
    </div>
  );
}

export default function SignInPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#0B0F14] text-[#94A3B8]">
          Loading Sign In…
        </div>
      }
    >
      <SignInContent />
    </Suspense>
  );
}
