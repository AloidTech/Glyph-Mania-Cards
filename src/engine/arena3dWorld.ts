import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { ActiveStatusEffect, ElementId, WizardReactionState } from './types';

/** Shared 3D Arena World Constants (X axis = duel runway, Y = up, Z = camera depth). */
export const ARENA_3D_GROUND_Y = -1.35;
export const ARENA_3D_CAST_Y = 0.08;
export const ARENA_3D_WIZARD_X = 5.4;
export const ARENA_3D_HUD_Y = ARENA_3D_GROUND_Y + 2.95;

export interface Wizard3DRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  capeMesh: THREE.Mesh;
  staffCrystal: THREE.Mesh;
  crystalMat: THREE.MeshStandardMaterial;
  robeMat: THREE.MeshStandardMaterial;
  trimMat: THREE.MeshStandardMaterial;
  stunOrbitGroup: THREE.Group;
  statusRingMesh: THREE.Mesh;
  statusRingMat: THREE.MeshBasicMaterial;
  baseX: number;
  facingDir: 1 | -1;
  dispose: () => void;
}

export interface Arena3DStage {
  group: THREE.Group;
  envTexture: THREE.Texture;
  clouds: THREE.Group;
  dispose: () => void;
}

/** Procedural crisp retro pixel-dotted stone ground texture (100% zero-404). */
function createGroundStoneTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#e7e8ec';
    ctx.fillRect(0, 0, size, size);

    // Subtle stone flagstone tile grid
    ctx.strokeStyle = '#d4d6dc';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, size - 2, size - 2);
    ctx.beginPath();
    ctx.moveTo(0, size / 2);
    ctx.lineTo(size, size / 2);
    ctx.moveTo(size / 2, 0);
    ctx.lineTo(size / 2, size / 2);
    ctx.moveTo(size / 4, size / 2);
    ctx.lineTo(size / 4, size);
    ctx.moveTo((size * 3) / 4, size / 2);
    ctx.lineTo((size * 3) / 4, size);
    ctx.stroke();

    // Retro pixel stipple dots matching Glyph Mania's arena aesthetic
    ctx.fillStyle = '#c4c7cf';
    const dots = [
      [14, 18],
      [48, 28],
      [88, 16],
      [108, 46],
      [22, 82],
      [64, 96],
      [96, 78],
      [114, 112],
    ];
    for (const [dx, dy] of dots) {
      ctx.fillRect(dx, dy, 6, 6);
    }
    ctx.fillStyle = '#f4f5f7';
    ctx.fillRect(28, 12, 8, 4);
    ctx.fillRect(76, 68, 8, 4);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(34, 28);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  tex.needsUpdate = true;
  return tex;
}

/** Procedural crisp rune-bordered stone runway strip texture. */
function createRunwayStripTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  const w = 256;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#eceef2';
    ctx.fillRect(0, 0, w, h);

    // Top & bottom crisp ink border stripes
    ctx.fillStyle = '#27272a';
    ctx.fillRect(0, 0, w, 4);
    ctx.fillRect(0, h - 4, w, 4);

    // Inner stone trim lines
    ctx.fillStyle = '#cbd0d8';
    ctx.fillRect(0, 6, w, 3);
    ctx.fillRect(0, h - 9, w, 3);

    // Subtle tile seams & distance dashes
    ctx.fillStyle = '#d4d8e0';
    for (let x = 0; x < w; x += 32) {
      ctx.fillRect(x, 10, 2, h - 20);
    }
    ctx.fillStyle = '#9ca3af';
    for (let x = 12; x < w; x += 32) {
      ctx.fillRect(x, h / 2 - 2, 10, 4);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(4.5, 1);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  tex.needsUpdate = true;
  return tex;
}

/** Builds a curved pointed wizard hat cone via LatheGeometry with jaunty backward peak bend. */
function createCurvedWizardHatCone(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const rad = Math.max(0.025, 0.44 * Math.pow(1 - t, 1.05));
    pts.push(new THREE.Vector2(rad, t * 1.05));
  }
  const geo = new THREE.LatheGeometry(pts, 12);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = Math.max(0, y / 1.05);
    // Curve the tip slightly backward (-Z) and sideways (+X) for iconic retro silhouette
    pos.setZ(i, pos.getZ(i) - t * t * 0.44);
    pos.setX(i, pos.getX(i) + t * t * 0.14);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a composite 12-part procedural 3D Pixel-Art Wizard Model (`THREE.Group`),
 * bottom-center pivoted at y = 0 facing local +Z (rotated ±PI/2 around Y on the runway).
 */
