import * as THREE from 'three';
import type { PartRegistry, RealisticSkeletonRig, SpecimenBuildResult } from './anatomyBuilder';

// Module-scope scratch math helpers (zero GC inside animation loop)
const _animDummy = new THREE.Object3D();
const _animPt = new THREE.Vector3();
const _animTan = new THREE.Vector3();

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

// ============================================================================
// High-Detail Procedural Anatomical Textures (Zero external assets)
// ============================================================================

function createHumanSkinTexture(maxAniso: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#e3b99f');
  grad.addColorStop(0.45, '#dba98c');
  grad.addColorStop(1, '#ce997b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle subsurface warmth & dermal micro-texture
  for (let i = 0; i < 1600; i++) {
    const x = (i * 137) % 512;
    const y = (i * 293) % 512;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(255, 228, 214, 0.08)' : 'rgba(153, 94, 68, 0.06)';
    ctx.fillRect(x, y, 2, 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.anisotropy = maxAniso;
  return tex;
}

function createSkinBumpTexture(maxAniso: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1800; i++) {
    const x = (i * 73) % 256;
    const y = (i * 151) % 256;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.14)';
    ctx.fillRect(x, y, 1.5, 1.5);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.anisotropy = maxAniso;
  return tex;
}

function createDetailedMuscleTexture(maxAniso: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#eadfd5'); // Origin aponeurosis
  grad.addColorStop(0.11, '#a92431');
  grad.addColorStop(0.5, '#921825');
  grad.addColorStop(0.89, '#a92431');
  grad.addColorStop(1, '#e6dad0'); // Insertion tendon blend
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Fine longitudinal fascicle bundles
  for (let x = 0; x < 512; x += 4) {
    ctx.strokeStyle =
      x % 16 === 0
        ? 'rgba(254, 215, 215, 0.25)'
        : x % 8 === 0
          ? 'rgba(69, 10, 14, 0.34)'
          : 'rgba(220, 90, 95, 0.16)';
    ctx.lineWidth = x % 16 === 0 ? 1.4 : 1.0;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.bezierCurveTo(
      x + Math.sin(x * 0.12) * 3,
      170,
      x - Math.cos(x * 0.08) * 3,
      340,
      x,
      512
    );
    ctx.stroke();
  }

  // Subtle Z-disc micro-striations across fibers
  ctx.strokeStyle = 'rgba(255, 235, 235, 0.07)';
  ctx.lineWidth = 1;
  for (let y = 24; y < 488; y += 6) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function createDetailedMuscleBump(maxAniso: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 512, 512);
  for (let x = 0; x < 512; x += 4) {
    ctx.strokeStyle = x % 8 === 0 ? '#d8d8d8' : '#3a3a3a';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + Math.sin(x * 0.2) * 2, 512);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function createCranialBoneTexture(maxAniso: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  const grad = ctx.createLinearGradient(0, 0, 512, 512);
  grad.addColorStop(0, '#f3ebdc');
  grad.addColorStop(0.5, '#eae0cc');
  grad.addColorStop(1, '#dfd2ba');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Osteon grain
  for (let i = 0; i < 650; i++) {
    const x = (i * 67) % 512;
    const y = (i * 131) % 512;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(138, 118, 86, 0.11)' : 'rgba(255, 252, 246, 0.22)';
    ctx.fillRect(x, y, 2, 18);
  }

  // Coronal & Sagittal cranial suture lines
  ctx.strokeStyle = 'rgba(110, 92, 66, 0.34)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  for (let x = 0; x <= 512; x += 8) {
    const y = 175 + Math.sin(x * 0.22) * 5 + Math.cos(x * 0.55) * 2.5;
    if (x === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  ctx.beginPath();
  for (let y = 175; y <= 440; y += 8) {
    const x = 256 + Math.sin(y * 0.25) * 4 + Math.cos(y * 0.6) * 2;
    if (y === 175) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function createGyriAlbedoAndBump(maxAniso: number): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const [aCan, aCtx] = makeCanvas(512, 512);
  const [bCan, bCtx] = makeCanvas(512, 512);

  aCtx.fillStyle = '#e7a095';
  aCtx.fillRect(0, 0, 512, 512);
  bCtx.fillStyle = '#cfcfcf';
  bCtx.fillRect(0, 0, 512, 512);

  aCtx.lineCap = 'round';
  bCtx.lineCap = 'round';

  // Deep sulci grooves & raised gyri ridges
  for (let i = 0; i < 88; i++) {
    const x0 = (i * 79) % 512;
    const y0 = (i * 113) % 512;
    const dx1 = ((i * 31) % 64) - 32;
    const dy1 = ((i * 47) % 64) - 32;
    const dx2 = ((i * 59) % 88) - 44;
    const dy2 = ((i * 83) % 88) - 44;

    // Dark sulcus crease
    aCtx.strokeStyle = 'rgba(136, 52, 52, 0.58)';
    aCtx.lineWidth = 7;
    aCtx.beginPath();
    aCtx.moveTo(x0, y0);
    aCtx.bezierCurveTo(x0 + dx1, y0 + dy1, x0 + dx2, y0 + dy2, x0 + dx2 + 26, y0 + dy1);
    aCtx.stroke();

    // Raised gyrus highlight
    aCtx.strokeStyle = 'rgba(254, 215, 210, 0.42)';
    aCtx.lineWidth = 5;
    aCtx.beginPath();
    aCtx.moveTo(x0 + 5, y0 + 5);
    aCtx.bezierCurveTo(x0 + dx1 + 5, y0 + dy1 + 5, x0 + dx2 + 5, y0 + dy2 + 5, x0 + dx2 + 31, y0 + dy1 + 5);
    aCtx.stroke();

    bCtx.strokeStyle = '#242424';
    bCtx.lineWidth = 8;
    bCtx.beginPath();
    bCtx.moveTo(x0, y0);
    bCtx.bezierCurveTo(x0 + dx1, y0 + dy1, x0 + dx2, y0 + dy2, x0 + dx2 + 26, y0 + dy1);
    bCtx.stroke();

    bCtx.strokeStyle = '#f2f2f2';
    bCtx.lineWidth = 6;
    bCtx.beginPath();
    bCtx.moveTo(x0 + 5, y0 + 5);
    bCtx.bezierCurveTo(x0 + dx1 + 5, y0 + dy1 + 5, x0 + dx2 + 5, y0 + dy2 + 5, x0 + dx2 + 31, y0 + dy1 + 5);
    bCtx.stroke();
  }

  // Fine pial arterioles
  aCtx.strokeStyle = 'rgba(185, 28, 28, 0.34)';
  aCtx.lineWidth = 1.4;
  for (let v = 0; v < 36; v++) {
    const sx = (v * 67) % 512;
    const sy = (v * 97) % 512;
    aCtx.beginPath();
    aCtx.moveTo(sx, sy);
    aCtx.quadraticCurveTo(sx + 24, sy - 18, sx + 48, sy + 14);
    aCtx.stroke();
  }

  const albedo = new THREE.CanvasTexture(aCan);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.anisotropy = maxAniso;

  const bump = new THREE.CanvasTexture(bCan);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.anisotropy = maxAniso;

  return { albedo, bump };
}

function createIrisTexture(maxAniso: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  const grad = ctx.createRadialGradient(128, 128, 16, 128, 128, 124);
  grad.addColorStop(0, '#0f172a');
  grad.addColorStop(0.24, '#0f172a');
  grad.addColorStop(0.28, '#92400e');
  grad.addColorStop(0.45, '#0284c7');
  grad.addColorStop(0.84, '#0369a1');
  grad.addColorStop(1, '#0c4a6e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = 'rgba(186, 230, 253, 0.32)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(a) * 34, 128 + Math.sin(a) * 34);
    ctx.lineTo(128 + Math.cos(a) * 116, 128 + Math.sin(a) * 116);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createColonHaustraBump(maxAniso: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#8a8a8a';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 24) {
    const g = ctx.createLinearGradient(0, y, 0, y + 24);
    g.addColorStop(0, '#383838');
    g.addColorStop(0.45, '#ececec');
    g.addColorStop(1, '#383838');
    ctx.fillStyle = g;
    ctx.fillRect(0, y, 256, 24);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 7);
  tex.anisotropy = maxAniso;
  return tex;
}

// ============================================================================
// Parametric Anatomical Lofting Geometry Builder
// ============================================================================

export interface LoftRing {
  center: [number, number, number];
  rx: number;
  rz: number;
  tiltX?: number;
  tiltZ?: number;
  /** Optional polar shape modulation given angle theta in [0, 2PI) -> [xMul, zMul] */
  shapeFn?: (theta: number) => [number, number];
}

/**
 * Generates a watertight smooth multi-section lofted BufferGeometry with proper normals & UVs.
 * Theta = 0 faces +Z (anterior), Theta = PI/2 faces +X (left anatomical side), Theta = PI faces -Z (posterior).
 */
export function createAnatomicalLoftGeometry(
  rings: LoftRing[],
  radialSegments = 32,
  capEnds = true
): THREE.BufferGeometry {
  const nRings = rings.length;
  const cols = radialSegments + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r < nRings; r++) {
    const ring = rings[r];
    const v = nRings > 1 ? r / (nRings - 1) : 0;
    const cosTx = Math.cos(ring.tiltX ?? 0);
    const sinTx = Math.sin(ring.tiltX ?? 0);
    const cosTz = Math.cos(ring.tiltZ ?? 0);
    const sinTz = Math.sin(ring.tiltZ ?? 0);

    for (let s = 0; s <= radialSegments; s++) {
      const u = s / radialSegments;
      const theta = u * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      const [xm, zm] = ring.shapeFn ? ring.shapeFn(theta) : [1, 1];

      let lx = sinT * ring.rx * xm;
      let ly = 0;
      let lz = cosT * ring.rz * zm;

      // Tilt around X then Z
      if (ring.tiltX) {
        const ny = ly * cosTx - lz * sinTx;
        const nz = ly * sinTx + lz * cosTx;
        ly = ny;
        lz = nz;
      }
      if (ring.tiltZ) {
        const nx = lx * cosTz - ly * sinTz;
        const ny = lx * sinTz + ly * cosTz;
        lx = nx;
        ly = ny;
      }

      positions.push(ring.center[0] + lx, ring.center[1] + ly, ring.center[2] + lz);
      uvs.push(u, v);
    }
  }

  for (let r = 0; r < nRings - 1; r++) {
    for (let s = 0; s < radialSegments; s++) {
      const a = r * cols + s;
      const b = a + 1;
      const c = (r + 1) * cols + s;
      const d = c + 1;
      indices.push(a, b, c);
      indices.push(b, d, c);
    }
  }

  if (capEnds && nRings >= 2) {
    // Bottom cap (outward -Y)
    const first = rings[0];
    const botCenterIdx = positions.length / 3;
    positions.push(first.center[0], first.center[1], first.center[2]);
    uvs.push(0.5, 0);
    for (let s = 0; s < radialSegments; s++) {
      indices.push(botCenterIdx, s + 1, s);
    }

    // Top cap (outward +Y)
    const last = rings[nRings - 1];
    const topCenterIdx = positions.length / 3;
    const lastRowStart = (nRings - 1) * cols;
    positions.push(last.center[0], last.center[1], last.center[2]);
    uvs.push(0.5, 1);
    for (let s = 0; s < radialSegments; s++) {
      indices.push(topCenterIdx, lastRowStart + s, lastRowStart + s + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Lofts a muscle belly or long bone along an arbitrary 3D CatmullRomCurve3 with variable radius profile
 * so origins/insertions taper seamlessly into tendons and epiphyses flare realistically.
 */
function createCurveLoftGeometry(
  curve: THREE.Curve<THREE.Vector3>,
  segments: number,
  radialSegments: number,
  radiusFn: (t: number, theta: number) => [number, number]
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(segments, false);
  const cols = radialSegments + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const pt = curve.getPointAt(t);
    const T = frames.tangents[i];
    const N = frames.normals[i];
    const B = frames.binormals[i].clone();
    // Enforce right-handed (N x B) · T > 0 so outward winding is always consistent
    if (_animTan.crossVectors(N, B).dot(T) < 0) {
      B.negate();
    }

    for (let s = 0; s <= radialSegments; s++) {
      const u = s / radialSegments;
      const theta = u * Math.PI * 2;
      const [rn, rb] = radiusFn(t, theta);
      const cn = Math.cos(theta) * rn;
      const sb = Math.sin(theta) * rb;
      positions.push(pt.x + N.x * cn + B.x * sb, pt.y + N.y * cn + B.y * sb, pt.z + N.z * cn + B.z * sb);
      uvs.push(u, t);
    }
  }

  for (let i = 0; i < segments; i++) {
    for (let s = 0; s < radialSegments; s++) {
      const a = i * cols + s;
      const b = a + 1;
      const c = (i + 1) * cols + s;
      const d = c + 1;
      indices.push(a, b, c);
      indices.push(b, d, c);
    }
  }

  // Cap start and end
  const p0 = curve.getPointAt(0);
  const startCapIdx = positions.length / 3;
  positions.push(p0.x, p0.y, p0.z);
  uvs.push(0.5, 0);
  for (let s = 0; s < radialSegments; s++) {
    indices.push(startCapIdx, s + 1, s);
  }

  const p1 = curve.getPointAt(1);
  const endCapIdx = positions.length / 3;
  const lastRow = segments * cols;
  positions.push(p1.x, p1.y, p1.z);
  uvs.push(0.5, 1);
  for (let s = 0; s < radialSegments; s++) {
    indices.push(endCapIdx, lastRow + s, lastRow + s + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Helper to create an anatomically sculpted long bone (flared epiphyses + slender diaphysis).
 */
function createLongBoneGeometry(
  curve: THREE.Curve<THREE.Vector3>,
  baseRadius: number,
  proximalFlare = 1.65,
  distalFlare = 1.55,
  segments = 20
): THREE.BufferGeometry {
  return createCurveLoftGeometry(curve, segments, 14, (t, theta) => {
    const prox = Math.exp(-Math.pow(t / 0.13, 2)) * (proximalFlare - 1);
    const dist = Math.exp(-Math.pow((1 - t) / 0.13, 2)) * (distalFlare - 1);
    const condyleFlatten = 1 + 0.14 * Math.cos(theta * 2) * (prox + dist);
    const r = baseRadius * (0.9 + prox + dist);
    return [r * condyleFlatten, r / Math.sqrt(condyleFlatten)];
  });
}

// ============================================================================
// Upgraded Medical-Atlas Human Skeleton Builder (Shared with human_skeleton)
// ============================================================================

export function buildUpgradedHumanSkeletonParts(
  boneTex: THREE.CanvasTexture,
  options: { skullTranslucent?: boolean } = {}
): RealisticSkeletonRig {
  const boneMat = new THREE.MeshPhysicalMaterial({
    map: boneTex,
    color: 0xf4ecdd,
    roughness: 0.42,
    metalness: 0.03,
    clearcoat: 0.18,
    clearcoatRoughness: 0.52,
  });
  const cartilageMat = new THREE.MeshPhysicalMaterial({
    color: 0xcbe0f2,
    roughness: 0.28,
    metalness: 0.02,
    clearcoat: 0.45,
    clearcoatRoughness: 0.24,
    sheen: 0.3,
    sheenColor: new THREE.Color(0xeff6ff),
  });
  const toothMat = new THREE.MeshPhysicalMaterial({
    color: 0xfefcf5,
    roughness: 0.18,
    clearcoat: 0.65,
  });
  const orbitSocketMat = new THREE.MeshStandardMaterial({
    color: 0x1e2433,
    roughness: 0.88,
  });
  const craniumVaultMat = options.skullTranslucent
    ? new THREE.MeshPhysicalMaterial({
        map: boneTex,
        color: 0xf4ecdd,
        roughness: 0.34,
        metalness: 0.02,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    : boneMat;

  // 1. Sculpted Anatomical Cranium, Facial Skeleton, Zygomatic Arches, Teeth & Mandible
  const skullGroup = new THREE.Group();
  const craniumRings: LoftRing[] = [
    {
      center: [0, 2.91, -0.025],
      rx: 0.088,
      rz: 0.125,
      shapeFn: (th) => [1, Math.cos(th) > 0 ? 0.92 : 1.08],
    },
    {
      center: [0, 2.975, -0.018],
      rx: 0.132,
      rz: 0.168,
      shapeFn: (th) => {
        const ant = Math.max(0, Math.cos(th));
        return [1 - ant * 0.08, 1 + (Math.cos(th) < 0 ? 0.07 : 0)];
      },
    },
    {
      center: [0, 3.05, -0.012],
      rx: 0.156,
      rz: 0.192,
      shapeFn: (th) => {
        // Slight temporal fossa narrowing at front-sides
        const tempIndent = Math.exp(-Math.pow(Math.abs(Math.sin(th)) - 0.85, 2) / 0.08) * Math.max(0, Math.cos(th));
        return [1 - tempIndent * 0.08, 1];
      },
    },
    {
      center: [0, 3.13, -0.015],
      rx: 0.152,
      rz: 0.186,
      shapeFn: (th) => [1, 1],
    },
    {
      center: [0, 3.205, -0.018],
      rx: 0.118,
      rz: 0.145,
      shapeFn: (th) => [1, 1],
    },
    {
      center: [0, 3.255, -0.015],
      rx: 0.055,
      rz: 0.068,
      shapeFn: (th) => [1, 1],
    },
  ];
  const craniumVault = new THREE.Mesh(createAnatomicalLoftGeometry(craniumRings, 32, true), craniumVaultMat);
  craniumVault.userData.isCraniumVault = true;

  // Supraorbital Brow & Glabella Ridge (sculpted curve)
  const browCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.1, 3.058, 0.132),
    new THREE.Vector3(-0.056, 3.076, 0.162),
    new THREE.Vector3(0, 3.07, 0.172),
    new THREE.Vector3(0.056, 3.076, 0.162),
    new THREE.Vector3(0.1, 3.058, 0.132),
  ]);
  const browRidge = new THREE.Mesh(
    createCurveLoftGeometry(browCurve, 18, 10, (t) => {
      const w = 0.015 + Math.sin(t * Math.PI) * 0.008;
      return [w, w * 0.8];
    }),
    boneMat
  );

  // Sculpted Nasal Bone & Piriform Aperture
  const nasalBridge = new THREE.Mesh(
    createAnatomicalLoftGeometry(
      [
        { center: [0, 2.978, 0.184], rx: 0.016, rz: 0.013 },
        { center: [0, 3.015, 0.188], rx: 0.013, rz: 0.015 },
        { center: [0, 3.055, 0.175], rx: 0.01, rz: 0.012 },
      ],
      14,
      true
    ),
    boneMat
  );
  const nasalCavity = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.042, 8), orbitSocketMat);
  nasalCavity.position.set(0, 2.968, 0.172);
  nasalCavity.rotation.x = -0.15;

  // Sculpted Maxilla + Zygomatic Cheekbones
  const maxillaRings: LoftRing[] = [
    { center: [0, 2.912, 0.132], rx: 0.058, rz: 0.052 },
    { center: [0, 2.952, 0.136], rx: 0.072, rz: 0.055 },
    { center: [0, 2.988, 0.132], rx: 0.095, rz: 0.056 },
  ];
  const maxilla = new THREE.Mesh(createAnatomicalLoftGeometry(maxillaRings, 22, true), boneMat);

  // Sculpted Mandible with Ramus, Angle & Chin Prominence
  const mandibleCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.092, 2.992, 0.028),
    new THREE.Vector3(-0.088, 2.898, 0.052),
    new THREE.Vector3(-0.058, 2.848, 0.132),
    new THREE.Vector3(0, 2.838, 0.168),
    new THREE.Vector3(0.058, 2.848, 0.132),
    new THREE.Vector3(0.088, 2.898, 0.052),
    new THREE.Vector3(0.092, 2.992, 0.028),
  ]);
  const mandible = new THREE.Mesh(
    createCurveLoftGeometry(mandibleCurve, 26, 12, (t) => {
      const mid = Math.sin(t * Math.PI);
      return [0.014 + mid * 0.008, 0.022 + mid * 0.007];
    }),
    boneMat
  );

  // Individual sculpted upper & lower dental crowns along alveolar arch
  for (let i = -5; i <= 5; i++) {
    const angle = i * 0.165;
    const tx = Math.sin(angle) * 0.048;
    const tz = 0.128 + Math.cos(angle) * 0.042;
    const crownW = Math.abs(i) <= 1 ? 0.0075 : 0.0068;
    const upperTooth = new THREE.Mesh(new THREE.BoxGeometry(crownW, 0.013, 0.007), toothMat);
    upperTooth.position.set(tx, 2.905, tz);
    upperTooth.rotation.y = angle;
    const lowerTooth = new THREE.Mesh(new THREE.BoxGeometry(crownW * 0.9, 0.012, 0.0065), toothMat);
    lowerTooth.position.set(tx * 0.96, 2.889, tz - 0.003);
    lowerTooth.rotation.y = angle;
    skullGroup.add(upperTooth, lowerTooth);
  }

  [-1, 1].forEach((side) => {
    const orbitSocket = new THREE.Mesh(new THREE.SphereGeometry(0.035, 16, 12), orbitSocketMat);
    orbitSocket.scale.set(1.12, 0.9, 0.62);
    orbitSocket.position.set(side * 0.055, 3.022, 0.152);

    const orbitRim = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.008, 8, 20), boneMat);
    orbitRim.scale.set(1.08, 0.92, 1);
    orbitRim.position.set(side * 0.055, 3.022, 0.164);
    orbitRim.rotation.y = side * 0.22;

    const zygomaCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.078, 2.995, 0.148),
      new THREE.Vector3(side * 0.124, 2.992, 0.096),
      new THREE.Vector3(side * 0.132, 3.005, 0.012),
    ]);
    const zygomaticArch = new THREE.Mesh(
      createCurveLoftGeometry(zygomaCurve, 12, 8, () => [0.009, 0.012]),
      boneMat
    );
    skullGroup.add(orbitSocket, orbitRim, zygomaticArch);
  });

  skullGroup.add(craniumVault, browRidge, nasalBridge, nasalCavity, maxilla, mandible);

  // 2. 24-Segment S-Curved Vertebral Column + Transverse & Spinous Processes + Sacrum
  const spineGroup = new THREE.Group();
  for (let i = 0; i < 24; i++) {
    const t = i / 23; // 0 = L5, 1 = C1
    const y = 1.43 + t * 1.42;
    const zCurve =
      -0.135 +
      (t < 0.24
        ? Math.sin((t / 0.24) * Math.PI) * 0.025
        : t < 0.78
          ? -Math.sin(((t - 0.24) / 0.54) * Math.PI) * 0.044
          : Math.sin(((t - 0.78) / 0.22) * Math.PI) * 0.026);
    const radius = 0.044 - t * 0.015;

    const vertBody = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius * 1.07, 0.042, 14),
      boneMat
    );
    vertBody.scale.set(1.12, 1, 0.92);
    vertBody.position.set(0, y, zCurve);

    const spinous = new THREE.Mesh(new THREE.CapsuleGeometry(0.007, 0.032, 4, 6), boneMat);
    spinous.position.set(0, y - 0.01, zCurve - radius - 0.018);
    spinous.rotation.x = 0.95;

    const transverse = new THREE.Mesh(
      new THREE.CylinderGeometry(0.006, 0.006, radius * 2.75, 6),
      boneMat
    );
    transverse.rotation.z = Math.PI / 2;
    transverse.position.set(0, y + 0.004, zCurve - radius * 0.65);

    spineGroup.add(vertBody, spinous, transverse);

    if (i < 23) {
      const disc = new THREE.Mesh(
        new THREE.CylinderGeometry(radius * 0.97, radius * 0.97, 0.014, 14),
        cartilageMat
      );
      disc.scale.set(1.1, 1, 0.9);
      disc.position.set(0, y + 0.028, zCurve);
      spineGroup.add(disc);
    }
  }
  const sacrum = new THREE.Mesh(
    createAnatomicalLoftGeometry(
      [
        { center: [0, 1.24, -0.158], rx: 0.016, rz: 0.012 },
        { center: [0, 1.31, -0.155], rx: 0.048, rz: 0.022 },
        { center: [0, 1.39, -0.135], rx: 0.075, rz: 0.032 },
      ],
      16,
      true
    ),
    boneMat
  );
  spineGroup.add(sacrum);

  // 3. Thoracic Ribcage (Sculpted Manubrium, Sternum + Flattened Anatomical Ribs + Costal Cartilage)
  const thoraxGroup = new THREE.Group();
  const ribExpandGroup = new THREE.Group();

  const manubrium = new THREE.Mesh(
    createAnatomicalLoftGeometry(
      [
        { center: [0, 2.43, 0.228], rx: 0.028, rz: 0.011 },
        { center: [0, 2.49, 0.214], rx: 0.044, rz: 0.013 },
        { center: [0, 2.535, 0.202], rx: 0.048, rz: 0.012 },
      ],
      14,
      true
    ),
    boneMat
  );
  const sternalBody = new THREE.Mesh(
    createAnatomicalLoftGeometry(
      [
        { center: [0, 2.08, 0.236], rx: 0.02, rz: 0.009 },
        { center: [0, 2.25, 0.242], rx: 0.026, rz: 0.01 },
        { center: [0, 2.425, 0.228], rx: 0.027, rz: 0.011 },
      ],
      14,
      true
    ),
    boneMat
  );
  const xiphoid = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.052, 8), cartilageMat);
  xiphoid.rotation.z = Math.PI;
  xiphoid.scale.set(1.1, 1, 0.45);
  xiphoid.position.set(0, 2.05, 0.232);
  ribExpandGroup.add(manubrium, sternalBody, xiphoid);

  for (let r = 0; r < 12; r++) {
    const yBack = 2.545 - r * 0.068;
    const width = 0.175 + Math.sin(Math.min(1, r / 7.5) * Math.PI * 0.86) * 0.178;
    const drop = 0.03 + r * 0.011;
    [-1, 1].forEach((side) => {
      if (r <= 9) {
        const boneEndX = side * (r <= 6 ? 0.112 : 0.15 + (r - 6) * 0.032);
        const boneEndY = yBack - drop;
        const boneEndZ = r <= 6 ? 0.198 : 0.148 - (r - 6) * 0.026;
        const ribBoneCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(side * 0.03, yBack, -0.154),
          new THREE.Vector3(side * (width * 0.72), yBack - 0.008, -0.112),
          new THREE.Vector3(side * width, yBack - drop * 0.56, 0.028),
          new THREE.Vector3(boneEndX, boneEndY, boneEndZ),
        ]);
        // Anatomically flat ribbon cross-section ribs
        const ribMesh = new THREE.Mesh(
          createCurveLoftGeometry(ribBoneCurve, 18, 8, () => [0.0068, 0.0155]),
          boneMat
        );

        const sternAttachY = r <= 6 ? 2.495 - r * 0.064 : 2.1;
        const sternAttachZ = r <= 6 ? 0.218 + (r > 1 ? 0.022 : 0) : 0.234;
        const cartCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(boneEndX, boneEndY, boneEndZ),
          new THREE.Vector3(
            side * (r <= 6 ? 0.068 : 0.105),
            (boneEndY + sternAttachY) * 0.5,
            (boneEndZ + sternAttachZ) * 0.5 + 0.015
          ),
          new THREE.Vector3(side * (r <= 6 ? 0.026 : 0.045), sternAttachY, sternAttachZ),
        ]);
        const cartMesh = new THREE.Mesh(
          createCurveLoftGeometry(cartCurve, 10, 8, () => [0.0062, 0.0115]),
          cartilageMat
        );
        ribExpandGroup.add(ribMesh, cartMesh);
      } else {
        const floatW = width * (r === 10 ? 0.75 : 0.54);
        const floatCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(side * 0.03, yBack, -0.15),
          new THREE.Vector3(side * (floatW * 0.72), yBack - 0.03, -0.07),
          new THREE.Vector3(side * floatW, yBack - 0.075, 0.02),
        ]);
        ribExpandGroup.add(
          new THREE.Mesh(
            createCurveLoftGeometry(floatCurve, 12, 8, () => [0.0058, 0.012]),
            boneMat
          )
        );
      }
    });
  }
  thoraxGroup.add(ribExpandGroup);

  // 4. Shoulder Girdle & Sculpted Upper Limbs (Flared Humerus, Radius, Ulna, Hands)
  const upperLimbsGroup = new THREE.Group();
  [-1, 1].forEach((side) => {
    const clavCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.03, 2.525, 0.205),
      new THREE.Vector3(side * 0.15, 2.55, 0.175),
      new THREE.Vector3(side * 0.27, 2.545, 0.085),
      new THREE.Vector3(side * 0.368, 2.545, 0.01),
    ]);
    const clavicle = new THREE.Mesh(
      createCurveLoftGeometry(clavCurve, 16, 10, (t) => {
        const flare = 1 + (1 - Math.sin(t * Math.PI)) * 0.35;
        return [0.012 * flare, 0.014 * flare];
      }),
      boneMat
    );

    const scapShape = new THREE.Shape();
    scapShape.moveTo(0, 0);
    scapShape.lineTo(side * 0.145, 0.02);
    scapShape.lineTo(side * 0.032, -0.22);
    scapShape.closePath();
    const scapula = new THREE.Mesh(
      new THREE.ExtrudeGeometry(scapShape, {
        depth: 0.011,
        bevelEnabled: true,
        bevelSize: 0.004,
        bevelThickness: 0.004,
      }),
      boneMat
    );
    scapula.position.set(side * 0.175, 2.5, -0.172);
    scapula.rotation.y = side * -0.24;

    const shoulderJoint = new THREE.Mesh(new THREE.SphereGeometry(0.04, 14, 12), cartilageMat);
    shoulderJoint.position.set(side * 0.38, 2.49, 0);

    const humerusCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.382, 2.49, 0),
      new THREE.Vector3(side * 0.415, 2.25, 0.002),
      new THREE.Vector3(side * 0.448, 2.01, 0.005),
    ]);
    const humerus = new THREE.Mesh(
      createLongBoneGeometry(humerusCurve, 0.02, 1.72, 1.65, 18),
      boneMat
    );

    const elbowJoint = new THREE.Mesh(new THREE.SphereGeometry(0.028, 12, 10), cartilageMat);
    elbowJoint.scale.set(1.3, 0.85, 0.9);
    elbowJoint.position.set(side * 0.448, 2.01, 0.005);

    const radiusCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.464, 2.005, 0.018),
      new THREE.Vector3(side * 0.484, 1.8, 0.032),
      new THREE.Vector3(side * 0.495, 1.585, 0.036),
    ]);
    const ulnaCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.436, 2.018, -0.004),
      new THREE.Vector3(side * 0.456, 1.805, 0.012),
      new THREE.Vector3(side * 0.472, 1.585, 0.024),
    ]);
    const radius = new THREE.Mesh(createLongBoneGeometry(radiusCurve, 0.013, 1.3, 1.6, 14), boneMat);
    const ulna = new THREE.Mesh(createLongBoneGeometry(ulnaCurve, 0.013, 1.65, 1.25, 14), boneMat);

    const wrist = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.028, 0.022), cartilageMat);
    wrist.position.set(side * 0.486, 1.572, 0.032);
    wrist.rotation.z = side * 0.08;

    upperLimbsGroup.add(clavicle, scapula, shoulderJoint, humerus, elbowJoint, radius, ulna, wrist);

    for (let f = 0; f < 5; f++) {
      const fOffset = (f - 2) * 0.013;
      const len = f === 0 ? 0.078 : f === 2 ? 0.122 : 0.106;
      const ray = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0038, len, 6), boneMat);
      ray.position.set(side * (0.488 + (f === 0 ? 0.018 : 0)), 1.508 - len * 0.35, 0.034 + fOffset);
      ray.rotation.z = side * (f === 0 ? 0.34 : 0.08);
      upperLimbsGroup.add(ray);
    }
  });

  // 5. Pelvis Girdle (Flared Iliac Wings, Acetabulum Sockets, Ischial Rings, Pubic Symphysis)
  const pelvisGroup = new THREE.Group();
  const pubicCart = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.056, 0.03), cartilageMat);
  pubicCart.position.set(0, 1.31, 0.112);
  pelvisGroup.add(pubicCart);

  [-1, 1].forEach((side) => {
    const iliumCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.06, 1.38, -0.14),
      new THREE.Vector3(side * 0.18, 1.49, -0.07),
      new THREE.Vector3(side * 0.245, 1.47, 0.04),
      new THREE.Vector3(side * 0.185, 1.37, 0.11),
    ]);
    const iliacCrest = new THREE.Mesh(
      createCurveLoftGeometry(iliumCurve, 18, 10, () => [0.02, 0.028]),
      boneMat
    );

    const iliumWing = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 14), boneMat);
    iliumWing.scale.set(0.32, 0.96, 1.16);
    iliumWing.position.set(side * 0.165, 1.41, -0.025);
    iliumWing.rotation.y = side * -0.42;
    iliumWing.rotation.z = side * 0.28;

    const ischialRing = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.018, 8, 16), boneMat);
    ischialRing.scale.set(1.05, 0.82, 0.9);
    ischialRing.position.set(side * 0.085, 1.3, 0.055);
    ischialRing.rotation.y = side * 0.45;
    ischialRing.rotation.x = 0.25;

    const acetabulum = new THREE.Mesh(new THREE.SphereGeometry(0.042, 14, 12), cartilageMat);
    acetabulum.position.set(side * 0.168, 1.33, 0.012);

    pelvisGroup.add(iliacCrest, iliumWing, ischialRing, acetabulum);
  });

  // 6. Sculpted Lower Limbs (Femur w/ Neck & Condyles, Patella, Flared Tibia, Fibula, Foot Arch)
  const lowerLimbsGroup = new THREE.Group();
  [-1, 1].forEach((side) => {
    const femoralNeckCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.165, 1.33, 0.012),
      new THREE.Vector3(side * 0.2, 1.29, 0.008),
      new THREE.Vector3(side * 0.188, 1.0, 0.005),
      new THREE.Vector3(side * 0.152, 0.705, 0.004),
    ]);
    const femurShaft = new THREE.Mesh(
      createLongBoneGeometry(femoralNeckCurve, 0.025, 1.45, 1.72, 22),
      boneMat
    );

    const trochanter = new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 10), boneMat);
    trochanter.position.set(side * 0.205, 1.295, 0.006);

    const kneeCondyle = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.036, 0.072, 12), cartilageMat);
    kneeCondyle.rotation.z = Math.PI / 2;
    kneeCondyle.position.set(side * 0.152, 0.685, 0.004);

    const patella = new THREE.Mesh(new THREE.SphereGeometry(0.027, 12, 10), boneMat);
    patella.scale.set(0.95, 1.08, 0.58);
    patella.position.set(side * 0.152, 0.695, 0.042);

    const tibiaCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.15, 0.662, 0.004),
      new THREE.Vector3(side * 0.146, 0.375, 0.004),
      new THREE.Vector3(side * 0.148, 0.092, 0.002),
    ]);
    const tibia = new THREE.Mesh(
      createLongBoneGeometry(tibiaCurve, 0.022, 1.65, 1.42, 18),
      boneMat
    );

    const fibulaCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.182, 0.635, -0.01),
      new THREE.Vector3(side * 0.178, 0.365, -0.01),
      new THREE.Vector3(side * 0.174, 0.085, -0.008),
    ]);
    const fibula = new THREE.Mesh(
      createLongBoneGeometry(fibulaCurve, 0.0095, 1.45, 1.4, 14),
      boneMat
    );

    const ankleJoint = new THREE.Mesh(new THREE.SphereGeometry(0.026, 12, 10), cartilageMat);
    ankleJoint.scale.set(1.12, 0.74, 1.1);
    ankleJoint.position.set(side * 0.148, 0.082, 0);

    const heel = new THREE.Mesh(new THREE.SphereGeometry(0.029, 12, 10), boneMat);
    heel.scale.set(0.84, 0.84, 1.38);
    heel.position.set(side * 0.148, 0.038, -0.026);

    lowerLimbsGroup.add(femurShaft, trochanter, kneeCondyle, patella, tibia, fibula, ankleJoint, heel);

    for (let toe = 0; toe < 5; toe++) {
      const tX = side * (0.118 + toe * 0.015);
      const tLen = 0.142 - toe * 0.008;
      const metatarsal = new THREE.Mesh(new THREE.CylinderGeometry(0.0058, 0.0082, tLen, 7), boneMat);
      metatarsal.rotation.x = Math.PI / 2 + 0.12;
      metatarsal.position.set(tX, 0.032, 0.068);
      lowerLimbsGroup.add(metatarsal);
    }
  });

  return {
    skullGroup,
    spineGroup,
    thoraxGroup,
    ribExpandGroup,
    upperLimbsGroup,
    pelvisGroup,
    lowerLimbsGroup,
    boneMat,
    cartilageMat,
  };
}

