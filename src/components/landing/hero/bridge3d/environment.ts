import * as THREE from "three";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
import { rng } from "./noise";

/* -------------------------------------------------------------------------- */
/*  Pastel Sunrise Sky Dome, CC0 HDRI Environment Lighting, Volumetric Chasm  */
/*  Cloud Sea & Architectural Supertall Glass Skyline with Aerial Perspective */
/* -------------------------------------------------------------------------- */

export const SUN_DIR = new THREE.Vector3(0.74, 0.095, -0.66).normalize();

export interface SkyHandle {
  mesh: THREE.Mesh;
  uniforms: {
    uTime: { value: number };
    uSunDir: { value: THREE.Vector3 };
  };
}

export function createSky(radius = 950): SkyHandle {
  const uniforms = {
    uTime: { value: 0 },
    uSunDir: { value: SUN_DIR.clone() },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      varying vec3 vDir;

      vec3 toLin(vec3 srgb) {
        return pow(max(srgb, vec3(0.0)), vec3(2.2));
      }

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.52;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 5; i++) {
          v += a * noise2(p);
          p = rot * p * 2.04 + vec2(13.1, 7.7);
          a *= 0.49;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        float sunDot = max(dot(d, normalize(uSunDir)), 0.0);

        vec3 zenithBlue   = toLin(vec3(0.41, 0.62, 0.90));
        vec3 upperBlue    = toLin(vec3(0.65, 0.78, 0.95));
        vec3 midLavender  = toLin(vec3(0.83, 0.85, 0.96));
        vec3 horizonPeach = toLin(vec3(0.99, 0.85, 0.70));
        vec3 horizonPink  = toLin(vec3(0.94, 0.73, 0.85));
        vec3 chasmMist    = toLin(vec3(0.76, 0.83, 0.94));

        vec3 col = mix(horizonPeach, midLavender, smoothstep(0.0, 0.17, h));
        col = mix(col, upperBlue, smoothstep(0.10, 0.32, h));
        col = mix(col, zenithBlue, smoothstep(0.28, 0.72, h));

        float rightWarmth = smoothstep(-0.28, 0.68, d.x);
        col = mix(col, mix(upperBlue, zenithBlue, 0.45), (1.0 - rightWarmth) * smoothstep(-0.02, 0.24, h) * 0.42);

        float pinkBand = exp(-pow((h - 0.13) / 0.10, 2.0));
        col = mix(col, horizonPink, pinkBand * (0.34 + 0.36 * rightWarmth));

        // Below-horizon soft sunlit chasm cloud mist
        col = mix(col, mix(chasmMist, toLin(vec3(0.92, 0.84, 0.89)), rightWarmth * 0.45), smoothstep(0.01, -0.22, h));

        if (h > -0.02) {
          float planeScale = 1.0 / (max(h, 0.05) + 0.16);
          vec2 uv = d.xz * planeScale * 0.38;
          vec2 drift = vec2(uTime * 0.0035, uTime * 0.001);

          float c1 = fbm(uv * 1.15 + drift);
          float c2 = fbm(uv * 2.35 - drift * 1.4 + vec2(4.2, 2.8));
          float density = smoothstep(0.42, 0.74, c1 * 0.72 + c2 * 0.34);

          float leftCalm = mix(0.42, 1.0, smoothstep(-0.42, 0.14, d.x));
          float horizonFade = smoothstep(-0.01, 0.05, h) * (1.0 - smoothstep(0.40, 0.75, h));
          density *= leftCalm * horizonFade;

          float litSample = fbm(uv * 1.15 + drift + normalize(uSunDir.xz) * 0.16);
          float rimLight = clamp((c1 - litSample) * 2.8 + 0.52, 0.0, 1.0);

          vec3 cloudShadow = mix(toLin(vec3(0.67, 0.74, 0.89)), toLin(vec3(0.86, 0.71, 0.83)), rightWarmth);
          vec3 cloudLit    = mix(toLin(vec3(0.99, 0.96, 0.95)), toLin(vec3(1.00, 0.89, 0.75)), pow(sunDot, 1.8));
          vec3 cloudCol    = mix(cloudShadow, cloudLit, rimLight);
          cloudCol += toLin(vec3(1.0, 0.86, 0.68)) * pow(sunDot, 4.0) * (1.0 - density * 0.45) * 0.22;

          col = mix(col, cloudCol, density * 0.82);
        }

        vec3 sunWarm = toLin(vec3(1.0, 0.90, 0.72));
        col += sunWarm * (pow(sunDot, 7.0) * 0.24 + pow(sunDot, 44.0) * 0.38 + pow(sunDot, 380.0) * 0.75);

        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });

  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 28), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -20;
  return { mesh, uniforms };
}

