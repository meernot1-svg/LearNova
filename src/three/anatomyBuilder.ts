import * as THREE from 'three';
import { OrganismId } from '../data/livingAnatomyData';
import { buildHumanSpecializedOrgan } from './humanOrganBuilders';
import { buildMicrobeOrPlantSpecimen } from './microbeAndPlantBuilders';
import { buildAnimalOrArthropodSpecimen } from './animalVertebrateArthropodBuilders';
import {
  buildHumanBodyAtlasSpecimen,
  buildUpgradedHumanSkeletonParts,
} from './humanBodyAtlasBuilder';

export interface InteractivePartEntry {
  partId: string;
  group: THREE.Group;
  meshes: THREE.Mesh[];
  basePos: THREE.Vector3;
  explodeOffset: THREE.Vector3;
  baseEmissiveMap: WeakMap<THREE.Mesh, THREE.Color>;
  baseOpacityMap: WeakMap<THREE.Mesh, number>;
  baseTransparentMap: WeakMap<THREE.Mesh, boolean>;
  baseDepthWriteMap: WeakMap<THREE.Mesh, boolean>;
}

export interface SpecimenBuildResult {
  root: THREE.Group;
  parts: Map<string, InteractivePartEntry>;
  clickableMeshes: THREE.Mesh[];
  shellMeshes: THREE.Mesh[];
  textures: THREE.Texture[];
  updateAnimation: (elapsed: number, delta: number) => void;
}

// Module-scope scratch math helpers (zero GC inside animation loops)
const _animDummy = new THREE.Object3D();
const _animPt = new THREE.Vector3();
const _animTan = new THREE.Vector3();

