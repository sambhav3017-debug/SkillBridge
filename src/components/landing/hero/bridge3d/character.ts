import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { clamp01, rng } from "./noise";

/* -------------------------------------------------------------------------- */
/*  Real 65-Bone Rigged GLB Human Character — Realistic Proportions & Attire  */
/*                                                                            */
/*  Upgrades over previous pass:                                               */
/*   1. Trims the Victorian knee-length tailcoat hem of Wolf3D_Outfit_Top     */
/*      cleanly in bind space (`vSbLocalPos.y`) so:                           */
/*       - Student wears a modern WAIST-LENGTH slate-heather woven hoodie     */
/*         (#5a697f) with ribbed hem shading over full dark indigo jeans      */
/*         (no longer looks like a white knee-length doctor's lab coat!).     */
/*       - Professional wears a modern HIP-LENGTH tailored dark navy-charcoal */
/*         business blazer (#1d2738) with crisp white shirt V-collar & navy   */
/*         silk tie over full tailored charcoal dress trousers.               */
/*   2. Strand-textured sculpted hairstyle with procedural anisotropic hair   */
/*      normal + roughness map (natural wavy hair, not a smooth sphere blob). */
/*   3. Natural relaxed shoulder/arm carriage in idle & balanced walk swing.  */
/* -------------------------------------------------------------------------- */

export interface CharacterUpdateParams {
  dt: number;
  speed: number;
  gait: number;
  sweepLocalY: number;
  timelineTime: number;
  seeking?: boolean;
}

export interface CharacterDebug {
  loaded: boolean;
  skinnedMeshCount: number;
  boneCount: number;
  activeClips: string[];
  worldX: number;
  sweepLocalY: number;
}

export interface CharacterHandle {
  root: THREE.Group;
  ready: Promise<void>;
  update: (params: CharacterUpdateParams) => void;
  getDebug: () => CharacterDebug;
  dispose: () => void;
}

