import * as THREE from "three";
import gsap from "gsap";
import { createHumanCharacter } from "./character";
import { createChasmClouds, createCity, createSky, loadSunriseEnv, SUN_DIR } from "./environment";
import { clamp01, smooth } from "./noise";
import { createRoboticHand } from "./roboticHand";
import { createTerrain } from "./terrain";

/* -------------------------------------------------------------------------- */
/*  SkillBridge Cinematic 3D Hero Scene Orchestrator                           */
/*                                                                            */
/*  Preserves the working 6-stage GSAP animation timeline while upgrading:     */
/*   - Golden-hour cinematic 3-point lighting + tight 2048px soft sun shadows */
/*   - Real-time foot Contact Shadow decal grounding the human across rock    */
/*     plateaus and the brushed-titanium robotic palm bridge deck             */
/*   - Clear diagonal chasm framing showcasing the sculpted bionic forearm    */
/*     and its violet-to-cyan optical conduits.                               */
/* -------------------------------------------------------------------------- */

export interface HeroSceneOptions {
  reducedMotion: boolean;
  onReady?: () => void;
  startTime?: number;
  paused?: boolean;
}

export interface HeroSceneHandle {
  setReducedMotion: (reduced: boolean) => void;
  dispose: () => void;
}

export interface HeroDebugTelemetry {
  webgl: boolean;
  meshCount: number;
  skinnedMeshCount: number;
  boneCount: number;
  activeClips: string[];
  timelineTime: number;
  characterX: number;
  outfitProgress: number;
  hand: ReturnType<ReturnType<typeof createRoboticHand>["getDebugState"]>;
  ready: boolean;
  rendererCalls: number;
  rendererTriangles: number;
}

declare global {
  interface Window {
    __HERO_DEBUG__?: () => HeroDebugTelemetry;
  }
}

const PATH_Z = 0.28;
// Wrist positioned at x = 2.02 so extended fingertips cradle the left cliff edge (x = -0.88)
// while the sculpted curved bionic forearm & violet/cyan conduits sweep clearly into view below RIGHT_CLIFF (rimX = 2.52)
const WRIST_FINAL = new THREE.Vector3(2.02, -0.02, PATH_Z + 0.06);
const ARM_ANGLE = THREE.MathUtils.degToRad(-40);
const DIAG_X = Math.cos(-ARM_ANGLE);
const DIAG_Y = -Math.sin(-ARM_ANGLE);

const START_X = -1.18;
const END_X = 3.38;
const END_TIME = 14.2;

function detectQuality(): "high" | "low" {
  if (typeof window === "undefined") return "low";
  const small = window.innerWidth < 768;
  const cores = navigator.hardwareConcurrency || 4;
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  return small || cores <= 4 || mem < 4 ? "low" : "high";
}

function makeSoftGlowSprite(inner: string, mid: string): { sprite: THREE.Sprite; tex: THREE.CanvasTexture } {
  const s = 128;
  const canvas = document.createElement("canvas");
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, inner);
  g.addColorStop(0.35, mid);
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    opacity: 0.6,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  return { sprite: new THREE.Sprite(mat), tex };
}

/** Soft radial ambient-occlusion contact shadow decal grounding the character's feet. */
function makeContactShadowDecal(): { mesh: THREE.Mesh; tex: THREE.CanvasTexture; mat: THREE.MeshBasicMaterial } {
  const s = 128;
  const canvas = document.createElement("canvas");
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, "rgba(15, 23, 42, 0.46)");
  g.addColorStop(0.45, "rgba(15, 23, 42, 0.22)");
  g.addColorStop(1, "rgba(15, 23, 42, 0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(canvas);
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 0.46), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 2;
  return { mesh, tex, mat };
}