// ---------- Procedural CanvasTexture Generators (Zero external assets) ----------

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function createRadialShadowTexture(maxAniso: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 126);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.62)');
  grad.addColorStop(0.5, 'rgba(0, 0, 0, 0.28)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createPedestalRingTexture(maxAniso: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle brushed concentric bands
  for (let r = 20; r < 248; r += 18) {
    ctx.strokeStyle = r % 54 === 0 ? 'rgba(148, 163, 184, 0.22)' : 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = r % 54 === 0 ? 2 : 1;
    ctx.beginPath();
    ctx.arc(256, 256, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Degree tick marks around outer bezel
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const inner = i % 6 === 0 ? 226 : 236;
    const outer = 246;
    ctx.beginPath();
    ctx.moveTo(256 + Math.cos(a) * inner, 256 + Math.sin(a) * inner);
    ctx.lineTo(256 + Math.cos(a) * outer, 256 + Math.sin(a) * outer);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

export function createBrainBumpTexture(maxAniso: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#999999';
  ctx.fillRect(0, 0, 256, 256);

  ctx.lineCap = 'round';
  for (let i = 0; i < 42; i++) {
    const x0 = (i * 53) % 256;
    const y0 = (i * 97) % 256;
    ctx.strokeStyle = i % 2 === 0 ? '#3a3a3a' : '#dedede';
    ctx.lineWidth = 4 + (i % 3) * 2;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.bezierCurveTo(
      (x0 + 35) % 256,
      (y0 - 28 + 256) % 256,
      (x0 + 70) % 256,
      (y0 + 32) % 256,
      (x0 + 102) % 256,
      (y0 + 8) % 256
    );
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

export function createTissueMicroTexture(maxAniso: number, baseTone = '#8a8a8a'): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = baseTone;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle organic capillary web & cellular lobule relief
  for (let i = 0; i < 64; i++) {
    const x = (i * 61) % 256;
    const y = (i * 109) % 256;
    const r = 6 + (i % 5) * 4;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.14)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1.4;
  for (let v = 0; v < 24; v++) {
    const sx = (v * 37) % 256;
    const sy = (v * 83) % 256;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo((sx + 28) % 256, (sy + 19) % 256, (sx + 54) % 256, (sy - 14 + 256) % 256);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.anisotropy = maxAniso;
  return tex;
}

export function createStriatedMuscleTexture(maxAniso: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  const grad = ctx.createLinearGradient(0, 0, 256, 0);
  grad.addColorStop(0, '#7f1d1d');
  grad.addColorStop(0.5, '#b91c2c');
  grad.addColorStop(1, '#881337');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Longitudinal myofibril striations
  for (let y = 0; y < 256; y += 4) {
    ctx.strokeStyle = y % 12 === 0 ? 'rgba(254, 202, 202, 0.28)' : 'rgba(69, 10, 10, 0.28)';
    ctx.lineWidth = y % 12 === 0 ? 1.3 : 1.0;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(85, y + Math.sin(y) * 2.5, 170, y - Math.cos(y) * 2.5, 256, y);
    ctx.stroke();
  }
  // White aponeurosis / tendon fascia streaks at ends
  const fasciaLeft = ctx.createLinearGradient(0, 0, 48, 0);
  fasciaLeft.addColorStop(0, 'rgba(241, 245, 249, 0.42)');
  fasciaLeft.addColorStop(1, 'rgba(241, 245, 249, 0)');
  ctx.fillStyle = fasciaLeft;
  ctx.fillRect(0, 0, 48, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.anisotropy = maxAniso;
  return tex;
}

export function createBoneTexture(maxAniso: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  const grad = ctx.createLinearGradient(0, 0, 256, 256);
  grad.addColorStop(0, '#f5ede0');
  grad.addColorStop(0.5, '#ede3cf');
  grad.addColorStop(1, '#e6dac4');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  // Subtle Haversian osteon micro-grain and trabecular highlights
  for (let i = 0; i < 240; i++) {
    const x = (i * 47) % 256;
    const y = (i * 89) % 256;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(162, 144, 114, 0.14)' : 'rgba(255, 253, 248, 0.24)';
    ctx.fillRect(x, y, 2, 16);
  }
  ctx.strokeStyle = 'rgba(148, 128, 96, 0.12)';
  ctx.lineWidth = 1;
  for (let s = 0; s < 32; s++) {
    const sx = (s * 43) % 256;
    ctx.beginPath();
    ctx.moveTo(sx, 0);
    ctx.bezierCurveTo(sx + 6, 85, sx - 6, 170, sx, 256);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

export interface RealisticSkeletonRig {
  skullGroup: THREE.Group;
  spineGroup: THREE.Group;
  thoraxGroup: THREE.Group;
  ribExpandGroup: THREE.Group;
  upperLimbsGroup: THREE.Group;
  pelvisGroup: THREE.Group;
  lowerLimbsGroup: THREE.Group;
  boneMat: THREE.MeshPhysicalMaterial;
  cartilageMat: THREE.MeshPhysicalMaterial;
}

/**
 * Shared medical-atlas human skeletal builder used by both full-body and standalone skeleton specimens.
 * Coordinates align cleanly with internal human viscera inside buildHumanSpecimen.
 */
export function buildRealisticHumanSkeletonParts(
  boneTex: THREE.CanvasTexture,
  options: { skullTranslucent?: boolean } = {}
): RealisticSkeletonRig {
  return buildUpgradedHumanSkeletonParts(boneTex, options);
}

export function createLungAlveolarTexture(maxAniso: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#f48093';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = 'rgba(159, 18, 57, 0.26)';
  ctx.lineWidth = 1.4;
  for (let y = 12; y < 256; y += 22) {
    for (let x = 10; x < 256; x += 22) {
      const ox = x + ((y / 22) % 2) * 11;
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3;
        const px = ox + Math.cos(a) * 10;
        const py = y + Math.sin(a) * 10;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.anisotropy = maxAniso;
  return tex;
}

export function createLiverLobuleTexture(maxAniso: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#7c2d12';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 95; i++) {
    const x = (i * 59) % 256;
    const y = (i * 97) % 256;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(154, 52, 18, 0.35)' : 'rgba(67, 20, 7, 0.3)';
    ctx.beginPath();
    ctx.arc(x, y, 7 + (i % 4) * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

export function createCompoundEyeTexture(maxAniso: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#291d0e';
  ctx.fillRect(0, 0, 256, 256);
  const step = 16;
  const h = step * 0.866;
  for (let row = -1; row < 20; row++) {
    for (let col = -1; col < 18; col++) {
      const cx = col * step + (row % 2 === 0 ? 0 : step * 0.5);
      const cy = row * h;
      ctx.fillStyle = (row + col) % 2 === 0 ? '#5c4018' : '#3d280d';
      ctx.strokeStyle = '#120a03';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3 + Math.PI / 6;
        const px = cx + Math.cos(a) * (step * 0.52);
        const py = cy + Math.sin(a) * (step * 0.52);
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.anisotropy = maxAniso;
  return tex;
}

export function createWingVeinTexture(maxAniso: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);
  ctx.fillStyle = 'rgba(218, 240, 255, 0.34)';
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = 'rgba(71, 85, 105, 0.72)';
  ctx.lineWidth = 2.2;
  for (let i = 0; i < 9; i++) {
    ctx.beginPath();
    ctx.moveTo(0, 128);
    ctx.quadraticCurveTo(110, 40 + i * 22, 250, 24 + i * 26);
    ctx.stroke();
  }
  ctx.lineWidth = 1.2;
  for (let x = 45; x < 235; x += 38) {
    ctx.beginPath();
    ctx.moveTo(x, 20);
    ctx.lineTo(x + 10, 236);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

export function createLeafVeinTexture(maxAniso: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#1d7a3b';
  ctx.fillRect(0, 0, 256, 256);

  // Midrib & lateral leaf veins
  ctx.strokeStyle = '#6ee787';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(128, 250);
  ctx.lineTo(128, 12);
  ctx.stroke();

  ctx.lineWidth = 2.2;
  for (let y = 220; y >= 42; y -= 26) {
    const spread = 85 - Math.abs(y - 135) * 0.45;
    ctx.beginPath();
    ctx.moveTo(128, y);
    ctx.quadraticCurveTo(128 + spread * 0.55, y - 10, 128 + spread, y - 24);
    ctx.moveTo(128, y);
    ctx.quadraticCurveTo(128 - spread * 0.55, y - 10, 128 - spread, y - 24);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

export function createFishScaleTexture(maxAniso: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#0c4a6e');
  grad.addColorStop(0.45, '#0ea5e9');
  grad.addColorStop(0.82, '#bae6fd');
  grad.addColorStop(1, '#e2e8f0');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = 1.4;
  for (let y = 12; y < 256; y += 18) {
    for (let x = 0; x < 256; x += 22) {
      const ox = x + ((y / 18) % 2) * 11;
      ctx.beginPath();
      ctx.arc(ox, y, 11, -Math.PI * 0.45, Math.PI * 0.45);
      ctx.stroke();
    }
  }

  // Lateral line dash accent
  ctx.strokeStyle = 'rgba(253, 224, 71, 0.65)';
  ctx.lineWidth = 2.5;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.moveTo(0, 116);
  ctx.lineTo(256, 116);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

// ---------- Registry Helper ----------

export class PartRegistry {
  parts = new Map<string, InteractivePartEntry>();
  clickableMeshes: THREE.Mesh[] = [];
  shellMeshes: THREE.Mesh[] = [];
  textures: THREE.Texture[] = [];

  registerPart(
    partId: string,
    group: THREE.Group,
    explodeOffset: THREE.Vector3,
    options?: { clickable?: boolean }
  ) {
    const clickable = options?.clickable !== false;
    const meshes: THREE.Mesh[] = [];
    const baseEmissiveMap = new WeakMap<THREE.Mesh, THREE.Color>();
    const baseOpacityMap = new WeakMap<THREE.Mesh, number>();
    const baseTransparentMap = new WeakMap<THREE.Mesh, boolean>();
    const baseDepthWriteMap = new WeakMap<THREE.Mesh, boolean>();

    group.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        mesh.userData.partId = partId;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (mat) {
          if (mat.emissive) {
            baseEmissiveMap.set(mesh, mat.emissive.clone());
          }
          baseOpacityMap.set(mesh, typeof mat.opacity === 'number' ? mat.opacity : 1);
          baseTransparentMap.set(mesh, Boolean(mat.transparent));
          baseDepthWriteMap.set(mesh, mat.depthWrite !== false);
        }
        meshes.push(mesh);
        if (clickable) {
          this.clickableMeshes.push(mesh);
        }
      }
    });

    this.parts.set(partId, {
      partId,
      group,
      meshes,
      basePos: group.position.clone(),
      explodeOffset,
      baseEmissiveMap,
      baseOpacityMap,
      baseTransparentMap,
      baseDepthWriteMap,
    });
  }
}

export function addPedestal(
  root: THREE.Group,
  reg: PartRegistry,
  maxAniso: number,
  radius = 1.65
) {
  const ringTex = createPedestalRingTexture(maxAniso);
  const shadowTex = createRadialShadowTexture(maxAniso);
  reg.textures.push(ringTex, shadowTex);

  const plinthGeo = new THREE.CylinderGeometry(radius, radius * 1.06, 0.14, 48);
  const plinthMat = new THREE.MeshStandardMaterial({
    map: ringTex,
    roughness: 0.42,
    metalness: 0.48,
  });
  const plinth = new THREE.Mesh(plinthGeo, plinthMat);
  plinth.position.y = -0.07;
  plinth.receiveShadow = true;
  root.add(plinth);

  const rimGeo = new THREE.TorusGeometry(radius, 0.025, 12, 64);
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    roughness: 0.25,
    metalness: 0.85,
  });
  const rim = new THREE.Mesh(rimGeo, rimMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.005;
  root.add(rim);

  const shadowGeo = new THREE.PlaneGeometry(radius * 2.1, radius * 2.1);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.65,
  });
  const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.015;
  shadowPlane.renderOrder = 1;
  root.add(shadowPlane);
}

// ============================================================================
// 1. HUMAN BODY SPECIMEN (14 composite StudyFi-grade anatomical sub-systems)
// ============================================================================

function buildHumanSpecimen(maxAniso: number): SpecimenBuildResult {
  const reg = new PartRegistry();
  return buildHumanBodyAtlasSpecimen(maxAniso, reg, addPedestal, {
    tissueBump: createTissueMicroTexture(maxAniso),
    lungTex: createLungAlveolarTexture(maxAniso),
    liverTex: createLiverLobuleTexture(maxAniso),
  });
}

// ============================================================================
// 2. HONEYBEE SPECIMEN (7 composite entomological sub-groups)
// ============================================================================

function buildBeeSpecimen(maxAniso: number): SpecimenBuildResult {
  const root = new THREE.Group();
  const reg = new PartRegistry();
  addPedestal(root, reg, maxAniso, 1.7);

  const eyeTex = createCompoundEyeTexture(maxAniso);
  const wingTex = createWingVeinTexture(maxAniso);
  reg.textures.push(eyeTex, wingTex);

  const chitinDark = new THREE.MeshStandardMaterial({ color: 0x261a10, roughness: 0.34, metalness: 0.14 });
  const chitinAmber = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.48, metalness: 0.06 });
  const fuzzMat = new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.9, metalness: 0.0 });

  // --- 1. Head & Compound Eyes ---
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.15, 0.95);
  const headCap = new THREE.Mesh(new THREE.SphereGeometry(0.28, 22, 18), chitinDark);
  headCap.scale.set(1.05, 0.95, 0.85);
  const eyeMat = new THREE.MeshPhysicalMaterial({
    map: eyeTex,
    roughness: 0.18,
    metalness: 0.1,
    clearcoat: 0.9,
    clearcoatRoughness: 0.12,
  });
  const leftEye = new THREE.Mesh(new THREE.SphereGeometry(0.15, 20, 16), eyeMat);
  leftEye.scale.set(0.62, 1.25, 0.88);
  leftEye.position.set(-0.22, 0.04, 0.05);
  const rightEye = leftEye.clone();
  rightEye.position.x = 0.22;
  const proboscis = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.26, 12), chitinAmber);
  proboscis.position.set(0, -0.24, 0.14);
  proboscis.rotation.x = Math.PI * 0.72;
  headGroup.add(headCap, leftEye, rightEye, proboscis);
  root.add(headGroup);
  reg.registerPart('bee_head', headGroup, new THREE.Vector3(0, 0.28, 0.82));

  // --- 2. Segmented Elbowed Antennae ---
  const antGroup = new THREE.Group();
  antGroup.position.set(0, 1.22, 1.12);
  [-1, 1].forEach((side) => {
    const antCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.08, 0, 0),
      new THREE.Vector3(side * 0.16, 0.2, 0.22),
      new THREE.Vector3(side * 0.34, 0.14, 0.5),
      new THREE.Vector3(side * 0.44, 0.02, 0.65),
    ]);
    const antMesh = new THREE.Mesh(new THREE.TubeGeometry(antCurve, 18, 0.02, 8, false), chitinDark);
    const tipBall = new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 10), chitinAmber);
    tipBall.position.set(side * 0.44, 0.02, 0.65);
    antGroup.add(antMesh, tipBall);
  });
  root.add(antGroup);
  reg.registerPart('bee_antennae', antGroup, new THREE.Vector3(0, 0.58, 0.95));

  // --- 3. Thorax ---
  const thoraxGroup = new THREE.Group();
  thoraxGroup.position.set(0, 1.15, 0.36);
  const thoraxCore = new THREE.Mesh(new THREE.SphereGeometry(0.38, 24, 18), fuzzMat);
  thoraxCore.scale.set(1.05, 0.95, 1.15);
  const scutellum = new THREE.Mesh(new THREE.SphereGeometry(0.28, 20, 14), chitinDark);
  scutellum.scale.set(0.95, 0.55, 1.05);
  scutellum.position.set(0, 0.18, 0.04);
  const collarRing = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.055, 10, 24), chitinAmber);
  collarRing.position.set(0, 0.02, 0.22);
  thoraxGroup.add(thoraxCore, scutellum, collarRing);
  root.add(thoraxGroup);
  reg.registerPart('bee_thorax', thoraxGroup, new THREE.Vector3(0, 0.42, 0));

  // --- 4. Forewings & Hindwings ---
  const wingsGroup = new THREE.Group();
  wingsGroup.position.set(0, 1.42, 0.34);
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 0);
  wingShape.bezierCurveTo(0.45, 0.18, 1.15, 0.24, 1.42, 0.02);
  wingShape.bezierCurveTo(1.22, -0.24, 0.55, -0.28, 0, -0.05);
  wingShape.closePath();
  const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
    depth: 0.012,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 2,
  });
  const wingMat = new THREE.MeshPhysicalMaterial({
    map: wingTex,
    color: 0xe0f2fe,
    roughness: 0.16,
    metalness: 0.05,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const leftWingPivot = new THREE.Group();
  leftWingPivot.position.set(-0.18, 0, 0.05);
  const leftForeWing = new THREE.Mesh(wingGeo, wingMat);
  leftForeWing.rotation.set(-Math.PI / 2 + 0.12, Math.PI, -0.25);
  const leftHindWing = new THREE.Mesh(wingGeo, wingMat);
  leftHindWing.scale.set(0.68, 0.72, 1);
  leftHindWing.rotation.set(-Math.PI / 2 + 0.12, Math.PI, -0.52);
  leftHindWing.position.set(0, -0.02, -0.14);
  leftWingPivot.add(leftForeWing, leftHindWing);

  const rightWingPivot = new THREE.Group();
  rightWingPivot.position.set(0.18, 0, 0.05);
  const rightForeWing = new THREE.Mesh(wingGeo, wingMat);
  rightForeWing.rotation.set(-Math.PI / 2 + 0.12, 0, 0.25);
  const rightHindWing = new THREE.Mesh(wingGeo, wingMat);
  rightHindWing.scale.set(0.68, 0.72, 1);
  rightHindWing.rotation.set(-Math.PI / 2 + 0.12, 0, 0.52);
  rightHindWing.position.set(0, -0.02, -0.14);
  rightWingPivot.add(rightForeWing, rightHindWing);

  wingsGroup.add(leftWingPivot, rightWingPivot);
  root.add(wingsGroup);
  reg.registerPart('bee_wings', wingsGroup, new THREE.Vector3(0, 0.92, -0.1));

  // --- 5. Six Jointed Legs + Pollen Baskets ---
  const legsGroup = new THREE.Group();
  const zOffsets = [0.62, 0.34, 0.05];
  zOffsets.forEach((zOff, idx) => {
    [-1, 1].forEach((side) => {
      const legCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.24, 0.96, zOff),
        new THREE.Vector3(side * (0.58 + idx * 0.08), 0.76, zOff - 0.08),
        new THREE.Vector3(side * (0.64 + idx * 0.12), 0.28, zOff - 0.16),
        new THREE.Vector3(side * (0.74 + idx * 0.14), 0.04, zOff - 0.24),
      ]);
      const legMesh = new THREE.Mesh(new THREE.TubeGeometry(legCurve, 16, 0.026, 8, false), chitinDark);
      legsGroup.add(legMesh);

      if (idx === 2) {
        // Hind-leg golden pollen basket (corbicula)
        const pollenPellet = new THREE.Mesh(
          new THREE.SphereGeometry(0.075, 14, 12),
          new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.78, metalness: 0.0 })
        );
        pollenPellet.scale.set(0.85, 1.35, 0.85);
        pollenPellet.position.set(side * 0.82, 0.42, zOff - 0.15);
        legsGroup.add(pollenPellet);
      }
    });
  });
  root.add(legsGroup);
  reg.registerPart('bee_legs', legsGroup, new THREE.Vector3(0, -0.22, 0));

  // --- 6. Striped Abdomen & Spiracles ---
  const abdGroup = new THREE.Group();
  abdGroup.position.set(0, 1.05, -0.58);
  const segCount = 6;
  for (let s = 0; s < segCount; s++) {
    const t = s / (segCount - 1);
    const radius = 0.24 + Math.sin(t * Math.PI * 0.88 + 0.2) * 0.22;
    const zPos = 0.42 - s * 0.19;
    const mat = s % 2 === 0 ? chitinAmber : chitinDark;
    const ring = new THREE.Mesh(new THREE.SphereGeometry(radius, 22, 16), mat);
    ring.scale.set(0.95, 0.92, 0.64);
    ring.position.set(0, -t * 0.14, zPos);
    abdGroup.add(ring);
  }
  root.add(abdGroup);
  reg.registerPart('bee_abdomen', abdGroup, new THREE.Vector3(0, 0.15, -0.78));

  // --- 7. Stinger Apparatus ---
  const stingerGroup = new THREE.Group();
  stingerGroup.position.set(0, 0.88, -1.24);
  const lancet = new THREE.Mesh(
    new THREE.ConeGeometry(0.032, 0.34, 12),
    new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.24, metalness: 0.35 })
  );
  lancet.rotation.x = -Math.PI / 2 - 0.15;
  lancet.position.set(0, -0.02, -0.14);
  const venomSac = new THREE.Mesh(
    new THREE.SphereGeometry(0.072, 16, 12),
    new THREE.MeshPhysicalMaterial({ color: 0xfef08a, roughness: 0.3, clearcoat: 0.5 })
  );
  venomSac.position.set(0, 0.02, 0.05);
  stingerGroup.add(lancet, venomSac);
  root.add(stingerGroup);
  reg.registerPart('bee_stinger', stingerGroup, new THREE.Vector3(0, -0.08, -1.25));

  return {
    root,
    parts: reg.parts,
    clickableMeshes: reg.clickableMeshes,
    shellMeshes: reg.shellMeshes,
    textures: reg.textures,
    updateAnimation: (elapsed: number) => {
      const flap = Math.sin(elapsed * 22) * 0.22;
      leftWingPivot.rotation.z = flap;
      rightWingPivot.rotation.z = -flap;
      antGroup.rotation.x = Math.sin(elapsed * 4.5) * 0.06;
    },
  };
}