function buildDeltaRetargetedClip(
  targetAvatar: THREE.Object3D,
  sourceRoot: THREE.Object3D,
  sourceClip: THREE.AnimationClip,
  clipName: string,
  isIdle: boolean,
  fps = 30,
): THREE.AnimationClip {
  const savedTargetPos = targetAvatar.position.clone();
  const savedTargetQuat = targetAvatar.quaternion.clone();
  const savedTargetScale = targetAvatar.scale.clone();
  const savedParent = targetAvatar.parent;

  if (savedParent) savedParent.remove(targetAvatar);
  targetAvatar.position.set(0, 0, 0);
  targetAvatar.quaternion.identity();
  targetAvatar.scale.set(1, 1, 1);
  targetAvatar.updateMatrixWorld(true);

  sourceRoot.position.set(0, 0, 0);
  sourceRoot.quaternion.identity();
  sourceRoot.scale.set(1, 1, 1);
  sourceRoot.updateMatrixWorld(true);

  const sourceBones = new Map<string, THREE.Object3D>();
  let sourceHip: THREE.Object3D | null = null;
  sourceRoot.traverse((o) => {
    if ((o as THREE.Bone).isBone) {
      sourceBones.set(o.name, o);
      if (/Hips$/i.test(o.name)) sourceHip = o;
    }
  });
  const prefix = sourceHip ? (sourceHip as THREE.Object3D).name.replace(/Hips$/i, "") : "mixamorig";

  const targetBones: THREE.Bone[] = [];
  targetAvatar.traverse((o) => {
    if ((o as THREE.Bone).isBone) targetBones.push(o as THREE.Bone);
  });

  const srcRestWorldQ = new Map<string, THREE.Quaternion>();
  const srcRestQuats = new Map<string, THREE.Quaternion>();
  const srcRestPos = new Map<string, THREE.Vector3>();
  sourceBones.forEach((b, name) => {
    const q = new THREE.Quaternion();
    b.getWorldQuaternion(q);
    srcRestWorldQ.set(name, q);
    srcRestQuats.set(name, b.quaternion.clone());
    srcRestPos.set(name, b.position.clone());
  });

  const tgtRestWorldQ = new Map<string, THREE.Quaternion>();
  const tgtRestLocalQ = new Map<string, THREE.Quaternion>();
  const tgtRestLocalP = new Map<string, THREE.Vector3>();
  let tgtHip: THREE.Bone | null = null;
  for (const b of targetBones) {
    const q = new THREE.Quaternion();
    b.getWorldQuaternion(q);
    tgtRestWorldQ.set(b.name, q);
    tgtRestLocalQ.set(b.name, b.quaternion.clone());
    tgtRestLocalP.set(b.name, b.position.clone());
    if (b.name === "Hips") tgtHip = b;
  }

  const srcHipRestWorld = new THREE.Vector3();
  const tgtHipRestWorld = new THREE.Vector3();
  (sourceHip as THREE.Object3D | null)?.getWorldPosition(srcHipRestWorld);
  tgtHip?.getWorldPosition(tgtHipRestWorld);
  const hipRatio = srcHipRestWorld.y > 0.05 && tgtHipRestWorld.y > 0.05 ? tgtHipRestWorld.y / srcHipRestWorld.y : 1.0;

  const paired: { tgt: THREE.Bone; src: THREE.Object3D; srcRestInv: THREE.Quaternion; tgtRest: THREE.Quaternion }[] = [];
  for (const tb of targetBones) {
    const sb = sourceBones.get(prefix + tb.name) ?? sourceBones.get(tb.name);
    if (!sb) continue;
    if (/Eye|Top_End|Toe_End/i.test(tb.name)) continue;
    const sr = srcRestWorldQ.get(sb.name);
    const tr = tgtRestWorldQ.get(tb.name);
    if (sr && tr) {
      paired.push({ tgt: tb, src: sb, srcRestInv: sr.clone().invert(), tgtRest: tr.clone() });
    }
  }

  const duration = Math.max(0.1, sourceClip.duration);
  const frameCount = Math.max(12, Math.round(duration * fps));
  const times = new Float32Array(frameCount + 1);
  const quatBuffers = new Map<string, Float32Array>();
  for (const p of paired) {
    quatBuffers.set(p.tgt.name, new Float32Array((frameCount + 1) * 4));
  }
  const hipPosBuf = new Float32Array((frameCount + 1) * 3);

  const srcMixer = new THREE.AnimationMixer(sourceRoot);
  const srcAction = srcMixer.clipAction(sourceClip);
  srcAction.play();

  const curSrcWorldQ = new THREE.Quaternion();
  const deltaWorldQ = new THREE.Quaternion();
  const desiredTgtWorldQ = new THREE.Quaternion();
  const parentWorldQ = new THREE.Quaternion();
  const desiredLocalQ = new THREE.Quaternion();
  const curSrcHipWorld = new THREE.Vector3();

  // Compensation between Xbot's horizontal T-pose rest and ReadyPlayerMe's ~52° lowered A-pose rest:
  // Without this Z-abduction offset, Xbot's -75° T->downward arm drop over-adducts RPM's A-pose arms past the hips!
  // Idle keeps a relaxed A-pose carriage; walk uses slightly less abduction so the arms swing freely past the hips.
  const abduct = isIdle ? 0.76 : 0.64;
  const leftUpperArmFix = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.14, 0.0, abduct));
  const rightUpperArmFix = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.14, 0.0, -abduct));
  const leftForeArmFix = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.18, 0.0, 0.12));
  const rightForeArmFix = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.18, 0.0, -0.12));
  const animatedWorldQ = new Map<string, THREE.Quaternion>();

  for (let f = 0; f <= frameCount; f++) {
    const t = (f / frameCount) * duration;
    times[f] = t;
    srcMixer.setTime(t);
    sourceRoot.updateMatrixWorld(true);
    animatedWorldQ.clear();

    if (sourceHip && tgtHip) {
      (sourceHip as THREE.Object3D).getWorldPosition(curSrcHipWorld);
      const restLocal = tgtRestLocalP.get("Hips")!;
      const dy = (curSrcHipWorld.y - srcHipRestWorld.y) * hipRatio;
      hipPosBuf[f * 3 + 0] = restLocal.x;
      hipPosBuf[f * 3 + 1] = restLocal.y + dy;
      hipPosBuf[f * 3 + 2] = restLocal.z;
    }

    for (const p of paired) {
      p.src.getWorldQuaternion(curSrcWorldQ);
      deltaWorldQ.copy(curSrcWorldQ).multiply(p.srcRestInv);
      if (p.tgt.name === "LeftArm") {
        deltaWorldQ.premultiply(leftUpperArmFix);
      } else if (p.tgt.name === "RightArm") {
        deltaWorldQ.premultiply(rightUpperArmFix);
      } else if (isIdle && p.tgt.name === "LeftForeArm") {
        deltaWorldQ.premultiply(leftForeArmFix);
      } else if (isIdle && p.tgt.name === "RightForeArm") {
        deltaWorldQ.premultiply(rightForeArmFix);
      }
      desiredTgtWorldQ.copy(deltaWorldQ).multiply(p.tgtRest).normalize();
      animatedWorldQ.set(p.tgt.name, desiredTgtWorldQ.clone());

      const parent = p.tgt.parent;
      if (parent && animatedWorldQ.has(parent.name)) {
        parentWorldQ.copy(animatedWorldQ.get(parent.name)!);
      } else if (parent && tgtRestWorldQ.has(parent.name)) {
        parentWorldQ.copy(tgtRestWorldQ.get(parent.name)!);
      } else if (parent) {
        parent.getWorldQuaternion(parentWorldQ);
      } else {
        parentWorldQ.identity();
      }

      desiredLocalQ.copy(parentWorldQ).invert().multiply(desiredTgtWorldQ).normalize();

      const buf = quatBuffers.get(p.tgt.name)!;
      if (f > 0) {
        const prevIdx = (f - 1) * 4;
        const dot =
          buf[prevIdx] * desiredLocalQ.x +
          buf[prevIdx + 1] * desiredLocalQ.y +
          buf[prevIdx + 2] * desiredLocalQ.z +
          buf[prevIdx + 3] * desiredLocalQ.w;
        if (dot < 0) {
          desiredLocalQ.x = -desiredLocalQ.x;
          desiredLocalQ.y = -desiredLocalQ.y;
          desiredLocalQ.z = -desiredLocalQ.z;
          desiredLocalQ.w = -desiredLocalQ.w;
        }
      }

      const idx = f * 4;
      buf[idx] = desiredLocalQ.x;
      buf[idx + 1] = desiredLocalQ.y;
      buf[idx + 2] = desiredLocalQ.z;
      buf[idx + 3] = desiredLocalQ.w;
    }
  }

  srcMixer.stopAllAction();

  sourceBones.forEach((b, name) => {
    b.quaternion.copy(srcRestQuats.get(name)!);
    b.position.copy(srcRestPos.get(name)!);
  });
  sourceRoot.updateMatrixWorld(true);

  for (const b of targetBones) {
    b.quaternion.copy(tgtRestLocalQ.get(b.name)!);
    b.position.copy(tgtRestLocalP.get(b.name)!);
  }
  targetAvatar.position.copy(savedTargetPos);
  targetAvatar.quaternion.copy(savedTargetQuat);
  targetAvatar.scale.copy(savedTargetScale);
  if (savedParent) savedParent.add(targetAvatar);
  targetAvatar.updateMatrixWorld(true);

  const tracks: THREE.KeyframeTrack[] = [];
  if (tgtHip) {
    tracks.push(new THREE.VectorKeyframeTrack("Hips.position", times, hipPosBuf));
  }
  for (const p of paired) {
    tracks.push(new THREE.QuaternionKeyframeTrack(`${p.tgt.name}.quaternion`, times, quatBuffers.get(p.tgt.name)!));
  }

  return new THREE.AnimationClip(clipName, duration, tracks);
}

