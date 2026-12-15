import * as THREE from "three";
import { clamp01, easeInOutCubic } from "./noise";

/* -------------------------------------------------------------------------- */
/*  Feature-Film Sculpted Bionic Robotic Hand & Contoured Curved Forearm       */
/*                                                                            */
/*  Coordinate Frame:                                                          */
/*   armGroup  : Origin at the exposed circular wrist gimbal.                  */
/*               Sculpted forearm sweeps along +X (rotated -41° around Z so    */
/*               it emerges diagonally from the chasm beneath the right cliff).*/
/*   palmGroup : Child of armGroup at wrist origin.                            */
/*               Palm & 5 articulated fingers extend along -X so the palm      */
/*               top deck lies flush at y = 0.0 and spans the ~3.2m chasm!     */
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
  reach: number;
}

const CYAN = new THREE.Color("#3ae8ff");
const BLUE = new THREE.Color("#2575ff");
const VIOLET = new THREE.Color("#c06eff");

interface FingerJoint {
  group: THREE.Group;
  curl: number;
  restArch: number;
  fingerIdx: number;
  segIdx: number;
}

/** Smooth ergonomic trapezoidal palm contour (extruded along Y, beveled cleanly). */
function makeErgonomicPalmGeometry(length: number, wristW: number, knuckleW: number, thickness: number) {
  const shape = new THREE.Shape();
  const hw0 = wristW * 0.5;
  const hw1 = knuckleW * 0.5;
  // Shape in XY (X = length along -X, Y = width along Z after rotateX(-PI/2))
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
    bevelThickness: 0.065,
    bevelSize: 0.055,
    bevelSegments: 5,
    curveSegments: 24,
  });
  // Extrude depth goes +Z -> rotateX(PI/2) puts thickness downward (-Y) so top sits cleanly near y = 0
  geo.rotateX(Math.PI / 2);
  geo.translate(0, -0.065, 0);
  geo.computeVertexNormals();
  return geo;
}

/** Tapered smooth organic bionic phalanx shell (contoured lathe profile, NOT a flat box). */
function makePhalanxShell(len: number, rBase: number, rTip: number, isDistal: boolean) {
  const pts: THREE.Vector2[] = [];
  const steps = 16;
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
  const geo = new THREE.LatheGeometry(pts, 24);
  // Orient along -X and flatten slightly vertically for anatomical finger silhouette
  geo.rotateZ(Math.PI / 2);
  geo.scale(1, 0.78, 0.94);
  geo.computeVertexNormals();
  return geo;
}

/** Sculpted contoured oval-section bionic forearm shell (replaces plain cylinder pipe). */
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
  const geo = new THREE.LatheGeometry(pts, 48, startAngle, arcAngle);
  // Orient axis from +Y to +X
  geo.rotateZ(-Math.PI / 2);
  // Sculpt slightly taller/sleeker in Z vs Y like a real armored bionic forearm
  geo.scale(1, 0.88, 1.04);
  geo.computeVertexNormals();
  return geo;
}