// ============================================================================
// 3. FLOWERING PLANT SPECIMEN (7 composite botanical sub-groups)
// ============================================================================

function buildPlantSpecimen(maxAniso: number): SpecimenBuildResult {
  const root = new THREE.Group();
  const reg = new PartRegistry();
  addPedestal(root, reg, maxAniso, 1.55);

  const leafTex = createLeafVeinTexture(maxAniso);
  reg.textures.push(leafTex);

  // Translucent soil disc base
  const soilMat = new THREE.MeshStandardMaterial({
    color: 0x3f2e21,
    roughness: 0.92,
    metalness: 0.0,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });
  const soilMound = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.92, 0.14, 32), soilMat);
  soilMound.position.y = 0.46;
  soilMound.renderOrder = 3;
  root.add(soilMound);
  reg.shellMeshes.push(soilMound);

  // --- 1. Root System (Taproot + 6 lateral fibrous roots) ---
  const rootsGroup = new THREE.Group();
  const rootMat = new THREE.MeshStandardMaterial({ color: 0xa16207, roughness: 0.85, metalness: 0.0 });
  const tapCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.52, 0),
    new THREE.Vector3(0.04, 0.3, 0.02),
    new THREE.Vector3(-0.02, 0.06, 0),
  ]);
  rootsGroup.add(new THREE.Mesh(new THREE.TubeGeometry(tapCurve, 16, 0.052, 10, false), rootMat));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const latCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.46 - (i % 3) * 0.08, 0),
      new THREE.Vector3(Math.cos(a) * 0.34, 0.25, Math.sin(a) * 0.34),
      new THREE.Vector3(Math.cos(a + 0.3) * 0.64, 0.05, Math.sin(a + 0.3) * 0.64),
    ]);
    rootsGroup.add(new THREE.Mesh(new THREE.TubeGeometry(latCurve, 16, 0.022, 8, false), rootMat));
  }
  root.add(rootsGroup);
  reg.registerPart('plant_roots', rootsGroup, new THREE.Vector3(0, -0.35, 0));

  // --- 2. Vascular Stem ---
  const stemGroup = new THREE.Group();
  const stemMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.56, metalness: 0.02 });
  const stemCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.5, 0),
    new THREE.Vector3(0.04, 1.15, 0.02),
    new THREE.Vector3(-0.03, 1.85, -0.02),
    new THREE.Vector3(0, 2.38, 0),
  ]);
  const stemMesh = new THREE.Mesh(new THREE.TubeGeometry(stemCurve, 28, 0.062, 12, false), stemMat);
  stemGroup.add(stemMesh);
  [1.08, 1.56, 2.34].forEach((ny) => {
    const nodeCollar = new THREE.Mesh(
      new THREE.TorusGeometry(0.068, 0.015, 8, 18),
      new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.42 })
    );
    nodeCollar.rotation.x = Math.PI / 2;
    nodeCollar.position.set(0, ny, 0);
    stemGroup.add(nodeCollar);
  });
  root.add(stemGroup);
  reg.registerPart('plant_stem', stemGroup, new THREE.Vector3(-0.55, 0, 0));

  // --- 3. Photosynthetic Leaves (4 sculpted veined blades) ---
  const leavesGroup = new THREE.Group();
  const leafShape = new THREE.Shape();
  leafShape.moveTo(0, 0);
  leafShape.bezierCurveTo(0.28, 0.14, 0.58, 0.22, 0.88, 0);
  leafShape.bezierCurveTo(0.58, -0.22, 0.28, -0.14, 0, 0);
  const leafGeo = new THREE.ExtrudeGeometry(leafShape, {
    depth: 0.018,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.006,
    bevelSegments: 2,
  });
  const leafMat = new THREE.MeshPhysicalMaterial({
    map: leafTex,
    roughness: 0.44,
    metalness: 0.0,
    clearcoat: 0.35,
    clearcoatRoughness: 0.35,
  });

  const leafSpecs = [
    { y: 1.08, rotY: 0.2, tilt: 0.32 },
    { y: 1.32, rotY: Math.PI + 0.3, tilt: 0.28 },
    { y: 1.56, rotY: Math.PI / 2 + 0.1, tilt: 0.36 },
    { y: 1.76, rotY: -Math.PI / 2 - 0.15, tilt: 0.25 },
  ];
  leafSpecs.forEach((spec) => {
    const leafPivot = new THREE.Group();
    leafPivot.position.set(0, spec.y, 0);
    leafPivot.rotation.y = spec.rotY;
    const blade = new THREE.Mesh(leafGeo, leafMat);
    blade.rotation.set(-Math.PI / 2 + spec.tilt, 0, 0);
    leafPivot.add(blade);
    leavesGroup.add(leafPivot);
  });
  root.add(leavesGroup);
  reg.registerPart('plant_leaves', leavesGroup, new THREE.Vector3(0.75, 0, 0.35));

  // --- 4. Calyx & Sepals ---
  const sepalsGroup = new THREE.Group();
  sepalsGroup.position.set(0, 2.38, 0);
  const sepalMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.52 });
  const receptacle = new THREE.Mesh(new THREE.SphereGeometry(0.14, 18, 12), sepalMat);
  receptacle.scale.set(1.15, 0.65, 1.15);
  sepalsGroup.add(receptacle);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const sepal = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.34, 8), sepalMat);
    sepal.position.set(Math.cos(a) * 0.24, -0.02, Math.sin(a) * 0.24);
    sepal.rotation.z = -Math.cos(a) * 1.15;
    sepal.rotation.x = Math.sin(a) * 1.15;
    sepalsGroup.add(sepal);
  }
  root.add(sepalsGroup);
  reg.registerPart('plant_sepals', sepalsGroup, new THREE.Vector3(0, -0.18, -0.65));

  // --- 5. Corolla (6 Layered Petals) ---
  const petalsGroup = new THREE.Group();
  petalsGroup.position.set(0, 2.46, 0);
  const petalShape = new THREE.Shape();
  petalShape.moveTo(0, 0);
  petalShape.bezierCurveTo(0.22, 0.16, 0.32, 0.52, 0.12, 0.78);
  petalShape.bezierCurveTo(0.03, 0.85, -0.03, 0.85, -0.12, 0.78);
  petalShape.bezierCurveTo(-0.32, 0.52, -0.22, 0.16, 0, 0);
  const petalGeo = new THREE.ExtrudeGeometry(petalShape, {
    depth: 0.018,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 2,
  });
  const petalMat = new THREE.MeshPhysicalMaterial({
    color: 0xec4899,
    roughness: 0.42,
    metalness: 0.0,
    sheen: 0.8,
    sheenColor: new THREE.Color(0xfbcfe8),
    side: THREE.DoubleSide,
  });

  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const petalPivot = new THREE.Group();
    petalPivot.rotation.y = a;
    const petalMesh = new THREE.Mesh(petalGeo, petalMat);
    petalMesh.rotation.x = 0.88;
    petalMesh.position.set(0, 0, 0.06);
    petalPivot.add(petalMesh);
    petalsGroup.add(petalPivot);
  }
  root.add(petalsGroup);
  reg.registerPart('plant_petals', petalsGroup, new THREE.Vector3(0, 0.25, 0.72));

  // --- 6. Stamens (6 Filaments + Bilobed Anthers) ---
  const stamensGroup = new THREE.Group();
  stamensGroup.position.set(0, 2.48, 0);
  const filamentMat = new THREE.MeshStandardMaterial({ color: 0xfef08a, roughness: 0.5 });
  const antherMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.82 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.26;
    const fCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(a) * 0.09, 0, Math.sin(a) * 0.09),
      new THREE.Vector3(Math.cos(a) * 0.18, 0.22, Math.sin(a) * 0.18),
      new THREE.Vector3(Math.cos(a) * 0.22, 0.42, Math.sin(a) * 0.22),
    ]);
    const filament = new THREE.Mesh(new THREE.TubeGeometry(fCurve, 12, 0.012, 8, false), filamentMat);
    const anther = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.06, 6, 10), antherMat);
    anther.position.set(Math.cos(a) * 0.22, 0.44, Math.sin(a) * 0.22);
    anther.rotation.z = Math.PI / 2;
    anther.rotation.y = a;
    stamensGroup.add(filament, anther);
  }
  root.add(stamensGroup);
  reg.registerPart('plant_stamens', stamensGroup, new THREE.Vector3(0.65, 0.6, 0));

  // --- 7. Pistil (Ovary, Style, Receptive Stigma) ---
  const pistilGroup = new THREE.Group();
  pistilGroup.position.set(0, 2.48, 0);
  const pistilProfile = [
    new THREE.Vector2(0.01, 0),
    new THREE.Vector2(0.11, 0.08),
    new THREE.Vector2(0.115, 0.19),
    new THREE.Vector2(0.04, 0.34),
    new THREE.Vector2(0.032, 0.54),
    new THREE.Vector2(0.082, 0.62),
    new THREE.Vector2(0.01, 0.65),
  ];
  const carpelMesh = new THREE.Mesh(
    new THREE.LatheGeometry(pistilProfile, 24),
    new THREE.MeshPhysicalMaterial({ color: 0xa3e635, roughness: 0.38, clearcoat: 0.4 })
  );
  const stigmaCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.075, 16, 12),
    new THREE.MeshStandardMaterial({ color: 0x65a30d, roughness: 0.72 })
  );
  stigmaCap.scale.set(1.2, 0.55, 1.2);
  stigmaCap.position.y = 0.64;
  pistilGroup.add(carpelMesh, stigmaCap);
  root.add(pistilGroup);
  reg.registerPart('plant_pistil', pistilGroup, new THREE.Vector3(0, 0.95, 0));

  return {
    root,
    parts: reg.parts,
    clickableMeshes: reg.clickableMeshes,
    shellMeshes: reg.shellMeshes,
    textures: reg.textures,
    updateAnimation: (elapsed: number) => {
      const sway = Math.sin(elapsed * 1.4) * 0.025;
      petalsGroup.rotation.z = sway;
      leavesGroup.rotation.z = sway * 0.7;
    },
  };
}

