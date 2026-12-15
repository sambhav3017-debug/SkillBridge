import * as THREE from "three";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
import { rng } from "./noise";

/* -------------------------------------------------------------------------- */
/*  Pastel Blue / Peach / Pink Sunrise Sky Dome (proper linear-to-sRGB!),      */
/*  CC0 HDRI Environment Lighting, Deep Chasm Cloud Sea, & Futuristic City     */
/* -------------------------------------------------------------------------- */

export const SUN_DIR = new THREE.Vector3(0.74, 0.095, -0.66).normalize();

export interface SkyHandle {
  mesh: THREE.Mesh;
  uniforms: {
    uTime: { value: number };
    uSunDir: { value: THREE.Vector3 };
  };
}

/**
 * Pastel sunrise sky dome color-matched directly to the reference image.
 * Converts target sRGB palette to linear space BEFORE #include <colorspace_fragment>
 * so there is ZERO double-gamma blowout — sky blue, rose-pink clouds, and warm
 * peach sunrise render richly and crisply behind the futuristic city and Hero text.
 */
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

        // Exact reference sRGB colors properly converted to linear space
        vec3 zenithBlue   = toLin(vec3(0.42, 0.63, 0.91)); // crisp pastel sky blue
        vec3 upperBlue    = toLin(vec3(0.66, 0.79, 0.95)); // soft airy blue
        vec3 midLavender  = toLin(vec3(0.83, 0.86, 0.96)); // delicate periwinkle
        vec3 horizonPeach = toLin(vec3(0.99, 0.86, 0.72)); // warm golden peach sunrise
        vec3 horizonPink  = toLin(vec3(0.94, 0.73, 0.85)); // pastel rose pink
        vec3 chasmBlue    = toLin(vec3(0.71, 0.81, 0.94)); // soft atmospheric chasm blue

        vec3 col = mix(horizonPeach, midLavender, smoothstep(0.0, 0.17, h));
        col = mix(col, upperBlue, smoothstep(0.10, 0.32, h));
        col = mix(col, zenithBlue, smoothstep(0.28, 0.72, h));

        // Cooler sky blue on upper-left behind Hero text, warmer peach/rose toward right skyline
        float rightWarmth = smoothstep(-0.28, 0.68, d.x);
        col = mix(col, mix(upperBlue, zenithBlue, 0.45), (1.0 - rightWarmth) * smoothstep(-0.02, 0.24, h) * 0.42);

        // Soft rose-pink sunrise band across mid sky
        float pinkBand = exp(-pow((h - 0.13) / 0.10, 2.0));
        col = mix(col, horizonPink, pinkBand * (0.34 + 0.36 * rightWarmth));

        // Below horizon: cool misty periwinkle chasm depth (gives cliffs & white hand great contrast!)
        col = mix(col, chasmBlue, smoothstep(0.01, -0.22, h));

        // Painterly sunlit cumulus clouds in the upper sky dome
        if (h > -0.02) {
          float planeScale = 1.0 / (max(h, 0.05) + 0.16);
          vec2 uv = d.xz * planeScale * 0.38;
          vec2 drift = vec2(uTime * 0.004, uTime * 0.001);

          float c1 = fbm(uv * 1.15 + drift);
          float c2 = fbm(uv * 2.35 - drift * 1.4 + vec2(4.2, 2.8));
          float density = smoothstep(0.42, 0.74, c1 * 0.72 + c2 * 0.34);

          float leftCalm = mix(0.45, 1.0, smoothstep(-0.42, 0.14, d.x));
          float horizonFade = smoothstep(-0.01, 0.05, h) * (1.0 - smoothstep(0.40, 0.75, h));
          density *= leftCalm * horizonFade;

          float litSample = fbm(uv * 1.15 + drift + normalize(uSunDir.xz) * 0.16);
          float rimLight = clamp((c1 - litSample) * 2.8 + 0.52, 0.0, 1.0);

          vec3 cloudShadow = mix(toLin(vec3(0.67, 0.74, 0.89)), toLin(vec3(0.86, 0.71, 0.83)), rightWarmth);
          vec3 cloudLit    = mix(toLin(vec3(0.99, 0.96, 0.95)), toLin(vec3(1.00, 0.89, 0.76)), pow(sunDot, 1.8));
          vec3 cloudCol    = mix(cloudShadow, cloudLit, rimLight);

          // Warm golden sunrise rim along cloud edges near sun
          cloudCol += toLin(vec3(1.0, 0.86, 0.68)) * pow(sunDot, 4.0) * (1.0 - density * 0.45) * 0.22;

          col = mix(col, cloudCol, density * 0.82);
        }

        // Controlled golden sunrise glow behind the futuristic city (never clips the skyline to white!)
        vec3 sunWarm = toLin(vec3(1.0, 0.90, 0.72));
        col += sunWarm * (pow(sunDot, 8.0) * 0.22 + pow(sunDot, 48.0) * 0.36 + pow(sunDot, 420.0) * 0.72);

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
  scene.environmentIntensity = 0.58;
  return { envRT, hdrTex, pmrem };
}