export function createHeroScene(container: HTMLElement, opts: HeroSceneOptions): HeroSceneHandle {
  const quality = detectQuality();

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    powerPreference: "high-performance",
    stencil: false,
  });
  let dpr = Math.min(window.devicePixelRatio || 1, quality === "high" ? 1.75 : 1.5);
  renderer.setPixelRatio(dpr);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.98;
  renderer.localClippingEnabled = true;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const canvas = renderer.domElement;
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  canvas.style.display = "block";
  canvas.setAttribute("aria-hidden", "true");
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(new THREE.Color("#d5dff2"), 0.00115);
  scene.background = new THREE.Color("#b4ccf0");

  const camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.1, 2500);

  /* --------------------------------- world -------------------------------- */
  const sky = createSky();
  scene.add(sky.mesh);

  const chasmClouds = createChasmClouds(quality);
  scene.add(chasmClouds.group);

  const city = createCity(quality);
  scene.add(city.group);

  const terrain = createTerrain(quality, PATH_Z, () => {
    renderer.shadowMap.needsUpdate = true;
    requestRender();
  });
  scene.add(terrain.group);

  const hand = createRoboticHand();
  hand.armGroup.rotation.order = "ZYX";
  scene.add(hand.armGroup);

  const wristHalo = makeSoftGlowSprite("rgba(65, 220, 255, 0.55)", "rgba(38, 120, 255, 0.18)");
  wristHalo.sprite.position.set(0.14, -0.19, 0.42);
  wristHalo.sprite.scale.set(0.95, 0.95, 1);
  hand.armGroup.add(wristHalo.sprite);

  const character = createHumanCharacter();
  character.root.position.set(START_X, 0, PATH_Z);
  character.root.rotation.y = Math.PI / 2;
  scene.add(character.root);

  const contactShadow = makeContactShadowDecal();
  contactShadow.mesh.position.set(START_X, 0.016, PATH_Z);
  scene.add(contactShadow.mesh);

  /* --------------------- cinematic golden-hour lighting ------------------- */
  const hemi = new THREE.HemisphereLight("#cfe2fb", "#7a8092", 0.98);
  scene.add(hemi);

  // Warm golden sunrise directional key light with tight high-texel-density shadow frustum
  const keyLight = new THREE.DirectionalLight("#ffe8cc", 1.78);
  keyLight.position.set(9.5, 10.5, 6.5);
  keyLight.target.position.set(0.85, 0.2, 0);
  keyLight.castShadow = true;
  const shadowRes = quality === "high" ? 2048 : 1024;
  keyLight.shadow.mapSize.set(shadowRes, shadowRes);
  const sc = keyLight.shadow.camera;
  sc.left = -5.2;
  sc.right = 5.8;
  sc.top = 4.2;
  sc.bottom = -5.0;
  sc.near = 1.5;
  sc.far = 34;
  keyLight.shadow.bias = -0.00035;
  keyLight.shadow.normalBias = 0.02;
  keyLight.shadow.radius = 2.8;
  scene.add(keyLight, keyLight.target);

  // Warm sunrise backlight grazing rock crags, fern fronds, character shoulders & ceramic bevels
  const rimLight = new THREE.DirectionalLight("#ffc496", 1.05);
  rimLight.position.copy(SUN_DIR).multiplyScalar(28).add(new THREE.Vector3(0, 4.5, 0));
  scene.add(rimLight);

  // Cool sky bounce fill from the front-left so shadowed granite cliff faces retain rich 3D detail
  const fillLight = new THREE.DirectionalLight("#aecbf5", 0.72);
  fillLight.position.set(-6.5, 4.2, 11.5);
  scene.add(fillLight);

  const handLight = new THREE.PointLight("#34d4ff", 0, 4.2, 1.7);
  handLight.position.set(0.72, 0.32, PATH_Z + 0.65);
  scene.add(handLight);

  const contactLight = new THREE.PointLight("#4ce2ff", 0, 2.2, 1.8);
  contactLight.position.set(-0.85, 0.14, PATH_Z);
  scene.add(contactLight);

  const contactMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color("#66ecff"),
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const contactGlow = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 0.075), contactMat);
  contactGlow.rotation.x = -Math.PI / 2;
  contactGlow.rotation.z = Math.PI / 2;
  contactGlow.position.set(-0.86, 0.015, PATH_Z);
  scene.add(contactGlow);

  /* -------------------------- HDRI & GLB async load ----------------------- */
  let envResources: Awaited<ReturnType<typeof loadSunriseEnv>> | null = null;
  let assetsReady = false;
  let readyFired = false;
  let disposed = false;

  Promise.all([
    loadSunriseEnv(renderer, scene).then((res) => {
      if (disposed) {
        res.envRT.dispose();
        res.hdrTex.dispose();
        res.pmrem.dispose();
        return;
      }
      envResources = res;
    }),
    character.ready,
    terrain.ready,
  ])
    .then(() => {
      if (disposed) return;
      assetsReady = true;
      needsRender = true;
      if (!readyFired) {
        readyFired = true;
        opts.onReady?.();
      }
      requestRender();
    })
    .catch(() => {
      if (!disposed && !readyFired) {
        readyFired = true;
        opts.onReady?.();
      }
    });

  /* --------------------------- camera framing ----------------------------- */
  const camBase = new THREE.Vector3();
  const camLook = new THREE.Vector3();
  let width = 1;
  let height = 1;

  const updateCameraFraming = () => {
    const aspect = width / height;
    const dist = 11.4;
    const dFov = 32;
    const dPos = new THREE.Vector3(0.32, 1.48, dist);
    const dLook = new THREE.Vector3(0.55, 0.62, 0.0);

    const spanW = 7.4;
    const hfov = 2 * Math.atan(spanW / 2 / dist);
    const pFov = Math.min(72, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(hfov / 2) / aspect)));
    const visH = 2 * dist * Math.tan(THREE.MathUtils.degToRad(pFov) / 2);
    const pLook = new THREE.Vector3(0.85, visH * 0.17, 0);
    const pPos = new THREE.Vector3(0.85, visH * 0.17 + 0.95, dist);

    const t = smooth(0.95, 1.32, aspect);
    camera.fov = THREE.MathUtils.lerp(pFov, dFov, t);
    camBase.lerpVectors(pPos, dPos, t);
    camLook.lerpVectors(pLook, dLook, t);
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
  };

  const resize = () => {
    const rect = container.getBoundingClientRect();
    width = Math.max(1, Math.round(rect.width));
    height = Math.max(1, Math.round(rect.height));
    renderer.setSize(width, height, false);
    updateCameraFraming();
    needsRender = true;
    requestRender();
  };

  /* --------------------------- pointer parallax --------------------------- */
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  const onPointerMove = (e: PointerEvent) => {
    pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
  };
  window.addEventListener("pointermove", onPointerMove, { passive: true });

  /* ------------------- preserved 6-stage GSAP timeline -------------------- */
  const rig = {
    armSlide: 5.8,
    armLiftY: 0.0,
    armRollX: 0.30,
    armYawY: -0.14,
    palmPitch: -0.50,
    fingerExt: 0.12,
    handGlow: 0.28,
    contactOn: 0.0,

    charX: START_X,
    charGait: 0.0,
    charTurn: 0.0,
    sweepY: -0.25,

    camIntro: 1.0,
    camTrack: 0.0,
  };

  const tl = gsap.timeline({ paused: true });

  tl.to(rig, { armSlide: 0.35, armLiftY: 0.42, armRollX: 0.08, armYawY: -0.04, duration: 2.5, ease: "power2.out" }, 1.0);
  tl.to(rig, { palmPitch: 0.08, fingerExt: 1.0, handGlow: 0.72, duration: 1.9, ease: "power2.inOut" }, 2.5);
  tl.to(
    rig,
    {
      armSlide: 0.0,
      armLiftY: 0.0,
      armRollX: 0.0,
      armYawY: 0.0,
      palmPitch: 0.0,
      handGlow: 1.0,
      contactOn: 1.0,
      duration: 1.3,
      ease: "power3.inOut",
    },
    4.0,
  );

  tl.to(rig, { camIntro: 0.0, duration: 5.0, ease: "power2.out" }, 0.2);

  tl.to(rig, { charGait: 1.0, duration: 0.45, ease: "power2.out" }, 5.6);
  tl.to(rig, { charX: END_X, camTrack: 1.0, duration: 6.4, ease: "power1.inOut" }, 5.75);
  tl.to(rig, { sweepY: 2.05, duration: 3.0, ease: "power2.inOut" }, 7.6);
  tl.to(rig, { charGait: 0.0, duration: 0.55, ease: "power2.inOut" }, 11.75);
  tl.to(rig, { charTurn: 1.0, duration: 1.5, ease: "power2.inOut" }, 12.2);

  tl.set({}, {}, END_TIME);

  let timelineTime = 0;
  let ambientTime = 0;
  let prevCharX = START_X;
  let reduced = opts.reducedMotion;
  const paused = !!opts.paused;

  const applyRigToScene = (dt: number, seeking: boolean) => {
    const lockElapsed = timelineTime - 5.25;
    const settle = lockElapsed > 0 && lockElapsed < 1.2 ? Math.exp(-lockElapsed * 4.2) * Math.sin(lockElapsed * 11) * 0.018 : 0;

    hand.armGroup.position.set(
      WRIST_FINAL.x + rig.armSlide * DIAG_X,
      WRIST_FINAL.y + rig.armSlide * DIAG_Y + rig.armLiftY + settle,
      WRIST_FINAL.z + rig.armSlide * 0.05,
    );
    hand.armGroup.rotation.z = ARM_ANGLE;
    hand.armGroup.rotation.x = rig.armRollX;
    hand.armGroup.rotation.y = rig.armYawY;
    hand.palmGroup.rotation.z = -ARM_ANGLE + rig.palmPitch - settle * 0.5;
    hand.setExtension(rig.fingerExt);
    hand.setGlow(rig.handGlow, ambientTime);

    (wristHalo.sprite.material as THREE.SpriteMaterial).opacity = 0.18 + rig.handGlow * 0.42;
    contactMat.opacity = rig.contactOn * 0.72;
    contactLight.intensity = rig.contactOn * 1.5;
    handLight.intensity = 0.2 + rig.handGlow * 1.1;

    const speed = seeking ? (rig.charGait > 0.1 ? 0.92 : 0) : Math.abs(rig.charX - prevCharX) / Math.max(0.001, dt);
    prevCharX = rig.charX;

    character.root.position.set(rig.charX, 0, PATH_Z);
    character.root.rotation.y = Math.PI / 2 - rig.charTurn * 0.42;
    character.update({
      dt,
      speed,
      gait: rig.charGait,
      sweepLocalY: rig.sweepY,
      timelineTime,
      seeking,
    });

    // Update grounding foot contact shadow (fades gently across narrow fingertip gap around x = -0.8..-0.5)
    const onFingertipSeam = Math.exp(-Math.pow((rig.charX - -0.72) / 0.25, 2));
    const bridgeReady = rig.charX > -0.82 && rig.charX < 2.48 ? rig.contactOn : 1.0;
    contactShadow.mesh.position.set(rig.charX, 0.018, PATH_Z);
    contactShadow.mat.opacity = 0.78 * (1 - onFingertipSeam * 0.35) * bridgeReady;

    sky.uniforms.uTime.value = ambientTime;
    terrain.update(ambientTime);
  };

  const updateCamera = (dt: number) => {
    const k = 1 - Math.exp(-dt * 2.8);
    pointer.sx += (pointer.x - pointer.sx) * k;
    pointer.sy += (pointer.y - pointer.sy) * k;

    camera.position.set(
      camBase.x + (rig.camTrack - 0.35) * 0.58 + pointer.sx * 0.24,
      camBase.y + rig.camIntro * 0.32 - pointer.sy * 0.12,
      camBase.z + rig.camIntro * 1.1,
    );
    camera.lookAt(
      camLook.x + (rig.camTrack - 0.35) * 0.42 + pointer.sx * 0.08,
      camLook.y + rig.camIntro * 0.08,
      camLook.z,
    );
  };

  const seekTo = (t: number) => {
    timelineTime = Math.max(0, Math.min(END_TIME, t));
    ambientTime = timelineTime;
    tl.time(timelineTime, true);
    prevCharX = rig.charX;
    applyRigToScene(1 / 60, true);
    updateCamera(1.0);
  };

  if (reduced) {
    seekTo(END_TIME);
  } else if (opts.startTime !== undefined) {
    seekTo(opts.startTime);
  } else {
    seekTo(0);
  }

  /* ------------------------------ render loop ----------------------------- */
  let raf = 0;
  let lastNow = performance.now();
  let visible = true;
  let needsRender = true;
  let frameCount = 0;
  let slowFrames = 0;

  function requestRender() {
    needsRender = true;
    if (!raf && !disposed) raf = requestAnimationFrame(loop);
  }

  function renderFrame(dt: number) {
    chasmClouds.update(reduced || paused ? 0 : dt);
    updateCamera(reduced || paused ? 1.0 : dt);
    renderer.render(scene, camera);
  }

  function loop(now: number) {
    raf = 0;
    if (disposed) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
    lastNow = now;

    const animating = !reduced && !paused && visible && !document.hidden;

    if (animating) {
      ambientTime += dt;
      if (timelineTime < END_TIME) {
        timelineTime = Math.min(END_TIME, timelineTime + dt);
        tl.time(timelineTime, true);
        renderer.shadowMap.autoUpdate = true;
      } else {
        renderer.shadowMap.autoUpdate = false;
      }

      applyRigToScene(dt, false);
      renderFrame(dt);
      needsRender = false;

      frameCount++;
      if (dt > 0.028) slowFrames++;
      if (frameCount % 90 === 0) {
        if (slowFrames > 40 && dpr > 1.0) {
          dpr = Math.max(1.0, dpr - 0.25);
          renderer.setPixelRatio(dpr);
          renderer.setSize(width, height, false);
        }
        slowFrames = 0;
      }

      raf = requestAnimationFrame(loop);
      return;
    }

    if (needsRender) {
      renderer.shadowMap.needsUpdate = true;
      applyRigToScene(1 / 60, true);
      renderFrame(0);
      needsRender = false;
    }
  }

  /* ------------------------ verification debug hook ----------------------- */
  const countMeshes = () => {
    let meshes = 0;
    scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes++;
    });
    return meshes;
  };

  window.__HERO_DEBUG__ = (): HeroDebugTelemetry => {
    const cDbg = character.getDebug();
    return {
      webgl: true,
      meshCount: countMeshes(),
      skinnedMeshCount: cDbg.skinnedMeshCount,
      boneCount: cDbg.boneCount,
      activeClips: cDbg.activeClips,
      timelineTime: Number(timelineTime.toFixed(2)),
      characterX: cDbg.worldX,
      outfitProgress: Number(clamp01((rig.sweepY + 0.25) / 2.3).toFixed(3)),
      hand: hand.getDebugState(),
      ready: assetsReady,
      rendererCalls: renderer.info.render.calls,
      rendererTriangles: renderer.info.render.triangles,
    };
  };

  /* ------------------------------ observers ------------------------------- */
  const ro = new ResizeObserver(resize);
  ro.observe(container);

  const io = new IntersectionObserver(
    (entries) => {
      visible = entries[0]?.isIntersecting ?? true;
      if (visible) {
        lastNow = performance.now();
        requestRender();
      }
    },
    { threshold: 0 },
  );
  io.observe(container);

  const onVisibility = () => {
    lastNow = performance.now();
    if (!document.hidden) requestRender();
  };
  document.addEventListener("visibilitychange", onVisibility);

  resize();
  lastNow = performance.now();
  requestRender();

  return {
    setReducedMotion(r: boolean) {
      reduced = r;
      if (r) seekTo(END_TIME);
      renderer.shadowMap.needsUpdate = true;
      requestRender();
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      tl.kill();
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pointermove", onPointerMove);
      if (window.__HERO_DEBUG__) delete window.__HERO_DEBUG__;

      character.dispose();

      const textures = new Set<THREE.Texture>([
        ...chasmClouds.textures,
        ...city.textures,
        ...terrain.textures,
        ...hand.textures,
        wristHalo.tex,
        contactShadow.tex,
      ]);

      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
        for (const mat of mats) {
          for (const val of Object.values(mat)) {
            if (val instanceof THREE.Texture) textures.add(val);
          }
          mat.dispose();
        }
      });
      textures.forEach((t) => t.dispose());

      if (envResources) {
        envResources.envRT.dispose();
        envResources.hdrTex.dispose();
        envResources.pmrem.dispose();
        envResources = null;
      }

      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