// ============================================================================
// 4. BONY FISH SPECIMEN (7 composite ichthyology sub-groups)
// ============================================================================

function buildFishSpecimen(maxAniso: number): SpecimenBuildResult {
  const root = new THREE.Group();
  const reg = new PartRegistry();
  addPedestal(root, reg, maxAniso, 1.75);

  const scaleTex = createFishScaleTexture(maxAniso);
  reg.textures.push(scaleTex);

  const finMat = new THREE.MeshPhysicalMaterial({
    color: 0x7dd3fc,
    roughness: 0.28,
    metalness: 0.08,
    transparent: true,
    opacity: 0.82,
    side: THREE.DoubleSide,
  });

  // --- 1. Cranium & Sensory Eyes ---
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.08, 0.86);
  const headMat = new THREE.MeshPhysicalMaterial({
    color: 0x0369a1,
    roughness: 0.25,
    metalness: 0.25,
    clearcoat: 0.6,
  });
  const snout = new THREE.Mesh(new THREE.SphereGeometry(0.32, 22, 18), headMat);
  snout.scale.set(0.68, 0.95, 1.35);
  const lowerJaw = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 16, 12),
    new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.38 })
  );
  lowerJaw.scale.set(0.7, 0.45, 1.2);
  lowerJaw.position.set(0, -0.14, 0.24);
  [-1, 1].forEach((side) => {
    const sclera = new THREE.Mesh(
      new THREE.SphereGeometry(0.085, 16, 14),
      new THREE.MeshStandardMaterial({ color: 0xfef08a, roughness: 0.2 })
    );
    sclera.position.set(side * 0.16, 0.07, 0.16);
    const pupil = new THREE.Mesh(
      new THREE.SphereGeometry(0.048, 14, 12),
      new THREE.MeshPhysicalMaterial({ color: 0x0f172a, roughness: 0.08, clearcoat: 1 })
    );
    pupil.position.set(side * 0.19, 0.07, 0.18);
    headGroup.add(sclera, pupil);
  });
  headGroup.add(snout, lowerJaw);
  root.add(headGroup);
  reg.registerPart('fish_head', headGroup, new THREE.Vector3(0, 0.18, 0.85));

  // --- 2. Operculum & Gills ---
  const gillsGroup = new THREE.Group();
  gillsGroup.position.set(0, 1.08, 0.46);
  const gillMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.58, metalness: 0.02 });
  const opercMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    roughness: 0.28,
    metalness: 0.4,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
  });
  [-1, 1].forEach((side) => {
    for (let g = 0; g < 3; g++) {
      const gillArch = new THREE.Mesh(new THREE.TorusGeometry(0.16 - g * 0.022, 0.022, 8, 18, Math.PI * 0.78), gillMat);
      gillArch.rotation.y = side * (Math.PI / 2.2);
      gillArch.rotation.z = -Math.PI * 0.35;
      gillArch.position.set(side * 0.16, -0.02, -g * 0.055);
      gillsGroup.add(gillArch);
    }
    const operc = new THREE.Mesh(new THREE.SphereGeometry(0.22, 18, 14, 0, Math.PI), opercMat);
    operc.scale.set(0.32, 1.05, 0.85);
    operc.rotation.y = side * (Math.PI / 2);
    operc.position.set(side * 0.22, -0.01, -0.02);
    operc.renderOrder = 3;
    gillsGroup.add(operc);
  });
  root.add(gillsGroup);
  reg.registerPart('fish_gills', gillsGroup, new THREE.Vector3(0.68, 0, 0.2));

  // --- 3. Streamlined Trunk & Lateral Line ---
  const bodyGroup = new THREE.Group();
  bodyGroup.position.set(0, 1.08, -0.14);
  const trunkProfile = [
    new THREE.Vector2(0.01, -0.88),
    new THREE.Vector2(0.12, -0.78),
    new THREE.Vector2(0.28, -0.45),
    new THREE.Vector2(0.42, 0.02),
    new THREE.Vector2(0.41, 0.42),
    new THREE.Vector2(0.25, 0.75),
    new THREE.Vector2(0.01, 0.86),
  ];
  const trunkGeo = new THREE.LatheGeometry(trunkProfile, 30);
  trunkGeo.rotateX(Math.PI / 2);
  const trunkMat = new THREE.MeshPhysicalMaterial({
    map: scaleTex,
    roughness: 0.28,
    metalness: 0.32,
    clearcoat: 0.6,
    transparent: true,
    opacity: 0.86,
  });
  const trunkMesh = new THREE.Mesh(trunkGeo, trunkMat);
  trunkMesh.scale.set(0.62, 1.02, 1.0);
  bodyGroup.add(trunkMesh);
  root.add(bodyGroup);
  reg.shellMeshes.push(trunkMesh);
  reg.registerPart('fish_body', bodyGroup, new THREE.Vector3(-0.68, 0, 0));

  // --- 4. Dorsal & Anal Fins ---
  const dorsalGroup = new THREE.Group();
  const dorsalShape = new THREE.Shape();
  dorsalShape.moveTo(0, 0);
  dorsalShape.lineTo(0.22, 0.38);
  dorsalShape.bezierCurveTo(0.46, 0.44, 0.68, 0.28, 0.74, 0);
  dorsalShape.closePath();
  const dorsalGeo = new THREE.ExtrudeGeometry(dorsalShape, { depth: 0.014, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.005 });
  const dorsalMesh = new THREE.Mesh(dorsalGeo, finMat);
  dorsalMesh.rotation.y = Math.PI / 2;
  dorsalMesh.position.set(-0.007, 1.44, 0.14);

  const analMesh = new THREE.Mesh(dorsalGeo, finMat);
  analMesh.scale.set(0.55, -0.62, 1);
  analMesh.rotation.y = Math.PI / 2;
  analMesh.position.set(-0.007, 0.76, -0.35);
  dorsalGroup.add(dorsalMesh, analMesh);
  root.add(dorsalGroup);
  reg.registerPart('fish_dorsal', dorsalGroup, new THREE.Vector3(0, 0.72, 0));

  // --- 5. Pectoral & Pelvic Fins ---
  const pectGroup = new THREE.Group();
  const pFinShape = new THREE.Shape();
  pFinShape.moveTo(0, 0);
  pFinShape.bezierCurveTo(0.18, 0.12, 0.42, 0.14, 0.46, -0.05);
  pFinShape.bezierCurveTo(0.32, -0.18, 0.12, -0.12, 0, 0);
  const pFinGeo = new THREE.ExtrudeGeometry(pFinShape, { depth: 0.012, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004 });
  const pectLeftPivot = new THREE.Group();
  pectLeftPivot.position.set(-0.22, 0.96, 0.34);
  const pLeft = new THREE.Mesh(pFinGeo, finMat);
  pLeft.rotation.set(0.2, Math.PI - 0.45, -0.15);
  pectLeftPivot.add(pLeft);

  const pectRightPivot = new THREE.Group();
  pectRightPivot.position.set(0.22, 0.96, 0.34);
  const pRight = new THREE.Mesh(pFinGeo, finMat);
  pRight.rotation.set(0.2, 0.45, 0.15);
  pectRightPivot.add(pRight);

  const pelvicLeft = new THREE.Mesh(pFinGeo, finMat);
  pelvicLeft.scale.set(0.62, 0.62, 1);
  pelvicLeft.position.set(-0.08, 0.72, 0.1);
  pelvicLeft.rotation.set(0.4, Math.PI - 0.9, -0.6);
  const pelvicRight = new THREE.Mesh(pFinGeo, finMat);
  pelvicRight.scale.set(0.62, 0.62, 1);
  pelvicRight.position.set(0.08, 0.72, 0.1);
  pelvicRight.rotation.set(0.4, 0.9, 0.6);

  pectGroup.add(pectLeftPivot, pectRightPivot, pelvicLeft, pelvicRight);
  root.add(pectGroup);
  reg.registerPart('fish_pectoral', pectGroup, new THREE.Vector3(0, -0.45, 0.35));

  // --- 6. Caudal (Tail) Fin ---
  const caudalGroup = new THREE.Group();
  caudalGroup.position.set(0, 1.08, -0.96);
  const tailShape = new THREE.Shape();
  tailShape.moveTo(0, 0);
  tailShape.lineTo(-0.56, 0.46);
  tailShape.bezierCurveTo(-0.32, 0.14, -0.32, -0.14, -0.56, -0.46);
  tailShape.closePath();
  const tailGeo = new THREE.ExtrudeGeometry(tailShape, { depth: 0.016, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.005 });
  const tailMesh = new THREE.Mesh(tailGeo, finMat);
  tailMesh.rotation.y = Math.PI / 2;
  tailMesh.position.set(-0.008, 0, 0);
  caudalGroup.add(tailMesh);
  root.add(caudalGroup);
  reg.registerPart('fish_caudal', caudalGroup, new THREE.Vector3(0, 0, -0.85));

  // --- 7. Swim Bladder (Internal gas sac) ---
  const bladderGroup = new THREE.Group();
  bladderGroup.position.set(0, 1.15, -0.05);
  const bladderSac = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.11, 0.42, 10, 18),
    new THREE.MeshPhysicalMaterial({
      color: 0xfef08a,
      roughness: 0.2,
      metalness: 0.1,
      clearcoat: 0.85,
      emissive: new THREE.Color(0x854d0e),
      emissiveIntensity: 0.25,
    })
  );
  bladderSac.rotation.x = Math.PI / 2;
  const pneumaticDuct = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.018, 0.24, 10),
    new THREE.MeshStandardMaterial({ color: 0xfde047, roughness: 0.4 })
  );
  pneumaticDuct.position.set(0, -0.08, 0.22);
  pneumaticDuct.rotation.x = 0.8;
  bladderGroup.add(bladderSac, pneumaticDuct);
  root.add(bladderGroup);
  reg.registerPart('fish_swim_bladder', bladderGroup, new THREE.Vector3(0.75, 0.52, 0));

  return {
    root,
    parts: reg.parts,
    clickableMeshes: reg.clickableMeshes,
    shellMeshes: reg.shellMeshes,
    textures: reg.textures,
    updateAnimation: (elapsed: number) => {
      caudalGroup.rotation.y = Math.sin(elapsed * 4.2) * 0.26;
      pectLeftPivot.rotation.y = Math.sin(elapsed * 3.1) * 0.18;
      pectRightPivot.rotation.y = -Math.sin(elapsed * 3.1) * 0.18;
    },
  };
}

