"use client";

import React, { useEffect, useRef, useState } from "react";

export type CompanionMood = "idle" | "email" | "cover" | "peek" | "success" | "error";

export interface StudentCompanionSvgProps {
  activeField: "email" | "password" | null;
  isPasswordVisible: boolean;
  moodOverride: "success" | "error" | null;
  typeNodPhase: number;
  emailInputRef: React.RefObject<HTMLInputElement | null>;
  passwordInputRef: React.RefObject<HTMLInputElement | null>;
  reducedMotion?: boolean;
  onMoodChange?: (mood: CompanionMood, label: string) => void;
}

export default function StudentCompanionSvg({
  activeField,
  isPasswordVisible,
  moodOverride,
  typeNodPhase,
  emailInputRef,
  passwordInputRef,
  reducedMotion = false,
  onMoodChange,
}: StudentCompanionSvgProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const cursorRef = useRef<{ x: number; y: number }>({ x: 800, y: 400 });
  const [pointerTick, setPointerTick] = useState(0);
  const [isBlinking, setIsBlinking] = useState(false);

  // Track pointer / touch coordinates across viewport
  useEffect(() => {
    if (reducedMotion) return;
    cursorRef.current = {
      x: window.innerWidth * 0.65,
      y: window.innerHeight * 0.45,
    };

    const handleMove = (e: PointerEvent | TouchEvent) => {
      const pt = "touches" in e && e.touches[0] ? e.touches[0] : (e as PointerEvent);
      cursorRef.current = { x: pt.clientX, y: pt.clientY };
      setPointerTick((n) => (n + 1) % 10000);
    };

    window.addEventListener("pointermove", handleMove, { passive: true });
    window.addEventListener("touchmove", handleMove, { passive: true });
    return () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("touchmove", handleMove);
    };
  }, [reducedMotion]);

  // Determine active mood
  let mood: CompanionMood = "idle";
  if (activeField === "email") {
    mood = "email";
  } else if (activeField === "password" && !isPasswordVisible) {
    mood = "cover";
  } else if (activeField === "password" && isPasswordVisible) {
    mood = "peek";
  } else if (moodOverride === "success") {
    mood = "success";
  } else if (moodOverride === "error") {
    mood = "error";
  }

  // Natural periodic blink when eyes are open
  useEffect(() => {
    if (reducedMotion) return;
    let blinkTimer: ReturnType<typeof setTimeout>;
    let openTimer: ReturnType<typeof setTimeout>;

    const schedule = () => {
      const delay = 2800 + Math.random() * 2600;
      blinkTimer = setTimeout(() => {
        if (mood === "idle" || mood === "email" || mood === "peek") {
          setIsBlinking(true);
          openTimer = setTimeout(() => {
            setIsBlinking(false);
            schedule();
          }, 135);
        } else {
          schedule();
        }
      }, delay);
    };
    schedule();
    return () => {
      clearTimeout(blinkTimer);
      clearTimeout(openTimer);
    };
  }, [mood, reducedMotion]);

  // Notify header status pill
  useEffect(() => {
    const labelMap: Record<CompanionMood, string> = {
      idle: "Companion Ready",
      email: "Attentive",
      cover: "Eyes Covered",
      peek: "Peeking",
      success: "Excited",
      error: "Checking",
    };
    onMoodChange?.(mood, labelMap[mood]);
  }, [mood, onMoodChange]);

  // Compute normalized gaze offset (-1 to 1)
  const getNormalizedGaze = (targetX: number, targetY: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return { x: 0, y: 0 };
    const centerX = rect.left + rect.width * 0.5;
    const centerY = rect.top + rect.height * 0.44;
    const dx = (targetX - centerX) / Math.max(rect.width * 0.9, 240);
    const dy = (targetY - centerY) / Math.max(rect.height * 0.9, 240);
    return {
      x: Math.max(-1, Math.min(1, dx)),
      y: Math.max(-1, Math.min(1, dy)),
    };
  };

  void pointerTick; // trigger gaze recalculation on pointer moves
  let gaze = reducedMotion ? { x: 0, y: 0 } : getNormalizedGaze(cursorRef.current.x, cursorRef.current.y);
  if (mood === "email" && emailInputRef.current) {
    const r = emailInputRef.current.getBoundingClientRect();
    gaze = getNormalizedGaze(r.left + Math.min(r.width * 0.45, 180), r.top + r.height * 0.5);
  } else if (mood === "peek" && passwordInputRef.current) {
    const r = passwordInputRef.current.getBoundingClientRect();
    gaze = getNormalizedGaze(r.right - 24, r.top + r.height * 0.5);
  }

  const extraNod = reducedMotion ? 0 : typeNodPhase;
  const px = gaze.x * 5.2;
  const py = gaze.y * 4.6;
  const faceShiftX = gaze.x * 5.5;
  const faceShiftY = gaze.y * 4.0;
  const headTilt = gaze.x * 7.5 + extraNod * 2.2;
  const headShiftY = -18 + extraNod * 2.5;

  const eyesClosed = mood === "cover" || isBlinking;
  const rootY = mood === "success" ? 168 : 178;

  // Arms transforms
  let leftArmTransform = `translate(-64, 62) rotate(${(-(mood === "email" ? extraNod * 1.4 : 0)).toFixed(2)})`;
  let rightArmTransform = `translate(64, 62) rotate(${(mood === "email" ? extraNod * 1.4 : 0).toFixed(2)})`;
  if (mood === "cover") {
    const coverNod = extraNod * 3;
    leftArmTransform = `translate(-34, ${-16 + coverNod}) rotate(26)`;
    rightArmTransform = `translate(34, ${-16 + coverNod}) rotate(-26)`;
  } else if (mood === "peek") {
    leftArmTransform = "translate(-78, 34) rotate(-22)";
    rightArmTransform = "translate(78, 34) rotate(22)";
  } else if (mood === "success") {
    leftArmTransform = "translate(-74, 8) rotate(-42)";
    rightArmTransform = "translate(74, 8) rotate(42)";
  }

  // Brows & mouth paths
  let leftBrowD = "M -34 -22 Q -21 -29 -9 -22";
  let rightBrowD = "M 9 -22 Q 21 -29 34 -22";
  let mouthSmileD = "M -13 -1 Q 0 11 13 -1";
  if (mood === "cover") {
    leftBrowD = "M -34 -20 Q -21 -25 -9 -20";
    rightBrowD = "M 9 -20 Q 21 -25 34 -20";
    mouthSmileD = "M -10 1 Q 0 7 11 -1";
  } else if (mood === "peek") {
    leftBrowD = "M -34 -26 Q -21 -35 -9 -25";
    rightBrowD = "M 9 -25 Q 21 -35 34 -26";
    mouthSmileD = "M -11 2 Q 2 9 13 -3";
  } else if (mood === "success") {
    leftBrowD = "M -34 -26 Q -21 -35 -9 -24";
    rightBrowD = "M 9 -24 Q 21 -35 34 -26";
  } else if (mood === "error") {
    leftBrowD = "M -34 -24 Q -21 -20 -9 -25";
    rightBrowD = "M 9 -25 Q 21 -20 34 -24";
    mouthSmileD = "M -10 3 Q 0 -3 10 3";
  } else if (mood === "email") {
    leftBrowD = "M -34 -23 Q -21 -30 -9 -23";
    rightBrowD = "M 9 -23 Q 21 -30 34 -23";
    mouthSmileD = "M -12 0 Q 0 10 12 0";
  }

  const speechText: Record<CompanionMood, string> = {
    idle: "Move your cursor or type to say hi!",
    email: "Following your email — looking good!",
    cover: "No peeking! Typing your secret...",
    peek: "Ooh! Password revealed — looking closely!",
    success: "Welcome to SkillBridge! Let’s build!",
    error: "Hmm, check your details and try again.",
  };

  const pupilTransform =
    mood === "peek"
      ? `translate(${(px * 0.85).toFixed(2)}, ${(py * 0.6).toFixed(2)}) scale(1.12)`
      : mood === "success"
      ? "translate(0, -1) scale(1.1)"
      : `translate(${px.toFixed(2)}, ${py.toFixed(2)})`;

  return (
    <div className="relative z-10 my-4 sm:my-6 flex flex-col items-center justify-center">
      {/* Speech / Reaction Bubble */}
      <div className="mb-2 px-4 py-1.5 rounded-full bg-white/95 dark:bg-[#0E1724]/95 border border-slate-200/90 dark:border-white/15 shadow-sm text-xs font-medium text-slate-700 dark:text-slate-200 transition-all duration-300">
        {speechText[mood]}
      </div>

      {/* Expressive Tactile SVG Companion */}
      <div className="w-full max-w-[380px] sm:max-w-[420px] aspect-[4/3] flex items-center justify-center select-none">
        <svg
          ref={svgRef}
          viewBox="0 0 420 320"
          className="w-full h-full overflow-visible"
          role="img"
          aria-label="Interactive SkillBridge student companion character"
        >
          <defs>
            <linearGradient id="skinGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#FFE4CE" />
              <stop offset="70%" stopColor="#F7C7A3" />
              <stop offset="100%" stopColor="#E7AC82" />
            </linearGradient>
            <linearGradient id="skinShadow" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#E8A97E" stopOpacity="0.55" />
              <stop offset="100%" stopColor="#D48E61" stopOpacity="0.1" />
            </linearGradient>
            <linearGradient id="hoodieGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#1E293B" />
              <stop offset="55%" stopColor="#0F172A" />
              <stop offset="100%" stopColor="#1E1B4B" />
            </linearGradient>
            <linearGradient id="accentTrimGrad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#2563EB" />
              <stop offset="50%" stopColor="#7C3AED" />
              <stop offset="100%" stopColor="#EC4899" />
            </linearGradient>
            <linearGradient id="hairGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#27272A" />
              <stop offset="55%" stopColor="#18181B" />
              <stop offset="100%" stopColor="#09090B" />
            </linearGradient>
            <linearGradient id="pedestalTop" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#EFF6FF" />
              <stop offset="50%" stopColor="#F8FAFC" />
              <stop offset="100%" stopColor="#FCE7F3" />
            </linearGradient>
            <filter id="softDropShadow" x="-15%" y="-15%" width="130%" height="130%">
              <feDropShadow dx="0" dy="8" stdDeviation="10" floodColor="#0F172A" floodOpacity="0.12" />
            </filter>
          </defs>

          {/* Studio Pedestal Base */}
          <g transform="translate(210, 286)">
            <ellipse cx="0" cy="4" rx="126" ry="20" fill="#0F172A" opacity="0.07" />
            <ellipse cx="0" cy="0" rx="112" ry="16" fill="url(#pedestalTop)" stroke="#E2E8F0" strokeWidth="1.5" />
            <ellipse cx="0" cy="-1" rx="88" ry="11" fill="none" stroke="url(#accentTrimGrad)" strokeWidth="1.5" opacity="0.45" />
          </g>

          {/* Character Root Group */}
          <g className="char-part" transform={`translate(210, ${rootY})`}>
            {/* Torso / Builder Hoodie */}
            <g filter="url(#softDropShadow)">
              <path d="M -78 106 C -76 62, -52 44, -22 38 L 22 38 C 52 44, 76 62, 78 106 Z" fill="url(#hoodieGrad)" />
              <path d="M -38 44 Q 0 66 38 44" fill="none" stroke="url(#accentTrimGrad)" strokeWidth="3" strokeLinecap="round" opacity="0.85" />
              <line x1="-14" y1="54" x2="-14" y2="82" stroke="#94A3B8" strokeWidth="2.5" strokeLinecap="round" />
              <line x1="14" y1="54" x2="14" y2="82" stroke="#94A3B8" strokeWidth="2.5" strokeLinecap="round" />
              <circle cx="-14" cy="84" r="2.8" fill="#38BDF8" />
              <circle cx="14" cy="84" r="2.8" fill="#F472B6" />
              <rect x="-17" y="18" width="34" height="28" rx="12" fill="url(#skinGrad)" />
              <path d="M -17 26 Q 0 36 17 26 L 17 35 Q 0 43 -17 35 Z" fill="url(#skinShadow)" />
            </g>

            {/* Head Group */}
            <g className="char-part" transform={`translate(0, ${headShiftY.toFixed(2)}) rotate(${headTilt.toFixed(2)})`}>
              <g transform="translate(-54, 4)">
                <ellipse cx="0" cy="0" rx="11" ry="16" fill="url(#skinGrad)" stroke="#E2A479" strokeWidth="1.2" />
                <path d="M -3 -6 C -7 -3, -7 4, -2 7" fill="none" stroke="#D48E61" strokeWidth="1.8" strokeLinecap="round" />
              </g>
              <g transform="translate(54, 4)">
                <ellipse cx="0" cy="0" rx="11" ry="16" fill="url(#skinGrad)" stroke="#E2A479" strokeWidth="1.2" />
                <path d="M 3 -6 C 7 -3, 7 4, 2 7" fill="none" stroke="#D48E61" strokeWidth="1.8" strokeLinecap="round" />
              </g>

              <path
                d="M -54 -14 C -54 -56, -32 -74, 0 -74 C 32 -74, 54 -56, 54 -14 C 54 32, 34 56, 0 56 C -34 56, -54 32, -54 -14 Z"
                fill="url(#skinGrad)"
                stroke="#E6AA80"
                strokeWidth="1.5"
                filter="url(#softDropShadow)"
              />

              <ellipse cx="-31" cy="14" rx="10" ry="6" fill="#FB7185" opacity="0.24" />
              <ellipse cx="31" cy="14" rx="10" ry="6" fill="#FB7185" opacity="0.24" />
              <path d="M 0 -4 L -3 11 C -3.5 14, 3.5 14, 3 11 Z" fill="#DF9D71" opacity="0.75" />

              {/* Face Features */}
              <g className="char-fast" transform={`translate(${faceShiftX.toFixed(2)}, ${faceShiftY.toFixed(2)})`}>
                {/* Left Eye */}
                <g transform="translate(-21, -4)">
                  <ellipse cx="0" cy="0" rx="12.5" ry="13.5" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1" opacity={eyesClosed ? 0 : 1} />
                  <g className="char-fast" transform={pupilTransform} opacity={eyesClosed ? 0 : 1}>
                    <circle cx="0" cy="0" r="7.2" fill="#0F172A" />
                    <circle cx="0" cy="0" r="5.5" fill="#1E293B" />
                    <circle cx="-2.4" cy="-2.5" r="2.4" fill="#FFFFFF" />
                    <circle cx="2.2" cy="2.0" r="1.1" fill="#E2E8F0" opacity="0.85" />
                  </g>
                  <path d="M -13 1 Q 0 9 13 1" fill="none" stroke="#1E293B" strokeWidth="3.2" strokeLinecap="round" opacity={eyesClosed ? 1 : 0} />
                </g>

                {/* Right Eye */}
                <g transform="translate(21, -4)">
                  <ellipse cx="0" cy="0" rx="12.5" ry="13.5" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1" opacity={eyesClosed ? 0 : 1} />
                  <g className="char-fast" transform={pupilTransform} opacity={eyesClosed ? 0 : 1}>
                    <circle cx="0" cy="0" r="7.2" fill="#0F172A" />
                    <circle cx="0" cy="0" r="5.5" fill="#1E293B" />
                    <circle cx="-2.4" cy="-2.5" r="2.4" fill="#FFFFFF" />
                    <circle cx="2.2" cy="2.0" r="1.1" fill="#E2E8F0" opacity="0.85" />
                  </g>
                  <path d="M -13 1 Q 0 9 13 1" fill="none" stroke="#1E293B" strokeWidth="3.2" strokeLinecap="round" opacity={eyesClosed ? 1 : 0} />
                </g>

                {/* Eyebrows */}
                <path d={leftBrowD} fill="none" stroke="#18181B" strokeWidth="3.8" strokeLinecap="round" className="char-part" />
                <path d={rightBrowD} fill="none" stroke="#18181B" strokeWidth="3.8" strokeLinecap="round" className="char-part" />

                {/* Mouth */}
                <g transform="translate(0, 26)" className="char-part">
                  <path d={mouthSmileD} fill="none" stroke="#7C2D12" strokeWidth="3.2" strokeLinecap="round" opacity={mood === "success" ? 0 : 1} />
                  <path d="M -11 -2 Q 0 15 11 -2 Z" fill="#9F1239" stroke="#7C2D12" strokeWidth="2" opacity={mood === "success" ? 1 : 0} />
                </g>
              </g>

              {/* Hair Crown */}
              <g>
                <path d="M -56 -16 C -60 -58, -36 -82, 4 -82 C 42 -82, 60 -56, 56 -14 C 50 -36, 36 -48, 16 -46 C 2 -45, -8 -36, -24 -34 C -38 -32, -48 -24, -56 -16 Z" fill="url(#hairGrad)" />
                <path d="M -34 -62 C -14 -72, 18 -72, 36 -56" fill="none" stroke="#52525B" strokeWidth="3" strokeLinecap="round" opacity="0.55" />
                <circle cx="34" cy="-46" r="4.5" fill="url(#accentTrimGrad)" />
              </g>
            </g>

            {/* Articulated Left Arm & Hand */}
            <g className="char-hand" transform={leftArmTransform}>
              <path d="M -12 0 C -22 14, -26 30, -20 44 L 4 44 C 4 28, 2 14, -2 0 Z" fill="url(#hoodieGrad)" />
              <g transform="translate(-8, 46)">
                <rect x="-12" y="-10" width="24" height="22" rx="10" fill="url(#skinGrad)" stroke="#E2A479" strokeWidth="1.2" />
                <rect x="-11" y="-15" width="6" height="9" rx="3" fill="url(#skinGrad)" stroke="#E2A479" strokeWidth="1" />
                <rect x="-4" y="-17" width="6" height="10" rx="3" fill="url(#skinGrad)" stroke="#E2A479" strokeWidth="1" />
                <rect x="3" y="-16" width="6" height="10" rx="3" fill="url(#skinGrad)" stroke="#E2A479" strokeWidth="1" />
              </g>
            </g>

            {/* Articulated Right Arm & Hand */}
            <g className="char-hand" transform={rightArmTransform}>
              <path d="M 12 0 C 22 14, 26 30, 20 44 L -4 44 C -4 28, -2 14, 2 0 Z" fill="url(#hoodieGrad)" />
              <g transform="translate(8, 46)">
                <rect x="-12" y="-10" width="24" height="22" rx="10" fill="url(#skinGrad)" stroke="#E2A479" strokeWidth="1.2" />
                <rect x="-9" y="-16" width="6" height="10" rx="3" fill="url(#skinGrad)" stroke="#E2A479" strokeWidth="1" />
                <rect x="-2" y="-17" width="6" height="10" rx="3" fill="url(#skinGrad)" stroke="#E2A479" strokeWidth="1" />
                <rect x="5" y="-15" width="6" height="9" rx="3" fill="url(#skinGrad)" stroke="#E2A479" strokeWidth="1" />
              </g>
            </g>
          </g>
        </svg>
      </div>
    </div>
  );
}
