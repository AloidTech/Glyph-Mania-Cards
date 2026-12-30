import * as THREE from 'three';
import {
  SPELL_ELEMENT_PRESETS,
  SpellStudioTextureCache,
  buildCrystalLightningLanceGeometry,
  buildCrystalShardGeometry,
  buildFacetedRockGeometry,
  buildMergedFacetedBoltsGeometry,
  buildOrbEnergyBladeShellGeometry,
  buildOrbitalArcSpecs,
  buildStylizedArcChainGeometry,
  createCrystallineLightningMaterial,
  createEarthRockMaterial,
  createSpellShaderMaterial,
  type BoltPathSpec,
  type SpellEffectPreset,
  type StylizedArcChainSpec,
} from './spellStudioVfx';
import type { ElementId, FormKey } from './types';

const _floorRockDummy = new THREE.Object3D();

const easeOutExpo = (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
const easeOutBack = (t: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const u = Math.max(0, Math.min(1, t));
  return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2);
};
const easeOutQuad = (t: number) => 1 - (1 - t) * (1 - t);

export interface DamageEffectRig {
  group: THREE.Group;
  form: FormKey | 'base';
  element: ElementId;
  preset: SpellEffectPreset;
  /** Updates all animated 3D sub-parts for normalized progress u in [0..1] (or sustained loop when sustain=true). */
  update: (
    u: number,
    simTime: number,
    dir: number,
    surged: boolean,
    sustain?: boolean,
  ) => void;
  dispose: () => void;
}

export interface FloorBeamRig {
  group: THREE.Group;
  element: ElementId;
  preset: SpellEffectPreset;
  /** Updates vertical floor beam column + ground fissure ring erupting straight up from floorY. */
  update: (
    chargeU: number,
    eruptU: number,
    fadeU: number,
    simTime: number,
    surged: boolean,
  ) => void;
  dispose: () => void;
}

/** Builds a curved glowing blade arc (ribbon) for Dash cross-slash impacts. */
function buildSlashBladeGeometry(radius: number, arcSpan: number, bladeWidth: number): THREE.BufferGeometry {
  const segU = 20;
  const segV = 4;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let vIdx = 0; vIdx <= segV; vIdx++) {
    const v = vIdx / segV;
    for (let uIdx = 0; uIdx <= segU; uIdx++) {
      const u = uIdx / segU;
      const theta = (u - 0.5) * arcSpan;
      const taper = Math.sin(u * Math.PI);
      const r = radius + (v - 0.5) * bladeWidth * taper;
      const x = Math.cos(theta) * r;
      const y = Math.sin(theta) * r;
      const z = Math.sin(v * Math.PI) * 0.12 * taper;
      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }

  for (let vIdx = 0; vIdx < segV; vIdx++) {
    for (let uIdx = 0; uIdx < segU; uIdx++) {
      const a = (segU + 1) * vIdx + uIdx;
      const b = a + 1;
      const c = a + (segU + 1);
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a tapered helical tornado ribbon around the Y axis for Whirl maelstrom impacts. */
function buildHelixRibbonGeometry(
  height: number,
  bottomRadius: number,
  topRadius: number,
  turns: number,
  ribbonWidth: number,
): THREE.BufferGeometry {
  const segs = 36;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const angle = t * Math.PI * 2 * turns;
    const r = THREE.MathUtils.lerp(bottomRadius, topRadius, Math.pow(t, 0.85));
    const y = t * height;
    const widthTaper = Math.sin(t * Math.PI) * ribbonWidth;
    const cx = Math.cos(angle) * r;
    const cz = Math.sin(angle) * r;
    const nx = Math.cos(angle);
    const nz = Math.sin(angle);

    positions.push(cx - nx * widthTaper * 0.35, y - widthTaper * 0.5, cz - nz * widthTaper * 0.35);
    uvs.push(t * 2, 0);
    positions.push(cx + nx * widthTaper * 0.35, y + widthTaper * 0.5, cz + nz * widthTaper * 0.35);
    uvs.push(t * 2, 1);
  }

  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, c, b, b, c, d);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Builds an open flared cone shell (LatheGeometry) for Mach shock cones, water splashes, and beam flares. */
function buildFlaredShellGeometry(
  rStart: number,
  rEnd: number,
  len: number,
  radialSegs = 18,
): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const steps = 10;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const r = THREE.MathUtils.lerp(rStart, rEnd, Math.pow(t, 0.78));
    pts.push(new THREE.Vector2(Math.max(0.02, r), t * len));
  }
  const geo = new THREE.LatheGeometry(pts, radialSegs);
  geo.rotateX(Math.PI / 2);
  return geo;
}

/**
 * Creates a customized, multi-part 3D damage model & effect rig unique to EVERY
 * `(form × element)` combination (dash, condense, whirl, compress, base × FIRE, WATER, EARTH, AIR).
 * Pivoted cleanly at the target wizard's torso center `(targetX, ARENA_3D_CAST_Y, 0)` with
 * ground-level accents offset down to `ARENA_3D_GROUND_Y - ARENA_3D_CAST_Y` (-1.43).
 */