/**
 * Patches Wolf3D_Outfit_* materials to:
 *  1. Trim the knee-length Victorian tailcoat hem (`vSbLocalPos.y < hemCutoff`)
 *     on Wolf3D_Outfit_Top so the student wears a crisp WAIST-LENGTH hoodie
 *     and the professional wears a modern HIP-LENGTH tailored blazer!
 *  2. Add subtle woven cloth micro-shading, shirt V-collar & navy silk tie detail,
 *     and smooth world-Y casual -> professional transition.
 */
function applyOutfitTransitionShader(
  mat: THREE.MeshStandardMaterial,
  key: string,
  casualHex: string,
  proHex: string,
  casualRough: number,
  proRough: number,
  sharedSweepY: { value: number },
  sharedSweepActive: { value: number },
  isTopJacket: boolean,
) {
  mat.map = null;
  mat.color.set("#ffffff");
  mat.metalness = 0.03;
  mat.roughness = 0.82;
  mat.side = THREE.DoubleSide;

  const uCasualColor = { value: new THREE.Color(casualHex) };
  const uProColor = { value: new THREE.Color(proHex) };
  const uCasualRough = { value: casualRough };
  const uProRough = { value: proRough };

  mat.customProgramCacheKey = () => `skillbridge-outfit-v3-${key}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSweepWorldY = sharedSweepY;
    shader.uniforms.uSweepActive = sharedSweepActive;
    shader.uniforms.uCasualColor = uCasualColor;
    shader.uniforms.uProColor = uProColor;
    shader.uniforms.uCasualRough = uCasualRough;
    shader.uniforms.uProRough = uProRough;

    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vSbWorldPos;\nvarying vec3 vSbLocalPos;")
      .replace(
        "#include <worldpos_vertex>",
        `#include <worldpos_vertex>
         vSbLocalPos = position;
         vSbWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );

    const topLogic = isTopJacket
      ? `
        // Trim the knee-length frock coat skirt cleanly:
        // Casual hoodie sits at waist (bind y = 0.96); tailored business blazer sits at hip (bind y = 0.86).
        // (In T-pose bind space, sleeves are at y ~ 1.38..1.52 so only the lower coat-tail skirt is trimmed!)
        float hemCutoff = mix(0.96, 0.865, sbProMask);
        if (vSbLocalPos.y < hemCutoff) discard;

        // Subtle woven fabric micro-grain
        float weave = sin(vSbLocalPos.x * 260.0) * sin(vSbLocalPos.y * 260.0) * 0.025;

        // Casual hoodie ribbed waistband & kangaroo-pocket shading
        float ribBand = 1.0 - smoothstep(0.96, 1.01, vSbLocalPos.y);
        vec3 casCol = uCasualColor * (1.0 - ribBand * 0.14 + weave);

        // Professional tailored blazer: crisp white dress shirt V-neck + deep navy silk tie
        float chestV = smoothstep(1.26, 1.44, vSbLocalPos.y)
                     * smoothstep(0.085, 0.02, abs(vSbLocalPos.x) - (vSbLocalPos.y - 1.26) * 0.22)
                     * smoothstep(0.04, 0.10, vSbLocalPos.z);
        float tieStrip = chestV * (1.0 - smoothstep(0.012, 0.024, abs(vSbLocalPos.x)));
        vec3 shirtCol = vec3(0.90, 0.93, 0.97);
        vec3 tieCol   = vec3(0.09, 0.16, 0.34);
        vec3 proCol   = mix(uProColor * (1.0 + weave * 0.7), shirtCol, chestV * 0.88);
        proCol        = mix(proCol, tieCol, tieStrip * 0.92);
      `
      : `
        float weave = sin(vSbLocalPos.x * 220.0) * sin(vSbLocalPos.y * 220.0) * 0.02;
        vec3 casCol = uCasualColor * (1.0 + weave);
        vec3 proCol = uProColor * (1.0 + weave * 0.6);
      `;

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
         uniform float uSweepWorldY;
         uniform float uSweepActive;
         uniform vec3 uCasualColor;
         uniform vec3 uProColor;
         uniform float uCasualRough;
         uniform float uProRough;
         varying vec3 vSbWorldPos;
         varying vec3 vSbLocalPos;`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
         float sbProMask = 1.0 - smoothstep(uSweepWorldY - 0.14, uSweepWorldY + 0.14, vSbWorldPos.y);
         ${topLogic}
         diffuseColor.rgb = mix(casCol, proCol, sbProMask);`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
         float sbRoughMask = 1.0 - smoothstep(uSweepWorldY - 0.14, uSweepWorldY + 0.14, vSbWorldPos.y);
         roughnessFactor = mix(uCasualRough, uProRough, sbRoughMask);`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
         float sbEdge = exp(-pow((vSbWorldPos.y - uSweepWorldY) / 0.07, 2.0)) * uSweepActive;
         totalEmissiveRadiance += mix(vec3(0.12, 0.68, 0.94), vec3(0.58, 0.32, 0.92), 0.35) * sbEdge * 0.16;`,
      );
  };
  mat.needsUpdate = true;
}

