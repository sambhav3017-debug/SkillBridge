"use client";

import React, { useCallback, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { api } from "@/lib/student/client";
import { validateEmail } from "@/lib/student/validation";
import ThemeToggle from "@/components/theme/ThemeToggle";
import StudentCompanionSvg, { CompanionMood } from "@/components/student/StudentCompanionSvg";
import { usePrefersReducedMotion } from "@/components/motion/MotionHooks";

/** Only allow same-site /student/... redirects. */
function safeNext(next?: string) {
  return next && /^\/student\/[a-z-]+/.test(next) && !next.startsWith("//") ? next : null;
}

export default function StudentLoginSplit({
  next,
  notice,
}: {
  next?: string;
  notice?: string;
}) {
  const router = useRouter();
  const prefersReduced = usePrefersReducedMotion();

  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Interactive companion state
  const [activeField, setActiveField] = useState<"email" | "password" | null>(null);
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  const [moodOverride, setMoodOverride] = useState<"success" | "error" | null>(null);
  const [moodLabel, setMoodLabel] = useState("Companion Ready");
  const [typeNodPhase, setTypeNodPhase] = useState(0);
  const [isShaking, setIsShaking] = useState(false);

  const triggerShake = () => {
    setIsShaking(false);
    requestAnimationFrame(() => {
      setIsShaking(true);
      setTimeout(() => setIsShaking(false), 400);
    });
  };

  const triggerNod = (magnitude: number) => {
    setTypeNodPhase((prev) => (prev >= 0 ? -magnitude : magnitude));
    setTimeout(() => setTypeNodPhase(0), 170);
  };

  const handleMoodChange = useCallback((_mood: CompanionMood, label: string) => {
    setMoodLabel(label);
  }, []);

  const check = (em = email, pw = password) => {
    const e: { email?: string; password?: string } = {};
    const m = validateEmail(em);
    if (m) e.email = m;
    if (!pw) e.password = "Password is required.";
    return e;
  };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || done) return;

    const errs = check();
    setErrors(errs);
    if (Object.keys(errs).length) {
      setMoodOverride("error");
      triggerShake();
      setFormError("Please check your email and password to continue.");
      return;
    }

    setFormError(null);
    setBusy(true);

    const r = await api<{ onboarded: boolean }>("/api/student/auth/login", {
      method: "POST",
      json: { email, password },
    });

    if (r.ok && r.data) {
      setActiveField(null);
      setIsPasswordVisible(false);
      setMoodOverride("success");
      setDone(true);
      router.push(r.data.onboarded ? safeNext(next) ?? "/student/dashboard" : "/student/onboarding");
      router.refresh();
      return;
    }

    setBusy(false);
    setPassword("");
    setMoodOverride("error");
    triggerShake();
    if (r.fieldErrors) setErrors(r.fieldErrors);
    setFormError(r.error ?? "Could not log in.");
  }

  const togglePasswordVisibility = () => {
    const nextVis = !isPasswordVisible;
    setIsPasswordVisible(nextVis);
    setActiveField("password");
    setMoodOverride(null);
    passwordInputRef.current?.focus({ preventScroll: true });
    triggerNod(0.5);
  };

  return (
    <div className="student-login-ambient min-h-screen flex flex-col bg-[#f8fafc] dark:bg-[#05070B] text-[#0f172a] dark:text-[#F2F7FC] overflow-x-hidden selection:bg-pink-500/15 selection:text-pink-700 transition-colors duration-300">
      <style>{`
        .student-login-ambient {
          background-image:
            radial-gradient(at 8% 12%, rgba(37, 99, 235, 0.07) 0px, transparent 50%),
            radial-gradient(at 92% 18%, rgba(236, 72, 153, 0.08) 0px, transparent 52%),
            radial-gradient(at 80% 88%, rgba(124, 58, 237, 0.08) 0px, transparent 50%),
            linear-gradient(180deg, #ffffff 0%, #f8fafc 100%);
        }
        [data-theme="dark"] .student-login-ambient,
        .dark .student-login-ambient {
          background-image:
            radial-gradient(at 8% 12%, rgba(37, 99, 235, 0.14) 0px, transparent 50%),
            radial-gradient(at 92% 18%, rgba(236, 72, 153, 0.12) 0px, transparent 52%),
            radial-gradient(at 80% 88%, rgba(124, 58, 237, 0.12) 0px, transparent 50%),
            linear-gradient(180deg, #05070B 0%, #0A1019 100%);
        }
        .char-part {
          transition: transform 420ms cubic-bezier(0.34, 1.42, 0.64, 1), opacity 260ms ease;
        }
        .char-fast {
          transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease;
        }
        .char-hand {
          transition: transform 520ms cubic-bezier(0.34, 1.52, 0.64, 1);
        }
        @keyframes subtleFloat {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-3px); }
        }
        .animate-subtle-float {
          animation: subtleFloat 4.5s ease-in-out infinite;
        }
        @keyframes gentleShake {
          0%, 100% { transform: translateX(0); }
          20% { transform: translateX(-6px); }
          40% { transform: translateX(6px); }
          60% { transform: translateX(-4px); }
          80% { transform: translateX(4px); }
        }
        .animate-shake {
          animation: gentleShake 380ms cubic-bezier(0.36, 0.07, 0.19, 0.97);
        }
        @keyframes statusPop {
          0% { opacity: 0; transform: translateY(6px) scale(0.98); }
          100% { opacity: 1; transform: translateY(0) scale(1); }
        }
        .animate-status {
          animation: statusPop 260ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        @media (prefers-reduced-motion: reduce) {
          .char-part, .char-fast, .char-hand, .animate-subtle-float, .animate-shake, .animate-status {
            animation: none !important;
            transition: none !important;
          }
        }
      `}</style>

      {/* Top Navigation Header */}
      <header className="w-full border-b border-slate-200/70 dark:border-white/10 bg-white/80 dark:bg-[#05070B]/80 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          {/* Brand + Student Portal Badge */}
          <div className="flex items-center gap-3">
            <Link href="/" className="flex items-center gap-2.5 group focus:outline-none">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-blue-600 via-violet-600 to-pink-500 p-[1.5px] shadow-sm transition-transform duration-300 group-hover:scale-105">
                <div className="w-full h-full rounded-[10.5px] bg-white dark:bg-[#0A1019] flex items-center justify-center">
                  <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <defs>
                      <linearGradient id="sbLogoGrad" x1="2" y1="20" x2="22" y2="4" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stopColor="#2563EB" />
                        <stop offset="55%" stopColor="#7C3AED" />
                        <stop offset="100%" stopColor="#EC4899" />
                      </linearGradient>
                    </defs>
                    <path d="M7.5 14.5L16.5 5.5C17.88 4.12 20.12 4.12 21.5 5.5C22.88 6.88 22.88 9.12 21.5 10.5L17.5 14.5" stroke="url(#sbLogoGrad)" strokeWidth="2.4" strokeLinecap="round" />
                    <path d="M16.5 9.5L7.5 18.5C6.12 19.88 3.88 19.88 2.5 18.5C1.12 17.12 1.12 14.88 2.5 13.5L6.5 9.5" stroke="url(#sbLogoGrad)" strokeWidth="2.4" strokeLinecap="round" />
                  </svg>
                </div>
              </div>
              <span className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
                SkillBridge
              </span>
            </Link>

            <span className="inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-full text-[10px] sm:text-[11px] font-semibold tracking-wider uppercase bg-blue-50 text-blue-700 border border-blue-200/70 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-400/25">
              STUDENT PORTAL
            </span>
          </div>

          {/* Right Editorial Status, Theme Toggle & Back Link */}
          <div className="flex items-center gap-3">
            <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-slate-300 border border-slate-200/70 dark:border-white/10 transition-colors">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>{moodLabel}</span>
            </span>

            <ThemeToggle compact />

            <Link
              href="/"
              className="inline-flex items-center justify-center w-9 h-9 rounded-full text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
              title="Back to SkillBridge website"
              aria-label="Back to SkillBridge website"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
              </svg>
            </Link>
          </div>
        </div>
      </header>

      {/* Main Content Grid */}
      <main id="top" className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12 flex items-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">

          {/* Left Column: Student Login Form Card */}
          <section
            id="login-card"
            className={`lg:col-span-5 flex flex-col justify-between ${isShaking ? "animate-shake" : ""}`}
          >
            <div className="bg-white dark:bg-[#0A1019] rounded-3xl p-6 sm:p-8 lg:p-9 shadow-[0_20px_50px_-12px_rgba(15,23,42,0.07),0_0_0_1px_rgba(15,23,42,0.04)] dark:shadow-[0_24px_60px_-15px_rgba(0,0,0,0.65)] border border-slate-200/70 dark:border-white/10 relative overflow-hidden">
              {/* Top accent bar */}
              <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-blue-600 via-violet-600 to-pink-500" />

              {/* STUDENT ACCESS Pill */}
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold tracking-wide uppercase bg-gradient-to-r from-blue-50 to-pink-50 dark:from-blue-500/15 dark:to-pink-500/15 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-white/10 mb-5">
                <svg className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 14l9-5-9-5-9 5 9 5z" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 14l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14z" />
                </svg>
                <span>STUDENT ACCESS</span>
              </div>

              {/* Heading & Subtitle */}
              <div className="mb-7">
                <h1 className="text-3xl sm:text-[34px] font-extrabold tracking-tight text-slate-900 dark:text-white leading-[1.12]">
                  Welcome back.
                </h1>
                <p className="mt-2 text-sm sm:text-base text-slate-500 dark:text-slate-400 leading-relaxed">
                  Your next opportunity starts here.
                </p>
              </div>

              {/* Login Form (Connected to /api/student/auth/login) */}
              <form onSubmit={handleSubmit} className="space-y-5" noValidate aria-busy={busy}>
                {notice && (
                  <p
                    role="status"
                    className="rounded-xl px-4 py-3 text-xs sm:text-sm font-medium border bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-500/10 dark:text-blue-200 dark:border-blue-400/25 animate-status"
                  >
                    {notice}
                  </p>
                )}

                {/* Email Input */}
                <div>
                  <label htmlFor="emailInput" className="block text-sm font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                    Email address
                  </label>
                  <div className="relative">
                    <input
                      ref={emailInputRef}
                      id="emailInput"
                      name="email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (errors.email) setErrors((prev) => ({ ...prev, email: undefined }));
                        setMoodOverride(null);
                        triggerNod(0.65);
                      }}
                      onFocus={() => {
                        setActiveField("email");
                        setMoodOverride(null);
                      }}
                      onBlur={() => {
                        setActiveField((prev) => (prev === "email" ? null : prev));
                        const m = validateEmail(email);
                        if (m) setErrors((prev) => ({ ...prev, email: m }));
                      }}
                      placeholder="you@college.edu"
                      className="w-full rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50/60 dark:bg-[#0E1724] px-4 py-3 text-sm sm:text-base text-slate-900 dark:text-white placeholder:text-slate-400 focus:bg-white dark:focus:bg-[#111C2D] focus:border-blue-600 focus:ring-4 focus:ring-blue-600/10 outline-none transition-all duration-200"
                    />
                  </div>
                  {errors.email && (
                    <p className="mt-1.5 text-xs font-medium text-rose-600 dark:text-rose-400">
                      {errors.email}
                    </p>
                  )}
                </div>

                {/* Password Input with Show/Hide Toggle */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="passwordInput" className="block text-sm font-semibold text-slate-700 dark:text-slate-200">
                      Password
                    </label>
                    <span
                      className={`text-[11px] font-medium text-violet-600 dark:text-violet-400 transition-opacity duration-200 ${
                        activeField === "password" && isPasswordVisible ? "opacity-100" : "opacity-0"
                      }`}
                    >
                      Peeking mode active
                    </span>
                  </div>
                  <div className="relative flex items-center">
                    <input
                      ref={passwordInputRef}
                      id="passwordInput"
                      name="password"
                      type={isPasswordVisible ? "text" : "password"}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (errors.password) setErrors((prev) => ({ ...prev, password: undefined }));
                        setMoodOverride(null);
                        triggerNod(0.85);
                      }}
                      onFocus={() => {
                        setActiveField("password");
                        setMoodOverride(null);
                      }}
                      onBlur={(e) => {
                        if (e.relatedTarget && (e.relatedTarget as HTMLElement).id === "togglePasswordBtn") {
                          return;
                        }
                        setActiveField((prev) => (prev === "password" ? null : prev));
                      }}
                      placeholder="Enter your password"
                      className="w-full rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50/60 dark:bg-[#0E1724] pl-4 pr-12 py-3 text-sm sm:text-base text-slate-900 dark:text-white placeholder:text-slate-400 focus:bg-white dark:focus:bg-[#111C2D] focus:border-violet-600 focus:ring-4 focus:ring-violet-600/10 outline-none transition-all duration-200"
                    />
                    <button
                      type="button"
                      id="togglePasswordBtn"
                      onClick={togglePasswordVisibility}
                      aria-label={isPasswordVisible ? "Hide password" : "Show password"}
                      aria-pressed={isPasswordVisible}
                      className="absolute right-2 p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 focus:outline-none focus:ring-2 focus:ring-violet-500/30 transition-colors cursor-pointer"
                    >
                      {!isPasswordVisible ? (
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.9" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                          <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                        </svg>
                      ) : (
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.9" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" />
                        </svg>
                      )}
                    </button>
                  </div>
                  {errors.password && (
                    <p className="mt-1.5 text-xs font-medium text-rose-600 dark:text-rose-400">
                      {errors.password}
                    </p>
                  )}
                </div>

                {/* Forgot Password Link */}
                <div className="flex items-center justify-end">
                  <Link
                    href="/student/forgot-password"
                    className="text-xs sm:text-sm font-semibold text-blue-600 dark:text-blue-400 hover:text-pink-600 dark:hover:text-pink-400 transition-colors focus:outline-none focus:underline"
                  >
                    Forgot password?
                  </Link>
                </div>

                {/* Primary Sign In Button */}
                <button
                  type="submit"
                  id="signInBtn"
                  disabled={busy || done}
                  className="w-full py-3.5 px-5 rounded-xl text-sm sm:text-base font-semibold text-white bg-gradient-to-r from-blue-600 via-indigo-600 to-pink-500 hover:from-blue-700 hover:via-indigo-700 hover:to-pink-600 active:scale-[0.99] shadow-[0_10px_25px_-5px_rgba(37,99,235,0.35),0_4px_10px_-2px_rgba(236,72,153,0.18)] transition-all duration-200 flex items-center justify-center gap-2 focus:outline-none focus:ring-4 focus:ring-blue-500/25 disabled:opacity-65 cursor-pointer"
                >
                  {busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
                  <span>{busy ? "Signing in…" : "Sign In"}</span>
                  {!busy && (
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M13 7l5 5m0 0l-5 5m5-5H6" />
                    </svg>
                  )}
                </button>

                {/* Status / Error / Success Feedback Banner */}
                {formError && (
                  <div
                    role="alert"
                    className="rounded-xl px-4 py-3 text-xs sm:text-sm font-medium border bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-500/10 dark:text-rose-200 dark:border-rose-400/25 animate-status"
                  >
                    {formError}
                  </div>
                )}

                {done && (
                  <div
                    role="status"
                    className="rounded-xl px-4 py-3 text-xs sm:text-sm font-medium border bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-200 dark:border-emerald-400/25 animate-status"
                  >
                    Signed in to SkillBridge Student Portal. Redirecting…
                  </div>
                )}
              </form>

              {/* Create Account Footer */}
              <div className="mt-7 pt-6 border-t border-slate-100 dark:border-white/10 text-center">
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                  New to SkillBridge?{" "}
                  <Link
                    href="/student/signup"
                    className="font-semibold text-blue-600 dark:text-blue-400 hover:text-pink-600 dark:hover:text-pink-400 transition-colors ml-0.5 focus:outline-none focus:underline"
                  >
                    Create a student account
                  </Link>
                </p>
              </div>
            </div>

            {/* Security Note Below Form Card */}
            <div className="mt-4 px-2 flex items-center justify-center sm:justify-start gap-2 text-xs text-slate-500 dark:text-slate-400">
              <svg className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
              </svg>
              <span>Verified demo authentication. Accounts stored securely on server.</span>
            </div>
          </section>

          {/* Right Column: Interactive Companion Card */}
          <section className="lg:col-span-7 flex flex-col">
            <div className="flex-1 bg-white dark:bg-[#0A1019] rounded-3xl p-6 sm:p-8 shadow-[0_24px_60px_-15px_rgba(79,70,229,0.12),0_0_0_1px_rgba(15,23,42,0.04)] dark:shadow-[0_24px_60px_-15px_rgba(0,0,0,0.7)] border border-slate-200/70 dark:border-white/10 flex flex-col justify-between relative overflow-hidden">
              {/* Soft editorial studio backdrop inside card */}
              <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_34%,rgba(99,102,241,0.09),transparent_58%),radial-gradient(circle_at_82%_22%,rgba(236,72,153,0.08),transparent_48%)]" />

              {/* Top Pill Row */}
              <div className="relative z-10 flex items-center justify-between gap-2 flex-wrap">
                <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-slate-900 dark:bg-white/10 text-white text-xs font-semibold shadow-sm animate-subtle-float">
                  <span className="w-2 h-2 rounded-full bg-gradient-to-r from-cyan-400 to-pink-400" />
                  <span>SkillBridge Companion</span>
                </div>

                <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-pink-50 dark:bg-pink-500/15 text-pink-700 dark:text-pink-300 border border-pink-200/80 dark:border-pink-400/25 text-xs font-semibold">
                  <svg className="w-3.5 h-3.5 text-pink-500" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
                  </svg>
                  <span>Interactive</span>
                </div>
              </div>

              {/* Tactile Illustrated Character Stage */}
              <StudentCompanionSvg
                activeField={activeField}
                isPasswordVisible={isPasswordVisible}
                moodOverride={moodOverride}
                typeNodPhase={typeNodPhase}
                emailInputRef={emailInputRef}
                passwordInputRef={passwordInputRef}
                reducedMotion={prefersReduced}
                onMoodChange={handleMoodChange}
              />

              {/* Bottom Editorial Companion Message & 3 Core Features */}
              <div className="relative z-10 bg-slate-50/90 dark:bg-[#0E1724]/90 backdrop-blur-sm rounded-2xl p-5 sm:p-6 border border-slate-200/75 dark:border-white/10">
                <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight">
                  Hey there, future builder!
                </h2>
                <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Your next opportunity starts here. Let’s make something meaningful.
                </p>

                {/* 3 Feature Badges */}
                <div className="mt-4 pt-4 border-t border-slate-200/70 dark:border-white/10 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <div className="flex items-center gap-2 bg-white dark:bg-[#0A1019] px-3 py-2 rounded-xl border border-slate-200/60 dark:border-white/10 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                    <span className="text-emerald-600 dark:text-emerald-400 font-bold">✓</span>
                    <span>Verified Roadmaps</span>
                  </div>
                  <div className="flex items-center gap-2 bg-white dark:bg-[#0A1019] px-3 py-2 rounded-xl border border-slate-200/60 dark:border-white/10 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                    <span className="text-blue-600 dark:text-blue-400 font-bold">✓</span>
                    <span>Direct ATS Pipeline</span>
                  </div>
                  <div className="flex items-center gap-2 bg-white dark:bg-[#0A1019] px-3 py-2 rounded-xl border border-slate-200/60 dark:border-white/10 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                    <span className="text-pink-600 dark:text-pink-400 font-bold">✓</span>
                    <span>Capstone Mentorship</span>
                  </div>
                </div>
              </div>

            </div>
          </section>

        </div>
      </main>
    </div>
  );
}