export function createDamageEffectRig(
  form: FormKey | 'base',
  element: ElementId,
  textures: SpellStudioTextureCache,
): DamageEffectRig {
  const preset = SPELL_ELEMENT_PRESETS[element];
  const noiseTex = textures.getNoise(preset.noise);
  const group = new THREE.Group();

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const shaderMats: THREE.ShaderMaterial[] = [];
  const basicMats: THREE.MeshBasicMaterial[] = [];
  const stdMats: THREE.MeshStandardMaterial[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const makeEnergyMat = (isCore: boolean, doubleSided = true) => {
    const m = createSpellShaderMaterial(preset, noiseTex, isCore, doubleSided);
    materials.push(m);
    shaderMats.push(m);
    return m;
  };
  const makeBasicMat = (hex: string, opacity = 0.94) => {
    const m = new THREE.MeshBasicMaterial({
      color: new THREE.Color(hex),
      transparent: true,
      opacity,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    materials.push(m);
    basicMats.push(m);
    return m;
  };
  const makeEarthRockMat = (tintHex = '#c27b3c', emissiveIntensity = 0.92) => {
    const m = createEarthRockMaterial(textures, tintHex, emissiveIntensity);
    materials.push(m);
    stdMats.push(m);
    return m;
  };

  const FLOOR_OFFSET_Y = -1.38;
  const coreShader = makeEnergyMat(true, true);
  const auraShader = makeEnergyMat(false, true);
  const rimBasic = makeBasicMat(preset.colorCore, 0.95);
  const midBasic = makeBasicMat(preset.colorMid, 0.86);
  const edgeBasic = makeBasicMat(preset.colorEdge, 0.85);
  const inkBasic = makeBasicMat('#14121b', 0.88);

  // Helper to update shared shader uniforms once per frame (zero GC)
  const syncMaterials = (simTime: number, dissolve: number, opacity: number, surged: boolean) => {
    const surgeVal = surged ? 1.0 : 0.0;
    for (let i = 0; i < shaderMats.length; i++) {
      const u = shaderMats[i].uniforms;
      u.uTime.value = simTime;
      u.uDissolve.value = dissolve;
      u.uOpacity.value = opacity;
      u.uSurge.value = surgeVal;
    }
    rimBasic.color.set(preset.colorCore);
    rimBasic.opacity = Math.max(0, Math.min(1, opacity * 0.96));
    midBasic.color.set(preset.colorMid);
    midBasic.opacity = Math.max(0, Math.min(1, opacity * 0.86));
    edgeBasic.opacity = Math.max(0, Math.min(1, opacity * 0.82));
    inkBasic.opacity = Math.max(0, Math.min(1, opacity * 0.85));
    for (let i = 0; i < stdMats.length; i++) {
      stdMats[i].opacity = Math.max(0, Math.min(1, opacity));
    }
  };

  let updateFn: DamageEffectRig['update'];

  // ═══════════════════════════════════════════════════════════════════════
  // 0. LIGHTNING / ELECTRICITY CRYSTALLINE FANTASY DAMAGE ANIMATIONS
  //    (Faceted electric-blue crystalline geometry + internal incandescent white-cyan glow + bold jagged arcs)
  // ═══════════════════════════════════════════════════════════════════════
  if (element === 'LIGHTNING') {
    const cCoreMat = createCrystallineLightningMaterial(noiseTex, 'core', false);
    const cGlassMat = createCrystallineLightningMaterial(noiseTex, 'crystal', true);
    const cBloomMat = createCrystallineLightningMaterial(noiseTex, 'bloom', false);
    materials.push(cCoreMat, cGlassMat, cBloomMat);
    const crystalMats: THREE.ShaderMaterial[] = [cCoreMat, cGlassMat, cBloomMat];

    const coreMatA = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#f8fdff'),
      transparent: true,
      opacity: 0.98,
      depthWrite: true,
      side: THREE.DoubleSide,
    });
    const coreMatB = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#e0f2fe'),
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const glowMatA = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#7dd3fc'),
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const glowMatB = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#0ea5e9'),
      transparent: true,
      opacity: 0.84,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    materials.push(coreMatA, coreMatB, glowMatA, glowMatB);

    const boltGroups: THREE.Group[] = [new THREE.Group(), new THREE.Group(), new THREE.Group()];
    for (const bg of boltGroups) group.add(bg);

    const addDamageBolts = (target: THREE.Group, specs: BoltPathSpec[], isBright = true) => {
      if (specs.length === 0) return;
      const cGeo = trackGeo(buildMergedFacetedBoltsGeometry(specs.map((s) => ({ ...s, radius: s.radius * 0.56 }))));
      const gGeo = trackGeo(buildMergedFacetedBoltsGeometry(specs.map((s) => ({ ...s, radius: s.radius * 1.48 }))));
      const gMesh = new THREE.Mesh(gGeo, isBright ? glowMatA : glowMatB);
      gMesh.renderOrder = 14;
      const cMesh = new THREE.Mesh(cGeo, isBright ? coreMatA : coreMatB);
      cMesh.renderOrder = 15;
      target.add(gMesh, cMesh);
    };

    const addStylizedArcs = (target: THREE.Group, specs: StylizedArcChainSpec[], isBright = true) => {
      if (specs.length === 0) return;
      const cGeo = trackGeo(buildStylizedArcChainGeometry(specs.map((s) => ({ ...s, radius: s.radius * 0.62 }))));
      const gGeo = trackGeo(buildStylizedArcChainGeometry(specs.map((s) => ({ ...s, radius: s.radius * 1.55 }))));
      const gMesh = new THREE.Mesh(gGeo, isBright ? glowMatA : glowMatB);
      gMesh.renderOrder = 14;
      const cMesh = new THREE.Mesh(cGeo, isBright ? coreMatA : coreMatB);
      cMesh.renderOrder = 15;
      target.add(gMesh, cMesh);
    };

    const sparkGeo = trackGeo(new THREE.OctahedronGeometry(0.088, 0));
    sparkGeo.scale(0.42, 2.5, 0.42);
    const sparkCount = form === 'compress' ? 24 : 16;
    const sparks = new THREE.InstancedMesh(sparkGeo, rimBasic, sparkCount);
    sparks.frustumCulled = false;
    sparks.renderOrder = 17;
    group.add(sparks);

    const shardGeo = trackGeo(buildCrystalShardGeometry(0.145));
    const shardCount = form === 'compress' ? 14 : 10;
    const crystalShards = new THREE.InstancedMesh(shardGeo, cGlassMat, shardCount);
    crystalShards.frustumCulled = false;
    crystalShards.renderOrder = 16;
    group.add(crystalShards);

    const syncBoltMats = (simTime: number, fade: number, surged: boolean) => {
      const alive = Math.max(0, Math.min(1, fade));
      const strobe = 0.74 + Math.abs(Math.sin(simTime * 36)) * 0.26;
      const dissolve = Math.max(0, 1 - alive) * 0.92;
      const surgeVal = surged ? 1.0 : 0.0;
      for (let i = 0; i < crystalMats.length; i++) {
        const u = crystalMats[i].uniforms;
        u.uTime.value = simTime;
        u.uDissolve.value = dissolve;
        u.uOpacity.value = alive;
        u.uSurge.value = surgeVal;
      }
      coreMatA.color.set('#f8fdff');
      coreMatB.color.set('#e0f2fe');
      glowMatA.color.set('#7dd3fc');
      glowMatB.color.set('#2563eb');
      coreMatA.opacity = alive;
      coreMatB.opacity = alive * strobe;
      glowMatA.opacity = alive * (0.72 + strobe * 0.24);
      glowMatB.opacity = alive * (0.58 + strobe * 0.26);
      rimBasic.color.set(surged ? '#fde047' : '#bae6fd');
      rimBasic.opacity = alive * 0.95;
    };

    const updateSparks = (simTime: number, pop: number, radiusScale: number) => {
      for (let i = 0; i < sparkCount; i++) {
        const ang = (i / sparkCount) * Math.PI * 2 + simTime * 4.2;
        const r = (0.35 + pop * (1.2 + (i % 3) * 0.42)) * radiusScale;
        const yOff = Math.sin(i * 1.9 + simTime * 6.5) * 0.95 * radiusScale;
        _floorRockDummy.position.set(Math.cos(ang) * r, yOff, Math.sin(ang) * r * 0.72);
        _floorRockDummy.rotation.set(simTime * 11 + i, ang, Math.PI * 0.25 + i);
        const blink = Math.sin(simTime * 44 + i * 2.7) > -0.45 ? 1 : 0.01;
        _floorRockDummy.scale.setScalar((0.75 + (i % 3) * 0.3) * blink);
        _floorRockDummy.updateMatrix();
        sparks.setMatrixAt(i, _floorRockDummy.matrix);
      }
      sparks.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < shardCount; i++) {
        const ang = (i / shardCount) * Math.PI * 2 - simTime * 2.4;
        const r = (0.55 + pop * (1.05 + (i % 3) * 0.38)) * radiusScale;
        const yOff = Math.cos(i * 2.3 + simTime * 4.1) * 0.88 * radiusScale;
        _floorRockDummy.position.set(Math.cos(ang) * r, yOff, Math.sin(ang) * r * 0.78);
        _floorRockDummy.rotation.set(simTime * 3.8 + i, ang + Math.PI * 0.5, i * 0.7);
        _floorRockDummy.scale.setScalar(Math.max(0.05, (0.72 + (i % 3) * 0.28) * Math.min(1, pop * 1.35)));
        _floorRockDummy.updateMatrix();
        crystalShards.setMatrixAt(i, _floorRockDummy.matrix);
      }
      crystalShards.instanceMatrix.needsUpdate = true;
    };

    if (form === 'compress') {
      // Image 2 Orb aesthetic: Radiant white core + faceted translucent electric-blue plasma sphere
      // + swirling beveled energy blade fins + atmospheric bloom + orbital arc loops & bursts!
      const centerCoreGeo = trackGeo(new THREE.IcosahedronGeometry(0.56, 2));
      const rawCrystalOrb = new THREE.IcosahedronGeometry(0.92, 1);
      const crystalOrbGeo = trackGeo(rawCrystalOrb.toNonIndexed());
      rawCrystalOrb.dispose();
      crystalOrbGeo.computeVertexNormals();
      const bladesGeo = trackGeo(buildOrbEnergyBladeShellGeometry(1.04, 6));
      const bloomOrbGeo = trackGeo(new THREE.IcosahedronGeometry(1.22, 2));

      const centerCore = new THREE.Mesh(centerCoreGeo, cCoreMat);
      centerCore.renderOrder = 16;
      const crystalSphere = new THREE.Mesh(crystalOrbGeo, cGlassMat);
      crystalSphere.renderOrder = 15;
      const bladesMesh = new THREE.Mesh(bladesGeo, cGlassMat);
      bladesMesh.renderOrder = 15;
      const bloomSphere = new THREE.Mesh(bloomOrbGeo, cBloomMat);
      bloomSphere.renderOrder = 13;
      group.add(bloomSphere, centerCore, crystalSphere, bladesMesh);

      const bins: [BoltPathSpec[], BoltPathSpec[], BoltPathSpec[]] = [[], [], []];
      const arcBins: [StylizedArcChainSpec[], StylizedArcChainSpec[], StylizedArcChainSpec[]] = [[], [], []];
      const orbital = buildOrbitalArcSpecs(1.18, 3, 17);
      for (let i = 0; i < orbital.loops.length; i++) arcBins[i % 3].push(orbital.loops[i]);
      for (let i = 0; i < orbital.spurs.length; i++) bins[i % 3].push(orbital.spurs[i]);

      // 6 massive pure sky-blue discharge arcs radiating outward across the burst sphere
      const goldenAngle = Math.PI * (3 - Math.sqrt(5));
      for (let i = 0; i < 6; i++) {
        const y = 1 - (i / 5) * 2;
        const rp = Math.sqrt(Math.max(0, 1 - y * y));
        const th = goldenAngle * i;
        const d = new THREE.Vector3(Math.cos(th) * rp, y, Math.sin(th) * rp);
        bins[i % 3].push({
          start: d.clone().multiplyScalar(0.35),
          end: d.clone().multiplyScalar(2.65 + (i % 2) * 0.45),
          segments: 6,
          jitter: 0.3,
          radius: i % 2 === 0 ? 0.118 : 0.088,
          seed: 880 + i * 29.7,
          forkCount: 0,
          taperEnds: false,
        });
      }
      for (let p = 0; p < 3; p++) {
        addStylizedArcs(boltGroups[p], arcBins[p], p !== 2);
        addDamageBolts(boltGroups[p], bins[p], p !== 2);
      }

      updateFn = (u, simTime, dir, surged) => {
        const scBase = surged ? 1.28 : 1.08;
        const implodeFrac = 0.22;
        const blastU = u < implodeFrac ? 0 : (u - implodeFrac) / (1 - implodeFrac);
        const fade = u < implodeFrac ? 1 : 1 - Math.max(0, (blastU - 0.54) / 0.46);
        syncBoltMats(simTime, fade, surged);

        if (u < implodeFrac) {
          const imp = u / implodeFrac;
          const sc = scBase * (0.95 - imp * 0.6);
          centerCore.scale.setScalar(sc * 0.9);
          crystalSphere.scale.setScalar(sc);
          bladesMesh.scale.setScalar(sc * 1.04);
          bloomSphere.scale.setScalar(sc * 1.12);
          for (let p = 0; p < 3; p++) {
            boltGroups[p].scale.setScalar(sc * 0.72);
            boltGroups[p].visible = true;
          }
        } else {
          const burst = easeOutExpo(blastU);
          const sc = scBase * (0.42 + burst * 1.08);
          centerCore.scale.setScalar(scBase * (1.26 - blastU * 0.62));
          crystalSphere.scale.setScalar(scBase * (0.72 + burst * 0.88));
          bladesMesh.scale.setScalar(scBase * (0.78 + burst * 0.98));
          bloomSphere.scale.setScalar(scBase * (0.86 + burst * 1.12));
          crystalSphere.rotation.y = simTime * 3.8 * dir;
          bladesMesh.rotation.set(simTime * 2.9, -simTime * 4.6 * dir, simTime * 1.8);
          for (let p = 0; p < 3; p++) {
            boltGroups[p].scale.setScalar(sc);
            boltGroups[p].visible = p === 0 || Math.sin(simTime * 38 + p * 2.1) > -0.45;
            boltGroups[p].rotation.set(
              Math.floor(simTime * 12 + p) * 0.44 * dir,
              Math.floor(simTime * 10 + p) * 0.36,
              Math.floor(simTime * 14 + p) * 0.52,
            );
          }
        }
        updateSparks(simTime, easeOutExpo(blastU), scBase * 1.15);
      };
    } else if (form === 'condense') {
      // Image 1 Crystal Lance piercing straight through the wizard's midsection + spiraling arcs & exit discharge!
      const lancePivot = new THREE.Group();
      lancePivot.position.y = -0.14;
      group.add(lancePivot);
      for (const bg of boltGroups) lancePivot.add(bg);

      const lanceLen = 4.2;
      const crystalLanceGeo = trackGeo(buildCrystalLightningLanceGeometry(0.68, lanceLen, 7));
      crystalLanceGeo.translate(0, 0, -lanceLen * 0.52);
      crystalLanceGeo.rotateY(Math.PI / 2);

      const innerLanceGeo = trackGeo(buildCrystalLightningLanceGeometry(0.35, lanceLen * 0.88, 7));
      innerLanceGeo.translate(0, 0, -lanceLen * 0.44);
      innerLanceGeo.rotateY(Math.PI / 2);

      const innerLance = new THREE.Mesh(innerLanceGeo, cCoreMat);
      innerLance.renderOrder = 16;
      const outerLance = new THREE.Mesh(crystalLanceGeo, cGlassMat);
      outerLance.renderOrder = 15;
      const bloomLance = new THREE.Mesh(crystalLanceGeo, cBloomMat);
      bloomLance.renderOrder = 13;
      lancePivot.add(bloomLance, innerLance, outerLance);

      const bins: [BoltPathSpec[], BoltPathSpec[], BoltPathSpec[]] = [[], [], []];
      const arcBins: [StylizedArcChainSpec[], StylizedArcChainSpec[], StylizedArcChainSpec[]] = [[], [], []];
      // 2 bold sweeping helical arcs gripping the piercing lance
      for (let s = 0; s < 2; s++) {
        const pts: THREE.Vector3[] = [];
        const steps = 12;
        const baseTheta = (s / 2) * Math.PI * 2;
        for (let i = 0; i <= steps; i++) {
          const f = i / steps;
          const x = -lanceLen * 0.42 + f * lanceLen * 0.92;
          const rCone = 0.8 * Math.pow(Math.max(0.08, 1 - f), 1.1) + 0.08;
          const zig = i > 0 && i < steps ? (i % 2 === 0 ? 1 : -1) * 0.1 : 0;
          const th = baseTheta + f * Math.PI * 2.6 + zig * 1.6;
          pts.push(new THREE.Vector3(x, Math.cos(th) * (rCone + Math.abs(zig) * 0.4), Math.sin(th) * (rCone + Math.abs(zig) * 0.4)));
        }
        arcBins[s % 3].push({ points: pts, radius: 0.096, taperBothEnds: true });
      }
      // 5 bold exit wound discharge arcs shooting out behind
      for (let i = 0; i < 5; i++) {
        const a = ((i / 4) - 0.5) * Math.PI * 1.05;
        bins[i % 3].push({
          start: new THREE.Vector3(0.35, 0, 0),
          end: new THREE.Vector3(1.85 + Math.cos(a) * 1.55, Math.sin(a) * 1.75, Math.sin(i * 1.7) * 0.75),
          segments: 6,
          jitter: 0.28,
          radius: 0.09,
          seed: 550 + i * 19,
          forkCount: 0,
          taperEnds: false,
        });
      }
      for (let p = 0; p < 3; p++) {
        addStylizedArcs(boltGroups[p], arcBins[p], p !== 2);
        addDamageBolts(boltGroups[p], bins[p], p !== 2);
      }

      const rawRing = new THREE.TorusGeometry(0.68, 0.065, 4, 8);
      const ruptureGeo = trackGeo(rawRing.toNonIndexed());
      rawRing.dispose();
      ruptureGeo.computeVertexNormals();
      const entryRing = new THREE.Mesh(ruptureGeo, cGlassMat);
      entryRing.rotation.y = Math.PI / 2;
      entryRing.position.x = -0.72;
      entryRing.renderOrder = 16;
      const exitRing = new THREE.Mesh(ruptureGeo, glowMatA);
      exitRing.rotation.y = Math.PI / 2;
      exitRing.position.x = 0.72;
      exitRing.renderOrder = 15;
      lancePivot.add(entryRing, exitRing);

      updateFn = (u, simTime, dir, surged) => {
        const pierce = easeOutExpo(Math.min(1, u * 2.3));
        const fade = 1 - Math.max(0, (u - 0.56) / 0.44);
        const scBase = surged ? 1.25 : 1.06;
        syncBoltMats(simTime, fade, surged);
        lancePivot.scale.set(dir * scBase * (0.58 + pierce * 0.55), scBase, scBase);
        outerLance.rotation.x = simTime * 2.4;
        innerLance.rotation.x = simTime * 2.4;
        bloomLance.rotation.x = simTime * 2.4;
        entryRing.scale.setScalar(0.55 + pierce * 1.35);
        exitRing.scale.setScalar(0.45 + easeOutExpo(Math.max(0, u - 0.06)) * 1.85);
        exitRing.position.x = 0.52 + u * 1.25;
        for (let p = 0; p < 3; p++) {
          boltGroups[p].visible = p === 0 || Math.sin(simTime * 40 + p * 2.1) > -0.45;
          boltGroups[p].rotation.x = Math.floor(simTime * 15 + p) * 0.65;
        }
        updateSparks(simTime, pierce, scBase);
      };
    } else if (form === 'dash') {
      // Crystalline Lightning Cross-Slash Cleave: beveled crescent energy blades + crackling X-arcs
      const slashBladesGeo = trackGeo(buildOrbEnergyBladeShellGeometry(1.18, 4));
      const slashBlades = new THREE.Mesh(slashBladesGeo, cGlassMat);
      slashBlades.renderOrder = 15;
      const slashBloom = new THREE.Mesh(slashBladesGeo, cBloomMat);
      slashBloom.renderOrder = 13;
      group.add(slashBloom, slashBlades);

      const bins: [BoltPathSpec[], BoltPathSpec[], BoltPathSpec[]] = [[], [], []];
      const slashes: Array<{ p0: THREE.Vector3; p1: THREE.Vector3 }> = [
        { p0: new THREE.Vector3(-1.95, 1.85, -0.3), p1: new THREE.Vector3(1.95, -1.65, 0.35) },
        { p0: new THREE.Vector3(-1.85, -1.55, 0.35), p1: new THREE.Vector3(1.95, 1.85, -0.3) },
        { p0: new THREE.Vector3(-2.15, 0.12, 0.25), p1: new THREE.Vector3(2.2, -0.15, -0.25) },
      ];
      for (let s = 0; s < slashes.length; s++) {
        for (let k = 0; k < 2; k++) {
          const jitterOff = new THREE.Vector3((k === 0 ? -0.18 : 0.18), (k === 0 ? 0.14 : -0.14), (k - 0.5) * 0.12);
          bins[(s + k) % 3].push({
            start: slashes[s].p0.clone().add(jitterOff),
            end: slashes[s].p1.clone().sub(jitterOff),
            segments: 6,
            jitter: 0.26,
            radius: k === 0 ? 0.118 : 0.086,
            seed: 600 + s * 41 + k * 13,
            forkCount: 0,
          });
        }
      }
      for (let p = 0; p < 3; p++) addDamageBolts(boltGroups[p], bins[p], p !== 2);

      updateFn = (u, simTime, dir, surged) => {
        const pop = easeOutExpo(Math.min(1, u * 2.1));
        const fade = 1 - Math.max(0, (u - 0.56) / 0.44);
        const scBase = surged ? 1.26 : 1.06;
        syncBoltMats(simTime, fade, surged);
        group.scale.set(dir * scBase * (0.48 + pop * 0.68), scBase * (0.52 + pop * 0.65), scBase);
        slashBlades.rotation.z = dir * (u * 2.8);
        slashBloom.rotation.z = slashBlades.rotation.z;
        for (let p = 0; p < 3; p++) {
          boltGroups[p].visible = p === 0 || Math.sin(simTime * 42 + p * 1.9) > -0.45;
          boltGroups[p].rotation.z = dir * (u * 0.45 + p * 0.08);
        }
        updateSparks(simTime, pop, scBase * 1.08);
      };
    } else if (form === 'whirl') {
      // Swirling Crystalline Thunder-Maelstrom Torrent: faceted swirling vortex blades + helical lightning bolts
      const vortexBladesGeo = trackGeo(buildOrbEnergyBladeShellGeometry(1.12, 6));
      const vortexCoreGeo = trackGeo(new THREE.OctahedronGeometry(0.55, 1));
      const vortexCore = new THREE.Mesh(vortexCoreGeo, cCoreMat);
      vortexCore.renderOrder = 16;
      const vortexBlades = new THREE.Mesh(vortexBladesGeo, cGlassMat);
      vortexBlades.renderOrder = 15;
      const vortexBloom = new THREE.Mesh(vortexBladesGeo, cBloomMat);
      vortexBloom.renderOrder = 13;
      group.add(vortexBloom, vortexCore, vortexBlades);

      const bins: [BoltPathSpec[], BoltPathSpec[], BoltPathSpec[]] = [[], [], []];
      for (let i = 0; i < 6; i++) {
        const ang0 = (i / 6) * Math.PI * 2;
        const ang1 = ang0 + (i % 2 === 0 ? 1.5 : -1.3);
        const r0 = 0.62 + (i % 2) * 0.32;
        const r1 = 0.72 + ((i + 1) % 2) * 0.32;
        bins[i % 3].push({
          start: new THREE.Vector3(-2.15, Math.cos(ang0) * r0, Math.sin(ang0) * r0),
          end: new THREE.Vector3(2.3, Math.cos(ang1) * r1, Math.sin(ang1) * r1),
          segments: 7,
          jitter: 0.26,
          radius: i % 2 === 0 ? 0.112 : 0.084,
          seed: 710 + i * 19,
          forkCount: 0,
        });
      }
      for (let p = 0; p < 3; p++) addDamageBolts(boltGroups[p], bins[p], p !== 2);

      updateFn = (u, simTime, dir, surged, sustain = false) => {
        const grow = sustain ? 1.0 : easeOutBack(Math.min(1, u * 2.2));
        const fade = sustain ? 0.96 : 1 - Math.max(0, (u - 0.6) / 0.4);
        const scBase = (surged ? 1.24 : 1.06) * (sustain ? 1 + Math.sin(simTime * 14) * 0.1 : 1);
        syncBoltMats(simTime, fade, surged);
        group.scale.set(dir * scBase * (0.65 + grow * 0.45), scBase * (0.6 + grow * 0.48), scBase * (0.6 + grow * 0.48));
        vortexBlades.rotation.x = simTime * 7.5 * dir;
        vortexBlades.rotation.y = simTime * 4.2;
        vortexBloom.rotation.copy(vortexBlades.rotation);
        vortexCore.rotation.x = -simTime * 6.0;
        for (let p = 0; p < 3; p++) {
          boltGroups[p].visible = p === 0 || Math.sin(simTime * 38 + p * 2.0) > -0.45;
          boltGroups[p].rotation.x = simTime * (9 + p * 3.5) * (p % 2 === 0 ? 1 : -1);
        }
        updateSparks(simTime, sustain ? 0.85 : easeOutExpo(u), scBase * 1.1);
      };
    } else {
      // BASE BOLT DAMAGE: Crashing faceted sky-to-ground crystal thunderbolt spire + multi-directional anime arcs!
      const crashSpireGeo = trackGeo(buildCrystalLightningLanceGeometry(0.66, 3.65, 6));
      // Orient from upper sky (+Y) crashing downward into target ground
      crashSpireGeo.rotateX(Math.PI / 2);
      crashSpireGeo.translate(0, 2.55, 0);

      const crashCoreGeo = trackGeo(buildCrystalLightningLanceGeometry(0.32, 3.2, 6));
      crashCoreGeo.rotateX(Math.PI / 2);
      crashCoreGeo.translate(0, 2.45, 0);

      const crashCore = new THREE.Mesh(crashCoreGeo, cCoreMat);
      crashCore.renderOrder = 16;
      const crashCrystal = new THREE.Mesh(crashSpireGeo, cGlassMat);
      crashCrystal.renderOrder = 15;
      const crashBloom = new THREE.Mesh(crashSpireGeo, cBloomMat);
      crashBloom.renderOrder = 13;
      group.add(crashBloom, crashCore, crashCrystal);

      const bins: [BoltPathSpec[], BoltPathSpec[], BoltPathSpec[]] = [[], [], []];
      // 3 massive crashing sky-blue thunderbolts down across the wizard into the ground
      for (let i = 0; i < 3; i++) {
        const xSpread = (i - 1) * 0.92;
        const zSpread = (i === 1 ? 0.28 : -0.26);
        bins[i % 3].push({
          start: new THREE.Vector3(xSpread * 1.15, 2.95 + (i % 2) * 0.45, zSpread),
          end: new THREE.Vector3(-xSpread * 0.32, FLOOR_OFFSET_Y, -zSpread * 0.5),
          segments: 7,
          jitter: 0.38,
          radius: i === 1 ? 0.148 : 0.112,
          seed: 100 + i * 31.3,
          forkCount: 0,
          taperEnds: false,
        });
      }
      // 4 bold radial ground/impact discharge arcs
      for (let i = 0; i < 4; i++) {
        const ang = (i / 4) * Math.PI * 2 + 0.35;
        bins[i % 3].push({
          start: new THREE.Vector3(0, -0.15, 0),
          end: new THREE.Vector3(Math.cos(ang) * 2.45, -0.15 + Math.sin(ang) * 1.75, Math.sin(ang * 2) * 0.65),
          segments: 5,
          jitter: 0.28,
          radius: 0.098,
          seed: 350 + i * 23.7,
          forkCount: 0,
          taperEnds: false,
        });
      }
      for (let p = 0; p < 3; p++) addDamageBolts(boltGroups[p], bins[p], p !== 2);

      updateFn = (u, simTime, dir, surged) => {
        const pop = easeOutExpo(Math.min(1, u * 2.1));
        const fade = 1 - Math.max(0, (u - 0.54) / 0.46);
        const scBase = surged ? 1.28 : 1.06;
        syncBoltMats(simTime, fade, surged);
        group.scale.set(dir * scBase * (0.45 + pop * 0.65), scBase * (0.48 + pop * 0.65), scBase);
        crashCrystal.rotation.y = simTime * 2.6 * dir;
        crashCore.rotation.y = crashCrystal.rotation.y;
        crashBloom.rotation.y = crashCrystal.rotation.y;
        for (let p = 0; p < 3; p++) {
          boltGroups[p].visible = p === 0 || Math.sin(simTime * 42 + p * 2.2) > -0.42;
          boltGroups[p].rotation.y = Math.floor(simTime * 16 + p) * 0.35 * dir;
        }
        updateSparks(simTime, pop, scBase * 1.15);
      };
    }
  }

  // ═══════════════════════════════════════════════════════════════════════
  // 1. DASH (CRESCENT / SLASH) -> CROSS-SLASH CLEAVE & ELEMENTAL REND
  // ═══════════════════════════════════════════════════════════════════════
  else if (form === 'dash') {
    const slashGeo = trackGeo(buildSlashBladeGeometry(1.18, Math.PI * 0.92, 0.54));
    const slashCoreGeo = trackGeo(buildSlashBladeGeometry(1.18, Math.PI * 0.84, 0.24));

    // Twin X-crossed razor slash arcs slicing through the wizard
    const slashA = new THREE.Group();
    const aAura = new THREE.Mesh(slashGeo, auraShader);
    const aCore = new THREE.Mesh(slashCoreGeo, coreShader);
    aAura.renderOrder = 14;
    aCore.renderOrder = 15;
    slashA.add(aAura, aCore);
    slashA.rotation.set(0.18, 0.35, Math.PI * 0.24);

    const slashB = new THREE.Group();
    const bAura = new THREE.Mesh(slashGeo, auraShader);
    const bCore = new THREE.Mesh(slashCoreGeo, coreShader);
    bAura.renderOrder = 14;
    bCore.renderOrder = 15;
    slashB.add(bAura, bCore);
    slashB.rotation.set(-0.22, -0.35, -Math.PI * 0.26);

    // Central cross-cleave star flash
    const crossStarGeo = trackGeo(new THREE.OctahedronGeometry(0.42, 0));
    const crossStar = new THREE.Mesh(crossStarGeo, rimBasic);
    crossStar.renderOrder = 16;

    // Element-specific secondary 3D cleave props
    const accentGroup = new THREE.Group();
    const elementParts: THREE.Object3D[] = [];

    if (element === 'FIRE') {
      // 4 blazing flame-tongue plumes erupting upward along the scorch cut
      const plumeGeo = trackGeo(new THREE.ConeGeometry(0.28, 1.35, 7));
      plumeGeo.translate(0, 0.67, 0);
      for (let i = 0; i < 4; i++) {
        const m = new THREE.Mesh(plumeGeo, i % 2 === 0 ? auraShader : coreShader);
        const offset = (i - 1.5) * 0.68;
        m.position.set(offset, FLOOR_OFFSET_Y, (i % 2 === 0 ? 1 : -1) * 0.26);
        m.rotation.z = -offset * 0.22;
        m.renderOrder = 13;
        accentGroup.add(m);
        elementParts.push(m);
      }
    } else if (element === 'WATER') {
      // Horizontal hydro-sheer crest-fan waves whipping outward on both sides
      const fanGeo = trackGeo(buildSlashBladeGeometry(1.55, Math.PI * 0.72, 0.42));
      for (let i = 0; i < 2; i++) {
        const m = new THREE.Mesh(fanGeo, auraShader);
        m.rotation.set(Math.PI * 0.48, 0, i === 0 ? 0 : Math.PI);
        m.position.y = -0.25 + i * 0.35;
        m.renderOrder = 13;
        accentGroup.add(m);
        elementParts.push(m);
      }
    } else if (element === 'EARTH') {
      // 5 jagged cracked pixel-basalt rock-splinters ripping upward from the ground gouge
      const rockMat = makeEarthRockMat('#b8743b', 0.95);
      const shardGeo = trackGeo(buildFacetedRockGeometry(0.32, 0, 11, 0.85, 2.2, 0.74));
      shardGeo.translate(0, 0.56, 0);
      for (let i = 0; i < 5; i++) {
        const m = new THREE.Mesh(shardGeo, rockMat);
        const ang = (i / 5) * Math.PI * 2 + 0.3;
        m.position.set(Math.cos(ang) * 0.85, FLOOR_OFFSET_Y, Math.sin(ang) * 0.65);
        m.rotation.set(Math.sin(ang) * 0.42, ang, -Math.cos(ang) * 0.42);
        m.renderOrder = 13;
        accentGroup.add(m);
        elementParts.push(m);
      }
    } else {
      // AIR: Third razor horizontal vacuum-crescent + twin spinning wind-shear rings
      const slashC = new THREE.Mesh(slashGeo, coreShader);
      slashC.rotation.set(Math.PI * 0.46, 0, 0);
      slashC.renderOrder = 15;
      accentGroup.add(slashC);
      elementParts.push(slashC);

      const shearGeo = trackGeo(new THREE.TorusGeometry(1.35, 0.045, 6, 22));
      const shearRing = new THREE.Mesh(shearGeo, rimBasic);
      shearRing.rotation.set(Math.PI * 0.38, 0.45, 0);
      shearRing.renderOrder = 14;
      accentGroup.add(shearRing);
      elementParts.push(shearRing);
    }

    group.add(slashA, slashB, crossStar, accentGroup);

    updateFn = (u, simTime, dir, surged) => {
      const pop = easeOutExpo(Math.min(1, u * 1.9));
      const fade = 1 - Math.max(0, (u - 0.56) / 0.44);
      const scBase = surged ? 1.26 : 1.04;
      syncMaterials(simTime, preset.dissolve + Math.max(0, u - 0.35) * 1.15, fade, surged);

      // Slash A slices immediately; Slash B cross-cleaves 14% later
      const uA = Math.min(1, u / 0.65);
      const uB = Math.max(0, Math.min(1, (u - 0.12) / 0.68));
      slashA.scale.set(
        scBase * (0.45 + easeOutExpo(uA) * 1.05),
        scBase * (0.55 + easeOutExpo(uA) * 0.95),
        scBase,
      );
      slashA.rotation.z = dir * (0.35 + uA * 1.15);

      slashB.visible = u > 0.1;
      slashB.scale.set(
        scBase * (0.45 + easeOutExpo(uB) * 1.08),
        scBase * (0.55 + easeOutExpo(uB) * 0.98),
        scBase,
      );
      slashB.rotation.z = -dir * (0.42 + uB * 1.12);

      // Cross star flash snaps bright and shrinks into a razor X
      const starScale = Math.max(0.01, (1 - u * 0.95) * (surged ? 1.85 : 1.45));
      crossStar.scale.set(starScale * 2.4, starScale * 0.45, starScale);
      crossStar.rotation.z = simTime * 7.5 * dir;

      for (let i = 0; i < elementParts.length; i++) {
        const p = elementParts[i];
        if (element === 'FIRE') {
          const rise = easeOutBack(Math.min(1, u * 1.7));
          p.scale.set(scBase * (0.75 + u * 0.4), scBase * Math.max(0.1, rise * (1.25 - u * 0.45)), scBase * 0.8);
        } else if (element === 'WATER') {
          p.scale.setScalar(scBase * (0.4 + pop * 1.25));
          p.rotation.z = (i === 0 ? 0 : Math.PI) + dir * u * 1.8;
        } else if (element === 'EARTH') {
          const jut = easeOutBack(Math.min(1, u * 2.1));
          p.scale.set(scBase * 0.9, scBase * Math.max(0.05, jut * (1.1 - u * 0.25)), scBase * 0.9);
        } else {
          p.scale.setScalar(scBase * (0.5 + pop * 1.35));
          p.rotation.z = simTime * (i === 0 ? 12 : -9) * dir;
        }
      }
    };
  }

  // ═══════════════════════════════════════════════════════════════════════
  // 2. CONDENSE (BEAM / LANCE) -> IMPALING PILLAR & RUPTURE SHATTER CAGE
  // ═══════════════════════════════════════════════════════════════════════
  else if (form === 'condense') {
    const lancePivot = new THREE.Group();
    // Align Condense piercing lance cleanly at midsection/gut height relative to torso pivot!
    lancePivot.position.y = -0.14;

    // Skewering radiant lance spear driven cleanly through the target along travel direction
    const spearGeo = trackGeo(new THREE.ConeGeometry(0.36, 4.4, 12));
    spearGeo.rotateZ(-Math.PI / 2);
    const spearCore = new THREE.Mesh(spearGeo, coreShader);
    spearCore.renderOrder = 15;

    const spearAuraGeo = trackGeo(new THREE.ConeGeometry(0.52, 4.7, 12));
    spearAuraGeo.rotateZ(-Math.PI / 2);
    const spearAura = new THREE.Mesh(spearAuraGeo, auraShader);
    spearAura.renderOrder = 14;

    // Entry & exit rupture shock rings flanking the target
    const ruptureRingGeo = trackGeo(new THREE.TorusGeometry(0.75, 0.075, 8, 24));
    const entryRing = new THREE.Mesh(ruptureRingGeo, rimBasic);
    entryRing.rotation.y = Math.PI / 2;
    entryRing.position.x = -0.85;
    entryRing.renderOrder = 16;

    const exitRing = new THREE.Mesh(ruptureRingGeo, midBasic);
    exitRing.rotation.y = Math.PI / 2;
    exitRing.position.x = 0.85;
    exitRing.renderOrder = 16;

    lancePivot.add(spearAura, spearCore, entryRing, exitRing);

    // Element-customized pierce effects
    const accentParts: THREE.Mesh[] = [];
    if (element === 'AIR') {
      // 3 stacked supersonic Mach shockwave cones!
      const coneGeo = trackGeo(buildFlaredShellGeometry(0.08, 1.35, 1.1, 20));
      coneGeo.rotateY(Math.PI / 2);
      for (let i = 0; i < 3; i++) {
        const m = new THREE.Mesh(coneGeo, i === 1 ? rimBasic : auraShader);
        m.position.x = -1.1 + i * 0.95;
        m.renderOrder = 13;
        lancePivot.add(m);
        accentParts.push(m);
      }
    } else if (element === 'EARTH') {
      // Giant faceted cracked basalt stalagmite impaling spikes + 6 radial stone shards
      const rockMat = makeEarthRockMat('#a86934', 1.0);
      const shardGeo = trackGeo(buildFacetedRockGeometry(0.25, 0, 29, 0.78, 2.2, 0.78));
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2;
        const m = new THREE.Mesh(shardGeo, rockMat);
        m.position.set(0.25, Math.sin(ang) * 0.65, Math.cos(ang) * 0.65);
        m.rotation.set(ang, 0, -Math.PI * 0.35);
        m.renderOrder = 14;
        lancePivot.add(m);
        accentParts.push(m);
      }
    } else if (element === 'WATER') {
      // High-pressure hydro-burst spray collars erupting out the exit side
      const sprayGeo = trackGeo(buildFlaredShellGeometry(0.22, 1.48, 1.35, 16));
      sprayGeo.rotateY(Math.PI / 2);
      for (let i = 0; i < 2; i++) {
        const m = new THREE.Mesh(sprayGeo, i === 0 ? coreShader : auraShader);
        m.position.x = 0.35 + i * 0.65;
        m.renderOrder = 13;
        lancePivot.add(m);
        accentParts.push(m);
      }
    } else {
      // FIRE: Blazing star-corona thermal ring + slag needles radiating out of the wound
      const needleGeo = trackGeo(new THREE.ConeGeometry(0.14, 1.55, 6));
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2;
        const m = new THREE.Mesh(needleGeo, i % 2 === 0 ? coreShader : midBasic);
        m.rotation.set(0, 0, ang);
        m.renderOrder = 15;
        lancePivot.add(m);
        accentParts.push(m);
      }
    }

    group.add(lancePivot);

    updateFn = (u, simTime, dir, surged) => {
      const pierce = easeOutExpo(Math.min(1, u * 2.4));
      const fade = 1 - Math.max(0, (u - 0.58) / 0.42);
      const scBase = surged ? 1.24 : 1.05;
      syncMaterials(simTime, preset.dissolve + Math.max(0, u - 0.4) * 1.1, fade, surged);

      lancePivot.scale.set(dir * scBase, scBase, scBase);
      // Spear drives violently forward through the wizard then thins out as it dissolves
      const radialThin = Math.max(0.18, 1.22 - u * 0.82);
      spearCore.scale.set(0.65 + pierce * 0.72, radialThin, radialThin);
      spearAura.scale.set(0.65 + pierce * 0.78, radialThin * 1.12, radialThin * 1.12);
      spearCore.position.x = -0.6 + pierce * 1.05;
      spearAura.position.x = -0.6 + pierce * 1.05;
      spearCore.rotation.x = simTime * 9.0;
      spearAura.rotation.x = -simTime * 7.5;

      const ringExp = 0.55 + easeOutExpo(u) * 1.9;
      entryRing.scale.setScalar(ringExp);
      exitRing.scale.setScalar(0.35 + easeOutExpo(Math.max(0, u - 0.08)) * 2.25);
      exitRing.position.x = 0.55 + u * 1.45;

      for (let i = 0; i < accentParts.length; i++) {
        const m = accentParts[i];
        if (element === 'AIR') {
          const coneU = Math.max(0, Math.min(1, u * 1.3 - i * 0.12));
          m.scale.set(0.6 + coneU * 0.9, 0.45 + easeOutExpo(coneU) * 1.35, 0.45 + easeOutExpo(coneU) * 1.35);
          m.rotation.x = simTime * (6 + i * 3);
        } else if (element === 'EARTH') {
          const ang = (i / 6) * Math.PI * 2;
          const dist = 0.45 + easeOutExpo(u) * 1.45;
          m.position.set(0.35 + u * 0.9, Math.sin(ang) * dist, Math.cos(ang) * dist);
          m.scale.setScalar(Math.max(0.2, 1.15 - u * 0.55));
        } else if (element === 'WATER') {
          m.scale.set(0.6 + pierce * 1.15, 0.5 + easeOutExpo(u) * 1.4, 0.5 + easeOutExpo(u) * 1.4);
          m.rotation.x = simTime * (i === 0 ? 8 : -7);
        } else {
          const ang = (i / 6) * Math.PI * 2 + simTime * 2.5;
          m.rotation.set(0.25, 0.25, ang);
          m.scale.set(0.7, 0.55 + easeOutExpo(u) * 1.4, 0.7);
        }
      }
    };
  }

  // ═══════════════════════════════════════════════════════════════════════
  // 3. WHIRL (SPIRALING VORTEX BEAM) -> HORIZONTAL VORTEX BEAM TORRENT & SHOCK CONES
  // ═══════════════════════════════════════════════════════════════════════
  else if (form === 'whirl') {
    const beamTorrent = new THREE.Group();

    // Central horizontal spiraling vortex beam blast surging straight through the target wizard
    const coreTubeGeo = trackGeo(new THREE.CylinderGeometry(0.68, 0.34, 4.4, 20, 1, true));
    coreTubeGeo.rotateZ(-Math.PI / 2);
    const coreTube = new THREE.Mesh(coreTubeGeo, coreShader);
    coreTube.renderOrder = 14;

    // Dual counter-rotating helical vortex ribbons rotated horizontally along the beam blast axis (+X)
    const helixOuterGeo = trackGeo(buildHelixRibbonGeometry(4.0, 0.54, 1.52, 2.8, 0.34));
    helixOuterGeo.translate(0, -2.0, 0);
    helixOuterGeo.rotateZ(-Math.PI / 2);
    const helixInnerGeo = trackGeo(buildHelixRibbonGeometry(3.8, 0.36, 1.12, 3.2, 0.24));
    helixInnerGeo.translate(0, -1.9, 0);
    helixInnerGeo.rotateZ(-Math.PI / 2);
    const helixOuter = new THREE.Mesh(helixOuterGeo, auraShader);
    const helixInner = new THREE.Mesh(helixInnerGeo, coreShader);
    helixOuter.renderOrder = 15;
    helixInner.renderOrder = 16;

    // Entry & exit flaring vortex shock rings perpendicular to the horizontal beam
    const entryRingGeo = trackGeo(new THREE.TorusGeometry(0.86, 0.085, 8, 24));
    const entryRing = new THREE.Mesh(entryRingGeo, rimBasic);
    entryRing.rotation.y = Math.PI / 2;
    entryRing.position.x = -0.72;
    entryRing.renderOrder = 16;

    const exitRingGeo = trackGeo(new THREE.TorusGeometry(1.18, 0.075, 8, 24));
    const exitRing = new THREE.Mesh(exitRingGeo, midBasic);
    exitRing.rotation.y = Math.PI / 2;
    exitRing.position.x = 0.92;
    exitRing.renderOrder = 15;

    beamTorrent.add(coreTube, helixOuter, helixInner, entryRing, exitRing);

    // Element-specific swirling debris/crests/blades whipping radially around the horizontal beam torrent!
    const orbiters: THREE.Mesh[] = [];
    const orbitGroup = new THREE.Group();
    if (element === 'EARTH') {
      const rockMat = makeEarthRockMat('#c27b3c', 0.88);
      const boulderGeo = trackGeo(buildFacetedRockGeometry(0.25, 0, 47, 1.12, 0.86, 0.96));
      for (let i = 0; i < 8; i++) {
        const m = new THREE.Mesh(boulderGeo, rockMat);
        m.renderOrder = 17;
        orbitGroup.add(m);
        orbiters.push(m);
      }
    } else if (element === 'WATER') {
      // Spiraling hydro-jet foam rings pulsing down the beam
      const waveGeo = trackGeo(new THREE.TorusGeometry(1.02, 0.095, 7, 20, Math.PI * 1.25));
      for (let i = 0; i < 4; i++) {
        const m = new THREE.Mesh(waveGeo, i % 2 === 0 ? coreShader : rimBasic);
        m.rotation.y = Math.PI / 2;
        m.position.x = -0.9 + i * 0.72;
        m.renderOrder = 16;
        orbitGroup.add(m);
        orbiters.push(m);
      }
    } else if (element === 'FIRE') {
      // Spiraling solar-flare ember diamonds tearing down the beam
      const cinderGeo = trackGeo(new THREE.OctahedronGeometry(0.19, 0));
      for (let i = 0; i < 8; i++) {
        const m = new THREE.Mesh(cinderGeo, i % 2 === 0 ? rimBasic : coreShader);
        m.renderOrder = 17;
        orbitGroup.add(m);
        orbiters.push(m);
      }
    } else {
      // AIR: 4 razor sonic vortex rings ripping horizontally through the target
      const bladeRingGeo = trackGeo(new THREE.TorusGeometry(1.16, 0.05, 6, 22));
      for (let i = 0; i < 4; i++) {
        const m = new THREE.Mesh(bladeRingGeo, i % 2 === 0 ? rimBasic : auraShader);
        m.rotation.y = Math.PI / 2;
        m.position.x = -0.85 + i * 0.68;
        m.renderOrder = 16;
        orbitGroup.add(m);
        orbiters.push(m);
      }
    }
    beamTorrent.add(orbitGroup);
    group.add(beamTorrent);

    updateFn = (u, simTime, dir, surged, sustain = false) => {
      const grow = sustain ? 1.0 : easeOutBack(Math.min(1, u * 2.2));
      const fade = sustain ? 0.96 : 1 - Math.max(0, (u - 0.62) / 0.38);
      const pulse = sustain ? 1 + Math.sin(simTime * 13.5) * 0.14 : 1.0;
      const scBase = (surged ? 1.22 : 1.05) * pulse;
      syncMaterials(
        simTime,
        sustain ? preset.dissolve : preset.dissolve + Math.max(0, u - 0.48) * 1.15,
        fade,
        surged,
      );

      beamTorrent.scale.set(
        dir * scBase * (0.72 + grow * 0.42),
        scBase * (0.62 + grow * 0.48),
        scBase * (0.62 + grow * 0.48),
      );
      coreTube.rotation.x = simTime * 11.5;
      helixOuter.rotation.x = simTime * 10.5;
      helixInner.rotation.x = -simTime * 14.5;

      const ringPulse = 0.88 + Math.sin(simTime * 14) * 0.16;
      entryRing.scale.setScalar(ringPulse);
      entryRing.rotation.x = simTime * 9.0;
      exitRing.scale.setScalar(0.95 + Math.cos(simTime * 12) * 0.18);
      exitRing.rotation.x = -simTime * 8.0;

      for (let i = 0; i < orbiters.length; i++) {
        const m = orbiters[i];
        if (element === 'EARTH' || element === 'FIRE') {
          const ang = simTime * (element === 'EARTH' ? 7.2 : 9.6) + (i / orbiters.length) * Math.PI * 2;
          const xFrac = ((simTime * 1.15 + i / orbiters.length) % 1);
          const rad = THREE.MathUtils.lerp(0.62, 1.48, xFrac);
          m.position.set(-1.1 + xFrac * 2.8, Math.cos(ang) * rad, Math.sin(ang) * rad);
          m.rotation.set(simTime * 5 + i, simTime * 6, 0);
        } else {
          m.rotation.x = simTime * (9 + i * 2.6) * (i % 2 === 0 ? 1 : -1);
          const rScale = 0.78 + i * 0.17 + Math.sin(simTime * 11 + i) * 0.1;
          m.scale.set(rScale, rScale, rScale);
        }
      }
    };
  }

  // ═══════════════════════════════════════════════════════════════════════
  // 4. COMPRESS (ORB / SPHERE) -> IMPLOSION-TO-SUPERNOVA DETONATION
  // ═══════════════════════════════════════════════════════════════════════
  else if (form === 'compress') {
    // Crushing implosion sphere -> expanding faceted geodesic blast dome
    const domeGeo = trackGeo(new THREE.IcosahedronGeometry(1.18, 2));
    const coreGeo = trackGeo(new THREE.IcosahedronGeometry(0.82, 1));
    const domeMesh = new THREE.Mesh(domeGeo, auraShader);
    const coreMesh = new THREE.Mesh(coreGeo, coreShader);
    domeMesh.renderOrder = 14;
    coreMesh.renderOrder = 15;

    // Equatorial shock-halo ring
    const eqRingGeo = trackGeo(new THREE.TorusGeometry(1.32, 0.08, 8, 28));
    const eqRing = new THREE.Mesh(eqRingGeo, rimBasic);
    eqRing.rotation.x = Math.PI * 0.46;
    eqRing.renderOrder = 16;

    // Element-specific detonation crown / crater slabs / pressure shells
    const radialParts: THREE.Mesh[] = [];
    const radialGroup = new THREE.Group();

    if (element === 'EARTH') {
      // Ring of 8 jagged cracked bedrock crater slabs upheaving straight out of the floor!
      const slabMat = makeEarthRockMat('#b8743b', 0.95);
      const slabGeo = trackGeo(buildFacetedRockGeometry(0.36, 0, 73, 1.22, 1.75, 0.7));
      slabGeo.translate(0, 0.55, 0);
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        const m = new THREE.Mesh(slabGeo, slabMat);
        m.position.set(Math.cos(ang) * 1.15, FLOOR_OFFSET_Y, Math.sin(ang) * 1.15);
        m.rotation.set(0, -ang + Math.PI / 2, 0.42);
        m.renderOrder = 13;
        radialGroup.add(m);
        radialParts.push(m);
      }
    } else if (element === 'WATER') {
      // 8 arching pressurized splash crown spikes shooting outward in a ring
      const spikeGeo = trackGeo(new THREE.ConeGeometry(0.24, 1.45, 7));
      spikeGeo.translate(0, 0.72, 0);
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        const m = new THREE.Mesh(spikeGeo, i % 2 === 0 ? coreShader : auraShader);
        m.position.set(Math.cos(ang) * 0.75, FLOOR_OFFSET_Y + 0.1, Math.sin(ang) * 0.75);
        m.rotation.set(Math.sin(ang) * 0.58, 0, -Math.cos(ang) * 0.58);
        m.renderOrder = 14;
        radialGroup.add(m);
        radialParts.push(m);
      }
    } else if (element === 'FIRE') {
      // Scorching ground magma crater ring + 6 erupting solar-flare pillars
      const flareGeo = trackGeo(new THREE.ConeGeometry(0.22, 1.6, 6));
      for (let i = 0; i < 6; i++) {
        const m = new THREE.Mesh(flareGeo, i % 2 === 0 ? rimBasic : coreShader);
        m.renderOrder = 15;
        radialGroup.add(m);
        radialParts.push(m);
      }
    } else {
      // AIR: Dual concentric pressurized barometric shock domes snapping outward
      const shellGeo = trackGeo(new THREE.SphereGeometry(1.25, 16, 12));
      for (let i = 0; i < 2; i++) {
        const m = new THREE.Mesh(shellGeo, i === 0 ? rimBasic : midBasic);
        m.renderOrder = 13;
        radialGroup.add(m);
        radialParts.push(m);
      }
    }

    group.add(domeMesh, coreMesh, eqRing, radialGroup);

    updateFn = (u, simTime, dir, surged) => {
      const scBase = surged ? 1.28 : 1.06;
      const implodeFrac = 0.22;
      let domeSc: number;
      let blastU = 0;
      if (u < implodeFrac) {
        // Gravitational crunch inward!
        const imp = u / implodeFrac;
        domeSc = scBase * (1.05 - imp * 0.68);
      } else {
        // Supernova expansion burst!
        blastU = (u - implodeFrac) / (1 - implodeFrac);
        domeSc = scBase * (0.38 + easeOutExpo(blastU) * 1.92);
      }

      const fade = u < implodeFrac ? 1 : 1 - Math.max(0, (blastU - 0.5) / 0.5);
      syncMaterials(
        simTime,
        preset.dissolve + Math.max(0, blastU - 0.32) * 1.18,
        fade,
        surged,
      );

      domeMesh.scale.setScalar(domeSc);
      coreMesh.scale.setScalar(domeSc * (u < implodeFrac ? 0.92 : Math.max(0.2, 0.95 - blastU * 0.5)));
      domeMesh.rotation.set(simTime * 2.2, simTime * 3.4 * dir, 0);
      coreMesh.rotation.set(-simTime * 3.5, -simTime * 2.8 * dir, 0);

      eqRing.visible = u >= implodeFrac * 0.7;
      eqRing.scale.setScalar(scBase * (0.4 + easeOutExpo(blastU) * 2.35));
      eqRing.rotation.z = simTime * 5.0 * dir;

      for (let i = 0; i < radialParts.length; i++) {
        const m = radialParts[i];
        if (element === 'EARTH') {
          const slam = easeOutBack(Math.min(1, blastU * 2.2));
          m.visible = u >= implodeFrac * 0.85;
          m.scale.set(scBase, scBase * Math.max(0.05, slam * (1.15 - blastU * 0.28)), scBase);
        } else if (element === 'WATER') {
          const splash = easeOutExpo(blastU);
          m.visible = u >= implodeFrac * 0.85;
          m.scale.set(scBase * (0.7 + splash * 0.6), scBase * (0.35 + splash * 1.3), scBase * (0.7 + splash * 0.6));
        } else if (element === 'FIRE') {
          const ang = (i / 6) * Math.PI * 2 + simTime * 1.4;
          const r = 0.25 + easeOutExpo(blastU) * 1.55;
          m.visible = u >= implodeFrac * 0.8;
          m.position.set(Math.cos(ang) * r, Math.sin(ang) * r * 0.72, Math.sin(ang * 2) * 0.45);
          m.rotation.set(0, 0, ang - Math.PI / 2);
          m.scale.set(scBase * 0.75, scBase * (0.5 + easeOutExpo(blastU) * 1.25), scBase * 0.75);
        } else {
          const sU = Math.max(0, blastU - i * 0.14);
          m.visible = sU > 0.01;
          m.scale.setScalar(scBase * (0.45 + easeOutExpo(sU) * (1.85 + i * 0.55)));
        }
      }
    };
  }

  // ═══════════════════════════════════════════════════════════════════════
  // 5. BASE FORM (DEFAULT BOLT) -> ELEMENT-UNIQUE CHEST SHATTER & BURST
  // ═══════════════════════════════════════════════════════════════════════
  else {
    const coreGeo = trackGeo(new THREE.OctahedronGeometry(0.82, 0));
    const coreMesh = new THREE.Mesh(coreGeo, coreShader);
    coreMesh.renderOrder = 15;

    const haloGeo = trackGeo(
      element === 'WATER'
        ? new THREE.TorusGeometry(1.16, 0.095, 8, 24)
        : element === 'AIR'
          ? new THREE.TorusGeometry(1.22, 0.048, 6, 26)
          : new THREE.TorusGeometry(1.06, 0.072, 6, 6),
    );
    const haloMesh = new THREE.Mesh(haloGeo, auraShader);
    haloMesh.renderOrder = 14;

    const ringGeo = trackGeo(
      element === 'AIR'
        ? buildSlashBladeGeometry(1.18, Math.PI * 1.1, 0.32)
        : new THREE.RingGeometry(0.65, 1.0, element === 'FIRE' ? 10 : 6),
    );
    const ringMesh = new THREE.Mesh(ringGeo, rimBasic);
    ringMesh.renderOrder = 16;

    // Element-specific 6+ radial burst props around chest hit
    const shardGeo = trackGeo(
      element === 'EARTH'
        ? buildFacetedRockGeometry(0.26, 0, 61, 0.78, 1.95, 0.74)
        : element === 'FIRE'
          ? new THREE.ConeGeometry(0.24, 1.48, 7)
          : element === 'WATER'
            ? new THREE.SphereGeometry(0.22, 10, 8)
            : new THREE.ConeGeometry(0.14, 1.42, 4),
    );
    const shardMat = element === 'EARTH' ? makeEarthRockMat('#c27b3c', 0.95) : coreShader;
    const shardParts: THREE.Mesh[] = [];
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(shardGeo, i % 2 === 0 ? shardMat : rimBasic);
      m.renderOrder = 15;
      group.add(m);
      shardParts.push(m);
    }

    group.add(coreMesh, haloMesh, ringMesh);

    updateFn = (u, simTime, dir, surged) => {
      const pop = easeOutExpo(u);
      const fade = 1 - Math.max(0, (u - 0.55) / 0.45);
      const scBase = surged ? 1.26 : 1.05;
      syncMaterials(simTime, preset.dissolve + Math.max(0, u - 0.35) * 1.15, fade, surged);

      coreMesh.scale.setScalar(scBase * (0.42 + pop * 1.24) * (1 - u * 0.25));
      coreMesh.rotation.set(simTime * 6.0, simTime * 5.2 * dir, simTime * 3.0);
      haloMesh.scale.setScalar(scBase * (0.48 + pop * 1.68));
      haloMesh.rotation.set(Math.PI * 0.28, simTime * 5.8 * dir, simTime * 4.2);
      ringMesh.scale.setScalar(scBase * (0.4 + pop * (element === 'AIR' ? 1.65 : 2.1)));
      ringMesh.rotation.z = (element === 'AIR' ? 1 : -1) * simTime * 6.5 * dir;

      for (let i = 0; i < shardParts.length; i++) {
        const m = shardParts[i];
        const ang = (i / 6) * Math.PI * 2 + dir * 0.35;
        const dist = 0.28 + pop * 1.65;
        if (element === 'FIRE') {
          // Blazing upward ember tongues + radial sparks
          m.position.set(
            Math.cos(ang) * dist * 0.85,
            Math.sin(ang) * dist * 0.65 + u * 0.85,
            Math.sin(ang * 2) * 0.35,
          );
          m.rotation.set(0, 0, -Math.cos(ang) * 0.45);
        } else if (element === 'WATER') {
          // Droplet splash arc exploding outward and gravity-dropping
          m.position.set(
            Math.cos(ang) * dist * 1.1,
            Math.sin(ang) * dist * 0.9 - u * u * 0.72,
            Math.sin(ang * 2) * 0.45,
          );
          m.rotation.set(simTime * 4, ang, 0);
        } else {
          m.position.set(
            Math.cos(ang) * dist,
            Math.sin(ang) * dist * 0.85,
            Math.sin(ang * 2) * 0.38,
          );
          m.rotation.set(0, 0, ang - Math.PI / 2);
        }
        const sScale = Math.max(0.15, (1.1 - u * 0.72) * scBase);
        m.scale.set(sScale * 0.85, sScale * (0.65 + pop * 0.75), sScale * 0.85);
      }
    };
  }

  return {
    group,
    form,
    element,
    preset,
    update: updateFn,
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}