/** Generates directional hair-strand normal + roughness map so hair reads with real fibrous texture. */
function makeHairStrandNormalMap(): THREE.CanvasTexture {
  const s = 256;
  const canvas = document.createElement("canvas");
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "rgb(128,128,255)";
  ctx.fillRect(0, 0, s, s);
  const r = rng(612);
  for (let x = 0; x < s; x += 2) {
    const nx = 128 + Math.floor((r() - 0.5) * 76);
    const ny = 128 + Math.floor((r() - 0.5) * 22);
    ctx.fillStyle = `rgb(${nx},${ny},242)`;
    ctx.fillRect(x, 0, 2, s);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  return tex;
}

/** Natural strand-textured dark brown hairstyle sculpted tightly to the GLB Head bone. */
function buildStudentHair(hairNormalMap: THREE.Texture): THREE.Group {
  const hairGrp = new THREE.Group();
  hairGrp.name = "student-hair";

  const hairMat = new THREE.MeshPhysicalMaterial({
    color: "#231914",
    normalMap: hairNormalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.56,
    metalness: 0.04,
    sheen: 0.6,
    sheenColor: new THREE.Color("#634938"),
    sheenRoughness: 0.45,
  });

  // Fitted natural cranial base (tapered, not bulbous)
  const capGeo = new THREE.SphereGeometry(0.109, 28, 22, 0, Math.PI * 2, 0, Math.PI * 0.64);
  capGeo.scale(0.91, 1.03, 1.05);
  const cap = new THREE.Mesh(capGeo, hairMat);
  cap.position.set(0, 0.088, -0.006);
  cap.rotation.x = -0.12;
  cap.castShadow = true;
  hairGrp.add(cap);

  // Tapered directional hair locks (forelock, side part, temples, nape — kept naturally close to the brow)
  const locks: [number, number, number, number, number, number, number, number][] = [
    [0.012, 0.168, 0.036, 0.046, 0.025, 0.056, 0.18, 0.12],
    [-0.036, 0.164, 0.032, 0.042, 0.024, 0.050, 0.16, -0.16],
    [0.042, 0.160, 0.028, 0.040, 0.024, 0.048, -0.10, 0.20],
    [0.016, 0.154, 0.060, 0.038, 0.018, 0.030, 0.28, 0.08],
    [-0.026, 0.150, 0.056, 0.032, 0.017, 0.028, 0.30, -0.14],
    [0.0, 0.124, -0.072, 0.062, 0.052, 0.046, -0.16, 0.0],
    [-0.072, 0.098, -0.008, 0.022, 0.046, 0.050, 0.05, 0.08],
    [0.072, 0.098, -0.008, 0.022, 0.046, 0.050, 0.05, -0.08],
    [0.0, 0.056, -0.086, 0.050, 0.042, 0.030, -0.08, 0.0],
  ];

  for (const [x, y, z, sx, sy, sz, rx, rz] of locks) {
    const lock = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), hairMat);
    lock.scale.set(sx, sy, sz);
    lock.position.set(x, y, z);
    lock.rotation.set(rx, 0, rz);
    lock.castShadow = true;
    hairGrp.add(lock);
  }

  return hairGrp;
}

