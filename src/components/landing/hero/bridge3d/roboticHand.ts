import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { clamp01, easeInOutCubic, rng } from "./noise";

/* -------------------------------------------------------------------------- */
/*  Precision-Engineered 3D Bionic Robotic Hand Bridge & Sculpted Forearm      */
/*                                                                            */
/*  Upgrades over flat procedural shading:                                     */
/*   - Procedural 512×512 PBR Brushed-Titanium & Machined Panel-Seam Normal    */
/*     + Roughness maps giving realistic anisotropic metallic & satin ceramic  */
/*     micro-detail under sunrise HDRI lighting                                */
/*   - Physical 3D emissive optical lenses (MeshStandardMaterial with dark     */
/*     glass substrate + specular rim + controlled emissive) housed inside     */
/*     chamfered metallic bezels — replacing flat unlit cartoon circles        */
/*   - Interlocking architectural bridge-deck tread plates & safety kerbs      */
/*     along the walkable palm top (y = 0)                                     */
/*   - Sculpted dual-shell curved forearm with prominent violet-to-cyan        */
/*     recessed optical energy conduit emerging diagonally from the chasm.     */
/* -------------------------------------------------------------------------- */

export interface RoboticHandDebug {
  wristWorld: [number, number, number];
  extension: number;
  indexMcpRad: number;
  middleMcpRad: number;
  thumbAbductRad: number;
}

export interface RoboticHand {
  armGroup: THREE.Group;
  palmGroup: THREE.Group;
  setExtension: (e: number) => void;
  setGlow: (g: number, time: number) => void;
  getDebugState: () => RoboticHandDebug;
  textures: THREE.Texture[];
  reach: number;
}

const CYAN = new THREE.Color("#1ad9f5");
const BLUE = new THREE.Color("#2b7aff");
const VIOLET = new THREE.Color("#b45cff");

interface FingerJoint {
  group: THREE.Group;
  curl: number;
  restArch: number;
  fingerIdx: number;
  segIdx: number;
}

/** Generates high-detail 512×512 machined panel-seam normal + brushed micro-roughness PBR maps. */
function makeMachinedSurfaceMaps() {
  const s = 512;
  const r = rng(1337);

  // Normal map: subtle brushed anisotropic grain + precision machined panel seams
  const norC = document.createElement("canvas");
  norC.width = s;
  norC.height = s;
  const nCtx = norC.getContext("2d")!;
  nCtx.fillStyle = "rgb(128,128,255)";
  nCtx.fillRect(0, 0, s, s);

  // Fine brushed-titanium directional micro-grain
  for (let y = 0; y < s; y += 2) {
    const shift = Math.floor((r() - 0.5) * 14);
    nCtx.fillStyle = `rgb(${128 + shift},${128 + Math.floor(shift * 0.5)},255)`;
    nCtx.fillRect(0, y, s, 1);
  }
  // Precision chamfered panel seam grooves
  for (const py of [128, 256, 384]) {
    nCtx.fillStyle = "rgb(128,92,245)";
    nCtx.fillRect(0, py - 1, s, 2);
    nCtx.fillStyle = "rgb(128,164,245)";
    nCtx.fillRect(0, py + 1, s, 2);
  }
  for (const px of [170, 340]) {
    nCtx.fillStyle = "rgb(96,128,245)";
    nCtx.fillRect(px - 1, 0, 2, s);
    nCtx.fillStyle = "rgb(160,128,245)";
    nCtx.fillRect(px + 1, 0, 2, s);
  }

  // Roughness map: subtle satin variation across panels
  const roughC = document.createElement("canvas");
  roughC.width = s;
  roughC.height = s;
  const rCtx = roughC.getContext("2d")!;
  rCtx.fillStyle = "rgb(190,190,190)";
  rCtx.fillRect(0, 0, s, s);
  for (let y = 0; y < s; y += 3) {
    const v = 172 + Math.floor(r() * 38);
    rCtx.fillStyle = `rgb(${v},${v},${v})`;
    rCtx.fillRect(0, y, s, 2);
  }
  rCtx.fillStyle = "rgb(235,235,235)";
  for (const py of [128, 256, 384]) rCtx.fillRect(0, py - 1, s, 3);

  const normalMap = new THREE.CanvasTexture(norC);
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(2, 2);

  const roughnessMap = new THREE.CanvasTexture(roughC);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(2, 2);

  return { normalMap, roughnessMap };
}