// ============================================================================
// StudyFi-Grade Full Human Body Atlas Specimen (18 Granular Interactive Parts)
// ============================================================================

export function buildHumanBodyAtlasSpecimen(
  maxAniso: number,
  reg: PartRegistry,
  addPedestalFn: (root: THREE.Group, reg: PartRegistry, maxAniso: number, radius?: number) => void,
  sharedTextures: {
    tissueBump: THREE.CanvasTexture;
    lungTex: THREE.CanvasTexture;
    liverTex: THREE.CanvasTexture;
  }
): SpecimenBuildResult {
  const root = new THREE.Group();
  addPedestalFn(root, reg, maxAniso, 1.55);

  const skinTex = createHumanSkinTexture(maxAniso);
  const skinBump = createSkinBumpTexture(maxAniso);
  const muscleTex = createDetailedMuscleTexture(maxAniso);
  const muscleBump = createDetailedMuscleBump(maxAniso);
  const boneTex = createCranialBoneTexture(maxAniso);
  const { albedo: brainAlbedo, bump: brainBump } = createGyriAlbedoAndBump(maxAniso);
  const irisTex = createIrisTexture(maxAniso);
  const colonBump = createColonHaustraBump(maxAniso);
  const { tissueBump, lungTex, liverTex } = sharedTextures;

  reg.textures.push(
    skinTex,
    skinBump,
    muscleTex,
    muscleBump,
    boneTex,
    brainAlbedo,
    brainBump,
    irisTex,
    colonBump,
    tissueBump,
    lungTex,
    liverTex
  );

  // --- 1. Brain & Cranial Core (Sculpted Hemispheres + Lobes + Foliated Cerebellum + Brainstem) ---
  const brainGroup = new THREE.Group();
  brainGroup.position.set(0, 3.07, -0.01);
  const brainMat = new THREE.MeshPhysicalMaterial({
    map: brainAlbedo,
    roughness: 0.44,
    metalness: 0.0,
    bumpMap: brainBump,
    bumpScale: 0.028,
    clearcoat: 0.48,
    clearcoatRoughness: 0.32,
    sheen: 0.35,
    sheenColor: new THREE.Color(0xfecdd3),
  });

  [-1, 1].forEach((side) => {
    // Lofted Cerebral Hemisphere (flattened medial face near longitudinal fissure, rounded parietal/occipital/frontal poles)
    const hemiGeo = createAnatomicalLoftGeometry(
      [
        { center: [side * 0.056, -0.048, 0.005], rx: 0.046, rz: 0.112 },
        { center: [side * 0.062, -0.01, 0.005], rx: 0.062, rz: 0.142 },
        { center: [side * 0.064, 0.042, 0.0], rx: 0.064, rz: 0.148 },
        { center: [side * 0.056, 0.092, -0.008], rx: 0.054, rz: 0.122 },
        { center: [side * 0.042, 0.124, -0.01], rx: 0.032, rz: 0.072 },
      ],
      24,
      true
    );
    const hemi = new THREE.Mesh(hemiGeo, brainMat);

    // Sculpted Temporal Lobe
    const tempCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.095, -0.045, 0.055),
      new THREE.Vector3(side * 0.112, -0.022, 0.0),
      new THREE.Vector3(side * 0.105, -0.005, -0.055),
    ]);
    const temporal = new THREE.Mesh(
      createCurveLoftGeometry(tempCurve, 12, 12, (t) => {
        const w = 0.024 + Math.sin(t * Math.PI) * 0.016;
        return [w, w * 0.82];
      }),
      brainMat
    );
    brainGroup.add(hemi, temporal);
  });

  // Cerebellum (bilateral foliated domes) + Pons + Medulla
  const cerebellumMat = new THREE.MeshPhysicalMaterial({
    map: brainAlbedo,
    color: 0xd9806b,
    roughness: 0.56,
    bumpMap: colonBump,
    bumpScale: 0.016,
    clearcoat: 0.28,
  });
  [-1, 1].forEach((side) => {
    const cerebLobe = new THREE.Mesh(new THREE.SphereGeometry(0.056, 18, 14), cerebellumMat);
    cerebLobe.scale.set(0.92, 0.72, 0.92);
    cerebLobe.position.set(side * 0.042, -0.072, -0.088);
    brainGroup.add(cerebLobe);
  });
  const pons = new THREE.Mesh(new THREE.SphereGeometry(0.032, 14, 12), new THREE.MeshStandardMaterial({ color: 0xf3d1c6, roughness: 0.52 }));
  pons.scale.set(1.15, 0.9, 1.0);
  pons.position.set(0, -0.075, -0.022);
  const medulla = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.017, 0.11, 12), new THREE.MeshStandardMaterial({ color: 0xf1c7ba, roughness: 0.55 }));
  medulla.position.set(0, -0.13, -0.038);
  medulla.rotation.x = 0.24;
  brainGroup.add(pons, medulla);
  root.add(brainGroup);
  reg.registerPart('brain', brainGroup, new THREE.Vector3(0, 0.7, 0));

  // --- 2. Spinal Cord & Peripheral Nerves (Cervical/Lumbar Enlargements, Plexuses & Action Potentials) ---
  const nervousGroup = new THREE.Group();
  const nerveMat = new THREE.MeshPhysicalMaterial({
    color: 0xfde047,
    roughness: 0.36,
    metalness: 0.05,
    emissive: new THREE.Color(0x713f12),
    emissiveIntensity: 0.22,
    clearcoat: 0.32,
  });
  const spinalCordCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 2.94, -0.035),
    new THREE.Vector3(0, 2.66, -0.12),
    new THREE.Vector3(0, 2.12, -0.15),
    new THREE.Vector3(0, 1.48, -0.13),
  ]);
  nervousGroup.add(new THREE.Mesh(new THREE.TubeGeometry(spinalCordCurve, 28, 0.016, 10, false), nerveMat));
  [-1, 1].forEach((side) => {
    const brachial = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.02, 2.64, -0.11),
      new THREE.Vector3(side * 0.22, 2.55, -0.04),
      new THREE.Vector3(side * 0.39, 2.46, 0),
      new THREE.Vector3(side * 0.44, 2.04, 0.01),
      new THREE.Vector3(side * 0.485, 1.6, 0.034),
    ]);
    nervousGroup.add(new THREE.Mesh(new THREE.TubeGeometry(brachial, 22, 0.0075, 8, false), nerveMat));

    const vagus = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.03, 2.91, -0.02),
      new THREE.Vector3(side * 0.045, 2.55, 0.03),
      new THREE.Vector3(side * 0.04, 2.22, 0.04),
      new THREE.Vector3(side * 0.02, 1.92, 0.04),
    ]);
    nervousGroup.add(new THREE.Mesh(new THREE.TubeGeometry(vagus, 16, 0.005, 6, false), nerveMat));

    for (let i = 0; i < 5; i++) {
      const y = 2.44 - i * 0.1;
      const icCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.02, y, -0.14),
        new THREE.Vector3(side * 0.24, y - 0.025, 0.02),
        new THREE.Vector3(side * 0.13, y - 0.045, 0.19),
      ]);
      nervousGroup.add(new THREE.Mesh(new THREE.TubeGeometry(icCurve, 12, 0.0045, 6, false), nerveMat));
    }
    const sciatic = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.03, 1.46, -0.12),
      new THREE.Vector3(side * 0.15, 1.32, -0.06),
      new THREE.Vector3(side * 0.165, 0.88, -0.02),
      new THREE.Vector3(side * 0.15, 0.34, -0.01),
    ]);
    const femoral = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.04, 1.54, -0.1),
      new THREE.Vector3(side * 0.14, 1.32, 0.03),
      new THREE.Vector3(side * 0.155, 0.92, 0.035),
    ]);
    nervousGroup.add(
      new THREE.Mesh(new THREE.TubeGeometry(sciatic, 20, 0.009, 8, false), nerveMat),
      new THREE.Mesh(new THREE.TubeGeometry(femoral, 14, 0.0065, 7, false), nerveMat)
    );
  });

  const sparkGeo = new THREE.SphereGeometry(0.015, 10, 8);
  const sparkCount = 14;
  const neuralFlow = new THREE.InstancedMesh(
    sparkGeo,
    new THREE.MeshBasicMaterial({ color: 0xfef08a }),
    sparkCount
  );
  neuralFlow.frustumCulled = false;
  nervousGroup.add(neuralFlow);
  root.add(nervousGroup);
  reg.registerPart('nervous_network', nervousGroup, new THREE.Vector3(0, 0.15, -0.68));

  // --- 3. Eyes & Optic Pathways ---
  const eyesGroup = new THREE.Group();
  eyesGroup.position.set(0, 3.022, 0.168);
  const scleraMat = new THREE.MeshPhysicalMaterial({ color: 0xf8fafc, roughness: 0.14, clearcoat: 0.95 });
  const irisMat = new THREE.MeshPhysicalMaterial({ map: irisTex, roughness: 0.25, clearcoat: 0.9 });
  const pupilMat = new THREE.MeshStandardMaterial({ color: 0x050507, roughness: 0.08 });
  const eyePupils: THREE.Mesh[] = [];
  [-1, 1].forEach((side) => {
    const globe = new THREE.Mesh(new THREE.SphereGeometry(0.03, 18, 16), scleraMat);
    globe.position.set(side * 0.055, 0, 0);
    const iris = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.007, 18), irisMat);
    iris.rotation.x = Math.PI / 2;
    iris.position.set(side * 0.055, 0, 0.027);
    const pupil = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.009, 12), pupilMat);
    pupil.rotation.x = Math.PI / 2;
    pupil.position.set(side * 0.055, 0, 0.028);
    eyePupils.push(pupil);
    const opticCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.055, 0, -0.024),
      new THREE.Vector3(side * 0.02, 0.01, -0.09),
      new THREE.Vector3(0, 0.02, -0.14),
    ]);
    eyesGroup.add(globe, iris, pupil, new THREE.Mesh(new THREE.TubeGeometry(opticCurve, 10, 0.007, 8, false), nerveMat));
  });
  root.add(eyesGroup);
  reg.registerPart('eyes_senses', eyesGroup, new THREE.Vector3(0, 0.35, 0.72));

  // --- 4. Heart (Sculpted Left-Tilted Apex, Ventricles, Auricles, Pulmonary Trunk & Coronaries) ---
  const heartGroup = new THREE.Group();
  heartGroup.position.set(0.042, 2.22, 0.082);
  const heartMat = new THREE.MeshPhysicalMaterial({
    color: 0xc21e2b,
    roughness: 0.3,
    metalness: 0.03,
    bumpMap: tissueBump,
    bumpScale: 0.015,
    clearcoat: 0.68,
    clearcoatRoughness: 0.2,
    sheen: 0.45,
    sheenColor: new THREE.Color(0xfca5a5),
  });
  // Sculpted asymmetric ventricular myocardium tilted down-left toward 5th intercostal space
  const ventricleApex = new THREE.Mesh(
    createAnatomicalLoftGeometry(
      [
        { center: [0.052, -0.105, 0.036], rx: 0.016, rz: 0.014 },
        { center: [0.036, -0.055, 0.024], rx: 0.068, rz: 0.058 },
        { center: [0.012, 0.005, 0.012], rx: 0.096, rz: 0.078 },
        { center: [-0.008, 0.058, 0.002], rx: 0.094, rz: 0.072 },
        { center: [-0.015, 0.088, -0.005], rx: 0.062, rz: 0.052 },
      ],
      24,
      true
    ),
    heartMat
  );
  const rightAtrium = new THREE.Mesh(
    new THREE.SphereGeometry(0.058, 18, 16),
    new THREE.MeshPhysicalMaterial({ color: 0x991b1b, roughness: 0.38, clearcoat: 0.5 })
  );
  rightAtrium.scale.set(0.95, 1.1, 0.9);
  rightAtrium.position.set(-0.072, 0.072, 0.01);
  const leftAtrium = new THREE.Mesh(
    new THREE.SphereGeometry(0.052, 18, 16),
    new THREE.MeshPhysicalMaterial({ color: 0xb91c1c, roughness: 0.36, clearcoat: 0.5 })
  );
  leftAtrium.position.set(0.054, 0.08, -0.032);
  const pulmTrunk = new THREE.Mesh(
    new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.012, 0.04, 0.052),
        new THREE.Vector3(0.018, 0.11, 0.038),
        new THREE.Vector3(0.065, 0.125, -0.01),
      ]),
      14,
      0.021,
      10,
      false
    ),
    new THREE.MeshPhysicalMaterial({ color: 0x3b82f6, roughness: 0.36, clearcoat: 0.4 })
  );
  const ladCoronary = new THREE.Mesh(
    new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.005, 0.072, 0.065),
        new THREE.Vector3(0.022, 0.01, 0.082),
        new THREE.Vector3(0.045, -0.078, 0.058),
      ]),
      14,
      0.006,
      7,
      false
    ),
    new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.32 })
  );
  const rcaCoronary = new THREE.Mesh(
    new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.012, 0.068, 0.06),
        new THREE.Vector3(-0.065, 0.015, 0.052),
        new THREE.Vector3(-0.042, -0.058, 0.012),
      ]),
      12,
      0.0055,
      7,
      false
    ),
    new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.32 })
  );
  heartGroup.add(ventricleApex, rightAtrium, leftAtrium, pulmTrunk, ladCoronary, rcaCoronary);
  root.add(heartGroup);
  reg.registerPart('heart', heartGroup, new THREE.Vector3(0.55, 0.14, 0.72));

  // --- 5. Arterial & Venous Tree + Erythrocyte Circulation ---
  const vascularGroup = new THREE.Group();
  const arteryMat = new THREE.MeshPhysicalMaterial({ color: 0xdc2626, roughness: 0.32, metalness: 0.05, clearcoat: 0.45 });
  const veinMat = new THREE.MeshPhysicalMaterial({ color: 0x2563eb, roughness: 0.36, metalness: 0.04, clearcoat: 0.4 });

  const mainAortaCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.036, 2.28, 0.075),
    new THREE.Vector3(0.058, 2.42, 0.055),
    new THREE.Vector3(0.0, 2.44, -0.02),
    new THREE.Vector3(-0.025, 2.1, -0.07),
    new THREE.Vector3(-0.02, 1.56, -0.05),
    new THREE.Vector3(0, 1.4, -0.02),
  ]);
  vascularGroup.add(new THREE.Mesh(new THREE.TubeGeometry(mainAortaCurve, 34, 0.023, 10, false), arteryMat));

  const ivcCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.025, 1.4, -0.03),
    new THREE.Vector3(0.03, 1.9, -0.03),
    new THREE.Vector3(-0.03, 2.28, 0.05),
    new THREE.Vector3(-0.04, 2.52, 0.03),
  ]);
  vascularGroup.add(new THREE.Mesh(new THREE.TubeGeometry(ivcCurve, 28, 0.021, 10, false), veinMat));

  [-1, 1].forEach((side) => {
    const carotid = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.02, 2.44, 0.03),
      new THREE.Vector3(side * 0.045, 2.75, 0.02),
      new THREE.Vector3(side * 0.048, 3.0, 0.015),
    ]);
    const jugular = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.068, 2.98, 0.0),
      new THREE.Vector3(side * 0.062, 2.72, 0.01),
      new THREE.Vector3(side * 0.03, 2.46, 0.03),
    ]);
    const brachialArt = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.04, 2.44, 0.01),
      new THREE.Vector3(side * 0.28, 2.48, 0.0),
      new THREE.Vector3(side * 0.42, 2.15, 0.01),
      new THREE.Vector3(side * 0.482, 1.62, 0.032),
    ]);
    const brachialVein = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.47, 1.62, 0.016),
      new THREE.Vector3(side * 0.405, 2.15, -0.006),
      new THREE.Vector3(side * 0.27, 2.46, -0.012),
      new THREE.Vector3(-0.035, 2.46, 0.028),
    ]);
    const femoralArt = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 1.4, -0.02),
      new THREE.Vector3(side * 0.135, 1.24, 0.02),
      new THREE.Vector3(side * 0.155, 0.86, 0.02),
      new THREE.Vector3(side * 0.145, 0.34, 0.01),
    ]);
    const femoralVein = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.165, 0.34, -0.01),
      new THREE.Vector3(side * 0.175, 0.86, -0.01),
      new THREE.Vector3(side * 0.142, 1.24, -0.01),
      new THREE.Vector3(0.025, 1.4, -0.03),
    ]);
    vascularGroup.add(
      new THREE.Mesh(new THREE.TubeGeometry(carotid, 14, 0.0095, 8, false), arteryMat),
      new THREE.Mesh(new THREE.TubeGeometry(jugular, 14, 0.0095, 8, false), veinMat),
      new THREE.Mesh(new THREE.TubeGeometry(brachialArt, 18, 0.0085, 8, false), arteryMat),
      new THREE.Mesh(new THREE.TubeGeometry(brachialVein, 18, 0.0075, 8, false), veinMat),
      new THREE.Mesh(new THREE.TubeGeometry(femoralArt, 20, 0.0115, 8, false), arteryMat),
      new THREE.Mesh(new THREE.TubeGeometry(femoralVein, 20, 0.0115, 8, false), veinMat)
    );
  });

  const arterialFlowCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.05, 2.28, 0.09),
    new THREE.Vector3(0.04, 2.52, 0.06),
    new THREE.Vector3(0.01, 2.94, 0.02),
    new THREE.Vector3(-0.02, 2.44, -0.03),
    new THREE.Vector3(-0.02, 1.9, -0.06),
    new THREE.Vector3(-0.02, 1.4, -0.02),
    new THREE.Vector3(-0.15, 0.86, 0.02),
  ]);
  const venousFlowCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.16, 0.86, -0.01),
    new THREE.Vector3(0.04, 1.4, -0.03),
    new THREE.Vector3(0.03, 1.9, -0.03),
    new THREE.Vector3(-0.03, 2.31, 0.06),
    new THREE.Vector3(-0.18, 2.25, 0.01),
    new THREE.Vector3(0.18, 2.25, 0.01),
    new THREE.Vector3(0.05, 2.21, 0.09),
  ]);
  const rbcGeo = new THREE.SphereGeometry(0.015, 10, 8);
  rbcGeo.scale(1.15, 0.62, 1.15);
  const arterialCount = 26;
  const arterialFlow = new THREE.InstancedMesh(rbcGeo, new THREE.MeshBasicMaterial({ color: 0xfb7185 }), arterialCount);
  arterialFlow.frustumCulled = false;
  const venousCount = 20;
  const venousFlow = new THREE.InstancedMesh(rbcGeo, new THREE.MeshBasicMaterial({ color: 0x60a5fa }), venousCount);
  venousFlow.frustumCulled = false;
  vascularGroup.add(arterialFlow, venousFlow);
  root.add(vascularGroup);
  reg.registerPart('vascular', vascularGroup, new THREE.Vector3(-0.45, 0.05, 0.52));

  // --- 6. Sculpted Lungs (3-Lobe Right, Cardiac-Notched Left), Trachea & Diaphragm ---
  const lungsGroup = new THREE.Group();
  lungsGroup.position.set(0, 2.25, 0.01);
  const lungMat = new THREE.MeshPhysicalMaterial({
    map: lungTex,
    color: 0xf47a90,
    roughness: 0.48,
    metalness: 0.0,
    bumpMap: tissueBump,
    bumpScale: 0.02,
    clearcoat: 0.3,
    sheen: 0.45,
    sheenColor: new THREE.Color(0xfda4af),
  });

  // Anatomical Right Lung (-X anatomical right, 3 lobes, concave diaphragmatic base)
  const rightLungGeo = createAnatomicalLoftGeometry(
    [
      { center: [-0.185, -0.22, 0.01], rx: 0.132, rz: 0.145, shapeFn: (th) => [Math.sin(th) > 0.3 ? 0.72 : 1, 1] },
      { center: [-0.18, -0.11, 0.01], rx: 0.138, rz: 0.15, shapeFn: (th) => [Math.sin(th) > 0.2 ? 0.76 : 1, 1] },
      { center: [-0.172, 0.02, 0.005], rx: 0.125, rz: 0.135, shapeFn: (th) => [Math.sin(th) > 0.2 ? 0.8 : 1, 1] },
      { center: [-0.148, 0.14, -0.005], rx: 0.095, rz: 0.105 },
      { center: [-0.115, 0.23, -0.01], rx: 0.048, rz: 0.058 },
    ],
    26,
    true
  );
  const rightLung = new THREE.Mesh(rightLungGeo, lungMat);

  // Anatomical Left Lung (+X anatomical left, concave medial cardiac notch cradling heart)
  const leftLungGeo = createAnatomicalLoftGeometry(
    [
      {
        center: [0.185, -0.22, 0.01],
        rx: 0.126,
        rz: 0.14,
        shapeFn: (th) => [Math.sin(th) < -0.15 ? 0.56 : 1, 1],
      },
      {
        center: [0.182, -0.1, 0.01],
        rx: 0.132,
        rz: 0.142,
        shapeFn: (th) => [Math.sin(th) < -0.1 ? 0.52 : 1, 1],
      },
      {
        center: [0.17, 0.03, 0.005],
        rx: 0.118,
        rz: 0.128,
        shapeFn: (th) => [Math.sin(th) < -0.2 ? 0.68 : 1, 1],
      },
      { center: [0.145, 0.14, -0.005], rx: 0.092, rz: 0.1 },
      { center: [0.112, 0.23, -0.01], rx: 0.046, rz: 0.055 },
    ],
    26,
    true
  );
  const leftLung = new THREE.Mesh(leftLungGeo, lungMat);

  const tracheaMat = new THREE.MeshPhysicalMaterial({ color: 0xe2e8f0, roughness: 0.34, clearcoat: 0.35 });
  const larynxCap = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.028, 0.068, 16), tracheaMat);
  larynxCap.position.set(0, 0.41, 0.012);
  const tracheaTube = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.026, 0.34, 16), tracheaMat);
  tracheaTube.position.set(0, 0.24, 0);
  const bronchusLeft = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.016, 0.16, 10), tracheaMat);
  bronchusLeft.position.set(0.072, 0.068, 0);
  bronchusLeft.rotation.z = -0.78;
  const bronchusRight = bronchusLeft.clone();
  bronchusRight.position.x = -0.072;
  bronchusRight.rotation.z = 0.78;

  const diaphragmDome = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.42),
    new THREE.MeshPhysicalMaterial({ color: 0xb91c1c, roughness: 0.48, sheen: 0.35, side: THREE.DoubleSide })
  );
  diaphragmDome.scale.set(1.06, 0.38, 0.62);
  diaphragmDome.position.set(0, -0.25, 0.02);

  lungsGroup.add(rightLung, leftLung, larynxCap, tracheaTube, bronchusLeft, bronchusRight, diaphragmDome);
  for (let i = 0; i < 8; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.0045, 8, 18), tracheaMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, 0.11 + i * 0.044, 0);
    lungsGroup.add(ring);
  }
  root.add(lungsGroup);
  reg.registerPart('lungs', lungsGroup, new THREE.Vector3(-0.78, 0.2, 0.38));

  // --- 7. Asymmetric Wedge-Shaped Liver & Gallbladder ---
  const liverGroup = new THREE.Group();
  liverGroup.position.set(-0.08, 1.9, 0.09);
  const liverMat = new THREE.MeshPhysicalMaterial({
    map: liverTex,
    color: 0x9a3412,
    roughness: 0.3,
    metalness: 0.03,
    bumpMap: tissueBump,
    bumpScale: 0.012,
    clearcoat: 0.54,
    clearcoatRoughness: 0.24,
  });
  const liverCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.17, -0.075, 0.02),
    new THREE.Vector3(-0.11, 0.025, 0.035),
    new THREE.Vector3(0.01, 0.055, 0.04),
    new THREE.Vector3(0.145, 0.042, 0.025),
    new THREE.Vector3(0.22, 0.028, 0.01),
  ]);
  const liverBody = new THREE.Mesh(
    createCurveLoftGeometry(liverCurve, 22, 16, (t) => {
      // Thick right lobe tapering smoothly into thin left lobe crossing midline
      const r = 0.092 * (1 - t * 0.72) + Math.sin(t * Math.PI) * 0.022;
      return [r * 0.92, r * 1.12];
    }),
    liverMat
  );
  const gallbladder = new THREE.Mesh(
    new THREE.SphereGeometry(0.03, 14, 12),
    new THREE.MeshPhysicalMaterial({ color: 0x15803d, roughness: 0.28, clearcoat: 0.62 })
  );
  gallbladder.scale.set(0.75, 1.42, 0.75);
  gallbladder.position.set(-0.055, -0.068, 0.058);
  gallbladder.rotation.z = -0.3;
  liverGroup.add(liverBody, gallbladder);
  root.add(liverGroup);
  reg.registerPart('liver', liverGroup, new THREE.Vector3(-0.78, 0.0, 0.52));

  // --- 8. Esophagus & J-Shaped Stomach ---
  const stomachGroup = new THREE.Group();
  stomachGroup.position.set(0.11, 1.88, 0.06);
  const stomachMat = new THREE.MeshPhysicalMaterial({
    color: 0xe68854,
    roughness: 0.44,
    bumpMap: tissueBump,
    bumpScale: 0.012,
    clearcoat: 0.35,
    sheen: 0.3,
  });
  const stomachCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.085, 0.16, -0.02),
    new THREE.Vector3(0.045, 0.095, 0.025),
    new THREE.Vector3(0.088, 0.0, 0.04),
    new THREE.Vector3(0.015, -0.095, 0.035),
    new THREE.Vector3(-0.105, -0.068, 0.005),
  ]);
  const stomachSac = new THREE.Mesh(
    createCurveLoftGeometry(stomachCurve, 26, 16, (t) => {
      const distension = Math.sin(Math.pow(t, 0.75) * Math.PI);
      const r = 0.025 + distension * 0.056;
      return [r, r * 0.85];
    }),
    stomachMat
  );
  const esophagus = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.02, 0.4, 14),
    new THREE.MeshStandardMaterial({ color: 0xd97757, roughness: 0.52 })
  );
  esophagus.position.set(-0.095, 0.35, -0.03);
  stomachGroup.add(stomachSac, esophagus);
  root.add(stomachGroup);
  reg.registerPart('stomach', stomachGroup, new THREE.Vector3(0.75, -0.02, 0.55));

  // --- 9. Haustrated Colon + Appendix + Coiled Small Intestine ---
  const intGroup = new THREE.Group();
  intGroup.position.set(0, 1.56, 0.07);
  const colonCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.145, -0.14, 0.02),
    new THREE.Vector3(-0.155, 0.09, 0.02),
    new THREE.Vector3(0, 0.135, 0.042),
    new THREE.Vector3(0.155, 0.095, 0.02),
    new THREE.Vector3(0.135, -0.13, 0.01),
    new THREE.Vector3(0.015, -0.21, -0.02),
  ]);
  const colonGeo = createCurveLoftGeometry(colonCurve, 64, 14, (t) => {
    const haustra = 1 + 0.2 * Math.abs(Math.sin(t * Math.PI * 18));
    const r = 0.032 * haustra;
    return [r, r];
  });
  const colonMesh = new THREE.Mesh(
    colonGeo,
    new THREE.MeshPhysicalMaterial({
      color: 0xc26d53,
      roughness: 0.45,
      bumpMap: colonBump,
      bumpScale: 0.014,
      clearcoat: 0.28,
    })
  );
  const appendix = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.01, 0.055, 6, 8),
    new THREE.MeshStandardMaterial({ color: 0xbe123c, roughness: 0.48 })
  );
  appendix.position.set(-0.165, -0.175, 0.03);
  appendix.rotation.z = 0.55;

  const smallPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 32; i++) {
    const t = i / 32;
    smallPts.push(
      new THREE.Vector3(
        Math.sin(t * Math.PI * 7) * 0.088,
        0.078 - t * 0.22,
        0.028 + Math.cos(t * Math.PI * 6) * 0.028
      )
    );
  }
  const smallIntestine = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(smallPts), 64, 0.022, 10, false),
    new THREE.MeshPhysicalMaterial({ color: 0xe69f88, roughness: 0.5, clearcoat: 0.24 })
  );
  intGroup.add(colonMesh, appendix, smallIntestine);
  root.add(intGroup);
  reg.registerPart('intestines', intGroup, new THREE.Vector3(0, -0.35, 0.85));

  // --- 10. Endocrine & Lymphatic Glands ---
  const endoGroup = new THREE.Group();
  const thyroidMat = new THREE.MeshPhysicalMaterial({ color: 0xd946ef, roughness: 0.38, clearcoat: 0.45 });
  [-1, 1].forEach((side) => {
    const lobe = new THREE.Mesh(new THREE.SphereGeometry(0.022, 14, 12), thyroidMat);
    lobe.scale.set(0.85, 1.42, 0.78);
    lobe.position.set(side * 0.032, 2.66, 0.03);
    endoGroup.add(lobe);
  });
  const thymus = new THREE.Mesh(
    new THREE.SphereGeometry(0.04, 14, 12),
    new THREE.MeshStandardMaterial({ color: 0xf472b6, roughness: 0.46 })
  );
  thymus.scale.set(1.25, 0.85, 0.65);
  thymus.position.set(0, 2.42, 0.1);

  const pancreasCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.045, 1.79, 0.02),
    new THREE.Vector3(0.03, 1.815, 0.005),
    new THREE.Vector3(0.14, 1.845, -0.01),
  ]);
  const pancreas = new THREE.Mesh(
    createCurveLoftGeometry(pancreasCurve, 16, 10, (t) => {
      const r = 0.028 * (1 - t * 0.48);
      return [r * 0.8, r * 1.15];
    }),
    new THREE.MeshPhysicalMaterial({ color: 0xfacc15, roughness: 0.44, bumpMap: tissueBump, bumpScale: 0.015 })
  );
  const spleen = new THREE.Mesh(
    new THREE.SphereGeometry(0.056, 16, 14),
    new THREE.MeshPhysicalMaterial({ color: 0x7e22ce, roughness: 0.34, clearcoat: 0.5 })
  );
  spleen.scale.set(0.68, 1.2, 0.86);
  spleen.position.set(0.24, 1.89, -0.02);
  endoGroup.add(thymus, pancreas, spleen);
  [-1, 1].forEach((side) => {
    const adrenal = new THREE.Mesh(
      new THREE.ConeGeometry(0.026, 0.034, 10),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.46 })
    );
    adrenal.position.set(side * 0.14, side === -1 ? 1.868 : 1.84, -0.075);
    endoGroup.add(adrenal);
  });
  root.add(endoGroup);
  reg.registerPart('endocrine_lymph', endoGroup, new THREE.Vector3(0.75, 0.25, -0.25));

  // --- 11. Bean-Shaped Kidneys (w/ Renal Hilum), Ureters & Bladder ---
  const kidneysGroup = new THREE.Group();
  kidneysGroup.position.set(0, 1.78, -0.08);
  const kidneyMat = new THREE.MeshPhysicalMaterial({
    color: 0x881d22,
    roughness: 0.34,
    clearcoat: 0.48,
  });
  const ureterMat = new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.52 });
  [-1, 1].forEach((side) => {
    const kCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.135, 0.068, 0),
      new THREE.Vector3(side * 0.162, 0.022, 0),
      new THREE.Vector3(side * 0.162, -0.022, 0),
      new THREE.Vector3(side * 0.135, -0.068, 0),
    ]);
    const kMesh = new THREE.Mesh(
      createCurveLoftGeometry(kCurve, 16, 12, (t) => {
        const w = 0.016 + Math.sin(t * Math.PI) * 0.028;
        return [w * 0.72, w * 1.15];
      }),
      kidneyMat
    );
    kMesh.position.y = side === -1 ? -0.015 : 0.015; // Right kidney slightly lower under liver

    const ureterCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.115, -0.02, 0.01),
      new THREE.Vector3(side * 0.08, -0.18, 0.03),
      new THREE.Vector3(side * 0.035, -0.37, 0.09),
    ]);
    kidneysGroup.add(kMesh, new THREE.Mesh(new THREE.TubeGeometry(ureterCurve, 14, 0.0085, 8, false), ureterMat));
  });
  const bladder = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 16, 14),
    new THREE.MeshPhysicalMaterial({ color: 0xfb923c, roughness: 0.42, clearcoat: 0.36 })
  );
  bladder.scale.set(1.05, 0.88, 0.92);
  bladder.position.set(0, -0.4, 0.1);
  kidneysGroup.add(bladder);
  root.add(kidneysGroup);
  reg.registerPart('kidneys', kidneysGroup, new THREE.Vector3(0, -0.1, -0.82));

  // --- 12-15. Granular Medical-Atlas Skeleton (Skull, Spine, Ribcage, Pelvis & Limbs) ---
  const skeletonRig = buildUpgradedHumanSkeletonParts(boneTex, { skullTranslucent: true });
  const pelvisAndLimbsBones = new THREE.Group();
  pelvisAndLimbsBones.add(
    skeletonRig.pelvisGroup,
    skeletonRig.upperLimbsGroup,
    skeletonRig.lowerLimbsGroup
  );
  root.add(
    skeletonRig.skullGroup,
    skeletonRig.spineGroup,
    skeletonRig.thoraxGroup,
    pelvisAndLimbsBones
  );

  reg.registerPart('skull', skeletonRig.skullGroup, new THREE.Vector3(0, 0.42, 0.25));
  reg.registerPart('spine_bones', skeletonRig.spineGroup, new THREE.Vector3(0, 0, -0.68));
  reg.registerPart('ribcage', skeletonRig.thoraxGroup, new THREE.Vector3(0, 0.12, 0.42));
  reg.registerPart('pelvis_limbs_bones', pelvisAndLimbsBones, new THREE.Vector3(0, -0.18, -0.52));

  // --- 16-17. Sculpted Anatomical Skeletal Musculature (Torso & Limbs w/ Striations + Tendons) ---
  const muscleMat = new THREE.MeshPhysicalMaterial({
    map: muscleTex,
    color: 0xb82432,
    roughness: 0.4,
    metalness: 0.02,
    bumpMap: muscleBump,
    bumpScale: 0.022,
    sheen: 0.5,
    sheenColor: new THREE.Color(0xfecdd3),
    transparent: false,
    opacity: 1,
    depthWrite: true,
  });
  const tendonMat = new THREE.MeshPhysicalMaterial({
    color: 0xf0e9dd,
    roughness: 0.28,
    metalness: 0.02,
    clearcoat: 0.36,
    transparent: false,
    opacity: 1,
    depthWrite: true,
  });

  const musclesTorsoGroup = new THREE.Group();
  const musclesLimbsGroup = new THREE.Group();

  // Trapezius hood
  const trapGeo = createAnatomicalLoftGeometry(
    [
      { center: [0, 2.18, -0.175], rx: 0.045, rz: 0.022 },
      { center: [0, 2.38, -0.175], rx: 0.16, rz: 0.032 },
      { center: [0, 2.55, -0.125], rx: 0.26, rz: 0.055 },
      { center: [0, 2.74, -0.075], rx: 0.095, rz: 0.045 },
      { center: [0, 2.89, -0.06], rx: 0.068, rz: 0.042 },
    ],
    20,
    true
  );
  musclesTorsoGroup.add(new THREE.Mesh(trapGeo, muscleMat));

  [-1, 1].forEach((side) => {
    // Sternocleidomastoid
    const scmCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.022, 2.53, 0.205),
      new THREE.Vector3(side * 0.068, 2.72, 0.065),
      new THREE.Vector3(side * 0.088, 2.91, -0.035),
    ]);
    musclesTorsoGroup.add(
      new THREE.Mesh(
        createCurveLoftGeometry(scmCurve, 14, 10, (t) => {
          const w = 0.014 + Math.sin(t * Math.PI) * 0.011;
          return [w * 0.85, w * 1.1];
        }),
        muscleMat
      )
    );

    // Sculpted Pectoralis Major converging fan
    const pecCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.022, 2.36, 0.235),
      new THREE.Vector3(side * 0.165, 2.36, 0.215),
      new THREE.Vector3(side * 0.355, 2.42, 0.055),
    ]);
    musclesTorsoGroup.add(
      new THREE.Mesh(
        createCurveLoftGeometry(pecCurve, 14, 12, (t) => {
          const h = 0.088 * (1 - t * 0.68);
          const d = 0.026 + Math.sin(t * Math.PI) * 0.014;
          return [d, h];
        }),
        muscleMat
      )
    );

    // Sculpted External Oblique Flank
    const obliqueCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.245, 2.02, 0.035),
      new THREE.Vector3(side * 0.235, 1.78, 0.055),
      new THREE.Vector3(side * 0.215, 1.49, 0.045),
    ]);
    musclesTorsoGroup.add(
      new THREE.Mesh(
        createCurveLoftGeometry(obliqueCurve, 14, 12, (t) => {
          const r = 0.032 + Math.sin(t * Math.PI) * 0.022;
          return [r * 0.75, r * 1.45];
        }),
        muscleMat
      )
    );

    // Sculpted Flat Rectus Abdominis Belly Strip (with tendinous intersections!)
    const rectusCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.056, 2.13, 0.205),
      new THREE.Vector3(side * 0.062, 1.92, 0.208),
      new THREE.Vector3(side * 0.058, 1.7, 0.19),
      new THREE.Vector3(side * 0.045, 1.44, 0.145),
    ]);
    musclesTorsoGroup.add(
      new THREE.Mesh(
        createCurveLoftGeometry(rectusCurve, 28, 12, (t) => {
          const segDip = t < 0.72 ? 0.72 + 0.28 * Math.abs(Math.sin(t * Math.PI * 4.5)) : 0.78;
          return [0.024 * segDip, 0.048 * (1 - t * 0.28)];
        }),
        muscleMat
      )
    );

    // --- Limb Muscles ---
    // 3-Headed Sculpted Deltoid Cap
    const deltCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.34, 2.54, 0.01),
      new THREE.Vector3(side * 0.398, 2.45, 0.01),
      new THREE.Vector3(side * 0.422, 2.28, 0.005),
    ]);
    musclesLimbsGroup.add(
      new THREE.Mesh(
        createCurveLoftGeometry(deltCurve, 14, 14, (t) => {
          const w = 0.028 + Math.sin(t * Math.PI) * 0.042;
          return [w, w * 1.05];
        }),
        muscleMat
      )
    );

    // Biceps & Triceps Upper Arm
    const bicepCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.395, 2.41, 0.018),
      new THREE.Vector3(side * 0.422, 2.21, 0.028),
      new THREE.Vector3(side * 0.448, 2.02, 0.018),
    ]);
    musclesLimbsGroup.add(
      new THREE.Mesh(
        createCurveLoftGeometry(bicepCurve, 16, 12, (t) => {
          const r = 0.022 + Math.sin(t * Math.PI) * 0.032;
          return [r, r * 0.92];
        }),
        muscleMat
      )
    );

    // Forearm Brachioradialis/Flexor Belly + Wrist Tendon Sheath
    const forearmCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.448, 2.01, 0.012),
      new THREE.Vector3(side * 0.474, 1.84, 0.028),
      new THREE.Vector3(side * 0.486, 1.61, 0.034),
    ]);
    musclesLimbsGroup.add(
      new THREE.Mesh(
        createCurveLoftGeometry(forearmCurve, 16, 12, (t) => {
          const r = 0.02 + Math.sin(Math.pow(t, 0.55) * Math.PI) * 0.028;
          return [r * 0.95, r * 1.05];
        }),
        muscleMat
      )
    );
    const wristTendon = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.021, 0.07, 10), tendonMat);
    wristTendon.position.set(side * 0.486, 1.61, 0.034);
    wristTendon.rotation.z = side * 0.08;
    musclesLimbsGroup.add(wristTendon);

    // Gluteus Maximus
    const glute = new THREE.Mesh(new THREE.SphereGeometry(0.115, 16, 14), muscleMat);
    glute.scale.set(0.95, 1.12, 0.72);
    glute.position.set(side * 0.135, 1.32, -0.095);
    musclesLimbsGroup.add(glute);

    // Sculpted Quadriceps Femoris + Patellar Tendon
    const quadCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.175, 1.32, 0.025),
      new THREE.Vector3(side * 0.18, 1.01, 0.032),
      new THREE.Vector3(side * 0.155, 0.715, 0.032),
    ]);
    musclesLimbsGroup.add(
      new THREE.Mesh(
        createCurveLoftGeometry(quadCurve, 18, 14, (t) => {
          const r = 0.038 + Math.sin(t * Math.PI) * 0.05;
          return [r * 0.98, r * 1.04];
        }),
        muscleMat
      )
    );
    const patTendon = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.024, 0.085, 10), tendonMat);
    patTendon.position.set(side * 0.152, 0.675, 0.044);
    musclesLimbsGroup.add(patTendon);

    // Sculpted Gastrocnemius Calf + Achilles Tendon
    const calfCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.152, 0.64, -0.015),
      new THREE.Vector3(side * 0.15, 0.44, -0.032),
      new THREE.Vector3(side * 0.148, 0.22, -0.026),
    ]);
    musclesLimbsGroup.add(
      new THREE.Mesh(
        createCurveLoftGeometry(calfCurve, 16, 12, (t) => {
          const r = 0.024 + Math.sin(Math.pow(t, 0.6) * Math.PI) * 0.04;
          return [r * 0.92, r * 1.05];
        }),
        muscleMat
      )
    );
    const achilles = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.014, 0.16, 10), tendonMat);
    achilles.position.set(side * 0.148, 0.155, -0.028);
    musclesLimbsGroup.add(achilles);
  });

  // Linea Alba central aponeurosis
  const lineaAlba = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.64, 0.012), tendonMat);
  lineaAlba.position.set(0, 1.82, 0.205);
  musclesTorsoGroup.add(lineaAlba);

  root.add(musclesTorsoGroup, musclesLimbsGroup);
  reg.registerPart('muscles_torso', musclesTorsoGroup, new THREE.Vector3(-0.62, 0.08, 0.35));
  reg.registerPart('muscles_limbs', musclesLimbsGroup, new THREE.Vector3(0.68, -0.05, 0.28));

  // --- 18. Anatomically Sculpted Seamless Integumentary Skin Envelope ---
  const outerGroup = new THREE.Group();
  const shellMat = new THREE.MeshPhysicalMaterial({
    map: skinTex,
    bumpMap: skinBump,
    bumpScale: 0.006,
    color: 0xedd3c2,
    roughness: 0.38,
    metalness: 0.02,
    sheen: 0.42,
    sheenColor: new THREE.Color(0xfff1e6),
    clearcoat: 0.08,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    side: THREE.FrontSide,
  });

  // Continuous Sculpted Head + Face + Neck + Torso + Pelvis Profile (clears all ribs, spinous processes, muscles & cranium)
  const torsoHeadRings: LoftRing[] = [
    // Pelvis & Hip Base
    { center: [0, 1.24, -0.012], rx: 0.252, rz: 0.18, shapeFn: (th) => [1, Math.cos(th) < 0 ? 1.15 : 0.96] },
    { center: [0, 1.38, -0.008], rx: 0.296, rz: 0.198, shapeFn: (th) => [1, Math.cos(th) < 0 ? 1.12 : 0.98] },
    { center: [0, 1.54, 0.004], rx: 0.288, rz: 0.208 },
    // Tapered Waist (clears obliques, rectus abdominis & lumbar spine)
    { center: [0, 1.76, 0.008], rx: 0.298, rz: 0.226 },
    // Ribcage Expansion & Costal Margin
    { center: [0, 2.02, 0.008], rx: 0.362, rz: 0.25 },
    {
      center: [0, 2.26, 0.012],
      rx: 0.382,
      rz: 0.27,
      shapeFn: (th) => [1, Math.cos(th) > 0.15 ? 1.05 : 0.98],
    },
    // Clavicular Broad Shoulders & Upper Back
    { center: [0, 2.48, 0.004], rx: 0.418, rz: 0.244 },
    { center: [0, 2.61, -0.012], rx: 0.255, rz: 0.172 },
    // Trapezius to Neck
    { center: [0, 2.71, -0.01], rx: 0.126, rz: 0.126 },
    { center: [0, 2.815, 0.004], rx: 0.12, rz: 0.138 },
    // Jawline & Chin
    {
      center: [0, 2.855, 0.026],
      rx: 0.124,
      rz: 0.184,
      shapeFn: (th) => [1 - Math.max(0, Math.cos(th)) * 0.22, 1],
    },
    // Mouth / Cheekbones
    {
      center: [0, 2.925, 0.008],
      rx: 0.15,
      rz: 0.208,
      shapeFn: (th) => {
        const noseTip = Math.exp(-Math.pow(th, 2) / 0.08) + Math.exp(-Math.pow(th - Math.PI * 2, 2) / 0.08);
        return [1, 1 + noseTip * 0.08];
      },
    },
    // Nose Bridge / Orbital / Zygomatic Level
    {
      center: [0, 3.005, -0.004],
      rx: 0.176,
      rz: 0.224,
      shapeFn: (th) => {
        const nose = Math.exp(-Math.pow(th, 2) / 0.06) + Math.exp(-Math.pow(th - Math.PI * 2, 2) / 0.06);
        return [1, 1 + nose * 0.09];
      },
    },
    // Forehead / Brow
    { center: [0, 3.085, -0.012], rx: 0.18, rz: 0.22 },
    // Parietal Crown
    { center: [0, 3.175, -0.016], rx: 0.162, rz: 0.198 },
    { center: [0, 3.255, -0.016], rx: 0.108, rz: 0.132 },
    { center: [0, 3.305, -0.015], rx: 0.044, rz: 0.054 },
  ];
  const bodyShell = new THREE.Mesh(createAnatomicalLoftGeometry(torsoHeadRings, 36, true), shellMat);
  bodyShell.renderOrder = 4;
  outerGroup.add(bodyShell);

  // Sculpted Continuous Arms + Hands & Sculpted Continuous Legs + Feet
  [-1, 1].forEach((side) => {
    // Sculpted Arm Shell (Shoulder -> Bicep -> Elbow -> Forearm -> Wrist -> Hand)
    const armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.365, 2.51, 0.01),
      new THREE.Vector3(side * 0.405, 2.34, 0.015),
      new THREE.Vector3(side * 0.448, 2.02, 0.012),
      new THREE.Vector3(side * 0.478, 1.81, 0.025),
      new THREE.Vector3(side * 0.492, 1.56, 0.032),
      new THREE.Vector3(side * 0.502, 1.4, 0.034),
    ]);
    const armGeo = createCurveLoftGeometry(armCurve, 26, 16, (t) => {
      let r = 0.08;
      if (t < 0.22) r = 0.095 - t * 0.04;
      else if (t < 0.48) r = 0.082 - (t - 0.22) * 0.045;
      else if (t < 0.72) r = 0.07 - (t - 0.48) * 0.06;
      else if (t < 0.85) r = 0.048;
      else r = 0.055 * (1 - (t - 0.85) * 2.5);
      const flat = t > 0.82 ? 0.62 : 0.94;
      return [Math.max(0.016, r * flat), Math.max(0.02, r / Math.sqrt(flat))];
    });
    const armMesh = new THREE.Mesh(armGeo, shellMat);
    armMesh.renderOrder = 4;

    // Sculpted Leg Shell (Hip -> Thigh -> Knee -> Calf -> Ankle)
    const legCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.172, 1.32, 0.006),
      new THREE.Vector3(side * 0.176, 1.02, 0.014),
      new THREE.Vector3(side * 0.154, 0.69, 0.012),
      new THREE.Vector3(side * 0.15, 0.44, -0.012),
      new THREE.Vector3(side * 0.148, 0.12, -0.004),
      new THREE.Vector3(side * 0.148, 0.042, 0.016),
    ]);
    const legGeo = createCurveLoftGeometry(legCurve, 28, 18, (t) => {
      let r = 0.1;
      if (t < 0.35) r = 0.128 - t * 0.095;
      else if (t < 0.55) r = 0.088 + Math.sin(((t - 0.35) / 0.2) * Math.PI) * 0.008;
      else if (t < 0.76) r = 0.09 + Math.sin(((t - 0.55) / 0.21) * Math.PI) * 0.014;
      else if (t < 0.92) r = 0.058;
      else r = 0.048;
      return [r, r * 1.06];
    });
    const legMesh = new THREE.Mesh(legGeo, shellMat);
    legMesh.renderOrder = 4;

    // Anatomically lofted Heel-to-Toe Foot Shell (vertical cross-section along foot length)
    const footCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.148, 0.04, -0.062),
      new THREE.Vector3(side * 0.148, 0.046, 0.008),
      new THREE.Vector3(side * 0.148, 0.036, 0.092),
      new THREE.Vector3(side * 0.148, 0.025, 0.168),
    ]);
    const footMesh = new THREE.Mesh(
      createCurveLoftGeometry(footCurve, 14, 14, (t) => {
        const w = t < 0.25 ? 0.042 : t < 0.72 ? 0.052 : 0.052 - (t - 0.72) * 0.075;
        const h = t < 0.28 ? 0.046 : 0.046 - (t - 0.28) * 0.036;
        return [Math.max(0.014, h), Math.max(0.024, w)];
      }),
      shellMat
    );
    footMesh.renderOrder = 4;

    outerGroup.add(armMesh, legMesh, footMesh);
  });

  root.add(outerGroup);
  reg.shellMeshes.push(...(outerGroup.children as THREE.Mesh[]));
  reg.registerPart('outer_body', outerGroup, new THREE.Vector3(0, 0, -0.45));

  return {
    root,
    parts: reg.parts,
    clickableMeshes: reg.clickableMeshes,
    shellMeshes: reg.shellMeshes,
    textures: reg.textures,
    updateAnimation: (elapsed: number) => {
      // Two-phase cardiac Lub-Dub contraction (~72 bpm)
      const cycle = (elapsed * 1.2) % 1;
      const lub = Math.exp(-Math.pow((cycle - 0.14) / 0.052, 2));
      const dub = 0.65 * Math.exp(-Math.pow((cycle - 0.32) / 0.048, 2));
      const atrialKick = Math.exp(-Math.pow((cycle - 0.06) / 0.045, 2));

      heartGroup.scale.setScalar(1 + (lub + dub) * 0.085);
      ventricleApex.scale.set(1 + lub * 0.075, 1 - lub * 0.04, 1 + lub * 0.075);
      rightAtrium.scale.set(0.95 * (1 + atrialKick * 0.13), 1.1 * (1 + atrialKick * 0.13), 0.9 * (1 + atrialKick * 0.13));
      leftAtrium.scale.setScalar(1 + atrialKick * 0.12);

      // Synchronized respiratory lung & ribcage expansion + diaphragm flattening
      const breath = Math.sin(elapsed * 1.45);
      const tidal = 0.5 + 0.5 * breath;
      rightLung.scale.set(1 + breath * 0.042, 1 + breath * 0.018, 1 + breath * 0.048);
      leftLung.scale.set(1 + breath * 0.042, 1 + breath * 0.018, 1 + breath * 0.048);
      diaphragmDome.position.y = -0.24 - tidal * 0.042;
      diaphragmDome.scale.y = 0.42 - tidal * 0.12;
      skeletonRig.ribExpandGroup.scale.set(1 + tidal * 0.02, 1, 1 + tidal * 0.03);

      // Subtle pupil accommodation & GI peristalsis
      const pupScale = 1 + Math.sin(elapsed * 1.9) * 0.1;
      eyePupils.forEach((p) => p.scale.set(pupScale, 1, pupScale));
      stomachGroup.scale.set(1 + Math.sin(elapsed * 2.1) * 0.022, 1 + Math.cos(elapsed * 2.1) * 0.018, 1);
      intGroup.scale.set(1 + Math.sin(elapsed * 1.7 + 1.2) * 0.016, 1, 1 + Math.cos(elapsed * 1.7) * 0.016);

      // Pulsatile RBC circulation along aorta & vena cava
      const pulseBoost = elapsed * 0.34 + (lub + dub) * 0.015;
      for (let i = 0; i < arterialCount; i++) {
        const u = (pulseBoost + i / arterialCount) % 1;
        arterialFlowCurve.getPointAt(u, _animPt);
        arterialFlowCurve.getTangentAt(u, _animTan);
        _animDummy.position.copy(_animPt);
        _animDummy.lookAt(_animPt.x + _animTan.x, _animPt.y + _animTan.y, _animPt.z + _animTan.z);
        _animDummy.scale.setScalar(0.85 + lub * 0.35);
        _animDummy.updateMatrix();
        arterialFlow.setMatrixAt(i, _animDummy.matrix);
      }
      arterialFlow.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < venousCount; i++) {
        const u = (elapsed * 0.26 + i / venousCount) % 1;
        venousFlowCurve.getPointAt(u, _animPt);
        _animDummy.position.copy(_animPt);
        _animDummy.rotation.set(0, elapsed * 1.5 + i, 0);
        _animDummy.scale.setScalar(0.95);
        _animDummy.updateMatrix();
        venousFlow.setMatrixAt(i, _animDummy.matrix);
      }
      venousFlow.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < sparkCount; i++) {
        const u = (elapsed * 0.65 + i / sparkCount) % 1;
        spinalCordCurve.getPointAt(u, _animPt);
        _animDummy.position.copy(_animPt);
        _animDummy.scale.setScalar(0.75 + Math.sin(elapsed * 8 + i) * 0.35);
        _animDummy.updateMatrix();
        neuralFlow.setMatrixAt(i, _animDummy.matrix);
      }
      neuralFlow.instanceMatrix.needsUpdate = true;
    },
  };
}
