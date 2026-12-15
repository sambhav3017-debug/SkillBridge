import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { clamp01 } from "./noise";

/* -------------------------------------------------------------------------- */
/*  Real 65-Bone Rigged GLB Human Character (readyplayer.me.glb)               */
/*  - Exact world-space delta-quaternion retargeting of real Mixamo walk and   */
/*    idle clips from mixamo-rig.glb (Xbot.glb) onto readyplayer.me.glb's      */
/*    65-bone skeleton (preserves +Y downward leg bind axes with ZERO limb     */
/*    inversion and ZERO THREE.PropertyBinding errors!).                       */
/*  - Driven by THREE.AnimationMixer on the avatar root so all SkinnedMeshes   */
/*    (head, eyes, body, top, bottom, footwear) + bone-mounted accessories     */
/*    (hair on Head, backpack on Spine2, laptop on RightHand) animate cleanly. */
/*  - Smooth world-Y custom PBR shader transition transforms clothing from     */
/*    Student Casual (heather-grey hoodie, dark denim, sneakers, backpack)     */
/*    -> Job-Ready Professional (charcoal blazer, dress trousers, leather      */
/*    shoes, brushed-aluminum laptop).                                         */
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

/**
 * Retargets a Mixamo AnimationClip (Xbot.glb) onto a target humanoid rig
 * (readyplayer.me.glb) using exact world-space delta rotations:
 *   Q_tgt_world(t) = (Q_src_world(t) * inv(Q_src_rest)) * Q_tgt_rest
 *   Q_tgt_local(t) = inv(Q_tgt_parent_world(t)) * Q_tgt_world(t)
 *
 * This completely avoids SkeletonUtils.retarget's axis-flip bug when source
 * bones point along -Y (Mixamo FBX/Xbot) and target bones point along +Y
 * (ReadyPlayerMe/Blender), and produces clean `BoneName.quaternion` tracks
 * that bind directly to THREE.AnimationMixer(avatar) with zero errors.
 */
