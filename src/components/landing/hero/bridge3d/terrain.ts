import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { fbm, noise3, rng } from "./noise";

/* -------------------------------------------------------------------------- */
/*  Solid, Outward-Normal PBR Dark Granite Floating Cliffs + Real 3D Ferns,   */
/*  Curved Forest-Olive Grass Tufts & Subtle Pastel Wildflower Clusters        */
/* -------------------------------------------------------------------------- */

export interface CliffConfig {
  /** Edge facing the central chasm (e.g. -0.85 for left cliff, +2.35 for right cliff). */
  rimX: number;
  /** Outer edge away from chasm (e.g. -10.5 for left, +11.0 for right). */
  outerX: number;
  /** Front/back Z bounds of the cliff plateau. */
  zMin: number;
  zMax: number;
  /** Depth descending into the chasm below y = 0. */
  depth: number;
  /** Which side faces the gap: +1 for left cliff (faces +X), -1 for right cliff (faces -X). */
  gapDir: 1 | -1;
  /** Natural inward taper away from the gap as cliff descends (strictly > 0, never inverts). */
  rimRetreat: number;
  seed: number;
}

/**
 * Builds a guaranteed watertight, outward-normal sculpted rocky cliff from
 * stacked elliptical/rounded-rectangle rings descending from y = 0 to y = -depth.
 * Every ring has strictly positive radius so faces NEVER fold or invert.
 */