export function createWizard3DModel(playerIndex: 0 | 1): Wizard3DRig {
  const isP1 = playerIndex === 0;
  const primaryHex = isP1 ? '#c82323' : '#1d4ed8';
  const trimHex = isP1 ? '#7f1d1d' : '#1e3a8a';
  const accentHex = isP1 ? '#f59e0b' : '#38bdf8';
  const eyeHex = isP1 ? '#fef08a' : '#e0f2fe';
  const crystalHex = isP1 ? '#fb923c' : '#38bdf8';

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // Distinct PBR roughness/metalness contrast across cloth, leather, brass/gold, wood & glowing crystal
  const robeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: primaryHex,
      roughness: 0.88,
      metalness: 0.04,
      flatShading: true,
    }),
  );
  const trimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: trimHex,
      roughness: 0.82,
      metalness: 0.08,
      flatShading: true,
    }),
  );
  const goldMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#f59e0b',
      roughness: 0.28,
      metalness: 0.78,
      flatShading: true,
    }),
  );
  const leatherMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#292524',
      roughness: 0.72,
      metalness: 0.12,
      flatShading: true,
    }),
  );
  const woodMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#5c3a21',
      roughness: 0.86,
      metalness: 0.05,
      flatShading: true,
    }),
  );
  const hoodShadowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#141418',
      roughness: 0.96,
      metalness: 0.0,
    }),
  );
  const eyeMat = trackMat(new THREE.MeshBasicMaterial({ color: eyeHex }));
  const crystalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: crystalHex,
      emissive: crystalHex,
      emissiveIntensity: 1.35,
      roughness: 0.16,
      metalness: 0.2,
      flatShading: true,
    }),
  );

  // 1. Flared Robe Skirt (LatheGeometry grounded flush at y = 0)
  const robePts = [
    new THREE.Vector2(0.56, 0.0),
    new THREE.Vector2(0.52, 0.22),
    new THREE.Vector2(0.42, 0.65),
    new THREE.Vector2(0.36, 1.05),
    new THREE.Vector2(0.42, 1.38),
    new THREE.Vector2(0.28, 1.5),
  ];
  const robeMesh = new THREE.Mesh(trackGeo(new THREE.LatheGeometry(robePts, 10)), robeMat);
  robeMesh.castShadow = true;
  robeMesh.receiveShadow = true;
  bodyGroup.add(robeMesh);

  // 2. Bottom Robe Hem Gold Trim Band
  const hemMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.54, 0.58, 0.1, 10)),
    goldMat,
  );
  hemMesh.position.y = 0.06;
  bodyGroup.add(hemMesh);

  // 3. Leather Belt + Metallic Gold Buckle
  const beltMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.39, 0.41, 0.13, 10)),
    leatherMat,
  );
  beltMesh.position.y = 0.98;
  bodyGroup.add(beltMesh);

  const buckleMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.16, 0.12)), goldMat);
  buckleMesh.position.set(0, 0.98, 0.39);
  bodyGroup.add(buckleMesh);

  // 4. Shoulder Mantle Collar + Trailing Back Cape
  const mantleMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.28, 0.56, 0.32, 10)),
    trimMat,
  );
  mantleMesh.position.y = 1.36;
  mantleMesh.castShadow = true;
  bodyGroup.add(mantleMesh);

  const capeGeo = trackGeo(new THREE.BoxGeometry(0.62, 1.05, 0.08));
  capeGeo.translate(0, -0.52, 0);
  const capeMesh = new THREE.Mesh(capeGeo, trimMat);
  capeMesh.position.set(0, 1.38, -0.32);
  capeMesh.rotation.x = 0.24;
  capeMesh.castShadow = true;
  bodyGroup.add(capeMesh);

  // 5. Shadowed Hooded Head + Crisp Glowing Pixel Eyes
  const headMesh = new THREE.Mesh(trackGeo(new THREE.IcosahedronGeometry(0.3, 1)), hoodShadowMat);
  headMesh.position.set(0, 1.72, 0.02);
  headMesh.castShadow = true;
  bodyGroup.add(headMesh);

  const eyeGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.065, 0.06));
  const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
  leftEye.position.set(-0.1, 1.73, 0.27);
  const rightEye = new THREE.Mesh(eyeGeo, eyeMat);
  rightEye.position.set(0.1, 1.73, 0.27);
  bodyGroup.add(leftEye, rightEye);

  // 6. Iconic Wide Tilted Wizard Hat Brim + Gold Hatband + Bent Pointed Cone
  const hatGroup = new THREE.Group();
  hatGroup.position.set(0, 1.9, 0.0);
  hatGroup.rotation.x = -0.08;
  bodyGroup.add(hatGroup);

  const brimMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.76, 0.82, 0.09, 12)),
    robeMat,
  );
  brimMesh.castShadow = true;
  hatGroup.add(brimMesh);

  const hatBand = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.44, 0.055, 6, 12)),
    goldMat,
  );
  hatBand.rotation.x = Math.PI / 2;
  hatBand.position.y = 0.08;
  hatGroup.add(hatBand);

  const coneMesh = new THREE.Mesh(trackGeo(createCurvedWizardHatCone()), robeMat);
  coneMesh.position.y = 0.05;
  coneMesh.castShadow = true;
  hatGroup.add(coneMesh);

  // 7. Left Arm Pivot + Flared Sleeve + Gloved Hand
  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(-0.44, 1.38, 0.06);
  bodyGroup.add(leftArmPivot);

  const sleeveGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.18, 0.56, 8));
  sleeveGeo.translate(0, -0.26, 0);
  const leftSleeve = new THREE.Mesh(sleeveGeo, robeMat);
  leftSleeve.castShadow = true;
  leftArmPivot.add(leftSleeve);

  const gloveGeo = trackGeo(new THREE.BoxGeometry(0.15, 0.15, 0.15));
  const leftHand = new THREE.Mesh(gloveGeo, leatherMat);
  leftHand.position.set(0, -0.56, 0.04);
  leftArmPivot.add(leftHand);

  // 8. Right Casting Arm Pivot + Arcane Staff + Glowing Octahedron Crystal
  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(0.44, 1.38, 0.06);
  bodyGroup.add(rightArmPivot);

  const rightSleeve = new THREE.Mesh(sleeveGeo, robeMat);
  rightSleeve.castShadow = true;
  rightArmPivot.add(rightSleeve);

  const rightHand = new THREE.Mesh(gloveGeo, leatherMat);
  rightHand.position.set(0, -0.56, 0.04);
  rightArmPivot.add(rightHand);

  const staffGroup = new THREE.Group();
  staffGroup.position.set(0.05, -0.54, 0.14);
  staffGroup.rotation.x = 0.32;
  rightArmPivot.add(staffGroup);

  const shaftMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.045, 0.055, 2.25, 8)),
    woodMat,
  );
  shaftMesh.position.y = 0.25;
  shaftMesh.castShadow = true;
  staffGroup.add(shaftMesh);

  const ferruleMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.085, 0.065, 0.18, 8)),
    goldMat,
  );
  ferruleMesh.position.y = 1.34;
  staffGroup.add(ferruleMesh);

  const cradleMesh = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.18, 0.032, 6, 12, Math.PI * 1.4)),
    goldMat,
  );
  cradleMesh.position.y = 1.54;
  cradleMesh.rotation.z = Math.PI * 0.8;
  staffGroup.add(cradleMesh);

  const staffCrystal = new THREE.Mesh(
    trackGeo(new THREE.OctahedronGeometry(0.14, 0)),
    crystalMat,
  );
  staffCrystal.position.y = 1.56;
  staffGroup.add(staffCrystal);

  // 9. Grounded Contact Shadow Disc (y = 0.02 so wizard never floats)
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#18181b',
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    }),
  );
  const shadowDisc = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.76, 16)), shadowMat);
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.02;
  root.add(shadowDisc);

  // 10. Overhead 3D Stun Stars Ring (revealed when stunned / knocked down)
  const stunOrbitGroup = new THREE.Group();
  stunOrbitGroup.position.set(0, 2.75, 0);
  stunOrbitGroup.visible = false;
  const starGeo = trackGeo(new THREE.OctahedronGeometry(0.13, 0));
  const starMat = trackMat(new THREE.MeshBasicMaterial({ color: '#fde047' }));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const s = new THREE.Mesh(starGeo, starMat);
    s.position.set(Math.cos(a) * 0.56, 0, Math.sin(a) * 0.56);
    stunOrbitGroup.add(s);
  }
  root.add(stunOrbitGroup);

  // 11. Elemental Status Ground Aura Ring (burning / soaked / gale / bleed)
  const statusRingMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: accentHex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const statusRingMesh = new THREE.Mesh(trackGeo(new THREE.RingGeometry(0.72, 0.96, 18)), statusRingMat);
  statusRingMesh.rotation.x = -Math.PI / 2;
  statusRingMesh.position.y = 0.04;
  statusRingMesh.visible = false;
  root.add(statusRingMesh);

  const baseX = isP1 ? -ARENA_3D_WIZARD_X : ARENA_3D_WIZARD_X;
  const facingDir: 1 | -1 = isP1 ? 1 : -1;
  root.position.set(baseX, ARENA_3D_GROUND_Y, 0);
  root.rotation.y = isP1 ? Math.PI / 2 : -Math.PI / 2;

  return {
    root,
    bodyGroup,
    leftArmPivot,
    rightArmPivot,
    capeMesh,
    staffCrystal,
    crystalMat,
    robeMat,
    trimMat,
    stunOrbitGroup,
    statusRingMesh,
    statusRingMat,
    baseX,
    facingDir,
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}