function buildStudentBackpack(casualClipPlane: THREE.Plane): THREE.Group {
  const grp = new THREE.Group();
  grp.name = "student-backpack";

  const packMat = new THREE.MeshStandardMaterial({
    color: "#222936",
    roughness: 0.76,
    metalness: 0.08,
    clippingPlanes: [casualClipPlane],
    clipShadows: true,
    side: THREE.DoubleSide,
  });

  const trimMat = new THREE.MeshStandardMaterial({
    color: "#364054",
    roughness: 0.62,
    metalness: 0.14,
    clippingPlanes: [casualClipPlane],
    clipShadows: true,
    side: THREE.DoubleSide,
  });

  const zipMat = new THREE.MeshStandardMaterial({
    color: "#9aa5b8",
    roughness: 0.28,
    metalness: 0.86,
    clippingPlanes: [casualClipPlane],
  });

  const mainBody = new THREE.Mesh(new RoundedBoxGeometry(0.27, 0.38, 0.145, 4, 0.055), packMat);
  mainBody.castShadow = true;
  mainBody.receiveShadow = true;
  grp.add(mainBody);

  const frontPocket = new THREE.Mesh(new RoundedBoxGeometry(0.21, 0.17, 0.052, 3, 0.024), trimMat);
  frontPocket.position.set(0, -0.072, -0.082);
  frontPocket.castShadow = true;
  grp.add(frontPocket);

  const zipStrip = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.011, 0.014), zipMat);
  zipStrip.position.set(0, 0.014, -0.108);
  grp.add(zipStrip);

  const topHandle = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.009, 8, 16, Math.PI), trimMat);
  topHandle.position.set(0, 0.19, 0.01);
  grp.add(topHandle);

  for (const s of [-1, 1]) {
    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.148, 0.014, 8, 22, Math.PI * 0.92), packMat);
    strap.rotation.set(0, Math.PI / 2, Math.PI * 0.56);
    strap.position.set(s * 0.108, 0.048, 0.112);
    strap.scale.set(1.0, 1.16, 0.7);
    strap.castShadow = true;
    grp.add(strap);
  }

  return grp;
}

