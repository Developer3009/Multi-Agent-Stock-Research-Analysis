"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Shield,
  UserCircle2,
} from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { useStockMind } from "@/context/StockMindContext";

export default function SignUpPage() {
  const router = useRouter();
  const { refreshWorkspace, adminEmail } = useStockMind();

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: fullName, email, password }),
      });
      const json = (await res.json()) as {
        user?: { customNameSet?: boolean };
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(json.error || "Could not create account.");
        return;
      }
      await refreshWorkspace();
      router.push(
        json.user?.customNameSet ? "/dashboard" : "/dashboard?setName=1"
      );
    } catch {
      setErrorMsg("Network error while creating account.");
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
              Create your research account
            </h1>
            <p className="font-body text-[16px] leading-6 text-[#94A3B8]">
              Independent multi-agent stock research, built for individual
              investors.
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
            <span>Sign up with Google</span>
          </a>

          <div className="flex items-center gap-3">
            <div className="flex-1 h-px bg-[#273244]" />
            <span className="font-body text-[14px] text-[#94A3B8]">
              or sign up with email
            </span>
            <div className="flex-1 h-px bg-[#273244]" />
          </div>

          <form onSubmit={handleSignUp} className="flex flex-col gap-5">
            <label className="flex flex-col gap-1.5 w-full">
              <span className="font-body text-[12px] font-bold tracking-[0.4px] text-[#F1F5F9]">
                Display name (optional)
              </span>
              <input
                type="text"
                autoComplete="name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="You can also set this after signing up"
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#121821] border border-[#273244] font-body text-[16px] text-[#F1F5F9] placeholder:text-[#94A3B8]/60 focus:outline-none focus:border-[#D97706] focus:ring-1 focus:ring-[#D97706]"
              />
            </label>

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
                  placeholder={adminEmail}
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-lg bg-[#121821] border border-[#273244] font-body text-[16px] text-[#F1F5F9] placeholder:text-[#94A3B8]/60 focus:outline-none focus:border-[#D97706] focus:ring-1 focus:ring-[#D97706]"
                />
              </div>
            </label>

            <div className="flex flex-col gap-1.5 w-full">
              <label
                htmlFor="signup-password"
                className="font-body text-[12px] font-bold tracking-[0.4px] text-[#F1F5F9]"
              >
                Password
              </label>
              <div className="relative flex items-center">
                <Lock
                  className="w-4 h-4 text-[#94A3B8] absolute left-3.5 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="signup-password"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Create a password"
                  aria-describedby="signup-password-hint"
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
              <span
                id="signup-password-hint"
                className="font-body text-[13px] text-[#94A3B8]"
              >
                Minimum 8 characters.
              </span>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full cursor-pointer inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full bg-[#B45309] text-white font-body text-[14px] font-bold transition-colors hover:bg-[#92400E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706] disabled:opacity-60"
            >
              {submitting ? "Creating account…" : "Create research account"}
            </button>
          </form>

          <div className="flex items-center gap-2 p-3 rounded-lg bg-[#171F2B] border border-[#273244]">
            <Shield
              className="w-4 h-4 text-[#22D3EE] shrink-0"
              aria-hidden="true"
            />
            <p className="font-body text-[13px] text-[#94A3B8]">
              Research-only workspace. No brokerage connection or trading
              required.
            </p>
          </div>

          <p className="font-body text-[14px] text-[#94A3B8] text-center pt-2 border-t border-[#273244]">
            Already have an account?{" "}
            <Link
              href="/login"
              className="text-[#F59E0B] font-bold hover:underline"
            >
              Sign in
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