/** Animates a 3D Wizard Rig every frame from combat reaction, cast state, statuses, and recoil. */
const koStartByRig = new WeakMap<Wizard3DRig, { seq: number; startSec: number }>();

export function updateWizard3DAnimation(
  rig: Wizard3DRig,
  elapsedSec: number,
  options: {
    isCasting: boolean;
    isHit: boolean;
    reaction: WizardReactionState;
    statuses: ActiveStatusEffect[];
    pendingStunSec: number;
    recoilWorldX: number;
    castElement?: ElementId;
  },
): void {
  const { isCasting, isHit, reaction, statuses, pendingStunSec, recoilWorldX } = options;

  // Base stance reset
  let posX = rig.baseX + recoilWorldX;
  let posY = ARENA_3D_GROUND_Y;
  let tiltBackX = 0; // Negative tilts backward (-Z in local space)
  let swayZ = 0;
  let leftArmX = -0.18 + Math.sin(elapsedSec * 2.4) * 0.08;
  let rightArmX = -0.45 + Math.cos(elapsedSec * 2.1) * 0.08;
  let crystalPulse = 1.25 + Math.sin(elapsedSec * 4.0) * 0.35;

  const hasBurning =
    reaction.kind === 'burn-flail' || statuses.some((s) => s.effectType === 'BURNING');
  const hasSoaked =
    reaction.kind === 'soaked-shiver' || statuses.some((s) => s.effectType === 'SLOWED');
  const hasWind =
    reaction.kind === 'wind-pushback' || statuses.some((s) => s.effectType === 'GALE_MARK');
  const hasBleed = statuses.some((s) => s.effectType === 'BLEEDING');
  const hasStun =
    reaction.kind === 'stun-knockdown' ||
    reaction.kind === 'stun-getup' ||
    (pendingStunSec > 0 && statuses.length > 0);

  // Idle breathing bob
  rig.bodyGroup.position.y = Math.sin(elapsedSec * 3.1) * 0.045;
  rig.bodyGroup.position.x = 0;
  rig.capeMesh.rotation.x = 0.24 + Math.sin(elapsedSec * 2.8) * 0.07;

  if (reaction.kind === 'ko') {
    // Full dramatic knockout collapse: knocked back, toppled flat onto the arena stone, staff crystal dimmed
    let koTrack = koStartByRig.get(rig);
    if (!koTrack || koTrack.seq !== reaction.seq) {
      koTrack = { seq: reaction.seq, startSec: elapsedSec };
      koStartByRig.set(rig, koTrack);
    }
    const koElapsed = Math.max(0, elapsedSec - koTrack.startSec);
    const fallT = Math.min(1, koElapsed / 0.52);
    const fallEase = 1 - Math.pow(1 - fallT, 3);
    const bounce = fallT > 0.78 ? Math.sin((fallT - 0.78) * Math.PI * 4.5) * 0.06 * (1 - fallT) : 0;
    posX -= rig.facingDir * (0.28 + fallEase * 0.58);
    tiltBackX = -1.52 * fallEase;
    swayZ = (rig.facingDir * 0.24) * fallEase;
    rig.bodyGroup.position.y = Math.max(0.14, 0.26 - fallEase * 0.1 + bounce);
    rig.capeMesh.rotation.x = 0.12 + fallEase * 0.45;
    leftArmX = -0.35 - fallEase * 1.45;
    rightArmX = -0.5 - fallEase * 1.15;
    crystalPulse = Math.max(0.08, 1.4 * (1 - fallEase));
  } else if (reaction.kind === 'victory') {
    koStartByRig.delete(rig);
    // Triumphant round/match winner stance: heroic lift + blazing raised staff crystal
    rig.bodyGroup.position.y = 0.1 + Math.abs(Math.sin(elapsedSec * 4.8)) * 0.14;
    tiltBackX = 0.08;
    rig.capeMesh.rotation.x = 0.36 + Math.sin(elapsedSec * 6.5) * 0.12;
    leftArmX = -2.25 + Math.sin(elapsedSec * 5.2) * 0.14;
    rightArmX = -2.45 + Math.cos(elapsedSec * 4.6) * 0.1;
    crystalPulse = 2.9 + Math.sin(elapsedSec * 10.0) * 0.6;
  } else if (reaction.kind === 'stun-knockdown') {
    tiltBackX = -1.28;
    rig.bodyGroup.position.y = 0.22;
    leftArmX = -1.6;
    rightArmX = -1.3;
  } else if (reaction.kind === 'stun-getup') {
    tiltBackX = -0.42;
    leftArmX = -0.8;
    rightArmX = -0.7;
  } else if (reaction.kind === 'wind-pushback') {
    const boost = reaction.intensity === 'boosted' ? 1.45 : 1.0;
    posX -= rig.facingDir * 0.55 * boost;
    tiltBackX = -0.45 * boost;
    rig.capeMesh.rotation.x = 0.95;
    leftArmX = -1.1;
    rightArmX = -0.9;
  } else if (reaction.kind === 'burn-flail') {
    rig.bodyGroup.position.y = Math.abs(Math.sin(elapsedSec * 16)) * 0.22;
    swayZ = Math.sin(elapsedSec * 22) * 0.22;
    leftArmX = -2.1 + Math.sin(elapsedSec * 24) * 0.65;
    rightArmX = -1.8 + Math.cos(elapsedSec * 24) * 0.65;
  } else if (reaction.kind === 'soaked-shiver') {
    rig.bodyGroup.position.x = Math.sin(elapsedSec * 46) * 0.07;
    leftArmX = -0.65;
    rightArmX = -0.65;
  } else if (reaction.kind === 'hit-stagger' || isHit) {
    posX -= rig.facingDir * 0.42;
    tiltBackX = -0.38;
    leftArmX = -1.05;
    rightArmX = -0.8;
  } else if (isCasting) {
    // Heroic conjuration stance: hops slightly and thrusts arcane staff forward!
    rig.bodyGroup.position.y = 0.12 + Math.abs(Math.sin(elapsedSec * 7.5)) * 0.16;
    tiltBackX = 0.14;
    leftArmX = -1.25 + Math.sin(elapsedSec * 9.0) * 0.18;
    rightArmX = -1.48;
    crystalPulse = 2.6 + Math.sin(elapsedSec * 14.0) * 0.65;
  } else if (hasBurning) {
    swayZ = Math.sin(elapsedSec * 12) * 0.08;
  } else if (hasSoaked) {
    rig.bodyGroup.position.x = Math.sin(elapsedSec * 28) * 0.03;
  }

  rig.root.position.set(posX, posY, 0);
  rig.bodyGroup.rotation.set(tiltBackX, 0, swayZ);
  rig.leftArmPivot.rotation.x = leftArmX;
  rig.rightArmPivot.rotation.x = rightArmX;

  // Spinning luminous staff crystal
  rig.staffCrystal.rotation.y = elapsedSec * (isCasting ? 5.2 : 1.8);
  rig.staffCrystal.rotation.x = elapsedSec * 1.1;
  rig.crystalMat.emissiveIntensity = crystalPulse;

  // Hit / KO / status emissive feedback tint on robe
  if (reaction.kind === 'ko') {
    rig.robeMat.emissive.set('#450a0a');
    rig.robeMat.emissiveIntensity = 0.35;
  } else if (reaction.kind === 'victory') {
    rig.robeMat.emissive.set('#facc15');
    rig.robeMat.emissiveIntensity = 0.22 + Math.sin(elapsedSec * 6.5) * 0.1;
  } else if (isHit || reaction.kind === 'hit-stagger' || reaction.kind === 'stun-knockdown') {
    rig.robeMat.emissive.set('#ef4444');
    rig.robeMat.emissiveIntensity = 0.55;
  } else if (hasBurning) {
    rig.robeMat.emissive.set('#f97316');
    rig.robeMat.emissiveIntensity = 0.32 + Math.sin(elapsedSec * 12) * 0.14;
  } else if (hasSoaked) {
    rig.robeMat.emissive.set('#0284c7');
    rig.robeMat.emissiveIntensity = 0.25;
  } else {
    rig.robeMat.emissive.set('#000000');
    rig.robeMat.emissiveIntensity = 0;
  }

  // Orbiting 3D stun stars
  rig.stunOrbitGroup.visible = hasStun;
  if (hasStun) {
    rig.stunOrbitGroup.position.set(
      0,
      reaction.kind === 'stun-knockdown' ? 1.15 : 2.72,
      reaction.kind === 'stun-knockdown' ? -1.1 : 0,
    );
    rig.stunOrbitGroup.rotation.y = elapsedSec * 4.4;
  }

  // Ground status aura ring
  const anyStatus = hasBurning || hasSoaked || hasWind || hasBleed;
  rig.statusRingMesh.visible = anyStatus;
  if (anyStatus) {
    const col = hasBurning
      ? '#f97316'
      : hasSoaked
        ? '#38bdf8'
        : hasWind
          ? '#06b6d4'
          : '#dc2626';
    rig.statusRingMat.color.set(col);
    rig.statusRingMat.opacity = 0.62 + Math.sin(elapsedSec * 7.0) * 0.18;
    rig.statusRingMesh.rotation.z = elapsedSec * 1.8;
    rig.statusRingMesh.scale.setScalar(1 + Math.sin(elapsedSec * 5.0) * 0.08);
  }
}