export function createRoboticHand(): RoboticHand {
  const ceramicWhite = new THREE.MeshPhysicalMaterial({
    color: "#e6ebf3",
    roughness: 0.24,
    metalness: 0.06,
    clearcoat: 0.85,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.0,
  });

  const ceramicInner = new THREE.MeshPhysicalMaterial({
    color: "#c9d2e0",
    roughness: 0.34,
    metalness: 0.14,
    clearcoat: 0.5,
    clearcoatRoughness: 0.2,
    envMapIntensity: 0.9,
  });

  const titaniumDark = new THREE.MeshStandardMaterial({
    color: "#1a2130",
    metalness: 0.86,
    roughness: 0.28,
    envMapIntensity: 1.05,
  });

  const brushedAlloy = new THREE.MeshStandardMaterial({
    color: "#8e9bb2",
    metalness: 0.92,
    roughness: 0.24,
    envMapIntensity: 1.1,
  });

  const glowCyan = new THREE.MeshBasicMaterial({ color: CYAN.clone() });
  const glowBlue = new THREE.MeshBasicMaterial({ color: BLUE.clone() });
  const glowViolet = new THREE.MeshBasicMaterial({ color: VIOLET.clone() });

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
  /*  1. SCULPTED ERGONOMIC PALM CHASSIS                                       */
  /* ======================================================================== */
  // Main glossy pearl-white contoured ceramic palm shell (top flush at y = 0.0)
  const palmGeo = makeErgonomicPalmGeometry(1.44, 0.72, 1.06, 0.24);
  const palmShell = shadowed(new THREE.Mesh(palmGeo, ceramicWhite));
  palmShell.position.set(-0.18, 0.0, 0);
  palmGroup.add(palmShell);

  // Recessed darker titanium structural under-chassis giving real industrial depth
  const underChassis = shadowed(
    new THREE.Mesh(makeErgonomicPalmGeometry(1.26, 0.60, 0.88, 0.12), titaniumDark),
  );
  underChassis.position.set(-0.26, -0.24, 0);
  palmGroup.add(underChassis);

  // Contoured dorsal/palmar walking deck inset plates + subtle cyan walkway light grooves
  const deckGeo = makeErgonomicPalmGeometry(1.18, 0.52, 0.82, 0.025);
  const deckPlate = shadowed(new THREE.Mesh(deckGeo, ceramicInner));
  deckPlate.position.set(-0.30, 0.012, 0);
  palmGroup.add(deckPlate);

  // Glowing cyan optical seam rails along the palm walkway surface
  for (const [zOff, len, mat] of [
    [0.0, 1.08, glowCyan],
    [0.24, 0.92, glowBlue],
    [-0.24, 0.92, glowBlue],
  ] as [number, number, THREE.Material][]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(len, 0.008, 0.016), mat);
    strip.position.set(-0.88, 0.015, zOff);
    palmGroup.add(strip);
  }

  // Camera-facing (+Z) sculpted palm side servo medallion & chrome armor trim
  const sideHub = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.07, 28), titaniumDark));
  sideHub.rotation.x = Math.PI / 2;
  sideHub.position.set(-0.78, -0.17, 0.50);
  palmGroup.add(sideHub);
  const sideHubRing = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.018, 12, 36), glowCyan);
  sideHubRing.position.set(-0.78, -0.17, 0.54);
  palmGroup.add(sideHubRing);
  const sideHubCap = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.08, 20), brushedAlloy));
  sideHubCap.rotation.x = Math.PI / 2;
  sideHubCap.position.set(-0.78, -0.17, 0.51);
  palmGroup.add(sideHubCap);

  // Micro-hydraulic piston rods flanking the palm underside
  for (const side of [-1, 1]) {
    const rod = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 1.05, 14), brushedAlloy));
    rod.rotation.z = Math.PI / 2;
    rod.position.set(-0.82, -0.27, side * 0.34);
    palmGroup.add(rod);
    const sleeve = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.45, 14), titaniumDark));
    sleeve.rotation.z = Math.PI / 2;
    sleeve.position.set(-0.55, -0.27, side * 0.34);
    palmGroup.add(sleeve);
  }

  // Wrist ceramic cuff collar (bridges wrist gimbal cleanly to the palm deck)
  const wristCuff = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.30, 36), ceramicWhite));
  wristCuff.rotation.z = Math.PI / 2;
  wristCuff.scale.set(1, 1, 1.06);
  wristCuff.position.set(-0.14, -0.19, 0);
  palmGroup.add(wristCuff);

  // Knuckle manifold axle bar housing all 4 MCP joints
  const knuckleAxle = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 1.02, 28), brushedAlloy));
  knuckleAxle.rotation.x = Math.PI / 2;
  knuckleAxle.position.set(-1.60, -0.13, 0);
  palmGroup.add(knuckleAxle);

  /* ======================================================================== */
  /*  2. FIVE ARTICULATED BIONIC FINGERS (CONToured SHELLS + BLUE SERVO RINGS) */
  /* ======================================================================== */
  const joints: FingerJoint[] = [];
  const curls = [0.85, 1.15, 0.92];
  // Slight gentle natural curve even when extended so fingertips cradle the left cliff edge
  const restArches = [-0.04, 0.06, 0.08];

  const fingerDefs = [
    { z: 0.39, xOff: -0.02, lens: [0.62, 0.45, 0.34], r: 0.112, splay: 0.08 }, // Index (closest to camera)
    { z: 0.13, xOff: -0.05, lens: [0.66, 0.48, 0.36], r: 0.118, splay: 0.02 }, // Middle (longest)
    { z: -0.14, xOff: -0.03, lens: [0.63, 0.45, 0.34], r: 0.112, splay: -0.03 }, // Ring
    { z: -0.40, xOff: 0.05, lens: [0.50, 0.36, 0.28], r: 0.098, splay: -0.09 }, // Pinky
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

      // Exposed dark-titanium circular servo hinge drum
      const drum = shadowed(
        new THREE.Mesh(
          new THREE.CylinderGeometry(r0 * 0.78, r0 * 0.78, r0 * 1.95, 22),
          segIdx === 0 ? titaniumDark : brushedAlloy,
        ),
      );
      drum.rotation.x = Math.PI / 2;
      drum.position.set(0, -0.11, 0);
      jointGrp.add(drum);

      // Glowing electric-blue circular LED bearing ring on both sides (clearly visible to camera!)
      for (const side of [1, -1]) {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(r0 * 0.56, 0.014, 10, 28),
          segIdx === 0 ? glowCyan : glowBlue,
        );
        ring.position.set(0, -0.11, side * (r0 * 0.99));
        jointGrp.add(ring);
      }

      // Contoured tapered glossy white ceramic phalanx armor shell
      const shell = shadowed(new THREE.Mesh(makePhalanxShell(len * 0.94, r0, r1, isDistal), ceramicWhite));
      shell.position.set(-0.02, -0.105, 0);
      jointGrp.add(shell);

      // Dark titanium palmar grip pad + recessed seam channel on underside
      const grip = shadowed(
        new THREE.Mesh(
          new THREE.CapsuleGeometry(r1 * 0.56, Math.max(0.04, len * 0.52), 6, 14),
          titaniumDark,
        ),
      );
      grip.rotation.z = Math.PI / 2;
      grip.position.set(-len * 0.5, -0.158, 0);
      jointGrp.add(grip);

      // Fine glowing cyan sensor groove along the camera-facing side of each phalanx
      const groove = new THREE.Mesh(new THREE.BoxGeometry(len * 0.52, 0.012, 0.008), glowCyan);
      groove.position.set(-len * 0.5, -0.095, r0 * 0.88);
      jointGrp.add(groove);

      // Luminous fingertip contact pad
      if (isDistal) {
        const tipGlow = new THREE.Mesh(new THREE.SphereGeometry(r1 * 0.45, 14, 12), glowCyan);
        tipGlow.scale.set(0.6, 0.55, 0.85);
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

  // Opposable Bionic Thumb mounted on the camera-facing side of the palm (signature silhouette!)
  const thumbBase = new THREE.Group();
  thumbBase.name = "thumb-root";
  thumbBase.position.set(-0.62, -0.04, 0.46);
  palmGroup.add(thumbBase);

  const thumbSocket = shadowed(new THREE.Mesh(new THREE.SphereGeometry(0.145, 22, 18), titaniumDark));
  thumbSocket.position.set(0, -0.09, 0.02);
  thumbBase.add(thumbSocket);
  const thumbSocketGlow = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.015, 10, 28), glowBlue);
  thumbSocketGlow.position.set(0, -0.09, 0.14);
  thumbBase.add(thumbSocketGlow);

  const thumbMeta = shadowed(new THREE.Mesh(makePhalanxShell(0.46, 0.135, 0.115, false), ceramicWhite));
  thumbMeta.position.set(-0.02, -0.09, 0.04);
  thumbBase.add(thumbMeta);

  const thumbChain = new THREE.Group();
  thumbChain.position.set(-0.46, 0.0, 0.04);
  thumbBase.add(thumbChain);
  buildFingerChain(thumbChain, [0.46, 0.36], 0.112, 4, 0.72, 1.4);

  /* ======================================================================== */
  /*  3. EXPOSED CIRCULAR MECHANICAL WRIST GIMBAL & GLOWING ACTUATOR RING      */
  /* ======================================================================== */
  const wristCore = shadowed(new THREE.Mesh(new THREE.SphereGeometry(0.28, 32, 24), titaniumDark));
  wristCore.position.set(0.14, -0.19, 0);
  armGroup.add(wristCore);

  // Iconic glowing electric-blue circular wrist actuator gimbal (visible in reference!)
  const wristActuatorRing1 = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.026, 14, 48), glowBlue);
  wristActuatorRing1.rotation.y = Math.PI / 2;
  wristActuatorRing1.position.set(0.06, -0.19, 0);
  armGroup.add(wristActuatorRing1);

  const wristActuatorRing2 = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.018, 12, 48), glowCyan);
  wristActuatorRing2.rotation.y = Math.PI / 2;
  wristActuatorRing2.position.set(0.24, -0.19, 0);
  armGroup.add(wristActuatorRing2);

  // Dual machined side wrist yoke brackets
  for (const side of [1, -1]) {
    const yoke = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.09, 24), titaniumDark));
    yoke.rotation.x = Math.PI / 2;
    yoke.position.set(0.14, -0.19, side * 0.31);
    armGroup.add(yoke);
    const yokeLed = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.018, 10, 32), glowBlue);
    yokeLed.position.set(0.14, -0.19, side * 0.36);
    armGroup.add(yokeLed);
  }

  /* ======================================================================== */
  /*  4. SCULPTED CURVED CONTOURED FOREARM WITH VIOLET & CYAN LIGHT SEAMS      */
  /* ======================================================================== */
  const FORE_LEN = 5.6;
  const foreOffset = 0.36;

  // Inner dark anodized titanium mechanical endoskeleton cylinder visible through armored slots
  const innerCore = shadowed(new THREE.Mesh(makeSculptedForearmShell(FORE_LEN, 0, Math.PI * 2), titaniumDark));
  innerCore.scale.multiplyScalar(0.93);
  innerCore.position.set(foreOffset, -0.19, 0);
  armGroup.add(innerCore);

  // Upper & camera-side glossy pearl-white ceramic sculpted armor cowling
  const upperCowling = shadowed(
    new THREE.Mesh(makeSculptedForearmShell(FORE_LEN * 0.88, -Math.PI * 0.35, Math.PI * 1.48), ceramicWhite),
  );
  upperCowling.position.set(foreOffset, -0.19, 0);
  armGroup.add(upperCowling);

  // Brushed chrome structural compression ribs encircling the forearm
  for (const frac of [0.12, 0.42, 0.72]) {
    const xPos = foreOffset + FORE_LEN * frac;
    const rad = THREE.MathUtils.lerp(0.37, 0.62, frac);
    const rib = shadowed(new THREE.Mesh(new THREE.TorusGeometry(rad, 0.028, 12, 48), brushedAlloy));
    rib.rotation.y = Math.PI / 2;
    rib.scale.set(1.04, 0.88, 1);
    rib.position.set(xPos, -0.19, 0);
    armGroup.add(rib);
  }

  // Iconic dark mechanical mid-forearm ring collar (matches deep recessed seam in reference!)
  const midCollar = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.59, 0.48, 40), titaniumDark));
  midCollar.rotation.z = Math.PI / 2;
  midCollar.scale.set(1, 0.88, 1.04);
  midCollar.position.set(foreOffset + FORE_LEN * 0.76, -0.19, 0);
  armGroup.add(midCollar);

  // Sweeping contoured fiber-optic light lines along the sculpted forearm shell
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
      pts.push(new THREE.Vector3(x, -0.19 + Math.sin(phi) * r * 0.88, Math.cos(phi) * r * 1.04));
    }
    return new THREE.CatmullRomCurve3(pts);
  };

  // Signature neon violet-magenta primary forearm accent line (matches reference image & video!)
  const violetLine = new THREE.Mesh(
    new THREE.TubeGeometry(makeForearmLightCurve(0.24, -0.32, 0.06, 0.84, 0.14), 80, 0.022, 8, false),
    glowViolet,
  );
  armGroup.add(violetLine);

  // Companion electric-cyan upper ridge line & deep-blue lower seam line
  const cyanLine = new THREE.Mesh(
    new THREE.TubeGeometry(makeForearmLightCurve(0.88, 0.64, 0.05, 0.82, 0.06), 72, 0.015, 8, false),
    glowCyan,
  );
  armGroup.add(cyanLine);

  const blueLine = new THREE.Mesh(
    new THREE.TubeGeometry(makeForearmLightCurve(-0.55, -0.78, 0.12, 0.80, 0.05), 64, 0.013, 8, false),
    glowBlue,
  );
  armGroup.add(blueLine);

  /* ======================================================================== */
  /*  5. ARTICULATION & LIGHTING API                                           */
  /* ======================================================================== */
  let currentExtension = 1;

  const setExtension = (e: number) => {
    currentExtension = clamp01(e);
    for (const j of joints) {
      // Progressive mechanical wave: index -> middle -> ring -> pinky -> thumb, proximal -> distal
      const delay = j.fingerIdx * 0.055 + j.segIdx * 0.095;
      const u = easeInOutCubic(clamp01((currentExtension - delay) / 0.62));
      j.group.rotation.z = THREE.MathUtils.lerp(-j.curl, j.restArch, u);
    }
    // Thumb opens outward toward the camera with realistic opposition
    const ut = easeInOutCubic(clamp01((currentExtension - 0.12) / 0.72));
    thumbBase.rotation.y = THREE.MathUtils.lerp(-0.18, 0.42, ut);
    thumbBase.rotation.x = THREE.MathUtils.lerp(-0.38, -0.06, ut);
    thumbBase.rotation.z = THREE.MathUtils.lerp(-0.22, 0.06, ut);
  };

  const glowEntries: [THREE.MeshBasicMaterial, THREE.Color, number][] = [
    [glowCyan, CYAN, 1.15],
    [glowBlue, BLUE, 1.1],
    [glowViolet, VIOLET, 1.15],
  ];

  const setGlow = (g: number, time: number) => {
    const pulse = 1 + Math.sin(time * 2.1) * 0.06 * g;
    for (const [mat, base, gain] of glowEntries) {
      mat.color.copy(base).multiplyScalar((0.35 + g * gain) * pulse);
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
    reach: 3.12,
  };
}
