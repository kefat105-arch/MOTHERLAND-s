import * as THREE from 'three';
import {
  HOLDING_ROOM_BOUNDS,
  HOSPITAL_BOUNDS,
  HOSPITAL_INTERIOR_WALLS,
  HOSPITAL_MAX_HIDER_LIVES,
  HOSPITAL_PROP_CATALOG,
  HOSPITAL_STAIRWELLS,
  HOSPITAL_STATIC_PROPS,
  getHospitalFloorIndexFromY,
  isInsideHoldingRoom,
  resolveHospitalCollisions,
  resolveHospitalFloorY,
  type HospitalPropKind,
} from '../../../../shared/hospitalPropHuntLayout';
import type { RobloxAvatarConfig } from '../../../../types';
import { robloxAudio } from '../robloxAudio';
import {
  animateRobloxCharacter,
  createRobloxCharacter,
  smoothRotateYaw,
  type RobloxCharacterRig,
} from '../robloxCharacter';
import type { PlayerInputState, RobloxHudState, ServerWorldContext, WorldController } from '../types';
import {
  buildHospitalPropMesh,
  createCobwebMesh,
  createDecayDecalMesh,
  createHorrorPosterMesh,
  createHospitalMaterialSet,
  type HospitalMaterialSet,
} from './hospitalPropsFactory';

interface SyncedNpcEntity {
  id: string;
  avatarKey: string;
  rig: RobloxCharacterRig;
  morphedKind: HospitalPropKind | null;
  propGroup: THREE.Group | null;
  curX: number;
  curY: number;
  curZ: number;
  curYaw: number;
}

function buildFloorSlabsAroundCutout(
  root: THREE.Group,
  y: number,
  cutout: { minX: number; maxX: number; minZ: number; maxZ: number },
  mat: THREE.Material,
  ceilMat: THREE.Material
): void {
  const { minX, maxX, minZ, maxZ, floorThickness } = HOSPITAL_BOUNDS;
  const rects: Array<[number, number, number, number]> = [
    [minX, cutout.minX, minZ, maxZ],
    [cutout.maxX, maxX, minZ, maxZ],
    [cutout.minX, cutout.maxX, minZ, cutout.minZ],
    [cutout.minX, cutout.maxX, cutout.maxZ, maxZ],
  ];

  for (const [x1, x2, z1, z2] of rects) {
    const w = x2 - x1;
    const d = z2 - z1;
    if (w <= 0.05 || d <= 0.05) continue;
    const cx = (x1 + x2) / 2;
    const cz = (z1 + z2) / 2;

    const slab = new THREE.Mesh(new THREE.BoxGeometry(w, floorThickness, d), mat);
    slab.position.set(cx, y - floorThickness / 2, cz);
    slab.receiveShadow = true;
    root.add(slab);

    const underside = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, d), ceilMat);
    underside.position.set(cx, y - floorThickness - 0.04, cz);
    root.add(underside);
  }
}