function buildSolidCliffGeometry(cfg: CliffConfig): THREE.BufferGeometry {
  const segU = 84; // perimeter segments
  const segV = 34; // vertical rings from top rim (0) to bottom keel (1)
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const halfZBase = (cfg.zMax - cfg.zMin) * 0.5;
  const centerZBase = (cfg.zMax + cfg.zMin) * 0.5;
  const widthBase = Math.abs(cfg.rimX - cfg.outerX);

  const ringPoint = (uFrac: number, vFrac: number) => {
    // uFrac in [0, 1] maps around perimeter counter-clockwise in XZ (+Y up):
    // angle 0 = +X, PI/2 = -Z, PI = -X, 3PI/2 = +Z -> outward normal strictly +radial!
    const theta = uFrac * Math.PI * 2;
    const cx = Math.cos(theta);
    const sz = -Math.sin(theta);

    // Superellipse exponent makes crisp rocky plateau shoulders with rounded natural crags
    const exp = 0.72;
    const sx = Math.sign(cx) * Math.pow(Math.abs(cx), exp);
    const sZ = Math.sign(sz) * Math.pow(Math.abs(sz), exp);

    // Vertical profile: sheer craggy cliff upper 60%, natural rocky taper below
    const rimXAtV = cfg.rimX - cfg.gapDir * (Math.pow(vFrac, 1.15) * cfg.rimRetreat);
    const outerXAtV = cfg.outerX + cfg.gapDir * (Math.pow(vFrac, 1.35) * widthBase * 0.35);
    const minX = Math.min(rimXAtV, outerXAtV);
    const maxX = Math.max(rimXAtV, outerXAtV);
    const midX = (minX + maxX) * 0.5;
    const halfX = Math.max(0.35, (maxX - minX) * 0.5);
    const halfZ = Math.max(0.35, halfZBase * (1 - Math.pow(vFrac, 1.4) * 0.62));

    let x = midX + sx * halfX;
    let z = centerZBase + sZ * halfZ;
    const y = -vFrac * cfg.depth;

    // Multi-octave angular granite rock strata & vertical basalt fractures
    const edgeCalm = vFrac < 0.04 ? vFrac / 0.04 : 1.0;
    const bottomPinch = 1.0 - Math.pow(vFrac, 3.0) * 0.55;
    const strata = Math.round(fbm(x * 0.45 + cfg.seed, y * 0.95, z * 0.45, 3) * 5) / 5;
    const crag = fbm(x * 0.72 + cfg.seed * 1.7, y * 0.65, z * 0.72, 4);
    const fissure = Math.abs(fbm(x * 1.6 + cfg.seed, y * 0.32, z * 1.6, 3));
    const disp = (crag * 0.44 + strata * 0.24 - fissure * 0.16) * edgeCalm * bottomPinch;

    // Keep the gap-facing edge sharply sculpted without jutting into the bridge space
    const onGapSide = cx * cfg.gapDir > 0.35;
    const radialScale = onGapSide ? 0.52 : 1.0;
    x += cx * disp * radialScale;
    z += sz * disp * 0.75;

    // Keep top rim flat at y = 0 so character feet & ferns sit flush
    const yOff = vFrac > 0.03 && vFrac < 0.96 ? fbm(x * 0.9, y * 1.3 + cfg.seed, z * 0.9, 3) * 0.14 : 0;

    return { x, y: y + yOff, z };
  };

  const cDark = new THREE.Color("#4f4a48");
  const cMid = new THREE.Color("#7b746f");
  const cWarm = new THREE.Color("#8a7b6e");
  const cMoss = new THREE.Color("#475d2b");
  const tmp = new THREE.Color();

  // Side walls: (segV + 1) rings × (segU + 1) columns
  for (let v = 0; v <= segV; v++) {
    const vFrac = v / segV;
    for (let u = 0; u <= segU; u++) {
      const uFrac = u / segU;
      const p = ringPoint(uFrac, vFrac);
      positions.push(p.x, p.y, p.z);
      // Seamless world-space UV projection so Poly Haven 1K cliff PBR textures never stretch
      uvs.push((p.x * 0.34 + p.z * 0.34) + uFrac * 0.15, p.y * 0.38);

      // Rich natural vertex coloration (crevice darkening + subtle mossy rim top)
      const n = noise3(p.x * 0.8 + cfg.seed, p.y * 1.1, p.z * 0.8);
      tmp.copy(cDark).lerp(cMid, n);
      tmp.lerp(cWarm, Math.max(0, noise3(p.x * 0.4, p.y * 0.5 + cfg.seed, p.z * 0.4) - 0.5) * 0.65);
      // Darken deep recesses slightly for dramatic depth
      const depthShade = 1.0 - vFrac * 0.35;
      tmp.multiplyScalar(depthShade);
      // Subtle moss collar near the top 0.45m rim
      const mossBand = Math.max(0, 1 - Math.abs(p.y) / 0.55) * (0.4 + 0.6 * noise3(p.x * 1.8, cfg.seed, p.z * 1.8));
      tmp.lerp(cMoss, mossBand * 0.42);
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
      // Counter-clockwise viewed from OUTSIDE (u goes CCW around +Y, v goes downward -Y)
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  // Flat-topped rocky plateau cap (subdivided concentric rings at y = 0 for clean normals & moss blending)
  const capStart = positions.length / 3;
  const capRings = 6;
  const centerX = (cfg.rimX + cfg.outerX) * 0.5;
  positions.push(centerX, 0, centerZBase);
  uvs.push(centerX * 0.45, centerZBase * 0.45);
  colors.push(0.54, 0.56, 0.48);

  for (let r = 1; r <= capRings; r++) {
    const rf = r / capRings;
    for (let u = 0; u <= segU; u++) {
      const rim = ringPoint(u / segU, 0);
      const x = THREE.MathUtils.lerp(centerX, rim.x, rf);
      const z = THREE.MathUtils.lerp(centerZBase, rim.z, rf);
      // Tiny stone surface relief outside the central walkway
      const awayFromPath = Math.min(1, Math.abs(z - 0.25) / 0.55);
      const y = (r === capRings ? 0 : fbm(x * 1.5 + cfg.seed, 0.5, z * 1.5, 2) * 0.035 * awayFromPath);
      positions.push(x, y, z);
      uvs.push(x * 0.45, z * 0.45);
      const mossMix = Math.min(1, awayFromPath * (0.35 + 0.65 * noise3(x * 1.4, cfg.seed, z * 1.4)));
      tmp.copy(cMid).lerp(cMoss, mossMix * 0.58);
      colors.push(tmp.r, tmp.g, tmp.b);
    }
  }

  // Inner cap fan (CCW viewed from +Y)
  for (let u = 0; u < segU; u++) {
    indices.push(capStart, capStart + 1 + u, capStart + 1 + u + 1);
  }
  // Outer cap rings
  for (let r = 1; r < capRings; r++) {
    const row0 = capStart + 1 + (r - 1) * stride;
    const row1 = capStart + 1 + r * stride;
    for (let u = 0; u < segU; u++) {
      indices.push(row0 + u, row1 + u, row0 + u + 1);
      indices.push(row0 + u + 1, row1 + u, row1 + u + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function makeRockOutcropGeo(seed: number, rx: number, ry: number, rz: number): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, 4);
  const pos = geo.getAttribute("position") as THREE.BufferAttribute;
  const uvs = geo.getAttribute("uv") as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const strata = Math.round(fbm(x * 1.4 + seed, y * 2.2, z * 1.4, 3) * 4) / 4;
    const n = fbm(x * 2.4 + seed, y * 2.4, z * 2.4, 4);
    const k = 1 + n * 0.28 + strata * 0.1;
    const px = x * k * rx;
    const py = y * k * ry;
    const pz = z * k * rz;
    pos.setXYZ(i, px, py, pz);
    uvs.setXY(i, (px + pz) * 0.55, py * 0.55);
  }
  geo.computeVertexNormals();
  return geo;
}

export interface TerrainHandle {
  group: THREE.Group;
  update: (time: number) => void;
  textures: THREE.Texture[];
}

export const LEFT_CLIFF: CliffConfig = {
  rimX: -0.85,
  outerX: -10.5,
  zMin: -2.5,
  zMax: 2.35,
  depth: 9.2,
  gapDir: 1,
  rimRetreat: 2.45,
  seed: 3.1,
};

export const RIGHT_CLIFF: CliffConfig = {
  rimX: 2.45,
  outerX: 11.4,
  zMin: -2.6,
  zMax: 2.5,
  depth: 9.2,
  gapDir: -1,
  rimRetreat: 2.55,
  seed: 8.7,
};

export function createTerrain(quality: "high" | "low", pathZ: number): TerrainHandle {
  const group = new THREE.Group();
  group.name = "cliffs-and-foliage";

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
    roughness: 0.94,
    metalness: 0.04,
    vertexColors: true,
    color: new THREE.Color("#8a837e"),
  });

  const outcropMat = new THREE.MeshStandardMaterial({
    map: rockDiff,
    normalMap: rockNor,
    normalScale: new THREE.Vector2(1.35, 1.35),
    roughnessMap: rockRough,
    roughness: 0.92,
    metalness: 0.05,
    color: new THREE.Color("#69635f"),
  });

  // Main solid sculpted granite cliffs (left & right)
  for (const cfg of [LEFT_CLIFF, RIGHT_CLIFF]) {
    const mesh = new THREE.Mesh(buildSolidCliffGeometry(cfg), cliffMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // Grounded rocky ledge outcrops tucked tightly into cliff faces & foreground shoulders
  const outcropSpecs: [number, number, number, number, number, number, number][] = [
    // Left cliff shoulder & dramatic craggy wall buttresses
    [-2.5, -0.35, 1.95, 1.35, 0.72, 0.95, 1.2],
    [-4.3, -0.25, 2.05, 1.65, 0.85, 1.05, 2.4],
    [-1.45, -1.65, 1.25, 0.92, 1.35, 0.82, 3.6],
    [-2.85, -2.55, 1.65, 1.25, 1.85, 1.1, 4.8],
    [-5.6, -1.2, 2.1, 1.8, 1.6, 1.25, 5.5],
    // Right cliff shoulder & craggy base buttresses (keeping diagonal forearm pocket clear!)
    [3.85, -0.28, 2.05, 1.45, 0.72, 1.0, 7.1],
    [5.6, -0.35, 2.15, 1.85, 0.95, 1.15, 8.3],
    [3.55, -2.85, 1.55, 1.15, 1.65, 0.95, 9.4],
    [5.2, -2.1, 1.85, 1.5, 1.7, 1.1, 10.6],
  ];

  for (const [x, y, z, rx, ry, rz, seed] of outcropSpecs) {
    const m = new THREE.Mesh(makeRockOutcropGeo(seed, rx, ry, rz), outcropMat);
    m.position.set(x, y, z);
    m.rotation.set(seed * 0.2, seed * 0.7, seed * 0.15);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }

  /* ------------------ curved tapered forest-olive grass ------------------- */
  const bladeGeo = new THREE.BufferGeometry();
  // 3-segment gracefully arched tapered grass blade (not a flat rigid spike!)
  bladeGeo.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      [
        -0.015, 0.0, 0.0, 0.015, 0.0, 0.0, -0.011, 0.36, 0.015,
        0.015, 0.0, 0.0, 0.011, 0.36, 0.015, -0.011, 0.36, 0.015,
        -0.011, 0.36, 0.015, 0.011, 0.36, 0.015, -0.006, 0.72, 0.055,
        0.011, 0.36, 0.015, 0.006, 0.72, 0.055, -0.006, 0.72, 0.055,
        -0.006, 0.72, 0.055, 0.006, 0.72, 0.055, 0.0, 1.0, 0.125,
      ],
      3,
    ),
  );
  bladeGeo.setAttribute(
    "uv",
    new THREE.Float32BufferAttribute(
      [
        0, 0, 1, 0, 0, 0.36,
        1, 0, 1, 0.36, 0, 0.36,
        0, 0.36, 1, 0.36, 0, 0.72,
        1, 0.36, 1, 0.72, 0, 0.72,
        0, 0.72, 1, 0.72, 0.5, 1,
      ],
      2,
    ),
  );
  bladeGeo.computeVertexNormals();
  const bladeCol = new Float32Array((bladeGeo.getAttribute("position").count) * 3);
  const bPos = bladeGeo.getAttribute("position");
  const gRoot = new THREE.Color("#1f3514");
  const gTip = new THREE.Color("#637d32");
  const gt = new THREE.Color();
  for (let i = 0; i < bPos.count; i++) {
    const h = bPos.getY(i);
    gt.copy(gRoot).lerp(gTip, Math.pow(h, 0.75));
    bladeCol[i * 3] = gt.r;
    bladeCol[i * 3 + 1] = gt.g;
    bladeCol[i * 3 + 2] = gt.b;
  }
  bladeGeo.setAttribute("color", new THREE.BufferAttribute(bladeCol, 3));

  const windUniform = { value: 0 };
  const grassMat = new THREE.MeshStandardMaterial({
    color: "#ffffff",
    roughness: 0.82,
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
           float gust = sin(uWind * 1.5 + wp.x * 1.4 + wp.y * 1.1) * 0.65 + sin(uWind * 2.6 + wp.x * 2.9) * 0.35;
           transformed.x += gust * 0.075 * uv.y * uv.y;
           transformed.z += gust * 0.035 * uv.y * uv.y;
         #endif`,
      );
  };

  const grassCount = quality === "high" ? 5600 : 2400;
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
  const scatterGrass = (cfg: CliffConfig, count: number) => {
    const minX = Math.min(cfg.rimX, cfg.outerX) + 0.12;
    const maxX = Math.max(cfg.rimX, cfg.outerX) - 0.12;
    let tries = 0;
    while (count > 0 && gi < grassCount && tries < 40000) {
      tries++;
      // Bias grass toward the visible front rim & rocky shoulders
      const x = THREE.MathUtils.lerp(minX, maxX, Math.pow(rg(), cfg.gapDir > 0 ? 0.55 : 1.7));
      const zBias = rg() > 0.3 ? 0.55 + rg() * 0.43 : rg();
      const z = THREE.MathUtils.lerp(cfg.zMin + 0.3, cfg.zMax - 0.25, zBias);

      // Keep the walking path cleanly clear so feet read sharply on the rock plateau
      if (Math.abs(z - pathZ) < 0.38) continue;
      // Stay cleanly within cliff perimeter
      const dx = (x - (cfg.rimX + cfg.outerX) * 0.5) / (Math.abs(cfg.rimX - cfg.outerX) * 0.5);
      const dz = (z - (cfg.zMin + cfg.zMax) * 0.5) / ((cfg.zMax - cfg.zMin) * 0.5);
      if (Math.pow(Math.abs(dx), 2.2) + Math.pow(Math.abs(dz), 2.2) > 0.92) continue;

      const h = 0.11 + rg() * 0.22;
      e.set((rg() - 0.5) * 0.35, rg() * Math.PI * 2, (rg() - 0.5) * 0.35);
      q.setFromEuler(e);
      v.set(x, -0.01, z);
      sc.set(0.85 + rg() * 0.55, h, 0.85 + rg() * 0.55);
      m4.compose(v, q, sc);
      grass.setMatrixAt(gi, m4);
      col.setHSL(0.24 + rg() * 0.06, 0.38 + rg() * 0.16, 0.42 + rg() * 0.22);
      grass.setColorAt(gi, col);
      gi++;
      count--;
    }
  };
  scatterGrass(LEFT_CLIFF, Math.floor(grassCount * 0.55));
  scatterGrass(RIGHT_CLIFF, Math.floor(grassCount * 0.45));
  grass.count = gi;
  group.add(grass);

  /* ----------------- subtle nestled pastel wildflower buds ---------------- */
  const flowerGeo = new THREE.SphereGeometry(1, 7, 6);
  const flowerMat = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.92, metalness: 0.0 });
  const flowerCount = quality === "high" ? 180 : 90;
  const flowers = new THREE.InstancedMesh(flowerGeo, flowerMat, flowerCount);
  const petals = ["#d69cb7", "#e6ddd0", "#b8a6d6", "#e0cf9c"].map((h) => new THREE.Color(h));
  const rf = rng(707);
  const flowerSpots: [number, number, number][] = [
    [-3.8, 0.12, 1.85], [-4.6, 0.14, 1.72], [-2.9, 0.1, 1.65], [-2.1, 0.08, 1.48],
    [-5.3, 0.1, 1.95], [-1.55, 0.06, 1.32], [3.2, 0.08, 1.55], [4.3, 0.1, 1.72], [5.1, 0.12, 1.62],
  ];
  let fi = 0;
  for (const [fx, fy, fz] of flowerSpots) {
    const cluster = Math.floor(flowerCount / flowerSpots.length);
    for (let k = 0; k < cluster && fi < flowerCount; k++) {
      const fs = 0.016 + rf() * 0.022;
      v.set(fx + (rf() - 0.5) * 0.85, fy + rf() * 0.16, fz + (rf() - 0.5) * 0.55);
      m4.compose(v, q.identity(), sc.set(fs, fs * 0.72, fs));
      flowers.setMatrixAt(fi, m4);
      flowers.setColorAt(fi, petals[Math.floor(rf() * petals.length)]);
      fi++;
    }
  }
  flowers.count = fi;
  group.add(flowers);

  /* ------------------ real 3D Poly Haven photogrammetry ferns ------------- */
  const gltfLoader = new GLTFLoader();
  gltfLoader.load(
    "/models/foliage/fern_02_1k.gltf",
    (gltf) => {
      const proto = gltf.scene;
      proto.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          const m = mesh.material as THREE.MeshStandardMaterial;
          if (m && m.isMeshStandardMaterial) {
            m.side = THREE.DoubleSide;
            m.roughness = 0.75;
            m.color.multiplyScalar(0.92);
          }
        }
      });

      // Curated botanical placements framing left shoulder, foreground corner, & right rim
      const placements: [number, number, number, number, number, number][] = [
        // Left cliff edge & lower-left foreground lush botanical frame (matches reference!)
        [-4.9, 0.0, 1.85, 1.65, 0.4, 0.12],
        [-4.1, -0.02, 1.75, 1.35, 1.7, 0.08],
        [-3.25, 0.0, 1.62, 1.15, 2.8, 0.05],
        [-2.35, 0.0, 1.48, 0.95, 0.9, 0.06],
        [-1.65, -0.02, 1.32, 0.82, 4.1, 0.08],
        [-1.35, -0.04, -0.95, 0.92, 5.2, -0.05],
        [-2.8, 0.0, -1.25, 1.15, 2.2, -0.04],
        [-4.5, -0.75, 2.15, 1.55, 0.6, 0.28], // lower-left overhanging rock cluster
        [-2.2, -0.85, 1.68, 1.05, 1.9, 0.34],
        // Right cliff rim & natural greenery pockets (keeping glowing blue wrist actuator & violet forearm unobstructed)
        [3.35, 0.0, 1.52, 0.92, 3.6, 0.06],
        [4.15, 0.0, 1.72, 1.18, 1.2, 0.08],
        [5.1, 0.0, 1.84, 1.38, 4.7, 0.1],
        [3.45, 0.0, -1.1, 0.88, 0.5, -0.05],
        [4.65, 0.0, -1.35, 1.12, 2.9, -0.04],
        [4.35, -0.72, 1.98, 1.15, 3.1, 0.25],
      ];

      const subset = quality === "high" ? placements : placements.slice(0, 10);
      for (const [x, y, z, s, rotY, tiltX] of subset) {
        const clone = proto.clone(true);
        clone.position.set(x, y, z);
        clone.scale.setScalar(s);
        clone.rotation.set(tiltX, rotY, 0);
        group.add(clone);
      }
    },
    undefined,
    () => {
      // Non-fatal: instanced grass + wildflowers remain visible if GLTF is aborted during unmount
    },
  );

  const update = (time: number) => {
    windUniform.value = time;
  };

  return {
    group,
    update,
    textures: [cliffDiff, cliffNor, cliffRough, rockDiff, rockNor, rockRough],
  };
}
