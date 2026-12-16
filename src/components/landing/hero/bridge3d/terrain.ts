import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { fbm, noise3, rng } from "./noise";

/* -------------------------------------------------------------------------- */
/*  Photorealistic Floating Rocky Cliffs & Multi-Species Botanical Ecosystem   */
/*                                                                            */
/*  Combines:                                                                  */
/*   1. Smoothly normal- & tangent-mapped structural granite cliff plateaus    */
/*      (using Poly Haven 1K cliff_side & dark_rock_02 PBR maps + tangents)   */
/*   2. Real laser-scanned 3D photogrammetry cliff walls (rock_face_01) and    */
/*      6 distinct mossy photogrammetry boulders (rock_moss_set_01) replacing  */
/*      all low-poly procedural icosahedrons                                   */
/*   3. Multi-species 3D botanical scans (shrub_03, fern_02, grass_bermuda_01, */
/*      celandine_01) extracted as centered individual specimens with baked    */
/*      AO/roughness/normal maps and gentle wind sway.                         */
/* -------------------------------------------------------------------------- */

export interface CliffConfig {
  rimX: number;
  outerX: number;
  zMin: number;
  zMax: number;
  depth: number;
  gapDir: 1 | -1;
  rimRetreat: number;
  seed: number;
}

export const LEFT_CLIFF: CliffConfig = {
  rimX: -0.85,
  outerX: -10.8,
  zMin: -2.4,
  zMax: 1.88,
  depth: 9.8,
  gapDir: 1,
  rimRetreat: 2.45,
  seed: 3.1,
};

export const RIGHT_CLIFF: CliffConfig = {
  rimX: 2.52,
  outerX: 11.6,
  zMin: -2.5,
  zMax: 1.94,
  depth: 9.8,
  gapDir: -1,
  rimRetreat: 2.9,
  seed: 8.7,
};