/**
 * Builds the 360-degree 3D Pixel-Art Outdoor Duel Arena Stage with Studio IBL,
 * warm/cool lighting, extended stone terrain, duel runway, pedestals, obelisks,
 * distant horizon citadel, watchtowers, and floating pixel clouds.
 */
export function createArena3DStage(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean,
): Arena3DStage {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // Bright retro sky & matching atmospheric horizon fog
  scene.background = new THREE.Color('#f5f7fa');
  scene.fog = new THREE.Fog('#f5f7fa', 34, 86);

  // Mandatory procedural RoomEnvironment for crisp metallic highlights on every device
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTexture;
  pmrem.dispose();

  // Warm/Cool 3-Point Outdoor Lighting Rig (1 shadow caster)
  const hemiLight = new THREE.HemisphereLight('#eef5ff', '#cbd5e1', 1.15);
  hemiLight.position.set(0, 24, 0);
  group.add(hemiLight);

  const keyLight = new THREE.DirectionalLight('#fff6e8', 1.55);
  keyLight.position.set(8, 18, 12);
  if (!isSoftwareGl) {
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 42;
    keyLight.shadow.camera.left = -12;
    keyLight.shadow.camera.right = 12;
    keyLight.shadow.camera.top = 10;
    keyLight.shadow.camera.bottom = -10;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
  }
  group.add(keyLight);

  const rimLight = new THREE.DirectionalLight('#dbeafe', 0.65);
  rimLight.position.set(-10, 10, -14);
  group.add(rimLight);

  // Extended outdoor stone courtyard floor (150 x 120, fades smoothly into horizon fog)
  const groundTex = createGroundStoneTexture(renderer);
  textures.push(groundTex);
  const groundMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: groundTex,
      roughness: 0.92,
      metalness: 0.02,
    }),
  );
  const groundMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(180, 130)), groundMat);
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.position.y = ARENA_3D_GROUND_Y;
  groundMesh.receiveShadow = true;
  group.add(groundMesh);

  // Central Duel Runway Stone Strip (y = GROUND_Y + 0.015 with polygonOffset to avoid Z-fighting)
  const runwayTex = createRunwayStripTexture(renderer);
  textures.push(runwayTex);
  const runwayMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: runwayTex,
      roughness: 0.86,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const runwayMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(16, 4.6)), runwayMat);
  runwayMesh.rotation.x = -Math.PI / 2;
  runwayMesh.position.y = ARENA_3D_GROUND_Y + 0.015;
  runwayMesh.receiveShadow = true;
  group.add(runwayMesh);

  // Center Clash Medallion Ring at X = 0
  const medMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#52525b',
      roughness: 0.65,
      metalness: 0.25,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  const centerRing = new THREE.Mesh(trackGeo(new THREE.RingGeometry(1.1, 1.38, 20)), medMat);
  centerRing.rotation.x = -Math.PI / 2;
  centerRing.position.set(0, ARENA_3D_GROUND_Y + 0.025, 0);
  group.add(centerRing);

  // Crimson & Cobalt Wizard Casting Pedestal Rings at X = ±9.0
  const pedGeo = trackGeo(new THREE.RingGeometry(0.95, 1.24, 18));
  const p1PedMat = trackMat(
    new THREE.MeshBasicMaterial({ color: '#dc2626', transparent: true, opacity: 0.72 }),
  );
  const p2PedMat = trackMat(
    new THREE.MeshBasicMaterial({ color: '#2563eb', transparent: true, opacity: 0.72 }),
  );
  const p1Ped = new THREE.Mesh(pedGeo, p1PedMat);
  p1Ped.rotation.x = -Math.PI / 2;
  p1Ped.position.set(-ARENA_3D_WIZARD_X, ARENA_3D_GROUND_Y + 0.026, 0);
  const p2Ped = new THREE.Mesh(pedGeo, p2PedMat);
  p2Ped.rotation.x = -Math.PI / 2;
  p2Ped.position.set(ARENA_3D_WIZARD_X, ARENA_3D_GROUND_Y + 0.026, 0);
  group.add(p1Ped, p2Ped);

  // Runway Distance Stone Pillars (North side: taller obelisks; South side: low curb blocks so side view stays open)
  const stoneLightMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#d4d6dc', roughness: 0.9, metalness: 0.04 }),
  );
  const stoneDarkMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#9ca3af', roughness: 0.85, metalness: 0.08 }),
  );
  const stoneTrimMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#52525b', roughness: 0.7, metalness: 0.2 }),
  );

  const pillarXs = [-6.5, -3.25, 0, 3.25, 6.5];
  const baseGeo = trackGeo(new THREE.BoxGeometry(0.95, 0.34, 0.95));
  const shaftGeo = trackGeo(new THREE.BoxGeometry(0.62, 1.5, 0.62));
  const capGeo = trackGeo(new THREE.BoxGeometry(0.84, 0.24, 0.84));
  const southCurbGeo = trackGeo(new THREE.BoxGeometry(0.86, 0.28, 0.52));

  for (const px of pillarXs) {
    const isCenter = px === 0;
    const pillar = new THREE.Group();
    pillar.position.set(px, ARENA_3D_GROUND_Y, -4.1);
    const base = new THREE.Mesh(baseGeo, stoneDarkMat);
    base.position.y = 0.17;
    base.castShadow = true;
    base.receiveShadow = true;
    const shaft = new THREE.Mesh(shaftGeo, stoneLightMat);
    shaft.scale.y = isCenter ? 1.38 : 1.0;
    shaft.position.y = 0.34 + (isCenter ? 1.03 : 0.75);
    shaft.castShadow = true;
    const cap = new THREE.Mesh(capGeo, stoneTrimMat);
    cap.position.y = 0.34 + (isCenter ? 2.1 : 1.56);
    pillar.add(base, shaft, cap);
    group.add(pillar);

    // Low distance curb on the +Z flank (never obstructs camera)
    const curb = new THREE.Mesh(southCurbGeo, stoneDarkMat);
    curb.position.set(px, ARENA_3D_GROUND_Y + 0.14, 4.1);
    curb.receiveShadow = true;
    group.add(curb);
  }

  // Distant Retro Pixel-Art Citadel + Flank Outpost Towers (North, West, East horizons for 360° camera shots)
  const citadelMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#dce0e8', roughness: 0.94, metalness: 0.02 }),
  );
  const citadelShadowMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#c4cad6', roughness: 0.94, metalness: 0.02 }),
  );

  const addTower = (x: number, z: number, w: number, h: number) => {
    const body = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, h, w)), citadelMat);
    body.position.set(x, ARENA_3D_GROUND_Y + h / 2, z);
    const crown = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(w * 1.24, 0.7, w * 1.24)),
      citadelShadowMat,
    );
    crown.position.set(x, ARENA_3D_GROUND_Y + h + 0.35, z);
    group.add(body, crown);
  };

  // Grand central north citadel
  addTower(-3.2, -21, 2.2, 8.2);
  addTower(3.2, -21, 2.2, 7.6);
  const keepWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.6, 5.2, 2.4)), citadelMat);
  keepWall.position.set(0, ARENA_3D_GROUND_Y + 2.6, -21.2);
  const keepGate = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.8, 3.0, 2.55)), citadelShadowMat);
  keepGate.position.set(0, ARENA_3D_GROUND_Y + 1.5, -21.15);
  group.add(keepWall, keepGate);

  // Flank horizon watchtowers (visible during over-the-shoulder & target-front shots!)
  addTower(-12.5, -17, 2.0, 6.2);
  addTower(12.5, -17, 2.0, 6.2);
  addTower(-18.5, -3.5, 2.4, 7.0);
  addTower(-18.5, 3.5, 2.4, 6.4);
  addTower(18.5, -3.5, 2.4, 7.0);
  addTower(18.5, 3.5, 2.4, 6.4);

  // Low rolling distant pixel-block ridges along far perimeter
  const ridgeGeo = trackGeo(new THREE.BoxGeometry(12, 2.2, 5));
  const ridgePositions: Array<[number, number, number]> = [
    [-22, -26, 1.4],
    [0, -30, 1.8],
    [22, -26, 1.5],
    [-30, -14, 1.3],
    [30, -14, 1.3],
  ];
  for (const [rx, rz, sy] of ridgePositions) {
    const ridge = new THREE.Mesh(ridgeGeo, citadelShadowMat);
    ridge.position.set(rx, ARENA_3D_GROUND_Y + 1.1 * sy, rz);
    ridge.scale.set(1, sy, 1);
    group.add(ridge);
  }

  // Floating 3D Retro Pixel Clouds
  const clouds = new THREE.Group();
  const cloudMat = trackMat(
    new THREE.MeshBasicMaterial({ color: '#e6e9ef', transparent: true, opacity: 0.9 }),
  );
  const cloudCenters: Array<[number, number, number, number]> = [
    [-16, 7.8, -22, 1.1],
    [-5, 9.4, -26, 1.25],
    [7, 8.2, -24, 1.05],
    [18, 9.6, -21, 1.15],
    [-22, 8.4, 4, 0.95],
    [22, 8.4, 4, 0.95],
  ];
  const cloudMainGeo = trackGeo(new THREE.BoxGeometry(5.2, 1.0, 2.0));
  const cloudTopGeo = trackGeo(new THREE.BoxGeometry(3.0, 0.85, 1.6));
  for (const [cx, cy, cz, sc] of cloudCenters) {
    const c = new THREE.Group();
    const b1 = new THREE.Mesh(cloudMainGeo, cloudMat);
    const b2 = new THREE.Mesh(cloudTopGeo, cloudMat);
    b2.position.y = 0.85;
    c.add(b1, b2);
    c.position.set(cx, cy, cz);
    c.scale.setScalar(sc);
    clouds.add(c);
  }
  group.add(clouds);

  scene.add(group);

  return {
    group,
    envTexture,
    clouds,
    dispose: () => {
      scene.remove(group);
      scene.environment = null;
      envTexture.dispose();
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}