// ============================================================================
// Public Builder & Disposal Utilities
// ============================================================================

export function buildSpecimen(organismId: OrganismId, maxAniso: number): SpecimenBuildResult {
  switch (organismId) {
    case 'human':
      return buildHumanSpecimen(maxAniso);
    case 'bee':
      return buildBeeSpecimen(maxAniso);
    case 'plant':
      return buildPlantSpecimen(maxAniso);
    case 'fish':
      return buildFishSpecimen(maxAniso);
    default: {
      const specializedHuman = buildHumanSpecializedOrgan(organismId, maxAniso);
      if (specializedHuman) return specializedHuman;
      const microbeOrPlant = buildMicrobeOrPlantSpecimen(organismId, maxAniso);
      if (microbeOrPlant) return microbeOrPlant;
      const animalOrArthropod = buildAnimalOrArthropodSpecimen(organismId, maxAniso);
      if (animalOrArthropod) return animalOrArthropod;
      return buildHumanSpecimen(maxAniso);
    }
  }
}

export function disposeSpecimen(built: SpecimenBuildResult | null) {
  if (!built) return;
  built.root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      mesh.geometry?.dispose();
      if (Array.isArray(mesh.material)) {
        mesh.material.forEach((m) => m.dispose());
      } else {
        mesh.material?.dispose();
      }
    }
  });
  built.textures.forEach((t) => t.dispose());
}