function makeErgonomicPalmGeometry(length: number, wristW: number, knuckleW: number, thickness: number) {
  const shape = new THREE.Shape();
  const hw0 = wristW * 0.5;
  const hw1 = knuckleW * 0.5;
  shape.moveTo(0, -hw0 * 0.85);
  shape.quadraticCurveTo(-length * 0.06, -hw0, -length * 0.25, -hw0 * 1.04);
  shape.bezierCurveTo(-length * 0.55, -hw1 * 0.96, -length * 0.82, -hw1 * 1.03, -length, -hw1 * 0.90);
  shape.quadraticCurveTo(-length * 1.05, 0, -length, hw1 * 0.94);
  shape.bezierCurveTo(-length * 0.78, hw1 * 1.06, -length * 0.45, hw1 * 1.04, -length * 0.22, hw0 * 1.05);
  shape.quadraticCurveTo(-length * 0.04, hw0 * 0.98, 0, hw0 * 0.85);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.068,
    bevelSize: 0.056,
    bevelSegments: 6,
    curveSegments: 28,
  });
  geo.rotateX(Math.PI / 2);
  geo.translate(0, -0.068, 0);
  geo.computeVertexNormals();
  return geo;
}

function makePhalanxShell(len: number, rBase: number, rTip: number, isDistal: boolean) {
  const pts: THREE.Vector2[] = [];
  const steps = 18;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const y = t * len;
    let r: number;
    if (isDistal && t > 0.62) {
      const u = (t - 0.62) / 0.38;
      r = rTip * Math.sqrt(Math.max(0, 1 - u * u));
    } else if (t < 0.14) {
      const u = t / 0.14;
      r = rBase * (0.72 + 0.28 * Math.sin(u * Math.PI * 0.5));
    } else {
      const arch = Math.sin(t * Math.PI) * 0.08;
      r = THREE.MathUtils.lerp(rBase, rTip, t) * (1 + arch);
    }
    pts.push(new THREE.Vector2(Math.max(0.002, r), y));
  }
  const geo = new THREE.LatheGeometry(pts, 28);
  geo.rotateZ(Math.PI / 2);
  geo.scale(1, 0.78, 0.95);
  geo.computeVertexNormals();
  return geo;
}

function makeSculptedForearmShell(length: number, startAngle = 0, arcAngle = Math.PI * 2) {
  const pts: THREE.Vector2[] = [];
  const profile: [number, number][] = [
    [0.0, 0.30],
    [0.05, 0.35],
    [0.14, 0.42],
    [0.28, 0.48],
    [0.48, 0.54],
    [0.70, 0.59],
    [0.88, 0.62],
    [1.0, 0.64],
  ];
  for (const [f, r] of profile) {
    pts.push(new THREE.Vector2(r, f * length));
  }
  const geo = new THREE.LatheGeometry(pts, 52, startAngle, arcAngle);
  geo.rotateZ(-Math.PI / 2);
  geo.scale(1, 0.88, 1.05);
  geo.computeVertexNormals();
  return geo;
}