function buildSolidCliffGeometry(cfg: CliffConfig): THREE.BufferGeometry {
  const segU = 112;
  const segV = 44;
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const halfZBase = (cfg.zMax - cfg.zMin) * 0.5;
  const centerZBase = (cfg.zMax + cfg.zMin) * 0.5;
  const widthBase = Math.abs(cfg.rimX - cfg.outerX);

  const ringPoint = (uFrac: number, vFrac: number) => {
    const theta = uFrac * Math.PI * 2;
    const cx = Math.cos(theta);
    const sz = -Math.sin(theta);

    const exp = 0.76;
    const sx = Math.sign(cx) * Math.pow(Math.abs(cx), exp);
    const sZ = Math.sign(sz) * Math.pow(Math.abs(sz), exp);

    const rimXAtV = cfg.rimX - cfg.gapDir * (Math.pow(vFrac, 1.12) * cfg.rimRetreat);
    const outerXAtV = cfg.outerX + cfg.gapDir * (Math.pow(vFrac, 1.35) * widthBase * 0.34);
    const minX = Math.min(rimXAtV, outerXAtV);
    const maxX = Math.max(rimXAtV, outerXAtV);
    const midX = (minX + maxX) * 0.5;
    const halfX = Math.max(0.4, (maxX - minX) * 0.5);
    const halfZ = Math.max(0.4, halfZBase * (1 - Math.pow(vFrac, 1.38) * 0.6));

    let x = midX + sx * halfX;
    let z = centerZBase + sZ * halfZ;
    const y = -vFrac * cfg.depth;

    // Smooth organic geological strata (avoiding harsh step quantization that causes blocky facets)
    const edgeCalm = vFrac < 0.045 ? vFrac / 0.045 : 1.0;
    const bottomPinch = 1.0 - Math.pow(vFrac, 3.0) * 0.5;
    const strataWave = Math.sin(y * 2.4 + fbm(x * 0.35 + cfg.seed, y * 0.4, z * 0.35, 3) * 2.2) * 0.14;
    const crag = fbm(x * 0.65 + cfg.seed * 1.7, y * 0.58, z * 0.65, 4);
    const micro = fbm(x * 1.45 + cfg.seed, y * 1.1, z * 1.45, 3) * 0.14;
    const disp = (crag * 0.42 + strataWave + micro) * edgeCalm * bottomPinch;

    const onGapSide = cx * cfg.gapDir > 0.35;
    const radialScale = onGapSide ? 0.48 : 1.0;
    x += cx * disp * radialScale;
    z += sz * disp * 0.78;

    const yOff = vFrac > 0.035 && vFrac < 0.96 ? fbm(x * 0.85, y * 1.2 + cfg.seed, z * 0.85, 3) * 0.11 : 0;
    return { x, y: y + yOff, z };
  };

  const cDeep = new THREE.Color("#484d56");
  const cGranite = new THREE.Color("#797c82");
  const cWarm = new THREE.Color("#8b837b");
  const cMoss = new THREE.Color("#4a6430");
  const tmp = new THREE.Color();

  for (let v = 0; v <= segV; v++) {
    const vFrac = v / segV;
    for (let u = 0; u <= segU; u++) {
      const uFrac = u / segU;
      const p = ringPoint(uFrac, vFrac);
      positions.push(p.x, p.y, p.z);
      uvs.push(p.x * 0.38 + p.z * 0.38, p.y * 0.42);

      const n = noise3(p.x * 0.75 + cfg.seed, p.y * 1.05, p.z * 0.75);
      tmp.copy(cDeep).lerp(cGranite, n);
      tmp.lerp(cWarm, Math.max(0, noise3(p.x * 0.35, p.y * 0.45 + cfg.seed, p.z * 0.35) - 0.48) * 0.55);
      tmp.multiplyScalar(1.0 - vFrac * 0.32);
      const mossBand = Math.max(0, 1 - Math.abs(p.y) / 0.62) * (0.4 + 0.6 * noise3(p.x * 1.7, cfg.seed, p.z * 1.7));
      tmp.lerp(cMoss, mossBand * 0.48);
      colors.push(tmp.r, tmp.g, tmp.b);
    }
  }

  const stride = segU + 1;
  for (let v = 0; v < segV; v++) {
    for (let u = 0; u < segU; u++) {
      const a = v * stride + u;
      const b = a + 1;
      const c = (v + 1) * stride + u;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const capStart = positions.length / 3;
  const capRings = 8;
  const centerX = (cfg.rimX + cfg.outerX) * 0.5;
  positions.push(centerX, 0, centerZBase);
  uvs.push(centerX * 0.48, centerZBase * 0.48);
  colors.push(0.46, 0.5, 0.38);

  for (let r = 1; r <= capRings; r++) {
    const rf = r / capRings;
    for (let u = 0; u <= segU; u++) {
      const rim = ringPoint(u / segU, 0);
      const x = THREE.MathUtils.lerp(centerX, rim.x, rf);
      const z = THREE.MathUtils.lerp(centerZBase, rim.z, rf);
      const awayFromPath = Math.min(1, Math.abs(z - 0.28) / 0.55);
      const y = r === capRings ? 0 : fbm(x * 1.4 + cfg.seed, 0.5, z * 1.4, 2) * 0.03 * awayFromPath;
      positions.push(x, y, z);
      uvs.push(x * 0.48, z * 0.48);
      const mossMix = Math.min(1, awayFromPath * (0.4 + 0.6 * noise3(x * 1.3, cfg.seed, z * 1.3)));
      tmp.copy(cGranite).lerp(cMoss, mossMix * 0.62);
      // Weathered, darker rock lip so the plateau edge reads as broken stone rather than a smooth disc rim
      if (rf > 0.8) {
        const lip = (rf - 0.8) / 0.2;
        const grit = 0.55 + 0.45 * noise3(x * 4.1 + cfg.seed, 1.7, z * 4.1);
        tmp.lerp(cDeep, lip * 0.5 * grit);
      }
      colors.push(tmp.r, tmp.g, tmp.b);
    }
  }

  for (let u = 0; u < segU; u++) {
    indices.push(capStart, capStart + 1 + u, capStart + 1 + u + 1);
  }
  for (let r = 1; r < capRings; r++) {
    const row0 = capStart + 1 + (r - 1) * stride;
    const row1 = capStart + 1 + r * stride;
    for (let u = 0; u < segU; u++) {
      indices.push(row0 + u, row1 + u, row0 + u + 1, row0 + u + 1, row1 + u, row1 + u + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeTangents();
  return geo;
}

/** Extracts individual centered Mesh prototypes from a multi-node Poly Haven GLTF asset. */
function extractCenteredVariants(
  root: THREE.Object3D,
  opts: { isFoliage?: boolean; windUniform?: { value: number }; tint?: THREE.Color } = {},
): THREE.Mesh[] {
  const variants: THREE.Mesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const clone = m.clone();
    clone.position.set(0, 0, 0);
    clone.rotation.set(0, 0, 0);
    clone.scale.set(1, 1, 1);
    clone.castShadow = true;
    clone.receiveShadow = true;

    const origMat = m.material as THREE.MeshStandardMaterial;
    if (origMat && origMat.isMeshStandardMaterial) {
      const mat = origMat.clone();
      if (opts.tint) mat.color.multiply(opts.tint);
      if (opts.isFoliage) {
        mat.side = THREE.DoubleSide;
        mat.alphaTest = 0.36;
        mat.transparent = false;
        mat.roughness = Math.min(0.88, Math.max(0.55, mat.roughness));
        if (opts.windUniform) {
          const uWind = opts.windUniform;
          mat.customProgramCacheKey = () => `sb-foliage-wind-${mat.name || "leaf"}`;
          mat.onBeforeCompile = (shader) => {
            shader.uniforms.uWind = uWind;
            shader.vertexShader = shader.vertexShader
              .replace("#include <common>", "#include <common>\nuniform float uWind;")
              .replace(
                "#include <begin_vertex>",
                `#include <begin_vertex>
                 float hFactor = clamp(position.y * 2.4, 0.0, 1.0);
                 vec3 wOrigin = vec3(modelMatrix[3][0], modelMatrix[3][1], modelMatrix[3][2]);
                 float breeze = sin(uWind * 1.45 + wOrigin.x * 1.7 + wOrigin.z * 1.3) * 0.65
                              + sin(uWind * 2.65 + wOrigin.x * 3.1) * 0.35;
                 transformed.x += breeze * 0.022 * hFactor * hFactor;
                 transformed.z += breeze * 0.012 * hFactor * hFactor;`,
              );
          };
        }
      } else {
        // Photogrammetry rock & moss: rich micro-normal depth + baked AO
        mat.normalScale.set(1.35, 1.35);
        mat.aoMapIntensity = 1.15;
        mat.envMapIntensity = 0.75;
      }
      clone.material = mat;
    }
    variants.push(clone);
  });
  return variants;
}

export interface TerrainHandle {
  group: THREE.Group;
  ready: Promise<void>;
  update: (time: number) => void;
  textures: THREE.Texture[];
}

export function createTerrain(quality: "high" | "low", pathZ: number, onUpdate?: () => void): TerrainHandle {
  const group = new THREE.Group();
  group.name = "photogrammetry-cliffs-and-botanicals";

  const texLoader = new THREE.TextureLoader();
  const loadTile = (url: string, srgb: boolean) => {
    const t = texLoader.load(url);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = quality === "high" ? 8 : 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };

  const cliffDiff = loadTile("/textures/hero/cliff_diff.jpg", true);
  const cliffNor = loadTile("/textures/hero/cliff_nor.jpg", false);
  const cliffRough = loadTile("/textures/hero/cliff_rough.jpg", false);
  const rockDiff = loadTile("/textures/hero/rock_diff.jpg", true);
  const rockNor = loadTile("/textures/hero/rock_nor.jpg", false);
  const rockRough = loadTile("/textures/hero/rock_rough.jpg", false);

  const cliffMat = new THREE.MeshStandardMaterial({
    map: cliffDiff,
    normalMap: cliffNor,
    normalScale: new THREE.Vector2(1.55, 1.55),
    roughnessMap: cliffRough,
    roughness: 0.9,
    metalness: 0.04,
    vertexColors: true,
    color: new THREE.Color("#a8acb4"),
    envMapIntensity: 0.8,
  });

  // Structural cliff cores (smooth tangent-mapped granite, zero low-poly icosahedron balls!)
  for (const cfg of [LEFT_CLIFF, RIGHT_CLIFF]) {
    const mesh = new THREE.Mesh(buildSolidCliffGeometry(cfg), cliffMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  /* ------------------ curved tapered forest-meadow grass ------------------ */
  const bladeGeo = new THREE.BufferGeometry();
  bladeGeo.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      [
        -0.013, 0.0, 0.0, 0.013, 0.0, 0.0, -0.009, 0.36, 0.014,
        0.013, 0.0, 0.0, 0.009, 0.36, 0.014, -0.009, 0.36, 0.014,
        -0.009, 0.36, 0.014, 0.009, 0.36, 0.014, -0.005, 0.72, 0.05,
        0.009, 0.36, 0.014, 0.005, 0.72, 0.05, -0.005, 0.72, 0.05,
        -0.005, 0.72, 0.05, 0.005, 0.72, 0.05, 0.0, 1.0, 0.11,
      ],
      3,
    ),
  );
  bladeGeo.setAttribute(
    "uv",
    new THREE.Float32BufferAttribute(
      [
        0, 0, 1, 0, 0, 0.36, 1, 0, 1, 0.36, 0, 0.36,
        0, 0.36, 1, 0.36, 0, 0.72, 1, 0.36, 1, 0.72, 0, 0.72,
        0, 0.72, 1, 0.72, 0.5, 1,
      ],
      2,
    ),
  );
  bladeGeo.computeVertexNormals();
  const bPos = bladeGeo.getAttribute("position");
  const bladeCol = new Float32Array(bPos.count * 3);
  const gRoot = new THREE.Color("#213417");
  const gTip = new THREE.Color("#5f7833");
  const gt = new THREE.Color();
  for (let i = 0; i < bPos.count; i++) {
    gt.copy(gRoot).lerp(gTip, Math.pow(bPos.getY(i), 0.75));
    bladeCol[i * 3] = gt.r;
    bladeCol[i * 3 + 1] = gt.g;
    bladeCol[i * 3 + 2] = gt.b;
  }
  bladeGeo.setAttribute("color", new THREE.BufferAttribute(bladeCol, 3));

  const windUniform = { value: 0 };
  const grassMat = new THREE.MeshStandardMaterial({
    color: "#ffffff",
    roughness: 0.84,
    metalness: 0.02,
    side: THREE.DoubleSide,
    vertexColors: true,
  });
  grassMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWind = windUniform;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uWind;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
         #ifdef USE_INSTANCING
           vec2 wp = vec2(instanceMatrix[3].x, instanceMatrix[3].z);
           float gust = sin(uWind * 1.45 + wp.x * 1.4 + wp.y * 1.1) * 0.65 + sin(uWind * 2.55 + wp.x * 2.8) * 0.35;
           transformed.x += gust * 0.065 * uv.y * uv.y;
           transformed.z += gust * 0.03 * uv.y * uv.y;
         #endif`,
      );
  };

  const grassCount = quality === "high" ? 5200 : 2200;
  const grass = new THREE.InstancedMesh(bladeGeo, grassMat, grassCount);
  grass.receiveShadow = true;
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const v = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const col = new THREE.Color();
  const rg = rng(303);
  let gi = 0;

  const scatterGrass = (cfg: CliffConfig, target: number) => {
    const minX = Math.min(cfg.rimX, cfg.outerX) + 0.14;
    const maxX = Math.max(cfg.rimX, cfg.outerX) - 0.14;
    let tries = 0;
    while (target > 0 && gi < grassCount && tries < 36000) {
      tries++;
      const x = THREE.MathUtils.lerp(minX, maxX, Math.pow(rg(), cfg.gapDir > 0 ? 0.58 : 1.65));
      const zBias = rg() > 0.28 ? 0.52 + rg() * 0.45 : rg();
      const z = THREE.MathUtils.lerp(cfg.zMin + 0.32, cfg.zMax - 0.28, zBias);
      if (Math.abs(z - pathZ) < 0.36) continue;
      const dx = (x - (cfg.rimX + cfg.outerX) * 0.5) / (Math.abs(cfg.rimX - cfg.outerX) * 0.5);
      const dz = (z - (cfg.zMin + cfg.zMax) * 0.5) / ((cfg.zMax - cfg.zMin) * 0.5);
      if (Math.pow(Math.abs(dx), 2.2) + Math.pow(Math.abs(dz), 2.2) > 0.9) continue;

      const h = 0.09 + rg() * 0.18;
      e.set((rg() - 0.5) * 0.32, rg() * Math.PI * 2, (rg() - 0.5) * 0.32);
      q.setFromEuler(e);
      v.set(x, -0.01, z);
      sc.set(0.85 + rg() * 0.5, h, 0.85 + rg() * 0.5);
      m4.compose(v, q, sc);
      grass.setMatrixAt(gi, m4);
      col.setHSL(0.24 + rg() * 0.055, 0.36 + rg() * 0.16, 0.4 + rg() * 0.2);
      grass.setColorAt(gi, col);
      gi++;
      target--;
    }
  };
  scatterGrass(LEFT_CLIFF, Math.floor(grassCount * 0.55));
  scatterGrass(RIGHT_CLIFF, Math.floor(grassCount * 0.45));
  grass.count = gi;
  group.add(grass);

  /* ======================================================================== */
  /*  REAL PHOTOGRAMMETRY 3D ROCKS, MOSSY BOULDERS & MULTI-SPECIES PLANTS     */
  /* ======================================================================== */
  const gltfLoader = new GLTFLoader();
  const safeLoad = (url: string) =>
    gltfLoader.loadAsync(url).catch(() => null);

  const ready = Promise.all([
    // 1. Laser-scanned vertical cliff rock faces (rock_face_01) cladding the full visible front & chasm cliff walls
    safeLoad("/models/nature/rock_face_01/rock_face_01_1k.gltf").then((gltf) => {
      if (!gltf) return;
      const faces = extractCenteredVariants(gltf.scene, { tint: new THREE.Color("#96989d") });
      if (!faces.length) return;
      const proto = faces[0];

      // Positioned in front of the recessed structural core (zMax = 1.88..1.94) so real laser-scanned
      // fractured granite spans from y = -3.8 up to the top grass lip (y ~ 0.0) without showing a smooth drum!
      const wallPlacements: [number, number, number, number, number, number, number, number, number][] = [
        // Left cliff camera-facing & chasm-facing granite slabs
        [-2.75, -3.52, 2.24, 1.04, 1.04, 0.98, 0.03, 0.14, -0.02],
        [-5.35, -3.65, 2.38, 1.24, 1.12, 1.04, 0.02, 0.06, 0.02],
        [-1.36, -3.48, 1.42, 0.76, 1.0, 0.78, 0.04, 0.96, -0.05],
        [-3.95, -5.25, 2.55, 1.28, 1.16, 1.05, 0.08, 0.12, -0.03],
        // Right cliff camera-facing & outer chasm granite slabs (clear of forearm tunnel at x=2.3..3.8, y<-0.3)
        [5.05, -3.55, 2.30, -1.08, 1.06, 0.98, 0.03, -0.14, 0.03],
        [7.45, -3.72, 2.42, -1.26, 1.14, 1.04, 0.02, -0.05, -0.02],
        [5.65, -5.30, 2.58, -1.24, 1.15, 1.05, 0.08, -0.10, 0.03],
      ];

      for (const [x, y, z, sx, sy, sz, rx, ry, rz] of wallPlacements) {
        const inst = proto.clone();
        inst.position.set(x, y, z);
        inst.scale.set(sx, sy, sz);
        inst.rotation.set(rx, ry, rz);
        group.add(inst);
      }
      onUpdate?.();
    }),

    // 2. Six distinct laser-scanned mossy photogrammetry boulders cladding the upper ledges & cliff shoulders
    safeLoad("/models/nature/rock_moss_set_01/rock_moss_set_01_1k.gltf").then((gltf) => {
      if (!gltf) return;
      const rocks = extractCenteredVariants(gltf.scene, { tint: new THREE.Color("#8e9296") });
      if (!rocks.length) return;

      const boulderPlacements: [number, number, number, number, number, number, number, number][] = [
        // Left cliff upper granite ledges & mossy shoulder outcrops (breaking up the entire front cliff face)
        [0, -4.75, -0.52, 1.72, 1.18, 0.35, 0.06, -0.04],
        [1, -3.15, -0.56, 1.66, 0.96, 1.45, 0.05, -0.05],
        [3, -1.78, -0.60, 1.48, 0.76, 2.35, 0.04, -0.06],
        [2, -4.05, -1.55, 2.02, 1.24, 0.92, 0.14, -0.04],
        [4, -2.38, -1.62, 1.88, 1.08, 2.05, 0.12, -0.05],
        [5, -5.85, -0.44, 1.88, 1.32, 2.9, 0.05, 0.03],
        [0, -3.55, -2.55, 2.12, 1.18, 3.8, 0.18, -0.03],
        [5, -2.35, -0.46, -1.35, 0.78, 4.1, -0.04, 0.02],
        // Right cliff granite ledges & shoulder outcrops (kept clear of wrist gimbal & forearm emergence!)
        [1, 4.35, -0.52, 1.66, 0.96, 3.65, 0.05, 0.05],
        [4, 5.75, -0.46, 1.78, 1.22, 1.15, 0.06, 0.04],
        [0, 5.15, -1.52, 1.98, 1.22, 2.4, 0.14, 0.05],
        [2, 6.45, -1.65, 2.08, 1.28, 0.55, 0.12, 0.04],
        [5, 4.75, -2.48, 2.08, 1.16, 4.4, 0.16, 0.04],
        [3, 4.35, -0.44, -1.38, 0.78, 0.7, -0.04, 0.02],
      ];

      for (const [idx, x, y, z, s, ry, rx, rz] of boulderPlacements) {
        const inst = rocks[idx % rocks.length].clone();
        inst.position.set(x, y, z);
        inst.scale.setScalar(s);
        inst.rotation.set(rx, ry, rz);
        group.add(inst);
      }

      // Small half-buried craggy rim stones along the camera-facing lip and chasm edge (kept off the walking path)
      const rRim = rng(4417);
      const rimStones: [number, number][] = [];
      for (let i = 0; i < (quality === "high" ? 16 : 9); i++) rimStones.push([-5.6 + i * 0.32 + rRim() * 0.18, 1.62 + rRim() * 0.24]);
      for (let i = 0; i < (quality === "high" ? 12 : 7); i++) rimStones.push([3.05 + i * 0.34 + rRim() * 0.18, 1.68 + rRim() * 0.24]);
      for (const z of [-1.7, -1.25, -0.82, 0.95, 1.38, 1.72]) {
        rimStones.push([-0.96 - rRim() * 0.14, z]);
        rimStones.push([2.66 + rRim() * 0.14, z]);
      }
      rimStones.forEach(([x, z], i) => {
        if (Math.abs(z - pathZ) < 0.56 && (x > -1.35 && x < 3.05)) return;
        const inst = rocks[(i * 5 + 1) % rocks.length].clone();
        const s = 0.14 + rRim() * 0.16;
        inst.position.set(x, -0.08 - rRim() * 0.06, z);
        inst.scale.setScalar(s);
        inst.rotation.set((rRim() - 0.5) * 0.45, rRim() * Math.PI * 2, (rRim() - 0.5) * 0.45);
        group.add(inst);
      });
      onUpdate?.();
    }),

    // 3. Real 3D woody green shrubs (lush multi-height clusters seated cleanly above rock shoulders)
    safeLoad("/models/nature/shrub_03/shrub_03_1k.gltf").then((gltf) => {
      if (!gltf) return;
      const shrubs = extractCenteredVariants(gltf.scene, {
        isFoliage: true,
        windUniform,
        tint: new THREE.Color("#a6bf92"),
      });
      if (!shrubs.length) return;

      const placements: [number, number, number, number, number, number][] = [
        [-4.95, 0.18, 1.75, 2.65, 0.4, 0],
        [-4.15, 0.14, 1.62, 2.35, 1.9, 1],
        [-3.25, 0.08, 1.52, 2.05, 3.4, 2],
        [-2.35, 0.04, 1.36, 1.85, 5.0, 3],
        [-1.55, 0.02, 1.18, 1.55, 2.2, 1],
        [-3.85, 0.04, -1.22, 2.15, 1.1, 0],
        [-2.05, 0.02, -1.05, 1.75, 4.3, 2],
        [3.65, 0.04, 1.38, 1.75, 2.7, 1],
        [4.45, 0.12, 1.62, 2.25, 0.8, 0],
        [5.35, 0.16, 1.78, 2.55, 4.1, 2],
        [3.85, 0.04, -1.16, 1.85, 5.4, 3],
        [5.05, 0.06, -1.34, 2.15, 1.6, 1],
      ];

      const list = quality === "high" ? placements : placements.slice(0, 8);
      for (const [x, y, z, s, ry, vi] of list) {
        const inst = shrubs[vi % shrubs.length].clone();
        inst.position.set(x, y, z);
        inst.scale.setScalar(s);
        inst.rotation.y = ry;
        group.add(inst);
      }
      onUpdate?.();
    }),

    // 4. Individual centered 3D forest ferns (lush layered botanical fronds)
    safeLoad("/models/foliage/fern_02_1k.gltf").then((gltf) => {
      if (!gltf) return;
      const ferns = extractCenteredVariants(gltf.scene, {
        isFoliage: true,
        windUniform,
        tint: new THREE.Color("#9db587"),
      });
      if (!ferns.length) return;

      const placements: [number, number, number, number, number, number][] = [
        [-4.55, 0.22, 1.86, 1.75, 0.6, 0],
        [-3.65, 0.16, 1.70, 1.52, 2.1, 1],
        [-2.75, 0.10, 1.56, 1.36, 3.8, 2],
        [-1.85, 0.05, 1.28, 1.18, 5.1, 3],
        [-1.22, 0.01, 0.98, 0.98, 1.4, 2],
        [-1.36, 0.01, -0.82, 1.12, 4.5, 1],
        [-2.65, 0.04, -1.15, 1.38, 2.6, 0],
        [3.32, 0.02, 1.22, 1.08, 3.2, 2],
        [4.05, 0.10, 1.52, 1.38, 1.5, 1],
        [4.95, 0.18, 1.72, 1.65, 4.9, 0],
        [3.42, 0.02, -0.92, 1.12, 0.7, 3],
        [4.55, 0.05, -1.24, 1.38, 2.8, 1],
      ];

      const list = quality === "high" ? placements : placements.slice(0, 8);
      for (const [x, y, z, s, ry, vi] of list) {
        const inst = ferns[vi % ferns.length].clone();
        inst.position.set(x, y, z);
        inst.scale.setScalar(s);
        inst.rotation.y = ry;
        group.add(inst);
      }
      onUpdate?.();
    }),

    // 5. Real 3D flowering wild plants (celandine_01) & botanical grass tufts (grass_bermuda_01)
    safeLoad("/models/nature/celandine_01/celandine_01_1k.gltf").then((gltf) => {
      if (!gltf) return;
      const blooms = extractCenteredVariants(gltf.scene, {
        isFoliage: true,
        windUniform,
        tint: new THREE.Color("#f5e6ee"),
      });
      if (!blooms.length) return;

      const spots: [number, number, number, number, number, number][] = [
        [-4.25, 0.22, 1.90, 2.05, 0.8, 2],
        [-3.45, 0.16, 1.75, 1.85, 2.4, 3],
        [-2.55, 0.08, 1.58, 1.65, 4.1, 0],
        [-1.65, 0.03, 1.32, 1.45, 1.3, 1],
        [-4.85, 0.25, 1.98, 2.15, 3.5, 2],
        [3.68, 0.04, 1.44, 1.55, 2.9, 3],
        [4.48, 0.14, 1.68, 1.85, 0.6, 2],
        [5.18, 0.18, 1.84, 1.95, 4.7, 1],
      ];

      const list = quality === "high" ? spots : spots.slice(0, 5);
      for (const [x, y, z, s, ry, vi] of list) {
        const inst = blooms[vi % blooms.length].clone();
        inst.position.set(x, y, z);
        inst.scale.setScalar(s);
        inst.rotation.y = ry;
        group.add(inst);
      }
      onUpdate?.();
    }),

    safeLoad("/models/nature/grass_bermuda_01/grass_bermuda_01_1k.gltf").then((gltf) => {
      if (!gltf) return;
      const tufts = extractCenteredVariants(gltf.scene, {
        isFoliage: true,
        windUniform,
        tint: new THREE.Color("#96b27e"),
      }).filter((m) => (m.geometry.getAttribute("position")?.count ?? 0) >= 90);
      if (!tufts.length) return;

      const rTuft = rng(919);
      const count = quality === "high" ? 32 : 16;
      for (let i = 0; i < count; i++) {
        const isLeft = i < count * 0.56;
        const x = isLeft ? -1.1 - rTuft() * 4.2 : 2.85 + rTuft() * 3.4;
        const z = rTuft() > 0.3 ? 0.8 + rTuft() * 1.05 : -0.65 - rTuft() * 0.9;
        const inst = tufts[i % tufts.length].clone();
        inst.position.set(x, 0.0, z);
        inst.scale.setScalar(1.55 + rTuft() * 0.95);
        inst.rotation.y = rTuft() * Math.PI * 2;
        group.add(inst);
      }
      onUpdate?.();
    }),
  ]).then(() => {});

  const update = (time: number) => {
    windUniform.value = time;
  };

  return {
    group,
    ready,
    update,
    textures: [cliffDiff, cliffNor, cliffRough, rockDiff, rockNor, rockRough],
  };
}