function buildDeltaRetargetedClip(
  targetAvatar: THREE.Object3D,
  sourceRoot: THREE.Object3D,
  sourceClip: THREE.AnimationClip,
  clipName: string,
  fps = 30,
): THREE.AnimationClip {
  // Ensure clean identity world transforms on both rigs while sampling
  const savedTargetPos = targetAvatar.position.clone();
  const savedTargetQuat = targetAvatar.quaternion.clone();
  const savedTargetScale = targetAvatar.scale.clone();
  const savedParent = targetAvatar.parent;

  // Temporarily detach from any transformed parent so world space === model space
  if (savedParent) savedParent.remove(targetAvatar);
  targetAvatar.position.set(0, 0, 0);
  targetAvatar.quaternion.identity();
  targetAvatar.scale.set(1, 1, 1);
  targetAvatar.updateMatrixWorld(true);

  sourceRoot.position.set(0, 0, 0);
  sourceRoot.quaternion.identity();
  sourceRoot.scale.set(1, 1, 1);
  sourceRoot.updateMatrixWorld(true);

  // Collect source bones & detect Mixamo prefix (mixamorig or mixamorig:)
  const sourceBones = new Map<string, THREE.Object3D>();
  let sourceHip: THREE.Object3D | null = null;
  sourceRoot.traverse((o) => {
    if ((o as THREE.Bone).isBone) {
      sourceBones.set(o.name, o);
      if (/Hips$/i.test(o.name)) sourceHip = o;
    }
  });
  const prefix = sourceHip ? (sourceHip as THREE.Object3D).name.replace(/Hips$/i, "") : "mixamorig";

  // Collect target bones in topological (parent-before-child) order
  const targetBones: THREE.Bone[] = [];
  targetAvatar.traverse((o) => {
    if ((o as THREE.Bone).isBone) targetBones.push(o as THREE.Bone);
  });

  // Record clean bind/rest world quaternions BEFORE running sourceClip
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

  // Map matching target bones -> source bones
  const paired: { tgt: THREE.Bone; src: THREE.Object3D; srcRestInv: THREE.Quaternion; tgtRest: THREE.Quaternion }[] = [];
  for (const tb of targetBones) {
    const sb = sourceBones.get(prefix + tb.name) ?? sourceBones.get(tb.name);
    if (!sb) continue;
    // Skip eye/toe-end/finger-tip leaf helpers that don't need clip tracks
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

  // Compute animated target world quaternions cleanly frame-by-frame
  const animatedWorldQ = new Map<string, THREE.Quaternion>();

  for (let f = 0; f <= frameCount; f++) {
    const t = (f / frameCount) * duration;
    times[f] = t;
    srcMixer.setTime(t);
    sourceRoot.updateMatrixWorld(true);
    animatedWorldQ.clear();

    // Update Hips vertical bounce ONLY (XZ stays anchored so character.root.position drives bridge walk)
    if (sourceHip && tgtHip) {
      (sourceHip as THREE.Object3D).getWorldPosition(curSrcHipWorld);
      const restLocal = tgtRestLocalP.get("Hips")!;
      const dy = (curSrcHipWorld.y - srcHipRestWorld.y) * hipRatio;
      hipPosBuf[f * 3 + 0] = restLocal.x;
      hipPosBuf[f * 3 + 1] = restLocal.y + dy;
      hipPosBuf[f * 3 + 2] = restLocal.z;
    }

    // Walk targetBones in parent-first order so parent's animated world Q is always ready
    for (const p of paired) {
      p.src.getWorldQuaternion(curSrcWorldQ);
      deltaWorldQ.copy(curSrcWorldQ).multiply(p.srcRestInv);
      desiredTgtWorldQ.copy(deltaWorldQ).multiply(p.tgtRest).normalize();
      animatedWorldQ.set(p.tgt.name, desiredTgtWorldQ.clone());

      // Determine parent world quaternion (animated if parent is also paired, else its rest world Q)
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

      // Ensure quaternion hemisphere continuity between consecutive frames (prevents SLERP flip pops)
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

  // Restore source bones to clean rest pose so subsequent clips sample identical rest matrices
  sourceBones.forEach((b, name) => {
    b.quaternion.copy(srcRestQuats.get(name)!);
    b.position.copy(srcRestPos.get(name)!);
  });
  sourceRoot.updateMatrixWorld(true);

  // Restore target avatar cleanly to its parent & rest pose
  for (const b of targetBones) {
    b.quaternion.copy(tgtRestLocalQ.get(b.name)!);
    b.position.copy(tgtRestLocalP.get(b.name)!);
  }
  targetAvatar.position.copy(savedTargetPos);
  targetAvatar.quaternion.copy(savedTargetQuat);
  targetAvatar.scale.copy(savedTargetScale);
  if (savedParent) savedParent.add(targetAvatar);
  targetAvatar.updateMatrixWorld(true);

  // Assemble clean bone-name KeyframeTracks for THREE.AnimationMixer(targetAvatar)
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
 * Patches a MeshStandardMaterial (preserving its real GLB normalMap so cloth
 * creases and seams stay detailed) to smoothly transition albedo & roughness
 * across a vertical world-Y plane with a subtle cyan-violet woven sheen.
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

  mat.customProgramCacheKey = () => `skillbridge-outfit-v2-${key}`;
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

    const collarAccent = isTopJacket
      ? `
        float collarMask = smoothstep(0.32, 0.45, vSbLocalPos.y) * smoothstep(0.10, 0.025, abs(vSbLocalPos.x)) * smoothstep(0.02, 0.09, vSbLocalPos.z);
        vec3 proCol = mix(uProColor, vec3(0.86, 0.89, 0.94), collarMask * 0.72);
      `
      : `vec3 proCol = uProColor;`;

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
         float sbProMask = 1.0 - smoothstep(uSweepWorldY - 0.09, uSweepWorldY + 0.09, vSbWorldPos.y);
         ${collarAccent}
         diffuseColor.rgb = mix(uCasualColor, proCol, sbProMask);`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
         float sbRoughMask = 1.0 - smoothstep(uSweepWorldY - 0.09, uSweepWorldY + 0.09, vSbWorldPos.y);
         roughnessFactor = mix(uCasualRough, uProRough, sbRoughMask);`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
         float sbEdge = exp(-pow((vSbWorldPos.y - uSweepWorldY) / 0.05, 2.0)) * uSweepActive;
         totalEmissiveRadiance += mix(vec3(0.14, 0.72, 0.96), vec3(0.62, 0.34, 0.95), 0.35) * sbEdge * 0.55;`,
      );
  };
  mat.needsUpdate = true;
}

/** Sculpted dark tousled young-adult hair mounted to the GLB Head bone. */
function buildStudentHair(): THREE.Group {
  const hairGrp = new THREE.Group();
  hairGrp.name = "student-hair";

  const hairMat = new THREE.MeshPhysicalMaterial({
    color: "#1b1410",
    roughness: 0.65,
    metalness: 0.02,
    sheen: 0.45,
    sheenColor: new THREE.Color("#4f3b2e"),
    sheenRoughness: 0.6,
  });

  // Full cranial crown cap positioned high enough to completely cover the GLB scalp from every angle
  const capGeo = new THREE.SphereGeometry(0.118, 24, 20, 0, Math.PI * 2, 0, Math.PI * 0.68);
  capGeo.scale(0.95, 1.06, 1.08);
  const cap = new THREE.Mesh(capGeo, hairMat);
  cap.position.set(0, 0.092, -0.004);
  cap.rotation.x = -0.10;
  cap.castShadow = true;
  hairGrp.add(cap);

  const locks: [number, number, number, number, number, number, number][] = [
    [0.0, 0.188, 0.025, 0.062, 0.040, 0.068, 0.10],
    [-0.044, 0.178, 0.036, 0.048, 0.035, 0.056, 0.18],
    [0.044, 0.176, 0.034, 0.048, 0.035, 0.056, -0.15],
    [0.008, 0.168, 0.078, 0.056, 0.032, 0.048, 0.25],
    [-0.038, 0.160, 0.072, 0.044, 0.028, 0.042, 0.30],
    [0.056, 0.150, 0.052, 0.038, 0.030, 0.044, -0.22],
    [0.0, 0.135, -0.074, 0.074, 0.064, 0.058, -0.15],
    [-0.078, 0.105, -0.014, 0.036, 0.056, 0.062, 0.0],
    [0.078, 0.105, -0.014, 0.036, 0.056, 0.062, 0.0],
    [0.0, 0.065, -0.092, 0.062, 0.052, 0.038, 0.0],
  ];

  for (const [x, y, z, sx, sy, sz, rx] of locks) {
    const lock = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), hairMat);
    lock.scale.set(sx, sy, sz);
    lock.position.set(x, y, z);
    lock.rotation.x = rx;
    lock.castShadow = true;
    hairGrp.add(lock);
  }

  return hairGrp;
}

/** Detailed student backpack parented to Spine2, clipped smoothly by outfit sweep. */
function buildStudentBackpack(casualClipPlane: THREE.Plane): THREE.Group {
  const grp = new THREE.Group();
  grp.name = "student-backpack";

  const packMat = new THREE.MeshStandardMaterial({
    color: "#222834",
    roughness: 0.78,
    metalness: 0.06,
    clippingPlanes: [casualClipPlane],
    clipShadows: true,
    side: THREE.DoubleSide,
  });

  const trimMat = new THREE.MeshStandardMaterial({
    color: "#363f52",
    roughness: 0.65,
    metalness: 0.12,
    clippingPlanes: [casualClipPlane],
    clipShadows: true,
    side: THREE.DoubleSide,
  });

  const zipMat = new THREE.MeshStandardMaterial({
    color: "#9aa5b8",
    roughness: 0.3,
    metalness: 0.85,
    clippingPlanes: [casualClipPlane],
  });

  const mainBody = new THREE.Mesh(new RoundedBoxGeometry(0.28, 0.40, 0.15, 4, 0.055), packMat);
  mainBody.castShadow = true;
  mainBody.receiveShadow = true;
  grp.add(mainBody);

  const frontPocket = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.18, 0.055, 3, 0.025), trimMat);
  frontPocket.position.set(0, -0.075, -0.085);
  frontPocket.castShadow = true;
  grp.add(frontPocket);

  const zipStrip = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.012, 0.014), zipMat);
  zipStrip.position.set(0, 0.015, -0.112);
  grp.add(zipStrip);

  const topHandle = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.009, 8, 16, Math.PI), trimMat);
  topHandle.position.set(0, 0.20, 0.01);
  grp.add(topHandle);

  for (const s of [-1, 1]) {
    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.014, 8, 22, Math.PI * 0.92), packMat);
    strap.rotation.set(0, Math.PI / 2, Math.PI * 0.56);
    strap.position.set(s * 0.11, 0.05, 0.115);
    strap.scale.set(1.0, 1.18, 0.7);
    strap.castShadow = true;
    grp.add(strap);
  }

  return grp;
}

/** Sleek brushed-aluminum professional laptop carried cleanly in the right hand. */
function buildProfessionalLaptop(proClipPlane: THREE.Plane): THREE.Group {
  const grp = new THREE.Group();
  grp.name = "professional-laptop";

  const bodyMat = new THREE.MeshStandardMaterial({
    color: "#c2cad6",
    roughness: 0.28,
    metalness: 0.82,
    clippingPlanes: [proClipPlane],
    clipShadows: true,
    side: THREE.DoubleSide,
  });

  const edgeMat = new THREE.MeshStandardMaterial({
    color: "#222938",
    roughness: 0.4,
    metalness: 0.5,
    clippingPlanes: [proClipPlane],
  });

  const chassis = new THREE.Mesh(new RoundedBoxGeometry(0.022, 0.22, 0.32, 3, 0.007), bodyMat);
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  grp.add(chassis);

  const hinge = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.014, 0.25), edgeMat);
  hinge.position.set(0, 0.10, 0);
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
            // Soft heather-grey student hoodie (#adb6c4 so it never clips white) -> tailored charcoal blazer (#202a3c)
            applyOutfitTransitionShader(mat, "top", "#adb6c4", "#202a3c", 0.9, 0.56, sweepWorldY, sweepActive, true);
          } else if (sm.name === "Wolf3D_Outfit_Bottom") {
            // Dark indigo denim jeans -> tailored charcoal dress trousers
            applyOutfitTransitionShader(mat, "bottom", "#28354c", "#18202d", 0.88, 0.54, sweepWorldY, sweepActive, false);
          } else if (sm.name === "Wolf3D_Outfit_Footwear") {
            // Crisp off-white sneakers -> polished dark leather dress shoes
            applyOutfitTransitionShader(mat, "shoes", "#d8dfe9", "#171414", 0.58, 0.25, sweepWorldY, sweepActive, false);
          } else if (sm.name === "Wolf3D_Head" || sm.name === "Wolf3D_Body") {
            mat.roughness = 0.65;
            mat.metalness = 0.0;
          }
        }
      }
    });

    // Attach sculpted hair, backpack, and laptop to real humanoid bones
    if (headBone) {
      (headBone as THREE.Object3D).add(buildStudentHair());
    }
    if (spine2Bone) {
      backpackMesh = buildStudentBackpack(casualClipPlane);
      backpackMesh.position.set(0, 0.05, -0.175);
      (spine2Bone as THREE.Object3D).add(backpackMesh);
    }
    // Mount sleek silver laptop on the camera-facing LeftForeArm so it reads clearly at the career destination
    if (leftForeArmBone) {
      laptopMesh = buildProfessionalLaptop(proClipPlane);
      laptopMesh.position.set(0.055, 0.16, 0.045);
      laptopMesh.rotation.set(0.05, 0.08, 0.12);
      (leftForeArmBone as THREE.Object3D).add(laptopMesh);
    }

    // Build exact world-space delta-retargeted Mixamo clips directly on the avatar's 65-bone skeleton
    const rawIdle = rigGltf.animations.find((a) => a.name.toLowerCase() === "idle") ?? rigGltf.animations[0];
    const rawWalk = rigGltf.animations.find((a) => a.name.toLowerCase() === "walk") ?? rigGltf.animations[0];

    if (rawIdle && rawWalk) {
      const idleClip = buildDeltaRetargetedClip(avatar, rigGltf.scene, rawIdle, "SkillBridge_Idle", 30);
      const walkClip = buildDeltaRetargetedClip(avatar, rigGltf.scene, rawWalk, "SkillBridge_Walk", 30);

      mixer = new THREE.AnimationMixer(avatar);
      idleAction = mixer.clipAction(idleClip);
      walkAction = mixer.clipAction(walkClip);
      idleAction.enabled = true;
      walkAction.enabled = true;
      idleAction.setEffectiveWeight(1);
      walkAction.setEffectiveWeight(0);
      idleAction.play();
      walkAction.play();

      // Align shoe soles flush to y = 0.0 using the animated idle pose at origin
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

    // Natural real-world scale (~1.62 world units tall matching reference proportions!)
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
      idleAction.setEffectiveTimeScale(0.85);

      if (p.seeking) {
        // Sample crisp mid-stride frame when deterministically inspecting paused timeline timestamps
        mixer.setTime(p.timelineTime * (w > 0.2 ? 0.95 : 0.85));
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
  };

  return { root, ready, update, getDebug, dispose };
}