export function createHorrorHospitalWorld(
  scene: THREE.Scene,
  isSoftwareGl: boolean,
  maxAnisotropy: number,
  initialAvatar: RobloxAvatarConfig
): WorldController {
  // Deep abandoned horror asylum atmosphere (muted sickly slate-charcoal shadows + crisp flashlight cone)
  scene.background = new THREE.Color(0x050708);
  scene.fog = new THREE.FogExp2(0x060809, 0.0185);

  const root = new THREE.Group();
  scene.add(root);

  const mats: HospitalMaterialSet = createHospitalMaterialSet(maxAnisotropy);

  // Cold pale moonlit ambient + deep charcoal ground bounce
  const hemi = new THREE.HemisphereLight(0x52615c, 0x0b0d0b, 0.54);
  root.add(hemi);

  const moonDir = new THREE.DirectionalLight(0x7c8e88, 0.65);
  moonDir.position.set(24, 38, 22);
  if (!isSoftwareGl) {
    moonDir.castShadow = true;
    moonDir.shadow.mapSize.set(1024, 1024);
    moonDir.shadow.camera.near = 2;
    moonDir.shadow.camera.far = 120;
    const d = 44;
    moonDir.shadow.camera.left = -d;
    moonDir.shadow.camera.right = d;
    moonDir.shadow.camera.top = d;
    moonDir.shadow.camera.bottom = -d;
    moonDir.shadow.bias = -0.0006;
  }
  root.add(moonDir);

  // Eerie sickly pale-green fluorescent corridor lights + dark red quarantine wings
  const floor1Light = new THREE.PointLight(0x88a895, 11, 46, 1.5);
  floor1Light.position.set(0, 5.9, 2);
  root.add(floor1Light);

  const floor2Light = new THREE.PointLight(0x7d9e8e, 10, 46, 1.5);
  floor2Light.position.set(0, 13.1, 2);
  root.add(floor2Light);

  const floor3Light = new THREE.PointLight(0x7d9e8e, 10, 46, 1.5);
  floor3Light.position.set(0, 20.3, 2);
  root.add(floor3Light);

  const westWardRed = new THREE.PointLight(0xb91c1c, 9, 30, 1.6);
  westWardRed.position.set(-28, 5.4, -18);
  root.add(westWardRed);

  const eastMorgueGreen = new THREE.PointLight(0x3f7d6e, 9, 30, 1.6);
  eastMorgueGreen.position.set(28, 5.4, -20);
  root.add(eastMorgueGreen);

  const emergencyBeacon = new THREE.PointLight(0xef4444, 16, 28, 1.6);
  emergencyBeacon.position.set(0, 5.4, HOLDING_ROOM_BOUNDS.doorZ + 0.5);
  root.add(emergencyBeacon);

  // Focused tactical flashlight beam
  const flashlight = new THREE.SpotLight(0xfff4e0, 56, 44, Math.PI / 4.4, 0.45, 1.25);
  flashlight.position.set(0, 2.4, 0);
  flashlight.target.position.set(0, 1.5, 6);
  root.add(flashlight);
  root.add(flashlight.target);

  // ============ 3-STORY ABANDONED HOSPITAL STRUCTURE ============
  const { minX, maxX, minZ, maxZ, floorHeights, ceilingHeight, floorThickness } = HOSPITAL_BOUNDS;
  const totalW = maxX - minX;
  const totalD = maxZ - minZ;

  const floor1Slab = new THREE.Mesh(
    new THREE.BoxGeometry(totalW, floorThickness, totalD),
    mats.floorTile
  );
  floor1Slab.position.set(0, -floorThickness / 2, 0);
  floor1Slab.receiveShadow = true;
  root.add(floor1Slab);

  const plinth = new THREE.Mesh(
    new THREE.BoxGeometry(totalW + 26, 0.5, totalD + 26),
    mats.darkRubber
  );
  plinth.position.set(0, -0.55, 0);
  root.add(plinth);

  buildFloorSlabsAroundCutout(
    root,
    floorHeights[1],
    {
      minX: HOSPITAL_STAIRWELLS[0].minX,
      maxX: HOSPITAL_STAIRWELLS[0].maxX,
      minZ: HOSPITAL_STAIRWELLS[0].zStart,
      maxZ: HOSPITAL_STAIRWELLS[0].zEnd,
    },
    mats.floorTile,
    mats.ceilingAcoustic
  );
  buildFloorSlabsAroundCutout(
    root,
    floorHeights[2],
    {
      minX: HOSPITAL_STAIRWELLS[1].minX,
      maxX: HOSPITAL_STAIRWELLS[1].maxX,
      minZ: HOSPITAL_STAIRWELLS[1].zStart,
      maxZ: HOSPITAL_STAIRWELLS[1].zEnd,
    },
    mats.floorTile,
    mats.ceilingAcoustic
  );

  const roof = new THREE.Mesh(
    new THREE.BoxGeometry(totalW + 0.6, 0.4, totalD + 0.6),
    mats.ceilingAcoustic
  );
  roof.position.set(0, floorHeights[2] + ceilingHeight + 0.2, 0);
  root.add(roof);

  const fullWallHeight = floorHeights[2] + ceilingHeight + 0.4;
  const outerWalls: Array<[number, number, number, number]> = [
    [totalW + 0.6, 0.6, 0, minZ - 0.3],
    [totalW + 0.6, 0.6, 0, maxZ + 0.3],
    [0.6, totalD + 0.6, minX - 0.3, 0],
    [0.6, totalD + 0.6, maxX + 0.3, 0],
  ];
  for (const [w, d, cx, cz] of outerWalls) {
    const wallMesh = new THREE.Mesh(new THREE.BoxGeometry(w, fullWallHeight, d), mats.wallPlaster);
    wallMesh.position.set(cx, fullWallHeight / 2 - 0.1, cz);
    wallMesh.receiveShadow = true;
    root.add(wallMesh);
  }

  for (const seg of HOSPITAL_INTERIOR_WALLS) {
    const baseY = floorHeights[seg.floor];
    const w = seg.maxX - seg.minX;
    const d = seg.maxZ - seg.minZ;
    const h = seg.height ?? ceilingHeight;
    const cx = (seg.minX + seg.maxX) / 2;
    const cz = (seg.minZ + seg.maxZ) / 2;

    const isHoldingFrontWall = seg.floor === 0 && Math.abs(cz - HOLDING_ROOM_BOUNDS.doorZ) < 0.5;
    if (isHoldingFrontWall) {
      const lowerWall = new THREE.Mesh(new THREE.BoxGeometry(w, 1.5, d), mats.wallWainscot);
      lowerWall.position.set(cx, baseY + 0.75, cz);
      root.add(lowerWall);
      const upperGlass = new THREE.Mesh(new THREE.BoxGeometry(w, 3.0, 0.14), mats.securityGlass);
      upperGlass.position.set(cx, baseY + 3.0, cz);
      root.add(upperGlass);
      const header = new THREE.Mesh(new THREE.BoxGeometry(w, h - 4.5, d), mats.wallWainscot);
      header.position.set(cx, baseY + 4.5 + (h - 4.5) / 2, cz);
      root.add(header);
    } else {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mats.wallPlaster);
      m.position.set(cx, baseY + h / 2, cz);
      m.castShadow = !isSoftwareGl;
      m.receiveShadow = true;
      root.add(m);
    }
  }

  // Enlarged Holding Room Double Doors
  const doorLeftGroup = new THREE.Group();
  const doorRightGroup = new THREE.Group();
  const doorY = 0;
  const doorH = 4.6;
  const leafW = 4.25;

  for (const [grp, sign] of [
    [doorLeftGroup, -1],
    [doorRightGroup, 1],
  ] as const) {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(leafW, doorH, 0.26), mats.stainlessSteel);
    frame.position.set(0, doorH / 2, 0);
    grp.add(frame);
    const windowGlass = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.65, 0.3), mats.securityGlass);
    windowGlass.position.set(0, 2.75, 0);
    grp.add(windowGlass);
    const hazardBar = new THREE.Mesh(new THREE.BoxGeometry(leafW - 0.16, 0.28, 0.3), mats.biohazardRed);
    hazardBar.position.set(0, 1.25, 0);
    grp.add(hazardBar);
    grp.position.set(sign * (leafW / 2), doorY, HOLDING_ROOM_BOUNDS.doorZ);
    root.add(grp);
  }

  const doorTransom = new THREE.Mesh(
    new THREE.BoxGeometry(8.6, ceilingHeight - doorH, 0.5),
    mats.wallWainscot
  );
  doorTransom.position.set(0, doorH + (ceilingHeight - doorH) / 2, HOLDING_ROOM_BOUNDS.doorZ);
  root.add(doorTransom);

  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xff3b3b,
    emissive: 0xff1e1e,
    emissiveIntensity: 2.0,
    roughness: 0.2,
  });
  const beaconLamp = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.38, 12), beaconMat);
  beaconLamp.position.set(0, doorH + 0.35, HOLDING_ROOM_BOUNDS.doorZ - 0.35);
  root.add(beaconLamp);

  // Staircases across Floors 1 -> 2 -> 3
  for (const sw of HOSPITAL_STAIRWELLS) {
    const cx = (sw.minX + sw.maxX) / 2;
    const width = sw.maxX - sw.minX;
    const dz = sw.zEnd - sw.zStart;
    const dy = sw.yEnd - sw.yStart;
    const len = Math.hypot(dz, dy);
    const angle = Math.atan2(dy, dz);

    const rampMesh = new THREE.Mesh(new THREE.BoxGeometry(width, 0.3, len), mats.corridorTile);
    rampMesh.position.set(cx, (sw.yStart + sw.yEnd) / 2 - 0.15, (sw.zStart + sw.zEnd) / 2);
    rampMesh.rotation.x = -angle;
    rampMesh.receiveShadow = true;
    root.add(rampMesh);

    const numSteps = 18;
    for (let s = 0; s < numSteps; s++) {
      const t = (s + 0.5) / numSteps;
      const tread = new THREE.Mesh(
        new THREE.BoxGeometry(width - 0.16, 0.16, dz / numSteps + 0.14),
        mats.stainlessSteel
      );
      tread.position.set(cx, sw.yStart + t * dy + 0.04, sw.zStart + t * dz);
      root.add(tread);
    }

    for (const rx of [sw.minX + 0.16, sw.maxX - 0.16]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, len), mats.stainlessSteel);
      rail.position.set(rx, (sw.yStart + sw.yEnd) / 2 + 1.15, (sw.zStart + sw.zEnd) / 2);
      rail.rotation.x = -angle;
      root.add(rail);
    }
  }

  // Flickering broken fluorescent tubes + rusted overhead ceiling pipes across all 3 floors
  const ceilTubeMat = new THREE.MeshStandardMaterial({
    color: 0xc2d6ca,
    emissive: 0x6f9680,
    emissiveIntensity: 0.9,
    roughness: 0.35,
  });
  const tubeGeom = new THREE.BoxGeometry(2.6, 0.1, 0.45);
  const pipeGeom = new THREE.CylinderGeometry(0.11, 0.11, 56, 8);
  const flickerTubes: THREE.Mesh[] = [];
  for (let f = 0; f < 3; f++) {
    const cy = floorHeights[f] + ceilingHeight - 0.25;
    for (const tx of [-28, 0, 28]) {
      for (const tz of [-20, 0, 18]) {
        const tube = new THREE.Mesh(tubeGeom, ceilTubeMat);
        tube.position.set(tx, cy, tz);
        root.add(tube);
        if ((f + Math.abs(tx)) % 2 === 1) flickerTubes.push(tube);
      }
    }
    // Exposed rusty overhead hospital pipes along corridors
    for (const px of [-16.8, -5.8, 5.8, 16.8]) {
      const pipe = new THREE.Mesh(pipeGeom, mats.rustedMetal);
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(px, cy - 0.18, 0);
      root.add(pipe);
    }
  }

  // Barred abandoned asylum windows along West & East outer walls
  const winFrameG = new THREE.BoxGeometry(0.16, 2.8, 3.8);
  const barG = new THREE.CylinderGeometry(0.035, 0.035, 2.8, 6);
  for (let f = 0; f < 3; f++) {
    const wy = floorHeights[f] + 3.8;
    for (const wx of [minX + 0.08, maxX - 0.08]) {
      for (const wz of [-20, 0, 20]) {
        const pane = new THREE.Mesh(winFrameG, mats.securityGlass);
        pane.position.set(wx, wy, wz);
        root.add(pane);
        for (let b = -2; b <= 2; b++) {
          const bar = new THREE.Mesh(barG, mats.rustedMetal);
          bar.position.set(wx + (wx < 0 ? 0.1 : -0.1), wy, wz + b * 0.72);
          root.add(bar);
        }
      }
    }
  }

  // Creepy Blood Graffiti, Scratches & Damp Leak Decals on Walls across all 3 floors
  const decalPlacements: Array<{ floor: 0 | 1 | 2; x: number; yOff: number; z: number; ry: number; v: number }> = [
    { floor: 0, x: -18.08, yOff: 2.9, z: 16.5, ry: Math.PI / 2, v: 0 },
    { floor: 0, x: 18.08, yOff: 2.9, z: 16.5, ry: -Math.PI / 2, v: 1 },
    { floor: 0, x: -37.88, yOff: 3.1, z: -8.0, ry: Math.PI / 2, v: 1 },
    { floor: 0, x: 37.88, yOff: 3.1, z: -12.0, ry: -Math.PI / 2, v: 0 },
    { floor: 0, x: 0, yOff: 4.5, z: -31.88, ry: 0, v: 2 },
    { floor: 0, x: -15.1, yOff: 2.7, z: 24.0, ry: Math.PI / 2, v: 1 },
    { floor: 0, x: 15.1, yOff: 4.3, z: 26.0, ry: -Math.PI / 2, v: 2 },
    { floor: 1, x: -18.08, yOff: 3.0, z: 18.0, ry: Math.PI / 2, v: 0 },
    { floor: 1, x: 18.08, yOff: 4.2, z: -16.0, ry: -Math.PI / 2, v: 2 },
    { floor: 1, x: -37.88, yOff: 2.8, z: 6.0, ry: Math.PI / 2, v: 1 },
    { floor: 1, x: 37.88, yOff: 2.9, z: 18.0, ry: -Math.PI / 2, v: 0 },
    { floor: 2, x: -18.08, yOff: 2.8, z: 16.0, ry: Math.PI / 2, v: 1 },
    { floor: 2, x: 18.08, yOff: 2.9, z: -24.0, ry: -Math.PI / 2, v: 0 },
    { floor: 2, x: -37.88, yOff: 4.4, z: -12.0, ry: Math.PI / 2, v: 2 },
  ];
  for (const d of decalPlacements) {
    const decal = createDecayDecalMesh(mats, d.v, 2.8, 2.6);
    decal.position.set(d.x, floorHeights[d.floor] + d.yOff, d.z);
    decal.rotation.y = d.ry;
    root.add(decal);
  }

  // Scattered Fallen Ceiling Tiles & Medical Papers on Hallway Floors (Abandoned Debris)
  const debrisTileG = new THREE.BoxGeometry(0.95, 0.04, 0.95);
  const debrisPositions: Array<[0 | 1 | 2, number, number, number]> = [
    [0, -6.5, 22.0, 0.3],
    [0, 5.2, 10.5, -0.5],
    [0, -14.2, -9.0, 0.8],
    [0, 26.5, 3.0, 0.2],
    [0, -27.5, -6.5, -0.4],
    [1, -2.5, 6.5, 0.6],
    [1, 12.0, -18.0, -0.3],
    [1, -26.0, 6.0, 0.9],
    [2, 4.5, 14.0, 0.4],
    [2, -12.5, -6.0, -0.7],
    [2, 27.0, 15.0, 0.2],
  ];
  for (const [f, dx, dz, ry] of debrisPositions) {
    const deb = new THREE.Mesh(debrisTileG, mats.ceilingAcoustic);
    deb.position.set(dx, floorHeights[f] + 0.025, dz);
    deb.rotation.y = ry;
    root.add(deb);
  }

  // Horror Wall Posters & X-Ray Lightboxes across all 3 floors
  const posterPlacements: Array<{ floor: 0 | 1 | 2; x: number; yOff: number; z: number; ry: number; v: number }> = [
    { floor: 0, x: -9.8, yOff: 3.1, z: 17.18, ry: 0, v: 0 },
    { floor: 0, x: 9.8, yOff: 3.1, z: 17.18, ry: 0, v: 2 },
    { floor: 0, x: -18.06, yOff: 3.2, z: -2.0, ry: Math.PI / 2, v: 1 },
    { floor: 0, x: 18.06, yOff: 3.2, z: -2.0, ry: -Math.PI / 2, v: 0 },
    { floor: 0, x: -37.85, yOff: 3.3, z: 12.0, ry: Math.PI / 2, v: 3 },
    { floor: 0, x: 37.85, yOff: 3.3, z: -18.0, ry: -Math.PI / 2, v: 1 },
    { floor: 1, x: -18.06, yOff: 3.2, z: -4.0, ry: Math.PI / 2, v: 2 },
    { floor: 1, x: 18.06, yOff: 3.2, z: 16.0, ry: -Math.PI / 2, v: 0 },
    { floor: 1, x: 0, yOff: 3.2, z: 31.85, ry: Math.PI, v: 3 },
    { floor: 2, x: -18.06, yOff: 3.2, z: -5.0, ry: Math.PI / 2, v: 1 },
    { floor: 2, x: 18.06, yOff: 3.2, z: 18.0, ry: -Math.PI / 2, v: 3 },
    { floor: 2, x: 0, yOff: 3.2, z: 31.85, ry: Math.PI, v: 2 },
  ];
  for (const p of posterPlacements) {
    const poster = createHorrorPosterMesh(mats, p.v, 2.0, 2.5);
    poster.position.set(p.x, floorHeights[p.floor] + p.yOff, p.z);
    poster.rotation.y = p.ry;
    root.add(poster);
  }

  // Visible 3D Textured Cobwebs / Spiderwebs along Room Corners, Doorways & Walls across all 3 floors!
  const cobwebPlacements: Array<{ floor: 0 | 1 | 2; x: number; yOff: number; z: number; ry: number; size: number }> = [
    // Floor 1 Holding Hall & Lobby
    { floor: 0, x: -15.1, yOff: 5.4, z: 31.7, ry: 0, size: 4.0 },
    { floor: 0, x: 15.1, yOff: 5.4, z: 31.7, ry: -Math.PI / 2, size: 4.0 },
    { floor: 0, x: -15.1, yOff: 4.9, z: 17.3, ry: Math.PI / 2, size: 3.5 },
    { floor: 0, x: 15.1, yOff: 4.9, z: 17.3, ry: Math.PI, size: 3.5 },
    { floor: 0, x: -4.2, yOff: 4.6, z: 16.5, ry: 0, size: 2.8 },
    { floor: 0, x: 4.2, yOff: 4.6, z: 16.5, ry: -Math.PI / 2, size: 2.8 },
    { floor: 0, x: -18.0, yOff: 5.2, z: -31.6, ry: 0, size: 3.8 },
    { floor: 0, x: 18.0, yOff: 5.2, z: -31.6, ry: -Math.PI / 2, size: 3.8 },
    { floor: 0, x: -18.0, yOff: 4.8, z: 5.1, ry: Math.PI / 2, size: 3.2 },
    { floor: 0, x: 18.0, yOff: 4.8, z: 5.1, ry: Math.PI, size: 3.2 },
    // Floor 1 West & East Wings
    { floor: 0, x: -37.6, yOff: 5.4, z: 31.6, ry: Math.PI / 2, size: 4.0 },
    { floor: 0, x: -37.6, yOff: 5.4, z: -31.6, ry: 0, size: 4.0 },
    { floor: 0, x: -19.0, yOff: 5.0, z: 12.1, ry: 0, size: 3.2 },
    { floor: 0, x: 37.6, yOff: 5.4, z: 31.6, ry: Math.PI, size: 4.0 },
    { floor: 0, x: 37.6, yOff: 5.4, z: -31.6, ry: -Math.PI / 2, size: 4.0 },
    { floor: 0, x: 19.0, yOff: 5.0, z: -17.1, ry: Math.PI, size: 3.2 },
    // Floor 2 All Wings
    { floor: 1, x: -18.0, yOff: 5.2, z: 31.6, ry: Math.PI / 2, size: 3.8 },
    { floor: 1, x: 18.0, yOff: 5.2, z: 31.6, ry: Math.PI, size: 3.8 },
    { floor: 1, x: -37.6, yOff: 5.4, z: 31.6, ry: Math.PI / 2, size: 4.0 },
    { floor: 1, x: -37.6, yOff: 5.4, z: -31.6, ry: 0, size: 4.0 },
    { floor: 1, x: 37.6, yOff: 5.4, z: 31.6, ry: Math.PI, size: 4.0 },
    { floor: 1, x: 37.6, yOff: 5.4, z: -31.6, ry: -Math.PI / 2, size: 4.0 },
    { floor: 1, x: -18.0, yOff: 4.8, z: 11.1, ry: Math.PI / 2, size: 3.2 },
    { floor: 1, x: 18.0, yOff: 4.8, z: -11.1, ry: -Math.PI / 2, size: 3.2 },
    { floor: 1, x: -6.9, yOff: 5.0, z: -12.0, ry: Math.PI, size: 3.2 },
    // Floor 3 All Wings
    { floor: 2, x: -18.0, yOff: 5.2, z: 31.6, ry: Math.PI / 2, size: 3.8 },
    { floor: 2, x: 18.0, yOff: 5.2, z: 31.6, ry: Math.PI, size: 3.8 },
    { floor: 2, x: -37.6, yOff: 5.4, z: 31.6, ry: Math.PI / 2, size: 4.0 },
    { floor: 2, x: -37.6, yOff: 5.4, z: -31.6, ry: 0, size: 4.0 },
    { floor: 2, x: 37.6, yOff: 5.4, z: 31.6, ry: Math.PI, size: 4.0 },
    { floor: 2, x: 37.6, yOff: 5.4, z: -31.6, ry: -Math.PI / 2, size: 4.0 },
    { floor: 2, x: -18.0, yOff: 4.8, z: 3.1, ry: Math.PI / 2, size: 3.2 },
    { floor: 2, x: 18.0, yOff: 4.8, z: -12.1, ry: -Math.PI / 2, size: 3.2 },
    { floor: 2, x: 6.9, yOff: 5.0, z: -12.0, ry: 0, size: 3.2 },
  ];
  for (const cw of cobwebPlacements) {
    const web = createCobwebMesh(mats, cw.size);
    web.position.set(cw.x, floorHeights[cw.floor] + cw.yOff, cw.z);
    web.rotation.y = cw.ry;
    root.add(web);
  }

  // Place ALL 175+ Life-Sized Props (across 30 diverse types) across the 3 floors
  for (const sp of HOSPITAL_STATIC_PROPS) {
    const propGroup = buildHospitalPropMesh(sp.kind, mats, !isSoftwareGl);
    propGroup.position.set(sp.x, floorHeights[sp.floor], sp.z);
    propGroup.rotation.y = sp.rotY;
    root.add(propGroup);
  }

  // Subtle selection ring around nearest prop
  const targetRingMat = new THREE.MeshBasicMaterial({
    color: 0x2dd4bf,
    transparent: true,
    opacity: 0.58,
    side: THREE.DoubleSide,
  });
  const targetRing = new THREE.Mesh(new THREE.RingGeometry(0.95, 1.18, 28), targetRingMat);
  targetRing.rotation.x = -Math.PI / 2;
  targetRing.visible = false;
  root.add(targetRing);

  // Seeker Melee Punch shockwave ring VFX
  const punchRingMat = new THREE.MeshBasicMaterial({
    color: 0xf43f5e,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
  });
  const punchRing = new THREE.Mesh(new THREE.RingGeometry(0.4, 3.6, 28), punchRingMat);
  punchRing.rotation.x = -Math.PI / 2;
  punchRing.visible = false;
  root.add(punchRing);
  let punchVfxUntil = 0;

  // Seeker 30-Second Radar Building Scan VFX: 3D Directional Guide Arrow + Target Pillar Beam
  const radarArrowGroup = new THREE.Group();
  const radarArrowMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.8,
    roughness: 0.2,
  });
  const arrowShaft = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.95), radarArrowMat);
  arrowShaft.position.z = -0.35;
  radarArrowGroup.add(arrowShaft);
  const arrowHead = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.72, 12), radarArrowMat);
  arrowHead.rotation.x = Math.PI / 2;
  arrowHead.position.z = 0.45;
  radarArrowGroup.add(arrowHead);
  radarArrowGroup.visible = false;
  root.add(radarArrowGroup);

  const radarBeaconMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
  });
  const radarBeacon = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 6.4, 16, 1, true), radarBeaconMat);
  radarBeacon.visible = false;
  root.add(radarBeacon);

  // ============ LOCAL PLAYER RIG & MORPH PROP HOLDER ============
  const playerHolder = new THREE.Group();
  root.add(playerHolder);

  let currentAvatar: RobloxAvatarConfig = { ...initialAvatar };
  let playerRig: RobloxCharacterRig = createRobloxCharacter(currentAvatar);
  playerHolder.add(playerRig.root);

  let currentMorphedKind: HospitalPropKind | null = null;
  let morphedPropMesh: THREE.Group | null = null;

  const setLocalMorphedProp = (kind: HospitalPropKind | null) => {
    if (kind === currentMorphedKind) return;
    currentMorphedKind = kind;
    if (morphedPropMesh) {
      playerHolder.remove(morphedPropMesh);
      morphedPropMesh = null;
    }
    if (kind) {
      morphedPropMesh = buildHospitalPropMesh(kind, mats, !isSoftwareGl);
      playerHolder.add(morphedPropMesh);
      playerRig.root.visible = false;
    } else {
      playerRig.root.visible = true;
    }
  };

  const npcMap = new Map<string, SyncedNpcEntity>();

  const playerPos = new THREE.Vector3(0, 0, 24.5);
  let velY = 0;
  let grounded = true;
  let playerYaw = Math.PI;
  let playerSpeed = 0;
  let localScore = 0;
  let lastServerPhase = '';
  let lastEventSeq = -1;
  let lastPunchPress = -10;
  let lastMorphIndex = -1;
  let pendingSyncEvent: RobloxHudState['serverSyncEvent'] = null;
  let doorSlideOffset = 0;
  let toastText: string | null = null;
  let toastTone: RobloxHudState['signalTone'] = 'info';
  let toastUntil = 0;
  let lastElapsed = 0;

  const showBriefToast = (text: string, tone: RobloxHudState['signalTone'], duration = 1.8, elapsedNow = 0) => {
    toastText = text;
    toastTone = tone;
    toastUntil = elapsedNow + duration;
  };

  const resetLocalState = () => {
    playerPos.set(0, 0, 24.5);
    velY = 0;
    grounded = true;
    playerYaw = Math.PI;
    playerSpeed = 0;
    lastMorphIndex = -1;
    setLocalMorphedProp(null);
  };

  const findNearestStaticProp = (x: number, y: number, z: number) => {
    const floorIdx = getHospitalFloorIndexFromY(y);
    let best: { kind: HospitalPropKind; x: number; y: number; z: number; dist: number } | null = null;
    for (const sp of HOSPITAL_STATIC_PROPS) {
      if (sp.floor !== floorIdx) continue;
      const d = Math.hypot(sp.x - x, sp.z - z);
      if (d <= 4.3 && (!best || d < best.dist)) {
        best = { kind: sp.kind, x: sp.x, y: floorHeights[sp.floor], z: sp.z, dist: d };
      }
    }
    if (!best) return null;
    const cat = HOSPITAL_PROP_CATALOG.find((c) => c.kind === best!.kind);
    return cat ? { ...best, label: cat.label, bnLabel: cat.bnLabel } : null;
  };

  return {
    groundHeightAt: (x: number, z: number) => resolveHospitalFloorY(x, z, playerPos.y),

    getPlayerPosition: (out: THREE.Vector3) => out.copy(playerPos),
    getPlayerYaw: () => playerYaw,
    getPlayerSpeed: () => playerSpeed,
    isPlayerGrounded: () => grounded,

    setAvatarConfig: (cfg: RobloxAvatarConfig) => {
      currentAvatar = { ...cfg };
      const wasVisible = playerRig.root.visible;
      playerHolder.remove(playerRig.root);
      playerRig = createRobloxCharacter(currentAvatar);
      playerRig.root.visible = wasVisible;
      playerHolder.add(playerRig.root);
    },

    selectHospitalProp: (kind: HospitalPropKind | null) => {
      if (kind) {
        const idx = HOSPITAL_PROP_CATALOG.findIndex((p) => p.kind === kind);
        if (idx >= 0) lastMorphIndex = idx;
      }
      pendingSyncEvent = {
        actionType: 'morph_prop',
        data: { propKind: kind || 'human' },
      };
      robloxAudio.unlock();
      robloxAudio.playCoin();
    },

    cycleNextHospitalProp: () => {
      const near = findNearestStaticProp(playerPos.x, playerPos.y, playerPos.z);
      let nextKind: HospitalPropKind;
      if (near && near.kind !== currentMorphedKind && lastMorphIndex < 0) {
        nextKind = near.kind;
        const idx = HOSPITAL_PROP_CATALOG.findIndex((p) => p.kind === nextKind);
        if (idx >= 0) lastMorphIndex = idx;
      } else {
        const curIdx = currentMorphedKind
          ? HOSPITAL_PROP_CATALOG.findIndex((p) => p.kind === currentMorphedKind)
          : lastMorphIndex;
        const nextIdx = (curIdx + 1) % HOSPITAL_PROP_CATALOG.length;
        lastMorphIndex = nextIdx;
        nextKind = HOSPITAL_PROP_CATALOG[nextIdx].kind;
      }
      const meta = HOSPITAL_PROP_CATALOG.find((p) => p.kind === nextKind);
      if (meta) {
        showBriefToast(meta.bnLabel, 'green', 1.25, lastElapsed);
      }
      pendingSyncEvent = {
        actionType: 'morph_prop',
        data: { propKind: nextKind },
      };
      robloxAudio.unlock();
      robloxAudio.playCoin();
    },

    reset: () => {
      resetLocalState();
    },

    update: (
      dt: number,
      elapsed: number,
      input: PlayerInputState,
      camYaw: number,
      _camPitch: number,
      isFirstPerson: boolean,
      serverCtx?: ServerWorldContext | null
    ): RobloxHudState => {
      lastElapsed = elapsed;
      const queuedAction = pendingSyncEvent;
      pendingSyncEvent = null;

      const hosp = serverCtx?.phaseData?.hospital as
        | {
            matchPhase: 'waiting' | 'starting' | 'hiding' | 'seeking' | 'ended';
            phaseTimer: number;
            doorOpen: boolean;
            round: number;
            winner: 'hiders' | 'seekers' | null;
            winnerReason: string;
            humanCount: number;
            npcCount: number;
            aliveHiders: number;
            totalHiders: number;
            roles: Record<string, 'hider' | 'seeker'>;
            morphedProps: Record<string, HospitalPropKind | null>;
            propLocked: Record<string, boolean>;
            caughtIds: Record<string, boolean>;
            hiderLives: Record<string, number>;
            panicSpeedUntil: Record<string, number>;
            hunterHp: Record<string, number>;
            stunnedUntil: Record<string, number>;
            radarCooldownUntil: Record<string, number>;
            radarPings: Record<string, { x: number; y: number; z: number; floorNum: number; expiresAt: number } | null>;
            npcs: Array<{
              id: string;
              displayName: string;
              role: 'hider' | 'seeker';
              x: number;
              y: number;
              z: number;
              yaw: number;
              speed: number;
              grounded: boolean;
              morphedProp: HospitalPropKind | null;
              caught: boolean;
              avatarConfig: RobloxAvatarConfig;
            }>;
            lastEvent?: { seq: number; kind: string; text: string } | null;
          }
        | undefined;

      const nowMs = Date.now();
      const selfId = serverCtx?.selfUserId || '';
      const matchPhase = hosp?.matchPhase ?? 'starting';
      const myRole = (selfId && hosp?.roles?.[selfId]) || 'hider';
      const myServerMorph = selfId ? (hosp?.morphedProps?.[selfId] ?? null) : currentMorphedKind;
      const isLocked = Boolean(selfId && hosp?.propLocked?.[selfId]);
      const isCaught = Boolean(selfId && hosp?.caughtIds?.[selfId]);
      const myLives = selfId ? (hosp?.hiderLives?.[selfId] ?? HOSPITAL_MAX_HIDER_LIVES) : HOSPITAL_MAX_HIDER_LIVES;
      const panicking = Boolean(selfId && hosp?.panicSpeedUntil?.[selfId] && nowMs < hosp.panicSpeedUntil[selfId]);
      const myHp = selfId ? (hosp?.hunterHp?.[selfId] ?? 100) : 100;
      const stunnedMs = selfId && hosp?.stunnedUntil?.[selfId] ? Math.max(0, hosp.stunnedUntil[selfId] - nowMs) : 0;
      const scanCooldownSec =
        selfId && hosp?.radarCooldownUntil?.[selfId]
          ? Math.max(0, Math.ceil((hosp.radarCooldownUntil[selfId] - nowMs) / 1000))
          : 0;
      const rawPing = selfId ? hosp?.radarPings?.[selfId] : null;
      const activePing = rawPing && nowMs < rawPing.expiresAt ? rawPing : null;
      const doorOpen = Boolean(hosp?.doorOpen);

      if (hosp && matchPhase !== lastServerPhase) {
        if (matchPhase === 'starting') {
          playerPos.set((Math.random() - 0.5) * 10, 0, 24.5);
          velY = 0;
          setLocalMorphedProp(null);
        } else if (matchPhase === 'hiding') {
          if (myRole === 'hider') {
            playerPos.set((Math.random() - 0.5) * 10, 0, 13.5);
            velY = 0;
            showBriefToast('HIDER · ৩০s লুকাও', 'green', 2.0, elapsed);
          } else {
            playerPos.set((Math.random() - 0.5) * 10, 0, 24.5);
            velY = 0;
            showBriefToast('SEEKER · ৩০s অপেক্ষা', 'red', 2.0, elapsed);
          }
          robloxAudio.playCheckpoint();
        } else if (matchPhase === 'seeking') {
          robloxAudio.playDoorCreak();
        } else if (matchPhase === 'ended') {
          if (hosp.winner === (myRole === 'hider' ? 'hiders' : 'seekers')) {
            robloxAudio.playVictory();
          }
          showBriefToast(hosp.winnerReason || 'রাউন্ড শেষ', 'gold', 3.0, elapsed);
        }
        lastServerPhase = matchPhase;
      }

      if (hosp?.lastEvent && hosp.lastEvent.seq !== lastEventSeq) {
        lastEventSeq = hosp.lastEvent.seq;
        if (hosp.lastEvent.kind === 'hider_caught') {
          robloxAudio.playElimination();
        } else if (hosp.lastEvent.kind === 'hider_revealed') {
          robloxAudio.playLaserScan();
        }
      }

      setLocalMorphedProp(isCaught ? null : myServerMorph);

      const targetSlide = doorOpen ? 4.1 : 0;
      doorSlideOffset += (targetSlide - doorSlideOffset) * Math.min(1, dt * 6.5);
      doorLeftGroup.position.x = -(leafW / 2) - doorSlideOffset;
      doorRightGroup.position.x = leafW / 2 + doorSlideOffset;

      if (doorOpen) {
        beaconMat.color.setHex(0x22c55e);
        beaconMat.emissive.setHex(0x16a34a);
        beaconMat.emissiveIntensity = 1.2;
        emergencyBeacon.color.setHex(0x22c55e);
        emergencyBeacon.intensity = 9;
      } else {
        const pulse = 0.8 + Math.abs(Math.sin(elapsed * 5.2)) * 1.4;
        beaconMat.color.setHex(0xef4444);
        beaconMat.emissive.setHex(0xdc2626);
        beaconMat.emissiveIntensity = pulse;
        emergencyBeacon.color.setHex(0xef4444);
        emergencyBeacon.intensity = 9 + pulse * 5;
      }

      ceilTubeMat.emissiveIntensity = 0.85 + Math.sin(elapsed * 19) * 0.12;
      for (const ft of flickerTubes) {
        ft.visible = Math.sin(elapsed * 13 + ft.position.x) > -0.86;
      }

      // ============ MOVEMENT & 3-FLOOR PHYSICS ============
      const moveAllowed = matchPhase !== 'starting' && matchPhase !== 'ended';
      let moveWorldX = 0;
      let moveWorldZ = 0;
      if (moveAllowed) {
        const forwardX = Math.sin(camYaw);
        const forwardZ = Math.cos(camYaw);
        const rightX = -Math.cos(camYaw);
        const rightZ = Math.sin(camYaw);
        moveWorldX = rightX * input.moveX - forwardX * input.moveZ;
        moveWorldZ = rightZ * input.moveX - forwardZ * input.moveZ;
        const mag = Math.hypot(moveWorldX, moveWorldZ);
        if (mag > 1) {
          moveWorldX /= mag;
          moveWorldZ /= mag;
        }
      }

      const maxSpeed = isCaught
        ? 17.5
        : panicking
        ? 18.8
        : myRole === 'seeker'
        ? input.sprint
          ? 17.2
          : 14.2
        : currentMorphedKind
        ? input.sprint
          ? 15.2
          : 12.2
        : input.sprint
        ? 16.5
        : 13.5;

      const movingMag = Math.hypot(moveWorldX, moveWorldZ);
      const targetSpeed = movingMag * maxSpeed;
      playerSpeed += (targetSpeed - playerSpeed) * Math.min(1, dt * 18);

      if (movingMag > 0.05) {
        playerPos.x += moveWorldX * playerSpeed * dt;
        playerPos.z += moveWorldZ * playerSpeed * dt;
        if (!isLocked) {
          const desiredYaw = Math.atan2(moveWorldX, moveWorldZ);
          playerYaw = smoothRotateYaw(playerYaw, desiredYaw, dt, 14);
        }
      }

      if (input.jumpPressed && grounded && moveAllowed) {
        velY = 11.2;
        grounded = false;
        robloxAudio.playJump();
      }

      velY -= 25 * dt;
      playerPos.y += velY * dt;

      const floorY = resolveHospitalFloorY(playerPos.x, playerPos.z, playerPos.y);
      if (playerPos.y <= floorY) {
        playerPos.y = floorY;
        velY = 0;
        grounded = true;
      } else {
        grounded = false;
      }

      const isSeekerLocked =
        myRole === 'seeker' && (matchPhase === 'hiding' || matchPhase === 'starting' || matchPhase === 'waiting');
      const keepHiderOutside = myRole === 'hider' && matchPhase === 'hiding' && !isInsideHoldingRoom(playerPos.x, playerPos.z);
      resolveHospitalCollisions(playerPos, 0.65, {
        isSeekerLockedInHolding: isSeekerLocked,
        preventReentryHolding: keepHiderOutside,
      });

      playerHolder.position.copy(playerPos);
      playerHolder.rotation.y = playerYaw;

      const swingBoost = elapsed < punchVfxUntil ? 0.65 : 0;
      if (isCaught) {
        playerRig.root.visible = false;
        if (morphedPropMesh) morphedPropMesh.visible = false;
      } else if (currentMorphedKind && morphedPropMesh) {
        playerRig.root.visible = false;
        morphedPropMesh.visible = !isFirstPerson;
      } else {
        playerRig.root.visible = !isFirstPerson;
        playerRig.setFirstPersonHidden(isFirstPerson);
        animateRobloxCharacter(playerRig, playerSpeed, grounded, elapsed, swingBoost);
      }

      flashlight.position.set(playerPos.x, playerPos.y + 2.45, playerPos.z);
      flashlight.target.position.set(
        playerPos.x + Math.sin(camYaw) * 10,
        playerPos.y + 1.15,
        playerPos.z + Math.cos(camYaw) * 10
      );
      flashlight.intensity = myRole === 'seeker' ? 54 : 24;

      const nearestProp =
        myRole === 'hider' && !isCaught
          ? findNearestStaticProp(playerPos.x, playerPos.y, playerPos.z)
          : null;

      if (nearestProp && (matchPhase === 'hiding' || matchPhase === 'seeking')) {
        targetRing.visible = true;
        targetRing.position.set(nearestProp.x, nearestProp.y + 0.06, nearestProp.z);
        const s = 1 + Math.sin(elapsed * 5) * 0.08;
        targetRing.scale.set(s, s, 1);
      } else {
        targetRing.visible = false;
      }

      // Action Handling
      let outgoingSync: RobloxHudState['serverSyncEvent'] = queuedAction;

      if (!outgoingSync && input.actionPressed && !isCaught) {
        if (myRole === 'hider' && (matchPhase === 'hiding' || matchPhase === 'seeking')) {
          let chosenKind: HospitalPropKind;
          if (nearestProp && nearestProp.kind !== currentMorphedKind) {
            chosenKind = nearestProp.kind;
            const idx = HOSPITAL_PROP_CATALOG.findIndex((p) => p.kind === chosenKind);
            if (idx >= 0) lastMorphIndex = idx;
          } else {
            const curIdx = currentMorphedKind
              ? HOSPITAL_PROP_CATALOG.findIndex((p) => p.kind === currentMorphedKind)
              : lastMorphIndex;
            const nextIdx = (curIdx + 1) % HOSPITAL_PROP_CATALOG.length;
            lastMorphIndex = nextIdx;
            chosenKind = HOSPITAL_PROP_CATALOG[nextIdx].kind;
          }
          const meta = HOSPITAL_PROP_CATALOG.find((p) => p.kind === chosenKind);
          if (meta) showBriefToast(meta.bnLabel, 'green', 1.25, elapsed);
          outgoingSync = {
            actionType: 'morph_prop',
            data: { propKind: chosenKind },
          };
          robloxAudio.unlock();
          robloxAudio.playCoin();
        } else if (myRole === 'seeker' && matchPhase === 'seeking' && stunnedMs <= 0) {
          if (elapsed - lastPunchPress > 0.9) {
            lastPunchPress = elapsed;
            punchVfxUntil = elapsed + 0.35;
            punchRing.visible = true;
            punchRing.position.set(
              playerPos.x + Math.sin(camYaw) * 1.5,
              playerPos.y + 0.1,
              playerPos.z + Math.cos(camYaw) * 1.5
            );
            robloxAudio.unlock();
            robloxAudio.playClick();
            outgoingSync = {
              actionType: 'seeker_punch',
              data: {
                aimX: playerPos.x + Math.sin(camYaw) * 2.4,
                aimY: playerPos.y,
                aimZ: playerPos.z + Math.cos(camYaw) * 2.4,
              },
            };
          }
        }
      }

      if (!outgoingSync && input.secondaryPressed && !isCaught) {
        if (myRole === 'seeker' && matchPhase === 'seeking' && scanCooldownSec <= 0) {
          robloxAudio.unlock();
          robloxAudio.playLaserScan();
          outgoingSync = {
            actionType: 'seeker_radar_scan',
            data: {},
          };
        } else if (myRole === 'hider' && currentMorphedKind) {
          outgoingSync = {
            actionType: 'morph_prop',
            data: { propKind: 'human' },
          };
          robloxAudio.unlock();
          robloxAudio.playClick();
        }
      }

      if (punchRing.visible) {
        if (elapsed > punchVfxUntil) {
          punchRing.visible = false;
        } else {
          const p = 1 - (punchVfxUntil - elapsed) / 0.35;
          punchRing.scale.setScalar(0.35 + p * 0.95);
          punchRingMat.opacity = 0.85 * (1 - p);
        }
      }

      // 3D Directional Radar Arrow & Pillar Beacon for Seeker 30s Building Scan
      let scanTargetHud: { x: number; y: number; z: number; floorNum: number; dist: number } | null = null;
      if (myRole === 'seeker' && activePing && matchPhase === 'seeking') {
        const dx = activePing.x - playerPos.x;
        const dy = activePing.y - playerPos.y;
        const dz = activePing.z - playerPos.z;
        const dist = Math.round(Math.hypot(dx, dy, dz));
        scanTargetHud = {
          x: activePing.x,
          y: activePing.y,
          z: activePing.z,
          floorNum: activePing.floorNum,
          dist,
        };

        radarArrowGroup.visible = true;
        radarArrowGroup.position.set(
          playerPos.x + Math.sin(camYaw) * 1.9,
          playerPos.y + 3.25 + Math.sin(elapsed * 6) * 0.14,
          playerPos.z + Math.cos(camYaw) * 1.9
        );
        radarArrowGroup.lookAt(activePing.x, activePing.y + 1.5, activePing.z);

        radarBeacon.visible = true;
        radarBeacon.position.set(activePing.x, activePing.y + 3.2, activePing.z);
        radarBeaconMat.opacity = 0.32 + Math.abs(Math.sin(elapsed * 5)) * 0.28;
      } else {
        radarArrowGroup.visible = false;
        radarBeacon.visible = false;
      }

      // Sync AI NPCs
      const serverNpcs = hosp?.npcs || [];
      const activeNpcIds = new Set(serverNpcs.map((n) => n.id));
      for (const [id, ent] of npcMap.entries()) {
        if (!activeNpcIds.has(id)) {
          root.remove(ent.rig.root);
          if (ent.propGroup) root.remove(ent.propGroup);
          npcMap.delete(id);
        }
      }

      for (const n of serverNpcs) {
        let ent = npcMap.get(n.id);
        const av = n.avatarConfig;
        const avKey = `${n.displayName}_${av.shirtHex}_${av.hatStyle}`;
        if (!ent) {
          const rig = createRobloxCharacter({
            ...av,
            displayName: n.displayName,
          });
          rig.root.position.set(n.x, n.y, n.z);
          rig.root.rotation.y = n.yaw;
          root.add(rig.root);
          ent = {
            id: n.id,
            avatarKey: avKey,
            rig,
            morphedKind: null,
            propGroup: null,
            curX: n.x,
            curY: n.y,
            curZ: n.z,
            curYaw: n.yaw,
          };
          npcMap.set(n.id, ent);
        }

        const blend = 1 - Math.exp(-10 * dt);
        ent.curX += (n.x - ent.curX) * blend;
        ent.curY += (n.y - ent.curY) * blend;
        ent.curZ += (n.z - ent.curZ) * blend;
        ent.curYaw = smoothRotateYaw(ent.curYaw, n.yaw, dt, 12);

        if (n.caught) {
          ent.rig.root.visible = false;
          if (ent.propGroup) ent.propGroup.visible = false;
        } else if (n.morphedProp) {
          if (ent.morphedKind !== n.morphedProp || !ent.propGroup) {
            if (ent.propGroup) root.remove(ent.propGroup);
            ent.propGroup = buildHospitalPropMesh(n.morphedProp, mats, !isSoftwareGl);
            root.add(ent.propGroup);
            ent.morphedKind = n.morphedProp;
          }
          ent.rig.root.visible = false;
          ent.propGroup.visible = true;
          ent.propGroup.position.set(ent.curX, ent.curY, ent.curZ);
          ent.propGroup.rotation.y = ent.curYaw;
        } else {
          if (ent.propGroup) ent.propGroup.visible = false;
          ent.rig.root.visible = true;
          ent.rig.root.position.set(ent.curX, ent.curY, ent.curZ);
          ent.rig.root.rotation.y = ent.curYaw;
          animateRobloxCharacter(ent.rig, n.speed, n.grounded, elapsed, 0);
        }
      }

      if (typeof serverCtx?.selfScore === 'number') {
        localScore = Math.max(localScore, serverCtx.selfScore);
      }
      if (myRole === 'hider' && matchPhase === 'seeking' && !isCaught) {
        localScore = Math.max(localScore, Math.round(elapsed * 2));
      }

      const floorNum = getHospitalFloorIndexFromY(playerPos.y) + 1;
      const activeSignal = elapsed < toastUntil ? toastText : null;

      return {
        worldTitle: 'HORROR HOSPITAL',
        stageLabel: '',
        timerSec: hosp?.phaseTimer ?? null,
        score: localScore,
        scoreLabel: myRole === 'seeker' ? 'PTS' : 'SURVIVAL',
        lives: myRole === 'hider' ? (isCaught ? 0 : myLives) : Math.max(0, Math.ceil(myHp / 25)),
        maxLives: myRole === 'hider' ? HOSPITAL_MAX_HIDER_LIVES : 4,
        phase: 'playing',
        signalText: activeSignal,
        signalTone: toastTone,
        actionLabel: null,
        secondaryActionLabel: null,
        canSwitchStage: false,
        hospitalHud: {
          matchPhase,
          role: myRole,
          doorOpen,
          morphedProp: currentMorphedKind,
          nearestProp: nearestProp
            ? { kind: nearestProp.kind, label: nearestProp.label, bnLabel: nearestProp.bnLabel }
            : null,
          propLocked: isLocked,
          caught: isCaught,
          lives: isCaught ? 0 : myLives,
          maxLives: HOSPITAL_MAX_HIDER_LIVES,
          panicking,
          hunterHp: myHp,
          stunnedSec: Math.ceil(stunnedMs / 1000),
          scanCooldownSec,
          scanTarget: scanTargetHud,
          aliveHiders: hosp?.aliveHiders ?? 4,
          totalHiders: hosp?.totalHiders ?? 4,
          humanCount: hosp?.humanCount ?? 1,
          npcCount: hosp?.npcCount ?? 7,
          floorNum,
          winner: hosp?.winner ?? null,
          winnerReason: hosp?.winnerReason ?? '',
          round: hosp?.round ?? 1,
        },
        serverSyncEvent: outgoingSync,
      };
    },

    dispose: () => {
      scene.remove(root);
      mats.dispose();
      ceilTubeMat.dispose();
      tubeGeom.dispose();
      beaconMat.dispose();
      targetRingMat.dispose();
      punchRingMat.dispose();
      radarArrowMat.dispose();
      radarBeaconMat.dispose();
      npcMap.clear();
    },
  };
}
