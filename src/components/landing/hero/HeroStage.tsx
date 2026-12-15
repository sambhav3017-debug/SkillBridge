"use client";

import React, { useEffect, useRef, useState } from "react";
import type { HeroSceneHandle } from "./bridge3d/scene";

/**
 * HeroStage
 * ---------------------------------------------------------------------------
 * Real-time Three.js WebGL 3D stage for the SkillBridge Hero experience:
 *  - Pastel blue / lavender / pink / warm peach sunrise sky shader & CC0 HDRI IBL
 *  - Solid PBR-textured dark granite floating cliffs + real 3D photogrammetry ferns
 *  - Distant reflective glass futuristic skyline + elevated curved skyway
 *  - Sculpted glossy white-ceramic & dark-titanium bionic hand emerging diagonally
 *    from the central chasm, articulating all 5 fingers, and locking into a bridge
 *  - Real 65-bone rigged GLB human driven by THREE.AnimationMixer + Mixamo walk/idle
 *    clips, smoothly transforming from casual student wear to tailored business attire
 */
export default function HeroStage() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<HeroSceneHandle | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let cancelled = false;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");

    // Optional deterministic timeline hooks (?heroTime=9.0&heroPaused=1)
    const params = new URLSearchParams(window.location.search);
    const tParam = params.get("heroTime");
    const startTime =
      tParam !== null && !Number.isNaN(Number(tParam)) ? Math.max(0, Number(tParam)) : undefined;
    const paused = params.get("heroPaused") === "1";

    import("./bridge3d/scene").then(({ createHeroScene }) => {
      if (cancelled || !mountRef.current) return;
      sceneRef.current = createHeroScene(mountRef.current, {
        reducedMotion: mq.matches,
        startTime,
        paused,
        onReady: () => {
          if (!cancelled) setReady(true);
        },
      });
    });

    const onMotionChange = (e: MediaQueryListEvent) => {
      sceneRef.current?.setReducedMotion(e.matches);
    };
    mq.addEventListener("change", onMotionChange);

    return () => {
      cancelled = true;
      mq.removeEventListener("change", onMotionChange);
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, []);

  return (
    <div
      className="hero-stage absolute inset-0 overflow-hidden pointer-events-none select-none bg-[#c8d9f2]"
      aria-hidden="true"
    >
      {/* Smooth pastel sky fallback while WebGL & GLB models initialize */}
      <div
        className={`absolute inset-0 transition-opacity duration-700 ${ready ? "opacity-0" : "opacity-100"}`}
        style={{
          background:
            "linear-gradient(180deg, #88b2ea 0%, #c6d7f3 44%, #f2cedf 74%, #fbe2cb 100%)",
        }}
      />

      {/* Live Three.js WebGL 3D Canvas Mount */}
      <div
        ref={mountRef}
        id="skillbridge-hero-3d-canvas"
        className="absolute inset-0 w-full h-full"
      />

      {/* Ultra-light left-edge readability veil (preserves full vibrancy of the 3D scene) */}
      <div
        className="pointer-events-none absolute inset-0 z-[1]"
        style={{
          background:
            "linear-gradient(90deg, rgba(226,238,254,0.28) 0%, rgba(226,238,254,0.12) 26%, rgba(226,238,254,0) 44%)",
        }}
      />
    </div>
  );
}