/* -------------------------------------------------------------------------- */
/*  Deep Chasm Cloud Sea (strictly below cliff rim y < -1.8)                   */
/* -------------------------------------------------------------------------- */

function makeChasmPuffTexture(seed: number, size = 256): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size / 2;
  const ctx = canvas.getContext("2d")!;
  const r = rng(seed);
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  for (let i = 0; i < 34; i++) {
    const px = canvas.width * (0.16 + 0.68 * r());
    const arch = Math.sin(((px / canvas.width - 0.16) / 0.68) * Math.PI);
    const py = canvas.height * (0.64 - arch * 0.28 * r());
    const pr = canvas.height * (0.16 + 0.22 * r() * (0.45 + arch * 0.55));
    const g = ctx.createRadialGradient(px, py, 0, px, py, pr);
    g.addColorStop(0, "rgba(255, 248, 244, 0.44)");
    g.addColorStop(0.55, "rgba(224, 228, 246, 0.20)");
    g.addColorStop(1, "rgba(195, 212, 238, 0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.globalCompositeOperation = "source-atop";
  const under = ctx.createLinearGradient(0, canvas.height * 0.25, 0, canvas.height);
  under.addColorStop(0, "rgba(255, 242, 232, 0)");
  under.addColorStop(0.55, "rgba(155, 178, 218, 0.48)");
  under.addColorStop(1, "rgba(122, 150, 200, 0.78)");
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

  // Billowing sunlit cloud sea filling the deep chasm well below the bridge
  const deepCount = quality === "high" ? 28 : 15;
  for (let i = 0; i < deepCount; i++) {
    const z = -22 + r() * 20;
    const y = -2.4 - r() * 4.5 + z * 0.04;
    const tint = r() > 0.45 ? "#f4e6ef" : "#cddcf3";
    add(-13 + r() * 30, y, z, 6.2 + r() * 8.5, 0.34 + r() * 0.24, 0.08 + r() * 0.1, 34, tint);
  }

  // Warm peach-tinted mist layer tucked under the robotic bridge
  const midCount = quality === "high" ? 9 : 5;
  for (let i = 0; i < midCount; i++) {
    const z = -4.5 + r() * 4.0;
    add(-1.2 + r() * 4.8, -2.0 - r() * 1.6, z, 3.2 + r() * 3.6, 0.24 + r() * 0.18, 0.12 + r() * 0.08, 16, "#f7e7e0");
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
/*  Futuristic Reflective Glass Skyline & Elevated Curved Skyway               */
/* -------------------------------------------------------------------------- */

function makeWindowEmissiveTex(): THREE.CanvasTexture {
  const w = 128;
  const h = 512;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, w, h);
  const r = rng(404);
  for (let y = 6; y < h; y += 9) {
    for (let x = 4; x < w; x += 8) {
      const v = r();
      if (v > 0.58) {
        const a = 0.26 + (v - 0.58) * 1.7;
        ctx.fillStyle = `rgba(255, ${212 + Math.floor(r() * 32)}, ${168 + Math.floor(r() * 52)}, ${a.toFixed(2)})`;
        ctx.fillRect(x, y, 5, 4);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeArchitecturalGlassTex(): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createLinearGradient(0, h, 0, 0);
  g.addColorStop(0, "#4c5c82");
  g.addColorStop(0.45, "#7489b3");
  g.addColorStop(0.82, "#b5c5e0");
  g.addColorStop(1, "#e8d8dc");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = "rgba(28, 38, 64, 0.42)";
  for (let x = 0; x < w; x += 10) ctx.fillRect(x, 0, 1.5, h);
  for (let y = 0; y < h; y += 9) ctx.fillRect(0, y, w, 1);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function createCity(quality: "high" | "low") {
  const group = new THREE.Group();
  group.name = "futuristic-city";

  const winTex = makeWindowEmissiveTex();
  const glassTex = makeArchitecturalGlassTex();

  // Deeper slate-sapphire glass values so towers read crisply against the golden-peach sunrise!
  const glassLight = new THREE.MeshPhysicalMaterial({
    map: glassTex,
    color: new THREE.Color("#9fb4d8"),
    metalness: 0.65,
    roughness: 0.16,
    clearcoat: 0.85,
    clearcoatRoughness: 0.14,
    emissive: new THREE.Color("#ffcf98"),
    emissiveMap: winTex,
    emissiveIntensity: 0.48,
    envMapIntensity: 1.2,
  });

  const glassCool = glassLight.clone();
  glassCool.color = new THREE.Color("#7c91ba");
  glassCool.metalness = 0.72;

  const whiteTrim = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color("#e8edf5"),
    roughness: 0.28,
    metalness: 0.15,
    clearcoat: 0.55,
  });

  const cyanRibbon = new THREE.MeshBasicMaterial({
    color: new THREE.Color("#72e4ff"),
  });

  const warmBeacon = new THREE.MeshBasicMaterial({
    color: new THREE.Color("#ffdca8"),
  });

  const r = rng(2026);
  // Proportioned gracefully below the top-right header controls with warm sunrise distance depth
  const baseY = -30;
  const centerX = 116;
  const cityZ = -275;

  const addSpireTower = (x: number, z: number, radius: number, height: number, sides: number, mat: THREE.Material) => {
    const g = new THREE.CylinderGeometry(radius * 0.15, radius, height, sides);
    const uv = g.getAttribute("uv") as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * (radius / 3.0), uv.getY(i) * (height / 24));
    }
    const m = new THREE.Mesh(g, mat);
    m.position.set(x, baseY + height * 0.5, z);
    group.add(m);

    const needleH = height * 0.25;
    const needle = new THREE.Mesh(new THREE.CylinderGeometry(0.18, radius * 0.14, needleH, 8), whiteTrim);
    needle.position.set(x, baseY + height + needleH * 0.5, z);
    group.add(needle);

    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.65, 10, 8), cyanRibbon);
    tip.position.set(x, baseY + height + needleH, z);
    group.add(tip);
  };

  const addSteppedTower = (x: number, z: number, wd: number, ht: number, mat: THREE.Material) => {
    const tiers = 2 + Math.floor(r() * 2);
    let curY = baseY;
    for (let t = 0; t < tiers; t++) {
      const frac = 1 - t * 0.24;
      const tierH = ht * (t === 0 ? 0.58 : t === 1 ? 0.28 : 0.18);
      const geo = new THREE.BoxGeometry(wd * frac, tierH, wd * frac * (0.72 + r() * 0.35));
      const uv = geo.getAttribute("uv") as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, uv.getX(i) * (wd * frac / 5.5), uv.getY(i) * (tierH / 22));
      }
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, curY + tierH * 0.5, z);
      group.add(mesh);

      if (t === 0) {
        const rib = new THREE.Mesh(new THREE.BoxGeometry(wd * frac * 1.03, 0.38, wd * frac * 0.8), cyanRibbon);
        rib.position.set(x, curY + tierH - 0.4, z);
        group.add(rib);
      }
      curY += tierH;
    }
  };

  // Iconic centerpiece futuristic crystalline spire cluster (gracefully framed below header icons!)
  addSpireTower(centerX, cityZ - 8, 6.8, 66, 6, glassLight);
  addSpireTower(centerX - 15, cityZ + 12, 5.2, 50, 8, glassCool);
  addSpireTower(centerX + 16, cityZ + 6, 5.6, 54, 6, glassLight);
  addSteppedTower(centerX - 28, cityZ + 22, 8.8, 38, glassCool);
  addSteppedTower(centerX + 30, cityZ + 18, 9.6, 42, glassLight);

  const extraCount = quality === "high" ? 28 : 16;
  for (let i = 0; i < extraCount; i++) {
    const spread = (r() - 0.38) * 106;
    const x = centerX + spread;
    const z = cityZ - 35 + r() * 80;
    const distNorm = Math.min(1, Math.abs(x - centerX) / 68);
    const ht = 20 + (1 - distNorm * 0.65) * 30 * r();
    const mat = r() > 0.5 ? glassLight : glassCool;
    if (r() > 0.65) {
      addSpireTower(x, z, 2.8 + r() * 2.6, ht, 6, mat);
    } else {
      addSteppedTower(x, z, 5.0 + r() * 4.5, ht, mat);
    }
  }

  // Graceful elevated futuristic curved skyway sweeping out of the right plateau into the city
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(centerX - 66, baseY + 25.5, cityZ + 135),
    new THREE.Vector3(centerX - 38, baseY + 24.0, cityZ + 96),
    new THREE.Vector3(centerX - 8, baseY + 22.8, cityZ + 58),
    new THREE.Vector3(centerX + 24, baseY + 23.4, cityZ + 20),
    new THREE.Vector3(centerX + 62, baseY + 25.0, cityZ - 26),
  ]);
  const deckGeo = new THREE.TubeGeometry(curve, 72, 1.85, 10, false);
  const deck = new THREE.Mesh(deckGeo, whiteTrim);
  deck.scale.y = 0.34;
  group.add(deck);

  const railCurveL = new THREE.CatmullRomCurve3(
    curve.getPoints(36).map((p) => p.clone().add(new THREE.Vector3(-1.3, 0.72, 0))),
  );
  const railCurveR = new THREE.CatmullRomCurve3(
    curve.getPoints(36).map((p) => p.clone().add(new THREE.Vector3(1.3, 0.72, 0))),
  );
  group.add(new THREE.Mesh(new THREE.TubeGeometry(railCurveL, 64, 0.24, 6, false), cyanRibbon));
  group.add(new THREE.Mesh(new THREE.TubeGeometry(railCurveR, 64, 0.22, 6, false), warmBeacon));

  return { group, textures: [winTex, glassTex] };
}