/**
 * Creates a vertical Floor-Beam Eruption Pillar Rig used when a double-form spell's
 * second form beams straight UP out of the arena floor (both after Stage 1 hits a wizard
 * AND during double-form clash breakthroughs!).
 */
export function createFloorBeamRig(
  element: ElementId,
  textures: SpellStudioTextureCache,
): FloorBeamRig {
  const preset = SPELL_ELEMENT_PRESETS[element];
  const noiseTex = textures.getNoise(preset.noise);
  const group = new THREE.Group();

  const coreMat = createSpellShaderMaterial(preset, noiseTex, true, true);
  const auraMat = createSpellShaderMaterial(preset, noiseTex, false, true);
  const rimMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(preset.colorCore),
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const baseGlowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(preset.colorMid),
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  // Pillar anchored at bottom (y = 0) extending upward to y = +6.5
  const pillarHeight = 6.4;
  const coreGeo = new THREE.CylinderGeometry(0.42, 0.56, pillarHeight, 16, 1, true);
  coreGeo.translate(0, pillarHeight * 0.5, 0);
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  coreMesh.renderOrder = 11;

  const auraGeo = new THREE.CylinderGeometry(0.76, 0.98, pillarHeight, 18, 1, true);
  auraGeo.translate(0, pillarHeight * 0.5, 0);
  const auraMesh = new THREE.Mesh(auraGeo, auraMat);
  auraMesh.renderOrder = 12;

  // Blazing floor-rupture energy rings climbing up the vertical beam
  const ringGeo = new THREE.TorusGeometry(1.05, 0.065, 8, 26);
  const climbRing1 = new THREE.Mesh(ringGeo, rimMat);
  climbRing1.rotation.x = Math.PI / 2;
  climbRing1.renderOrder = 13;

  const climbRing2 = new THREE.Mesh(ringGeo, rimMat);
  climbRing2.rotation.x = Math.PI / 2;
  climbRing2.renderOrder = 13;

  // Glowing floor-fracture disc right on the arena stone
  const discGeo = new THREE.RingGeometry(0.18, 1.48, 28);
  const floorDisc = new THREE.Mesh(discGeo, baseGlowMat);
  floorDisc.rotation.x = -Math.PI / 2;
  floorDisc.position.y = 0.05;
  floorDisc.renderOrder = 9;

  group.add(coreMesh, auraMesh, climbRing1, climbRing2, floorDisc);

  // Earth Floor-Beam upgrades: 6 solid basalt spikes tearing up around the fracture
  // + 10 instanced tumbling rock chunks rocketing up inside the rising earthen beam!
  const earthExtraGeos: THREE.BufferGeometry[] = [];
  const earthExtraMats: THREE.Material[] = [];
  const earthSpikes: THREE.Mesh[] = [];
  let earthRisingRocks: THREE.InstancedMesh | null = null;
  let earthRockMat: THREE.MeshStandardMaterial | null = null;
  const EARTH_RISING_COUNT = 10;

  if (element === 'EARTH') {
    earthRockMat = createEarthRockMaterial(textures, '#b8743b', 1.05);
    earthExtraMats.push(earthRockMat);

    const spikeGeo = buildFacetedRockGeometry(0.36, 0, 107, 0.84, 2.35, 0.78);
    spikeGeo.translate(0, 0.72, 0);
    earthExtraGeos.push(spikeGeo);

    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + 0.22;
      const rad = 0.78 + (i % 2) * 0.24;
      const spike = new THREE.Mesh(spikeGeo, earthRockMat);
      spike.position.set(Math.cos(ang) * rad, 0.02, Math.sin(ang) * rad);
      spike.rotation.set(Math.sin(ang) * 0.34, ang, -Math.cos(ang) * 0.34);
      spike.renderOrder = 13;
      group.add(spike);
      earthSpikes.push(spike);
    }

    const chunkGeo = buildFacetedRockGeometry(0.24, 0, 149, 1.12, 0.86, 0.96);
    earthExtraGeos.push(chunkGeo);
    earthRisingRocks = new THREE.InstancedMesh(chunkGeo, earthRockMat, EARTH_RISING_COUNT);
    earthRisingRocks.frustumCulled = false;
    earthRisingRocks.renderOrder = 14;
    group.add(earthRisingRocks);
  }

  // Lightning Floor-Beam upgrade: Towering crystalline lightning crystal spire + crackling arcs & floating shards!
  const lightningExtraGeos: THREE.BufferGeometry[] = [];
  const lightningExtraMats: THREE.Material[] = [];
  const lightningBoltGroups: THREE.Group[] = [];
  const lightningCrystalMats: THREE.ShaderMaterial[] = [];
  let lightningCrystalGroup: THREE.Group | null = null;
  let lightningShards: THREE.InstancedMesh | null = null;
  const LIGHTNING_SHARD_COUNT = 12;
  let lCoreMat: THREE.MeshBasicMaterial | null = null;
  let lGlowMat: THREE.MeshBasicMaterial | null = null;

  if (element === 'LIGHTNING') {
    coreMesh.visible = false;
    auraMesh.visible = false;

    const fbCoreMat = createCrystallineLightningMaterial(noiseTex, 'core', false);
    const fbGlassMat = createCrystallineLightningMaterial(noiseTex, 'crystal', true);
    const fbBloomMat = createCrystallineLightningMaterial(noiseTex, 'bloom', false);
    lightningCrystalMats.push(fbCoreMat, fbGlassMat, fbBloomMat);
    lightningExtraMats.push(fbCoreMat, fbGlassMat, fbBloomMat);

    lCoreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#f8fdff'),
      transparent: true,
      opacity: 0.98,
      depthWrite: true,
    });
    lGlowMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#38bdf8'),
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    lightningExtraMats.push(lCoreMat, lGlowMat);

    // Towering vertically oriented Image-1 style fluted faceted crystal pillar erupting from floorY
    lightningCrystalGroup = new THREE.Group();
    const pillarCrystalGeo = buildCrystalLightningLanceGeometry(0.95, pillarHeight * 1.04, 7);
    pillarCrystalGeo.rotateX(-Math.PI / 2);
    const pillarCoreGeo = buildCrystalLightningLanceGeometry(0.46, pillarHeight * 0.94, 7);
    pillarCoreGeo.rotateX(-Math.PI / 2);
    lightningExtraGeos.push(pillarCrystalGeo, pillarCoreGeo);

    const pBloom = new THREE.Mesh(pillarCrystalGeo, fbBloomMat);
    pBloom.renderOrder = 10;
    const pCore = new THREE.Mesh(pillarCoreGeo, fbCoreMat);
    pCore.renderOrder = 13;
    const pGlass = new THREE.Mesh(pillarCrystalGeo, fbGlassMat);
    pGlass.renderOrder = 12;
    lightningCrystalGroup.add(pBloom, pCore, pGlass);
    group.add(lightningCrystalGroup);

    const fbShardGeo = buildCrystalShardGeometry(0.16);
    lightningExtraGeos.push(fbShardGeo);
    lightningShards = new THREE.InstancedMesh(fbShardGeo, fbGlassMat, LIGHTNING_SHARD_COUNT);
    lightningShards.frustumCulled = false;
    lightningShards.renderOrder = 14;
    group.add(lightningShards);

    const bins: [BoltPathSpec[], BoltPathSpec[], BoltPathSpec[]] = [[], [], []];
    bins[0].push({
      start: new THREE.Vector3(0, 0, 0),
      end: new THREE.Vector3(0, pillarHeight * 1.06, 0),
      segments: 11,
      jitter: 0.24,
      radius: 0.11,
      seed: 91,
      forkCount: 3,
      taperEnds: false,
    });
    for (let i = 0; i < 18; i++) {
      const ang = (i / 18) * Math.PI * 2;
      const rad0 = 0.2 + (i % 3) * 0.24;
      const rad1 = 0.26 + (i % 4) * 0.26;
      bins[i % 3].push({
        start: new THREE.Vector3(Math.cos(ang) * rad0, 0.08, Math.sin(ang) * rad0),
        end: new THREE.Vector3(Math.cos(ang + 0.65) * rad1, pillarHeight * (0.88 + (i % 3) * 0.08), Math.sin(ang + 0.65) * rad1),
        segments: 10,
        jitter: 0.28 + (i % 3) * 0.08,
        radius: i % 3 === 0 ? 0.064 : 0.038,
        seed: 240 + i * 29.1,
        forkCount: i % 2 === 0 ? 2 : 1,
        taperEnds: false,
      });
    }
    // 12 radial ground fissure bolts crackling across the arena floor around the strike base
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      bins[i % 3].push({
        start: new THREE.Vector3(0, 0.08, 0),
        end: new THREE.Vector3(Math.cos(ang) * 2.1, 0.12 + (i % 2) * 0.24, Math.sin(ang) * 2.1),
        segments: 6,
        jitter: 0.2,
        radius: 0.04,
        seed: 520 + i * 17,
        forkCount: 1,
        taperEnds: false,
      });
    }

    for (let p = 0; p < 3; p++) {
      const pg = new THREE.Group();
      const cGeo = buildMergedFacetedBoltsGeometry(bins[p].map((s) => ({ ...s, radius: s.radius * 0.58 })));
      const gGeo = buildMergedFacetedBoltsGeometry(bins[p].map((s) => ({ ...s, radius: s.radius * 1.48 })));
      lightningExtraGeos.push(cGeo, gGeo);
      const gMesh = new THREE.Mesh(gGeo, lGlowMat);
      gMesh.renderOrder = 12;
      const cMesh = new THREE.Mesh(cGeo, lCoreMat);
      cMesh.renderOrder = 13;
      pg.add(gMesh, cMesh);
      group.add(pg);
      lightningBoltGroups.push(pg);
    }
  }

  return {
    group,
    element,
    preset,
    update: (chargeU, eruptU, fadeU, simTime, surged) => {
      const surgeVal = surged ? 1.0 : 0.0;
      const aliveAlpha = Math.max(0, 1 - fadeU);
      const beamHeightScale = Math.max(0.02, easeOutExpo(eruptU));
      const radiusFactor =
        eruptU > 0.01
          ? (0.72 + Math.sin(simTime * 18) * 0.08 + (surged ? 0.18 : 0)) * (1 - fadeU * 0.65)
          : 0.15 + chargeU * 0.25;

      const beamVisible = eruptU > 0.01 && aliveAlpha > 0.02;
      const useLightningColumn = element === 'LIGHTNING';
      coreMesh.visible = !useLightningColumn && beamVisible;
      auraMesh.visible = !useLightningColumn && beamVisible;
      climbRing1.visible = beamVisible;
      climbRing2.visible = beamVisible;

      coreMesh.scale.set(radiusFactor, beamHeightScale, radiusFactor);
      auraMesh.scale.set(radiusFactor * 1.05, beamHeightScale, radiusFactor * 1.05);
      coreMesh.rotation.y = simTime * 7.5;
      auraMesh.rotation.y = -simTime * 5.2;

      if (useLightningColumn && lCoreMat && lGlowMat) {
        const strobe = 0.78 + Math.abs(Math.sin(simTime * 38)) * 0.22;
        const fbDissolve = preset.dissolve + fadeU * 0.9;
        for (let i = 0; i < lightningCrystalMats.length; i++) {
          const u = lightningCrystalMats[i].uniforms;
          u.uTime.value = simTime;
          u.uDissolve.value = fbDissolve;
          u.uOpacity.value = aliveAlpha;
          u.uSurge.value = surgeVal;
          u.uUvScaleY.value = Math.max(1.2, beamHeightScale * 1.8);
        }
        if (lightningCrystalGroup) {
          lightningCrystalGroup.visible = beamVisible;
          lightningCrystalGroup.scale.set(
            Math.max(0.42, radiusFactor * 1.05),
            beamHeightScale,
            Math.max(0.42, radiusFactor * 1.05),
          );
          lightningCrystalGroup.rotation.y = simTime * 2.1;
        }
        if (lightningShards) {
          lightningShards.visible = beamVisible;
          if (beamVisible) {
            const maxH = Math.max(1.2, pillarHeight * beamHeightScale * 0.9);
            for (let i = 0; i < LIGHTNING_SHARD_COUNT; i++) {
              const phase = (simTime * 1.65 + i / LIGHTNING_SHARD_COUNT) % 1;
              const y = 0.25 + phase * maxH;
              const ang = simTime * 4.4 + i * 1.7;
              const rad = (0.55 + (i % 3) * 0.3) * Math.max(0.5, radiusFactor);
              const sc = (0.65 + (i % 3) * 0.25) * Math.sin(phase * Math.PI) * (surged ? 1.2 : 1.0);
              _floorRockDummy.position.set(Math.cos(ang) * rad, y, Math.sin(ang) * rad);
              _floorRockDummy.rotation.set(simTime * 4.2 + i, ang, Math.PI * 0.5 + i);
              _floorRockDummy.scale.setScalar(Math.max(0.01, sc));
              _floorRockDummy.updateMatrix();
              lightningShards.setMatrixAt(i, _floorRockDummy.matrix);
            }
            lightningShards.instanceMatrix.needsUpdate = true;
          }
        }
        lCoreMat.color.set('#f8fdff');
        lGlowMat.color.set('#38bdf8');
        lCoreMat.opacity = aliveAlpha;
        lGlowMat.opacity = aliveAlpha * (0.72 + strobe * 0.22);
        for (let p = 0; p < lightningBoltGroups.length; p++) {
          const pg = lightningBoltGroups[p];
          pg.visible = beamVisible && (p === 0 || Math.sin(simTime * 40 + p * 2.1) > -0.45);
          pg.scale.set(
            Math.max(0.45, radiusFactor * 1.15),
            beamHeightScale,
            Math.max(0.45, radiusFactor * 1.15),
          );
          pg.rotation.y = Math.floor(simTime * 15 + p) * 0.62;
        }
      }

      const dissolve = preset.dissolve + fadeU * 0.9;
      coreMat.uniforms.uTime.value = simTime;
      coreMat.uniforms.uDissolve.value = dissolve;
      coreMat.uniforms.uOpacity.value = aliveAlpha;
      coreMat.uniforms.uSurge.value = surgeVal;
      coreMat.uniforms.uUvScaleY.value = Math.max(1.2, beamHeightScale * 2.2);

      auraMat.uniforms.uTime.value = simTime;
      auraMat.uniforms.uDissolve.value = dissolve;
      auraMat.uniforms.uOpacity.value = aliveAlpha * 0.94;
      auraMat.uniforms.uSurge.value = surgeVal;
      auraMat.uniforms.uUvScaleY.value = Math.max(1.2, beamHeightScale * 2.2);

      // Rising shockwave rings climb swiftly up the vertical floor beam
      const r1 = (simTime * 2.4) % 1;
      const r2 = (simTime * 2.4 + 0.5) % 1;
      climbRing1.position.y = 0.2 + r1 * 4.2 * beamHeightScale;
      climbRing1.scale.setScalar((0.75 + r1 * 0.72) * Math.max(0.35, radiusFactor));
      climbRing2.position.y = 0.2 + r2 * 4.2 * beamHeightScale;
      climbRing2.scale.setScalar((0.75 + r2 * 0.72) * Math.max(0.35, radiusFactor));

      rimMat.color.set(surged ? '#fde047' : preset.colorCore);
      rimMat.opacity = aliveAlpha * 0.92;

      const discGrow = easeOutQuad(Math.min(1, chargeU + eruptU * 0.4));
      floorDisc.scale.setScalar((0.35 + discGrow * 1.05) * (surged ? 1.18 : 1.0));
      floorDisc.rotation.z = simTime * 3.8;
      baseGlowMat.color.set(preset.colorMid);
      baseGlowMat.opacity = aliveAlpha * Math.min(0.92, 0.35 + chargeU * 0.65);

      if (earthRockMat) {
        earthRockMat.opacity = aliveAlpha;
        earthRockMat.emissiveIntensity = surged ? 1.28 : 1.05;
      }
      if (earthSpikes.length > 0) {
        const spikeRise = easeOutBack(Math.min(1, chargeU * 0.35 + eruptU * 1.45));
        const spikeScaleBase = (surged ? 1.18 : 1.0) * (1 - fadeU * 0.45);
        for (let i = 0; i < earthSpikes.length; i++) {
          const sp = earthSpikes[i];
          sp.visible = aliveAlpha > 0.02 && (chargeU > 0.15 || eruptU > 0.01);
          const heightBias = 0.82 + (i % 3) * 0.24;
          sp.scale.set(
            spikeScaleBase,
            Math.max(0.05, spikeRise * heightBias * spikeScaleBase),
            spikeScaleBase,
          );
        }
      }
      if (earthRisingRocks) {
        earthRisingRocks.visible = beamVisible;
        if (beamVisible) {
          const maxH = Math.max(1.2, pillarHeight * beamHeightScale * 0.9);
          for (let i = 0; i < EARTH_RISING_COUNT; i++) {
            const phase = (simTime * 1.45 + i / EARTH_RISING_COUNT) % 1;
            const y = 0.25 + phase * maxH;
            const ang = simTime * (4.8 + (i % 3) * 1.2) + i * 1.9;
            const rad = (0.48 + (i % 3) * 0.28 + phase * 0.42) * Math.max(0.55, radiusFactor);
            const sc = (0.62 + (i % 3) * 0.22) * Math.sin(phase * Math.PI) * (surged ? 1.2 : 1.0);
            _floorRockDummy.position.set(Math.cos(ang) * rad, y, Math.sin(ang) * rad);
            _floorRockDummy.rotation.set(
              simTime * 4.5 + i * 1.3,
              simTime * 5.2 + i * 0.9,
              simTime * 3.8 + i * 1.7,
            );
            _floorRockDummy.scale.setScalar(Math.max(0.01, sc));
            _floorRockDummy.updateMatrix();
            earthRisingRocks.setMatrixAt(i, _floorRockDummy.matrix);
          }
          earthRisingRocks.instanceMatrix.needsUpdate = true;
        }
      }
    },
    dispose: () => {
      coreGeo.dispose();
      auraGeo.dispose();
      ringGeo.dispose();
      discGeo.dispose();
      coreMat.dispose();
      auraMat.dispose();
      rimMat.dispose();
      baseGlowMat.dispose();
      for (const g of earthExtraGeos) g.dispose();
      for (const m of earthExtraMats) m.dispose();
      for (const g of lightningExtraGeos) g.dispose();
      for (const m of lightningExtraMats) m.dispose();
    },
  };
}