/* -------------------------------------------------------------------------- */
/*  Real CC0 Sunrise HDRI Environment Map via HDRLoader                        */
/* -------------------------------------------------------------------------- */

export async function loadSunriseEnv(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
): Promise<{ envRT: THREE.WebGLRenderTarget; hdrTex: THREE.DataTexture; pmrem: THREE.PMREMGenerator }> {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const loader = new HDRLoader();
  const hdrTex = await loader.loadAsync("/textures/hero/sunrise_1k.hdr");
  hdrTex.mapping = THREE.EquirectangularReflectionMapping;
  const envRT = pmrem.fromEquirectangular(hdrTex);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.62;
  return { envRT, hdrTex, pmrem };
}

/* -------------------------------------------------------------------------- */
/*  Deep Chasm Cloud Sea                                                       */
/* -------------------------------------------------------------------------- */

function makeChasmPuffTexture(seed: number, size = 256): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size / 2;
  const ctx = canvas.getContext("2d")!;
  const r = rng(seed);
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  for (let i = 0; i < 38; i++) {
    const px = canvas.width * (0.15 + 0.7 * r());
    const arch = Math.sin(((px / canvas.width - 0.15) / 0.7) * Math.PI);
    const py = canvas.height * (0.64 - arch * 0.30 * r());
    const pr = canvas.height * (0.16 + 0.23 * r() * (0.45 + arch * 0.55));
    const g = ctx.createRadialGradient(px, py, 0, px, py, pr);
    g.addColorStop(0, "rgba(255, 248, 242, 0.5)");
    g.addColorStop(0.55, "rgba(232, 228, 246, 0.24)");
    g.addColorStop(1, "rgba(198, 212, 238, 0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.globalCompositeOperation = "source-atop";
  const under = ctx.createLinearGradient(0, canvas.height * 0.25, 0, canvas.height);
  under.addColorStop(0, "rgba(255, 240, 228, 0)");
  under.addColorStop(0.55, "rgba(162, 180, 218, 0.45)");
  under.addColorStop(1, "rgba(130, 154, 200, 0.74)");
  ctx.fillStyle = under;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.globalCompositeOperation = "destination-in";
  const mask = ctx.createRadialGradient(
    canvas.width * 0.5,
    canvas.height * 0.55,
    canvas.height * 0.1,
    canvas.width * 0.5,
    canvas.height * 0.55,
    canvas.width * 0.48,
  );
  mask.addColorStop(0, "rgba(0,0,0,1)");
  mask.addColorStop(0.7, "rgba(0,0,0,0.85)");
  mask.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = mask;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = "source-over";

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface DriftCloud {
  mesh: THREE.Mesh;
  speed: number;
  baseX: number;
  span: number;
}

export function createChasmClouds(quality: "high" | "low") {
  const group = new THREE.Group();
  group.name = "chasm-clouds";
  const textures = [17, 31, 47].map((s) => makeChasmPuffTexture(s));
  const geo = new THREE.PlaneGeometry(1, 0.5);
  const items: DriftCloud[] = [];
  const r = rng(109);

  const add = (x: number, y: number, z: number, w: number, opacity: number, speed: number, span: number, tint: string) => {
    const mat = new THREE.MeshBasicMaterial({
      map: textures[Math.floor(r() * textures.length)],
      color: new THREE.Color(tint),
      transparent: true,
      opacity,
      depthWrite: false,
      fog: true,
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.scale.set(w * (r() > 0.5 ? 1 : -1), w * (0.72 + r() * 0.42), 1);
    m.renderOrder = -6;
    group.add(m);
    items.push({ mesh: m, speed, baseX: x, span });
  };

  const deepCount = quality === "high" ? 30 : 16;
  for (let i = 0; i < deepCount; i++) {
    const z = -24 + r() * 21;
    const y = -2.3 - r() * 4.4 + z * 0.04;
    const tint = r() > 0.42 ? "#f6e7ee" : "#d0def4";
    add(-13 + r() * 30, y, z, 6.4 + r() * 8.6, 0.36 + r() * 0.24, 0.07 + r() * 0.09, 34, tint);
  }

  const midCount = quality === "high" ? 10 : 5;
  for (let i = 0; i < midCount; i++) {
    const z = -4.8 + r() * 4.2;
    add(-1.4 + r() * 5.2, -1.95 - r() * 1.5, z, 3.4 + r() * 3.6, 0.25 + r() * 0.18, 0.1 + r() * 0.07, 16, "#faeae2");
  }

  const update = (dt: number) => {
    for (const it of items) {
      it.mesh.position.x += it.speed * dt;
      if (it.mesh.position.x > it.baseX + it.span * 0.5) it.mesh.position.x -= it.span;
    }
  };

  return { group, update, textures };
}

/* -------------------------------------------------------------------------- */
/*  Architectural Supertall Curtain-Wall Glass Skyline & Perspective Viaduct   */
/*  (Replaces low-poly 6-sided cones & lollipop balls with realistic modern    */
/*   glass skyscrapers + true sunrise atmospheric aerial perspective!)         */
/* -------------------------------------------------------------------------- */

function makeCurtainWallTextures() {
  const w = 256;
  const h = 512;

  // 1. Albedo: architectural blue-silver glass panels, spandrel floor bands & mechanical sky-lobbies
  const diffC = document.createElement("canvas");
  diffC.width = w;
  diffC.height = h;
  const dCtx = diffC.getContext("2d")!;
  const grad = dCtx.createLinearGradient(0, h, 0, 0);
  grad.addColorStop(0, "#7b8fb2");
  grad.addColorStop(0.5, "#9cb1d2");
  grad.addColorStop(0.88, "#c9d5ea");
  grad.addColorStop(1, "#eadad8");
  dCtx.fillStyle = grad;
  dCtx.fillRect(0, 0, w, h);

  const r = rng(812);
  // Subtle individual glass pane reflectance variation
  for (let y = 0; y < h; y += 8) {
    for (let x = 0; x < w; x += 16) {
      const v = r();
      dCtx.fillStyle = v > 0.5 ? `rgba(255,248,242,${(v - 0.5) * 0.22})` : `rgba(65,85,125,${(0.5 - v) * 0.22})`;
      dCtx.fillRect(x, y, 15, 7);
    }
  }
  // Subtle floor-slab spandrel seams (clean architectural glazing, avoiding dark horizontal zebra stripes)
  for (let y = 0; y < h; y += 8) {
    const isFloorGroup = y % 64 === 0;
    dCtx.fillStyle = isFloorGroup ? "rgba(88, 108, 140, 0.26)" : "rgba(72, 92, 124, 0.18)";
    dCtx.fillRect(0, y, w, isFloorGroup ? 2 : 1);
  }
  // Crisp vertical aluminum curtain-wall mullions catching warm sunrise light
  for (let x = 0; x < w; x += 16) {
    const major = x % 64 === 0;
    dCtx.fillStyle = major ? "rgba(244, 238, 232, 0.55)" : "rgba(82, 100, 134, 0.22)";
    dCtx.fillRect(x, 0, major ? 2 : 1, h);
  }

  // 2. Normal map: crisp 3D recessed glass panes & extruded mullions
  const norC = document.createElement("canvas");
  norC.width = w;
  norC.height = h;
  const nCtx = norC.getContext("2d")!;
  nCtx.fillStyle = "rgb(128,128,255)";
  nCtx.fillRect(0, 0, w, h);
  for (let x = 0; x < w; x += 16) {
    nCtx.fillStyle = "rgb(168,128,255)";
    nCtx.fillRect(x, 0, 1, h);
    nCtx.fillStyle = "rgb(92,128,255)";
    nCtx.fillRect(x + 1, 0, 1, h);
  }
  for (let y = 0; y < h; y += 8) {
    nCtx.fillStyle = "rgb(128,162,255)";
    nCtx.fillRect(0, y, w, 1);
    nCtx.fillStyle = "rgb(128,96,255)";
    nCtx.fillRect(0, y + 1, w, 1);
  }

  // 3. Emissive interior warm office floorplates (subtle golden sunrise interior glow)
  const emC = document.createElement("canvas");
  emC.width = w;
  emC.height = h;
  const eCtx = emC.getContext("2d")!;
  eCtx.fillStyle = "#000000";
  eCtx.fillRect(0, 0, w, h);
  for (let y = 2; y < h; y += 8) {
    if (y % 128 === 0) continue;
    for (let x = 2; x < w; x += 16) {
      const v = r();
      if (v > 0.64) {
        const a = 0.18 + (v - 0.64) * 1.4;
        eCtx.fillStyle = `rgba(255, ${214 + Math.floor(r() * 28)}, ${168 + Math.floor(r() * 45)}, ${a.toFixed(2)})`;
        eCtx.fillRect(x, y, 12, 4);
      }
    }
  }

  const diff = new THREE.CanvasTexture(diffC);
  diff.colorSpace = THREE.SRGBColorSpace;
  diff.wrapS = diff.wrapT = THREE.RepeatWrapping;

  const nor = new THREE.CanvasTexture(norC);
  nor.wrapS = nor.wrapT = THREE.RepeatWrapping;

  const em = new THREE.CanvasTexture(emC);
  em.colorSpace = THREE.SRGBColorSpace;
  em.wrapS = em.wrapT = THREE.RepeatWrapping;

  return { diff, nor, em };
}

/** Injects atmospheric sunrise aerial perspective so distant skyscrapers sit miles away in golden mist. */
function applyAerialPerspective(
  mat: THREE.MeshPhysicalMaterial,
  key: string,
  hazeHex: string,
  baseY: number,
  hazeStrength: number,
) {
  const uHazeCol = { value: new THREE.Color(hazeHex) };
  mat.customProgramCacheKey = () => `sb-skyline-aerial-${key}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uHazeCol = uHazeCol;
    shader.uniforms.uCityBaseY = { value: baseY };
    shader.uniforms.uHazeStrength = { value: hazeStrength };
    shader.uniforms.uCitySunDir = { value: SUN_DIR.clone() };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vCityWorldPos;\nvarying vec3 vCityWorldNormal;")
      .replace(
        "#include <worldpos_vertex>",
        `#include <worldpos_vertex>
         vCityWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
         vCityWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
         uniform vec3 uHazeCol;
         uniform float uCityBaseY;
         uniform float uHazeStrength;
         uniform vec3 uCitySunDir;
         varying vec3 vCityWorldPos;
         varying vec3 vCityWorldNormal;`,
      )
      .replace(
        "#include <dithering_fragment>",
        `#include <dithering_fragment>
         // Lower floors melt completely into the warm sunrise cloud horizon; upper glass catches crisp golden rim
         // Directional sunrise key: warm golden-amber sunlit glass facets vs cool lavender-blue shadow facets
         float sunFacing = max(dot(normalize(vCityWorldNormal), normalize(uCitySunDir)), 0.0);
         float skyFacing = clamp(normalize(vCityWorldNormal).y * 0.5 + 0.5, 0.0, 1.0);
         vec3 keyTint = mix(vec3(0.78, 0.85, 0.99), vec3(1.24, 1.04, 0.84), smoothstep(0.04, 0.72, sunFacing));
         gl_FragColor.rgb *= keyTint * mix(0.94, 1.05, skyFacing);
         gl_FragColor.rgb += vec3(1.0, 0.84, 0.60) * pow(sunFacing, 7.0) * 0.16;
         // Lower floors dissolve completely into the warm sunrise cloud horizon (even on tall portrait mobile viewports)
         float hAboveBase = clamp((vCityWorldPos.y - (-54.0)) / 54.0, 0.0, 1.0);
         float baseMist = pow(1.0 - smoothstep(0.02, 0.68, hAboveBase), 1.35) * 0.98;
         float distMist = clamp((-vCityWorldPos.z - 190.0) / 210.0, 0.0, 1.0) * uHazeStrength;
         float totalMist = clamp(baseMist + distMist * (1.0 - baseMist * 0.45), 0.0, 0.985);
         gl_FragColor.rgb = mix(gl_FragColor.rgb, uHazeCol, totalMist);`,
      );
  };
}

export function createCity(quality: "high" | "low") {
  const group = new THREE.Group();
  group.name = "architectural-glass-skyline";

  const { diff, nor, em } = makeCurtainWallTextures();

  // Deep baseY (-110) prevents skyscraper bases from ever appearing cut off / floating on tall portrait mobile screens!
  const baseY = -110;
  const baseDrop = 56;
  const centerX = 114;
  const cityZ = -275;

  const glassPrimary = new THREE.MeshPhysicalMaterial({
    map: diff,
    normalMap: nor,
    normalScale: new THREE.Vector2(0.55, 0.55),
    color: new THREE.Color("#b8cae4"),
    metalness: 0.58,
    roughness: 0.16,
    clearcoat: 0.9,
    clearcoatRoughness: 0.12,
    emissive: new THREE.Color("#ffd5a4"),
    emissiveMap: em,
    emissiveIntensity: 0.42,
    envMapIntensity: 1.25,
    fog: false,
  });
  applyAerialPerspective(glassPrimary, "primary", "#efd8df", baseY, 0.42);

  const glassSecondary = glassPrimary.clone();
  glassSecondary.color = new THREE.Color("#9db2d4");
  glassSecondary.metalness = 0.65;
  applyAerialPerspective(glassSecondary, "secondary", "#ebd7e2", baseY, 0.55);

  const mullionMetal = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color("#e8ecf4"),
    metalness: 0.5,
    roughness: 0.25,
    clearcoat: 0.6,
    fog: false,
  });
  applyAerialPerspective(mullionMetal, "mullion", "#f2dfe2", baseY, 0.45);

  const scaleUV = (geo: THREE.BufferGeometry, sx: number, sy: number) => {
    const uv = geo.getAttribute("uv") as THREE.BufferAttribute | undefined;
    if (!uv) return;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * sx, uv.getY(i) * sy);
    }
  };

  // 1. Landmark Supertall Tapered Crystalline Tower (multi-tier chamfered octagonal setbacks + slender architectural spire)
  const buildLandmarkSupertall = (x: number, z: number, baseW: number, totalH: number, mat: THREE.Material) => {
    const tiers = [
      { hFrac: 0.36, r0: 1.0, r1: 0.86 },
      { hFrac: 0.28, r0: 0.82, r1: 0.66 },
      { hFrac: 0.22, r0: 0.62, r1: 0.44 },
      { hFrac: 0.14, r0: 0.40, r1: 0.22 },
    ];
    let yCur = baseY;
    tiers.forEach((t, idx) => {
      const th = totalH * t.hFrac;
      const g = new THREE.CylinderGeometry(baseW * t.r1, baseW * t.r0, th, 8);
      g.rotateY(Math.PI / 8 + idx * 0.04);
      scaleUV(g, (baseW * t.r0) / 3.2, th / 16);
      const m = new THREE.Mesh(g, mat);
      m.position.set(x, yCur + th * 0.5, z);
      group.add(m);

      // Architectural setback crown collar + vertical corner fin ribs
      const collar = new THREE.Mesh(
        new THREE.CylinderGeometry(baseW * t.r1 * 1.03, baseW * t.r1 * 1.03, 0.45, 8),
        mullionMetal,
      );
      collar.rotation.y = Math.PI / 8 + idx * 0.04;
      collar.position.set(x, yCur + th, z);
      group.add(collar);
      yCur += th;
    });

    // Slender architectural lattice mast (no cartoon lollipop sphere!)
    const mastH = totalH * 0.16;
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, baseW * 0.11, mastH, 8), mullionMetal);
    mast.position.set(x, yCur + mastH * 0.5, z);
    group.add(mast);
  };

  // 2. Sleek Curved / Tapered Sail Glass Skyscraper (inspired by Bahrain WTC / Shanghai Tower)
  const buildSailSkyscraper = (x: number, z: number, w: number, d: number, ht: number, rotY: number, mat: THREE.Material) => {
    const g = new THREE.CylinderGeometry(w * 0.46, w * 0.72, ht, 24, 6);
    g.scale(1, 1, d / w);
    // Gentle architectural twist from podium to crown
    const pos = g.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const py = pos.getY(i);
      const frac = (py + ht * 0.5) / ht;
      const ang = frac * 0.36;
      const px = pos.getX(i);
      const pz = pos.getZ(i);
      pos.setX(i, px * Math.cos(ang) - pz * Math.sin(ang));
      pos.setZ(i, px * Math.sin(ang) + pz * Math.cos(ang));
    }
    g.computeVertexNormals();
    scaleUV(g, w / 3.0, ht / 16);
    const m = new THREE.Mesh(g, mat);
    m.position.set(x, baseY + ht * 0.5, z);
    m.rotation.y = rotY;
    group.add(m);

    // Angled architectural crown fin
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.38, w * 0.46, 1.4, 24), mullionMetal);
    crown.scale.set(1, 1, d / w);
    crown.position.set(x, baseY + ht + 0.5, z);
    crown.rotation.y = rotY + 0.36;
    group.add(crown);
  };

  // 3. Modern Chamfered Setback Office High-Rise with Vertical Mullion Fins
  const buildModernHighRise = (x: number, z: number, wd: number, dp: number, ht: number, mat: THREE.Material, rVal: number) => {
    const podiumH = ht * 0.62;
    const upperH = ht * 0.38;
    const g1 = new THREE.BoxGeometry(wd, podiumH, dp);
    scaleUV(g1, wd / 4.5, podiumH / 16);
    const m1 = new THREE.Mesh(g1, mat);
    m1.position.set(x, baseY + podiumH * 0.5, z);
    group.add(m1);

    // Offset upper glass volume (realistic contemporary architectural massing)
    const offX = (rVal - 0.5) * wd * 0.16;
    const g2 = new THREE.BoxGeometry(wd * 0.78, upperH, dp * 0.82);
    scaleUV(g2, (wd * 0.78) / 4.5, upperH / 16);
    const m2 = new THREE.Mesh(g2, mat);
    m2.position.set(x + offX, baseY + podiumH + upperH * 0.5, z);
    group.add(m2);

    // Clean roof mechanical parapet frame
    const parapet = new THREE.Mesh(new THREE.BoxGeometry(wd * 0.8, 0.7, dp * 0.84), mullionMetal);
    parapet.position.set(x + offX, baseY + ht + 0.35, z);
    group.add(parapet);
  };

  // Curated skyline composition: bases extend deep into the horizon cloud sea while tops stay at exact sunrise framing
  buildLandmarkSupertall(centerX + 2, cityZ - 10, 7.6, 92 + baseDrop, glassPrimary);
  buildSailSkyscraper(centerX + 18, cityZ + 4, 6.4, 4.0, 78 + baseDrop, -0.35, glassPrimary);
  buildSailSkyscraper(centerX - 13, cityZ + 10, 5.8, 3.8, 72 + baseDrop, 0.42, glassSecondary);
  buildModernHighRise(centerX - 26, cityZ + 18, 9.4, 7.0, 60 + baseDrop, glassSecondary, 0.25);
  buildModernHighRise(centerX + 32, cityZ + 14, 10.0, 7.4, 65 + baseDrop, glassPrimary, 0.75);

  const r = rng(2026);
  const extraCount = quality === "high" ? 26 : 15;
  for (let i = 0; i < extraCount; i++) {
    const spread = (r() - 0.38) * 108;
    const x = centerX + spread;
    const z = cityZ - 42 + r() * 82;
    const distNorm = Math.min(1, Math.abs(x - centerX) / 70);
    const ht = 40 + baseDrop + (1 - distNorm * 0.55) * 30 * r();
    const mat = z < cityZ ? glassSecondary : glassPrimary;
    const pick = r();
    if (pick > 0.74) {
      buildSailSkyscraper(x, z, 3.8 + r() * 2.4, 2.4 + r() * 1.6, ht * 1.02, r() * Math.PI, mat);
    } else {
      buildModernHighRise(x, z, 5.2 + r() * 4.4, 4.2 + r() * 3.4, ht, mat, r());
    }
  }

  // Sweeping 3D perspective elevated transit skyway curving gracefully into the glowing downtown core
  const midViaductY = -15.5;
  const viaductPts = [
    new THREE.Vector3(58, -18.5, -162),
    new THREE.Vector3(78, -16.2, -196),
    new THREE.Vector3(96, -14.0, -230),
    new THREE.Vector3(110, -12.4, -262),
    new THREE.Vector3(120, -11.4, -292),
  ];
  const localViaductCurve = new THREE.CatmullRomCurve3(
    viaductPts.map((p) => new THREE.Vector3(p.x, (p.y - midViaductY) / 0.28, p.z)),
  );
  const deckGeo = new THREE.TubeGeometry(localViaductCurve, 72, 1.45, 12, false);
  const deck = new THREE.Mesh(deckGeo, mullionMetal);
  deck.scale.y = 0.28;
  deck.position.y = midViaductY;
  group.add(deck);

  const curve = new THREE.CatmullRomCurve3(viaductPts);
  const glowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color("#ffe5c2"),
    transparent: true,
    opacity: 0.72,
  });
  const lightRibbon = new THREE.Mesh(new THREE.TubeGeometry(curve, 72, 0.28, 6, false), glowMat);
  lightRibbon.position.y = 0.36;
  group.add(lightRibbon);

  // Slender tapered architectural support piers grounding the viaduct into the cloud sea
  for (const frac of [0.18, 0.42, 0.66, 0.88]) {
    const p = curve.getPoint(frac);
    const pierH = p.y - (baseY - 6);
    const pier = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.75, pierH, 10), mullionMetal);
    pier.position.set(p.x, p.y - pierH * 0.5 - 0.3, p.z);
    group.add(pier);
  }

  return { group, textures: [diff, nor, em] };
}