function buildProfessionalLaptop(proClipPlane: THREE.Plane): THREE.Group {
  const grp = new THREE.Group();
  grp.name = "professional-laptop";

  const bodyMat = new THREE.MeshStandardMaterial({
    color: "#c4ccd8",
    roughness: 0.25,
    metalness: 0.85,
    clippingPlanes: [proClipPlane],
    clipShadows: true,
    side: THREE.DoubleSide,
  });

  const edgeMat = new THREE.MeshStandardMaterial({
    color: "#222938",
    roughness: 0.38,
    metalness: 0.55,
    clippingPlanes: [proClipPlane],
  });

  const chassis = new THREE.Mesh(new RoundedBoxGeometry(0.02, 0.21, 0.30, 3, 0.007), bodyMat);
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  grp.add(chassis);

  const hinge = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.014, 0.24), edgeMat);
  hinge.position.set(0, 0.096, 0);
  grp.add(hinge);

  return grp;
}

export function createHumanCharacter(): CharacterHandle {
  const root = new THREE.Group();
  root.name = "skillbridge-rigged-human";

  const modelContainer = new THREE.Group();
  root.add(modelContainer);

  const sweepWorldY = { value: -2.0 };
  const sweepActive = { value: 0.0 };
  const casualClipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 10);
  const proClipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), -10);
  const hairNormalMap = makeHairStrandNormalMap();

  let mixer: THREE.AnimationMixer | null = null;
  let idleAction: THREE.AnimationAction | null = null;
  let walkAction: THREE.AnimationAction | null = null;
  let loaded = false;
  let skinnedMeshCount = 0;
  let boneCount = 0;
  let lastSweepLocalY = -0.25;
  let laptopMesh: THREE.Group | null = null;
  let backpackMesh: THREE.Group | null = null;
  let disposed = false;

  const loader = new GLTFLoader();

  const ready = Promise.all([
    loader.loadAsync("/models/hero/character.glb"),
    loader.loadAsync("/models/hero/mixamo-rig.glb"),
  ]).then(([charGltf, rigGltf]) => {
    if (disposed) return;

    const avatar = charGltf.scene;
    modelContainer.add(avatar);

    let headBone: THREE.Object3D | null = null;
    let spine2Bone: THREE.Object3D | null = null;
    let leftForeArmBone: THREE.Object3D | null = null;

    avatar.traverse((obj) => {
      if (obj.name === "Wolf3D_Headwear" || obj.name === "Wolf3D_Beard") {
        obj.visible = false;
        return;
      }

      if ((obj as THREE.Bone).isBone) {
        boneCount++;
        if (obj.name === "Head") headBone = obj;
        if (obj.name === "Spine2") spine2Bone = obj;
        if (obj.name === "LeftForeArm") leftForeArmBone = obj;
      }

      const sm = obj as THREE.SkinnedMesh;
      if (sm.isSkinnedMesh) {
        skinnedMeshCount++;
        sm.castShadow = true;
        sm.receiveShadow = true;
        sm.frustumCulled = false;

        const mat = sm.material as THREE.MeshStandardMaterial;
        if (mat && mat.isMeshStandardMaterial) {
          if (sm.name === "Wolf3D_Outfit_Top") {
            // Waist-length slate-heather casual hoodie (#5f6f86) -> hip-length tailored navy-charcoal blazer (#1d2738)
            applyOutfitTransitionShader(mat, "top", "#5f6f86", "#1d2738", 0.88, 0.52, sweepWorldY, sweepActive, true);
          } else if (sm.name === "Wolf3D_Outfit_Bottom") {
            // Full dark indigo denim jeans -> tailored charcoal dress trousers
            applyOutfitTransitionShader(mat, "bottom", "#26344b", "#182130", 0.86, 0.5, sweepWorldY, sweepActive, false);
          } else if (sm.name === "Wolf3D_Outfit_Footwear") {
            // Clean athletic sneakers -> polished dark oxford leather dress shoes
            applyOutfitTransitionShader(mat, "shoes", "#dfe5ef", "#181515", 0.55, 0.24, sweepWorldY, sweepActive, false);
          } else if (sm.name === "Wolf3D_Head" || sm.name === "Wolf3D_Body") {
            mat.roughness = 0.58;
            mat.metalness = 0.0;
            mat.envMapIntensity = 0.75;
          }
        }
      }
    });

    if (headBone) {
      (headBone as THREE.Object3D).add(buildStudentHair(hairNormalMap));
    }
    if (spine2Bone) {
      backpackMesh = buildStudentBackpack(casualClipPlane);
      backpackMesh.position.set(0, 0.05, -0.17);
      (spine2Bone as THREE.Object3D).add(backpackMesh);
    }
    if (leftForeArmBone) {
      laptopMesh = buildProfessionalLaptop(proClipPlane);
      laptopMesh.position.set(0.052, 0.155, 0.042);
      laptopMesh.rotation.set(0.05, 0.08, 0.12);
      (leftForeArmBone as THREE.Object3D).add(laptopMesh);
    }

    const rawIdle = rigGltf.animations.find((a) => a.name.toLowerCase() === "idle") ?? rigGltf.animations[0];
    const rawWalk = rigGltf.animations.find((a) => a.name.toLowerCase() === "walk") ?? rigGltf.animations[0];

    if (rawIdle && rawWalk) {
      const idleClip = buildDeltaRetargetedClip(avatar, rigGltf.scene, rawIdle, "SkillBridge_Idle", true, 30);
      const walkClip = buildDeltaRetargetedClip(avatar, rigGltf.scene, rawWalk, "SkillBridge_Walk", false, 30);

      mixer = new THREE.AnimationMixer(avatar);
      idleAction = mixer.clipAction(idleClip);
      walkAction = mixer.clipAction(walkClip);
      idleAction.enabled = true;
      walkAction.enabled = true;
      idleAction.setEffectiveWeight(1);
      walkAction.setEffectiveWeight(0);
      idleAction.play();
      walkAction.play();

      const prevRootPos = root.position.clone();
      root.position.set(0, 0, 0);
      mixer.setTime(0);
      avatar.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(avatar);
      if (Number.isFinite(box.min.y)) {
        modelContainer.position.y = -box.min.y * 0.92;
      }
      root.position.copy(prevRootPos);
    }

    modelContainer.scale.setScalar(0.92);
    loaded = true;
  });

  const _worldPos = new THREE.Vector3();

  const update = (p: CharacterUpdateParams) => {
    lastSweepLocalY = p.sweepLocalY;

    root.updateMatrixWorld();
    const baseY = root.getWorldPosition(_worldPos).y;
    const worldSweep = baseY + p.sweepLocalY;
    sweepWorldY.value = worldSweep;
    casualClipPlane.constant = -worldSweep;
    proClipPlane.constant = worldSweep;

    const active =
      p.sweepLocalY > -0.05 && p.sweepLocalY < 1.85
        ? Math.sin(Math.PI * clamp01((p.sweepLocalY + 0.05) / 1.9))
        : 0;
    sweepActive.value = active;

    if (backpackMesh) {
      backpackMesh.visible = p.sweepLocalY < 1.55;
    }
    if (laptopMesh) {
      laptopMesh.visible = p.sweepLocalY > 0.65;
    }

    if (mixer && idleAction && walkAction) {
      const w = clamp01(p.gait);
      idleAction.setEffectiveWeight(1 - w);
      walkAction.setEffectiveWeight(w);
      const walkTimeScale = Math.max(0.78, p.speed * 0.95);
      walkAction.setEffectiveTimeScale(walkTimeScale);
      idleAction.setEffectiveTimeScale(0.82);

      if (p.seeking) {
        mixer.setTime(p.timelineTime * (w > 0.2 ? 0.95 : 0.82));
      } else {
        mixer.update(p.dt);
      }
    }
  };

  const getDebug = (): CharacterDebug => {
    root.getWorldPosition(_worldPos);
    const activeClips: string[] = [];
    if (idleAction && idleAction.getEffectiveWeight() > 0.05) activeClips.push("SkillBridge_Idle");
    if (walkAction && walkAction.getEffectiveWeight() > 0.05) activeClips.push("SkillBridge_Walk");
    return {
      loaded,
      skinnedMeshCount,
      boneCount,
      activeClips,
      worldX: Number(_worldPos.x.toFixed(3)),
      sweepLocalY: Number(lastSweepLocalY.toFixed(3)),
    };
  };

  const dispose = () => {
    disposed = true;
    mixer?.stopAllAction();
    mixer = null;
    hairNormalMap.dispose();
  };

  return { root, ready, update, getDebug, dispose };
}
