"use client";

import { useRef } from "react";
import Link from "next/link";
import { ArrowRight, Play } from "lucide-react";
import HeroStage from "./hero/HeroStage";
import { useLanguage } from "@/lib/i18n/LanguageContext";

export default function Hero() {
  const { t } = useLanguage();
  const scrollRafRef = useRef<number | null>(null);

  const handleExplorePlatform = (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    const target = document.getElementById("opportunity");
    if (!target) return;

    if (scrollRafRef.current !== null) {
      cancelAnimationFrame(scrollRafRef.current);
      scrollRafRef.current = null;
    }

    const targetTop = Math.max(0, target.getBoundingClientRect().top + window.pageYOffset - 24);
    window.history.pushState(null, "", "#opportunity");

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      window.scrollTo({ top: targetTop, behavior: "auto" });
      return;
    }

    const startY = window.pageYOffset;
    const deltaY = targetTop - startY;
    const duration = Math.min(1100, Math.max(700, Math.abs(deltaY) * 0.45));
    let startTime: number | null = null;

    const step = (ts: number) => {
      if (startTime === null) startTime = ts;
      const p = Math.min(1, (ts - startTime) / duration);
      const eased = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      window.scrollTo({ top: startY + deltaY * eased, behavior: "instant" as ScrollBehavior });
      if (p < 1) {
        scrollRafRef.current = requestAnimationFrame(step);
      } else {
        scrollRafRef.current = null;
      }
    };
    scrollRafRef.current = requestAnimationFrame(step);
  };

  return (
    <section
      id="home"
      aria-labelledby="hero-title"
      className="relative w-full overflow-hidden min-h-screen min-h-[100dvh] flex flex-col justify-start pt-[9.5vh] sm:pt-[10.5vh] lg:pt-[11vh] pb-16 sm:pb-20 select-none"
    >
      {/* Real-Time Animated 3D Robotic Hand Bridge & Rigged Human Journey */}
      <HeroStage />

      {/* Main Hero Content: Positioned cleanly in the upper-left open pastel sky above the cliff */}
      <div className="relative z-10 mx-auto w-full max-w-[1400px] px-5 xs:px-6 sm:px-10 lg:px-14 pointer-events-none">
        <div className="max-w-[24rem] sm:max-w-[31rem] lg:max-w-[33rem] pointer-events-auto">
          {/* Eyebrow: LEARN / GROW / GET PLACED */}
          <div
            id="hero-eyebrow"
            className="rise d1 inline-flex items-center gap-2 sm:gap-2.5 tracking-[0.22em] sm:tracking-[0.25em] text-[0.68rem] sm:text-[0.76rem] font-semibold uppercase text-[#475569] select-none"
          >
            <span>{t.hero.eyebrow1}</span>
            <span className="opacity-50">/</span>
            <span>{t.hero.eyebrow2}</span>
            <span className="opacity-50">/</span>
            <span className="text-[#334155] font-semibold">
              {t.hero.eyebrow3}
            </span>
          </div>

          {/* Two-Line Main Heading: 'Your Skills.' and 'Our Bridge.' */}
          <h1
            id="hero-title"
            className="rise d2 mt-2.5 sm:mt-3 text-[clamp(2.25rem,4.7vw,4.55rem)] font-[800] leading-[1.04] tracking-[-0.038em]"
          >
            <span className="block text-[#0B1528]">
              {t.hero.titleLine1}
            </span>
            <span className="block mt-1 pb-1">
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#0284C7] via-[#5B46F5] to-[#EC4899]">
                {t.hero.titleLine2Our} {t.hero.titleLine2Bridge}
              </span>
            </span>
          </h1>

          {/* Supporting subheadline — crisp slate ink kept clear of the 3D student & cliff */}
          <p
            id="hero-description"
            className="rise d3 mt-2.5 sm:mt-3 max-w-[20.5rem] sm:max-w-[23.5rem] lg:max-w-[24.5rem] text-[0.9rem] sm:text-[0.98rem] leading-[1.52] font-medium !text-[#1E293B]"
          >
            {t.hero.description}
          </p>

          {/* Side-by-Side Pill CTA Buttons: Get Started & Explore Platform */}
          <div className="rise d3 mt-4 sm:mt-5 flex flex-wrap items-center gap-3 sm:gap-3.5">
            <Link
              id="hero-btn-primary"
              href="/student/signup"
              className="group inline-flex h-11 sm:h-12 items-center justify-center gap-2.5 rounded-full px-6 sm:px-7 text-sm sm:text-[0.95rem] font-semibold bg-gradient-to-r from-[#0284C7] via-[#6366F1] to-[#EC4899] text-white shadow-[0_10px_26px_-6px_rgba(99,102,241,0.5)] hover:brightness-105 active:scale-[0.985] transition-all duration-200 whitespace-nowrap"
            >
              <span>{t.hero.getStarted}</span>
              <ArrowRight
                size={16}
                className="transition-transform duration-150 group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </Link>

            <a
              id="hero-btn-explore"
              href="#opportunity"
              onClick={handleExplorePlatform}
              className="group inline-flex h-11 sm:h-12 items-center justify-center gap-2.5 rounded-full px-6 sm:px-7 text-sm sm:text-[0.95rem] font-semibold border border-[#C7D2FE]/90 bg-white/88 text-[#0F172A] hover:bg-white hover:border-[#6366F1]/60 backdrop-blur-md shadow-[0_6px_20px_-6px_rgba(15,23,42,0.12)] active:scale-[0.985] transition-all duration-200 whitespace-nowrap cursor-pointer"
            >
              <span>Explore Platform</span>
              <Play
                size={14}
                className="transition-transform duration-150 group-hover:translate-x-0.5 text-[#0284C7]"
                aria-hidden="true"
              />
            </a>
          </div>
        </div>
      </div>

      {/* Clean full-bleed 3D viewport bottom (no dark mud bar over the sunlit chasm) */}
      <div
        id="hero-bottom-transition"
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-3 z-[5] bg-gradient-to-b from-transparent to-black/[0.04]"
      />
    </section>
  );
}