export function createRoboticHand(): RoboticHand {
  const { normalMap, roughnessMap } = makeMachinedSurfaceMaps();

  // Satin pearl-titanium ceramic armor (realistic industrial tone — never flat pure white!)
  const ceramicWhite = new THREE.MeshPhysicalMaterial({
    color: "#dce3ef",
    normalMap,
    normalScale: new THREE.Vector2(0.28, 0.28),
    roughnessMap,
    roughness: 0.26,
    metalness: 0.14,
    clearcoat: 0.78,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.05,
  });

  // Recessed machined titanium-silver bridge deck plating
  const deckAlloy = new THREE.MeshPhysicalMaterial({
    color: "#bcc7d8",
    normalMap,
    normalScale: new THREE.Vector2(0.4, 0.4),
    roughnessMap,
    roughness: 0.34,
    metalness: 0.42,
    clearcoat: 0.45,
    clearcoatRoughness: 0.22,
    envMapIntensity: 0.95,
  });

  // Gunmetal anodized titanium structural frame (rich dark slate metallic — never flat pitch-black!)
  const titaniumDark = new THREE.MeshStandardMaterial({
    color: "#273142",
    normalMap,
    normalScale: new THREE.Vector2(0.35, 0.35),
    roughnessMap,
    metalness: 0.84,
    roughness: 0.32,
    envMapIntensity: 1.1,
  });

  // Brushed stainless/chrome mechanical axles, bezels & ribs
  const brushedAlloy = new THREE.MeshStandardMaterial({
    color: "#98a6bc",
    normalMap,
    normalScale: new THREE.Vector2(0.3, 0.3),
    metalness: 0.92,
    roughness: 0.24,
    envMapIntensity: 1.2,
  });

  // Physical 3D emissive optical lenses (have specular highlight + controlled emissive, never flat MS-Paint circles!)
  const glowCyan = new THREE.MeshStandardMaterial({
    color: "#0e3344",
    emissive: CYAN.clone(),
    emissiveIntensity: 1.25,
    roughness: 0.18,
    metalness: 0.2,
  });
  const glowBlue = new THREE.MeshStandardMaterial({
    color: "#0c2248",
    emissive: BLUE.clone(),
    emissiveIntensity: 1.2,
    roughness: 0.18,
    metalness: 0.2,
  });
  const glowViolet = new THREE.MeshStandardMaterial({
    color: "#2a1248",
    emissive: VIOLET.clone(),
    emissiveIntensity: 1.35,
    roughness: 0.18,
    metalness: 0.2,
  });

  const shadowed = <T extends THREE.Mesh>(m: T): T => {
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  };

  const armGroup = new THREE.Group();
  armGroup.name = "robotic-bionic-arm";
  const palmGroup = new THREE.Group();
  palmGroup.name = "robotic-bionic-palm";
  armGroup.add(palmGroup);

  /* ======================================================================== */
  /*  1. SCULPTED ERGONOMIC PALM CHASSIS & ARCHITECTURAL BRIDGE TREAD DECK    */
  /* ======================================================================== */
  const palmShell = shadowed(new THREE.Mesh(makeErgonomicPalmGeometry(1.44, 0.72, 1.06, 0.24), ceramicWhite));
  palmShell.position.set(-0.18, 0.0, 0);
  palmGroup.add(palmShell);

  const underChassis = shadowed(new THREE.Mesh(makeErgonomicPalmGeometry(1.26, 0.60, 0.88, 0.13), titaniumDark));
  underChassis.position.set(-0.26, -0.24, 0);
  palmGroup.add(underChassis);

  // Interlocking precision bridge-deck tread plates along the walkable palm surface (y = 0)
  const treadXs = [-0.42, -0.68, -0.94, -1.20, -1.44];
  treadXs.forEach((tx, idx) => {
    const wZ = THREE.MathUtils.lerp(0.56, 0.78, idx / (treadXs.length - 1));
    const tread = shadowed(new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.026, wZ, 3, 0.008), deckAlloy));
    tread.position.set(tx, 0.002, 0);
    palmGroup.add(tread);
  });

  // Chamfered brushed-alloy walkway safety kerbs & recessed cyan optical guide strips
  for (const side of [1, -1]) {
    const kerb = shadowed(new THREE.Mesh(new RoundedBoxGeometry(1.16, 0.032, 0.045, 3, 0.01), brushedAlloy));
    kerb.position.set(-0.92, 0.006, side * 0.39);
    kerb.rotation.y = side * -0.08;
    palmGroup.add(kerb);

    const seam = new THREE.Mesh(new THREE.BoxGeometry(1.10, 0.008, 0.012), side > 0 ? glowCyan : glowBlue);
    seam.position.set(-0.92, 0.016, side * 0.35);
    seam.rotation.y = side * -0.08;
    palmGroup.add(seam);
  }

  const centerGuide = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.006, 0.012), glowCyan);
  centerGuide.position.set(-0.92, 0.016, 0);
  palmGroup.add(centerGuide);

  // Camera-facing (+Z) machined palm servo hub with metallic bezel & recessed optical ring
  const sideHub = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.185, 0.075, 32), titaniumDark));
  sideHub.rotation.x = Math.PI / 2;
  sideHub.position.set(-0.78, -0.17, 0.50);
  palmGroup.add(sideHub);

  const sideBezel = shadowed(new THREE.Mesh(new THREE.TorusGeometry(0.138, 0.016, 12, 36), brushedAlloy));
  sideBezel.position.set(-0.78, -0.17, 0.535);
  palmGroup.add(sideBezel);

  const sideHubRing = new THREE.Mesh(new THREE.TorusGeometry(0.112, 0.014, 12, 36), glowCyan);
  sideHubRing.position.set(-0.78, -0.17, 0.538);
  palmGroup.add(sideHubRing);

  const sideHubCap = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.082, 24), brushedAlloy));
  sideHubCap.rotation.x = Math.PI / 2;
  sideHubCap.position.set(-0.78, -0.17, 0.512);
  palmGroup.add(sideHubCap);

  // Dual hydraulic damper cylinders & linkages beneath the palm bridge
  for (const side of [-1, 1]) {
    const rod = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 1.06, 16), brushedAlloy));
    rod.rotation.z = Math.PI / 2;
    rod.position.set(-0.82, -0.28, side * 0.34);
    palmGroup.add(rod);
    const sleeve = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.48, 16), titaniumDark));
    sleeve.rotation.z = Math.PI / 2;
    sleeve.position.set(-0.55, -0.28, side * 0.34);
    palmGroup.add(sleeve);
  }

  const wristCuff = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.30, 36), ceramicWhite));
  wristCuff.rotation.z = Math.PI / 2;
  wristCuff.scale.set(1, 1, 1.06);
  wristCuff.position.set(-0.14, -0.19, 0);
  palmGroup.add(wristCuff);

  const knuckleAxle = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 1.02, 28), brushedAlloy));
  knuckleAxle.rotation.x = Math.PI / 2;
  knuckleAxle.position.set(-1.60, -0.13, 0);
  palmGroup.add(knuckleAxle);

  /* ======================================================================== */
  /*  2. FIVE ARTICULATED BIONIC FINGERS WITH BEZELED SERVO BEARINGS          */
  /* ======================================================================== */
  const joints: FingerJoint[] = [];
  const curls = [0.85, 1.15, 0.92];
  const restArches = [-0.04, 0.05, 0.07];

  const fingerDefs = [
    { z: 0.39, xOff: -0.02, lens: [0.58, 0.42, 0.32], r: 0.112, splay: 0.07 },
    { z: 0.13, xOff: -0.05, lens: [0.62, 0.45, 0.34], r: 0.118, splay: 0.02 },
    { z: -0.14, xOff: -0.03, lens: [0.59, 0.42, 0.32], r: 0.112, splay: -0.03 },
    { z: -0.40, xOff: 0.05, lens: [0.47, 0.34, 0.26], r: 0.098, splay: -0.08 },
  ];

  const buildFingerChain = (
    parent: THREE.Object3D,
    lens: number[],
    baseR: number,
    fingerIdx: number,
    curlScale = 1.0,
    archScale = 1.0,
  ) => {
    let cur: THREE.Object3D = parent;
    lens.forEach((len, segIdx) => {
      const jointGrp = new THREE.Group();
      jointGrp.name = `finger-${fingerIdx}-joint-${segIdx}`;
      if (segIdx > 0) jointGrp.position.set(-lens[segIdx - 1], 0, 0);
      cur.add(jointGrp);

      const r0 = baseR * Math.pow(0.88, segIdx);
      const r1 = baseR * Math.pow(0.84, segIdx + 1);
      const isDistal = segIdx === lens.length - 1;

      // Machined gunmetal servo hinge drum + brushed alloy axle cap
      const drum = shadowed(
        new THREE.Mesh(new THREE.CylinderGeometry(r0 * 0.78, r0 * 0.78, r0 * 1.92, 24), titaniumDark),
      );
      drum.rotation.x = Math.PI / 2;
      drum.position.set(0, -0.11, 0);
      jointGrp.add(drum);

      for (const side of [1, -1]) {
        // Metallic outer bezel framing the recessed optical bearing ring
        const bezel = shadowed(new THREE.Mesh(new THREE.TorusGeometry(r0 * 0.60, 0.011, 8, 24), brushedAlloy));
        bezel.position.set(0, -0.11, side * (r0 * 0.96));
        jointGrp.add(bezel);

        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(r0 * 0.46, 0.011, 8, 24),
          segIdx === 0 ? glowCyan : glowBlue,
        );
        ring.position.set(0, -0.11, side * (r0 * 0.97));
        jointGrp.add(ring);

        const pin = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(r0 * 0.28, r0 * 0.28, 0.02, 16), brushedAlloy));
        pin.rotation.x = Math.PI / 2;
        pin.position.set(0, -0.11, side * (r0 * 0.97));
        jointGrp.add(pin);
      }

      // Contoured satin pearl-ceramic phalanx shell + dorsal tread strip on proximal segments
      const shell = shadowed(new THREE.Mesh(makePhalanxShell(len * 0.94, r0, r1, isDistal), ceramicWhite));
      shell.position.set(-0.02, -0.105, 0);
      jointGrp.add(shell);

      if (!isDistal && fingerIdx < 4) {
        const fingerTread = shadowed(
          new THREE.Mesh(new RoundedBoxGeometry(len * 0.62, 0.018, r0 * 1.15, 2, 0.005), deckAlloy),
        );
        fingerTread.position.set(-len * 0.48, -0.022, 0);
        jointGrp.add(fingerTread);
      }

      const grip = shadowed(
        new THREE.Mesh(new THREE.CapsuleGeometry(r1 * 0.54, Math.max(0.04, len * 0.52), 6, 14), titaniumDark),
      );
      grip.rotation.z = Math.PI / 2;
      grip.position.set(-len * 0.5, -0.158, 0);
      jointGrp.add(grip);

      const groove = new THREE.Mesh(new THREE.BoxGeometry(len * 0.48, 0.009, 0.006), glowCyan);
      groove.position.set(-len * 0.5, -0.095, r0 * 0.88);
      jointGrp.add(groove);

      if (isDistal) {
        const tipGlow = new THREE.Mesh(new THREE.SphereGeometry(r1 * 0.38, 14, 12), glowCyan);
        tipGlow.scale.set(0.6, 0.5, 0.8);
        tipGlow.position.set(-len + 0.02, -0.105, 0);
        jointGrp.add(tipGlow);
      }

      joints.push({
        group: jointGrp,
        curl: curls[Math.min(segIdx, curls.length - 1)] * curlScale,
        restArch: restArches[Math.min(segIdx, restArches.length - 1)] * archScale,
        fingerIdx,
        segIdx,
      });
      cur = jointGrp;
    });
  };

  fingerDefs.forEach((f, idx) => {
    const root = new THREE.Group();
    root.name = `finger-root-${idx}`;
    root.position.set(-1.60 + f.xOff, 0.0, f.z);
    root.rotation.y = f.splay;
    palmGroup.add(root);
    buildFingerChain(root, f.lens, f.r, idx, 1.0, 1.0);
  });

  // Opposable Bionic Thumb
  const thumbBase = new THREE.Group();
  thumbBase.name = "thumb-root";
  thumbBase.position.set(-0.62, -0.04, 0.46);
  palmGroup.add(thumbBase);

  const thumbSocket = shadowed(new THREE.Mesh(new THREE.SphereGeometry(0.145, 24, 18), titaniumDark));
  thumbSocket.position.set(0, -0.09, 0.02);
  thumbBase.add(thumbSocket);
  const thumbSocketGlow = new THREE.Mesh(new THREE.TorusGeometry(0.108, 0.012, 10, 28), glowBlue);
  thumbSocketGlow.position.set(0, -0.09, 0.14);
  thumbBase.add(thumbSocketGlow);

  const thumbMeta = shadowed(new THREE.Mesh(makePhalanxShell(0.45, 0.132, 0.112, false), ceramicWhite));
  thumbMeta.position.set(-0.02, -0.09, 0.04);
  thumbBase.add(thumbMeta);

  const thumbChain = new THREE.Group();
  thumbChain.position.set(-0.45, 0.0, 0.04);
  thumbBase.add(thumbChain);
  buildFingerChain(thumbChain, [0.44, 0.34], 0.11, 4, 0.72, 1.4);

  /* ======================================================================== */
  /*  3. EXPOSED CIRCULAR MECHANICAL WRIST GIMBAL & BEZELED ACTUATOR RINGS    */
  /* ======================================================================== */
  const wristCore = shadowed(new THREE.Mesh(new THREE.SphereGeometry(0.28, 32, 24), titaniumDark));
  wristCore.position.set(0.14, -0.19, 0);
  armGroup.add(wristCore);

  const wristActuatorRing1 = new THREE.Mesh(new THREE.TorusGeometry(0.305, 0.022, 14, 48), glowBlue);
  wristActuatorRing1.rotation.y = Math.PI / 2;
  wristActuatorRing1.position.set(0.06, -0.19, 0);
  armGroup.add(wristActuatorRing1);

  const wristActuatorRing2 = new THREE.Mesh(new THREE.TorusGeometry(0.325, 0.016, 12, 48), glowCyan);
  wristActuatorRing2.rotation.y = Math.PI / 2;
  wristActuatorRing2.position.set(0.24, -0.19, 0);
  armGroup.add(wristActuatorRing2);

  for (const side of [1, -1]) {
    const yoke = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.145, 0.09, 28), titaniumDark));
    yoke.rotation.x = Math.PI / 2;
    yoke.position.set(0.14, -0.19, side * 0.31);
    armGroup.add(yoke);

    const yokeBezel = shadowed(new THREE.Mesh(new THREE.TorusGeometry(0.118, 0.014, 10, 32), brushedAlloy));
    yokeBezel.position.set(0.14, -0.19, side * 0.355);
    armGroup.add(yokeBezel);

    const yokeLed = new THREE.Mesh(new THREE.TorusGeometry(0.092, 0.013, 10, 32), glowCyan);
    yokeLed.position.set(0.14, -0.19, side * 0.358);
    armGroup.add(yokeLed);
  }

  /* ======================================================================== */
  /*  4. SCULPTED CURVED FOREARM WITH RECESSED VIOLET-TO-CYAN CONDUITS        */
  /* ======================================================================== */
  const FORE_LEN = 5.6;
  const foreOffset = 0.36;

  const innerCore = shadowed(new THREE.Mesh(makeSculptedForearmShell(FORE_LEN, 0, Math.PI * 2), titaniumDark));
  innerCore.scale.multiplyScalar(0.93);
  innerCore.position.set(foreOffset, -0.19, 0);
  armGroup.add(innerCore);

  const upperCowling = shadowed(
    new THREE.Mesh(makeSculptedForearmShell(FORE_LEN * 0.88, -Math.PI * 0.35, Math.PI * 1.48), ceramicWhite),
  );
  upperCowling.position.set(foreOffset, -0.19, 0);
  armGroup.add(upperCowling);

  for (const frac of [0.10, 0.36, 0.66]) {
    const xPos = foreOffset + FORE_LEN * frac;
    const rad = THREE.MathUtils.lerp(0.37, 0.61, frac);
    const rib = shadowed(new THREE.Mesh(new THREE.TorusGeometry(rad, 0.026, 12, 48), brushedAlloy));
    rib.rotation.y = Math.PI / 2;
    rib.scale.set(1.04, 0.88, 1);
    rib.position.set(xPos, -0.19, 0);
    armGroup.add(rib);
  }

  const midCollar = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.58, 0.44, 40), titaniumDark));
  midCollar.rotation.z = Math.PI / 2;
  midCollar.scale.set(1, 0.88, 1.05);
  midCollar.position.set(foreOffset + FORE_LEN * 0.74, -0.19, 0);
  armGroup.add(midCollar);

  const forearmProfileR = (t: number) => THREE.MathUtils.lerp(0.36, 0.63, Math.pow(t, 0.82));
  const makeForearmLightCurve = (phi0: number, phi1: number, t0: number, t1: number, wave: number) => {
    const pts: THREE.Vector3[] = [];
    const steps = 44;
    for (let i = 0; i <= steps; i++) {
      const s = i / steps;
      const t = THREE.MathUtils.lerp(t0, t1, s);
      const x = foreOffset + t * FORE_LEN;
      const phi = THREE.MathUtils.lerp(phi0, phi1, s) + Math.sin(s * Math.PI * 1.5) * wave;
      const r = forearmProfileR(t) + 0.015;
      pts.push(new THREE.Vector3(x, -0.19 + Math.sin(phi) * r * 0.88, Math.cos(phi) * r * 1.05));
    }
    return new THREE.CatmullRomCurve3(pts);
  };

  // Prominent violet-magenta & electric-cyan conduits starting right near the wrist so they gleam clearly in the chasm!
  const violetLine = new THREE.Mesh(
    new THREE.TubeGeometry(makeForearmLightCurve(0.18, -0.28, 0.02, 0.82, 0.12), 80, 0.020, 8, false),
    glowViolet,
  );
  armGroup.add(violetLine);

  const cyanLine = new THREE.Mesh(
    new THREE.TubeGeometry(makeForearmLightCurve(0.84, 0.62, 0.02, 0.80, 0.06), 72, 0.014, 8, false),
    glowCyan,
  );
  armGroup.add(cyanLine);

  const blueLine = new THREE.Mesh(
    new THREE.TubeGeometry(makeForearmLightCurve(-0.52, -0.76, 0.04, 0.78, 0.05), 64, 0.012, 8, false),
    glowBlue,
  );
  armGroup.add(blueLine);

  /* ======================================================================== */
  /*  5. ARTICULATION & PHYSICAL EMISSIVE API                                  */
  /* ======================================================================== */
  let currentExtension = 1;

  const setExtension = (e: number) => {
    currentExtension = clamp01(e);
    for (const j of joints) {
      const delay = j.fingerIdx * 0.055 + j.segIdx * 0.095;
      const u = easeInOutCubic(clamp01((currentExtension - delay) / 0.62));
      j.group.rotation.z = THREE.MathUtils.lerp(-j.curl, j.restArch, u);
    }
    const ut = easeInOutCubic(clamp01((currentExtension - 0.12) / 0.72));
    thumbBase.rotation.y = THREE.MathUtils.lerp(-0.18, 0.42, ut);
    thumbBase.rotation.x = THREE.MathUtils.lerp(-0.38, -0.06, ut);
    thumbBase.rotation.z = THREE.MathUtils.lerp(-0.22, 0.06, ut);
  };

  const glowEntries: [THREE.MeshStandardMaterial, number][] = [
    [glowCyan, 1.45],
    [glowBlue, 1.38],
    [glowViolet, 1.55],
  ];

  const setGlow = (g: number, time: number) => {
    const pulse = 1 + Math.sin(time * 2.0) * 0.05 * g;
    for (const [mat, maxGain] of glowEntries) {
      mat.emissiveIntensity = (0.35 + g * maxGain) * pulse;
    }
  };

  const _wPos = new THREE.Vector3();
  const getDebugState = (): RoboticHandDebug => {
    armGroup.getWorldPosition(_wPos);
    const indexMcp = joints.find((j) => j.fingerIdx === 0 && j.segIdx === 0)?.group.rotation.z ?? 0;
    const middleMcp = joints.find((j) => j.fingerIdx === 1 && j.segIdx === 0)?.group.rotation.z ?? 0;
    return {
      wristWorld: [Number(_wPos.x.toFixed(3)), Number(_wPos.y.toFixed(3)), Number(_wPos.z.toFixed(3))],
      extension: Number(currentExtension.toFixed(3)),
      indexMcpRad: Number(indexMcp.toFixed(3)),
      middleMcpRad: Number(middleMcp.toFixed(3)),
      thumbAbductRad: Number(thumbBase.rotation.y.toFixed(3)),
    };
  };

  setExtension(0.2);
  setGlow(0.35, 0);

  return {
    armGroup,
    palmGroup,
    setExtension,
    setGlow,
    getDebugState,
    textures: [normalMap, roughnessMap],
    reach: 2.98,
  };
}
