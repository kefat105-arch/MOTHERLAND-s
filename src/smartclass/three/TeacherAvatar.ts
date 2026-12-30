import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { StagePosture, StageZone, TeacherMood } from '../types';
import type { InkCursor } from './SmartBoardCanvas';

export interface LipSyncLevels {
  energy: number;
  aa: number;
  ee: number;
  oo: number;
  closed: number;
  rms?: number;
  low?: number;
  mid?: number;
  high?: number;
  isSpeaking?: boolean;
}

interface MorphMeshRef {
  mesh: THREE.Mesh;
  dict: Record<string, number>;
}

interface OriginalOutfitTexRef {
  material: THREE.MeshStandardMaterial;
  originalMap: THREE.Texture | null;
  generatedMap: THREE.CanvasTexture | null;
}

function damp(cur: number, target: number, lambda: number, dt: number): number {
  return cur + (target - cur) * (1 - Math.exp(-lambda * Math.min(dt, 0.1)));
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

// Pre-allocated scratch math helpers (zero per-frame GC allocations inside update loop)
const _vS = new THREE.Vector3();
const _vE = new THREE.Vector3();
const _vW = new THREE.Vector3();
const _dirTarget = new THREE.Vector3();
const _toPole = new THREE.Vector3();
const _orthoPole = new THREE.Vector3();
const _elbowIdeal = new THREE.Vector3();
const _curDir = new THREE.Vector3();
const _desDir = new THREE.Vector3();
const _targetR = new THREE.Vector3();
const _targetL = new THREE.Vector3();
const _poleR = new THREE.Vector3();
const _poleL = new THREE.Vector3();
const _hipsPos = new THREE.Vector3();
const _qParentWorld = new THREE.Quaternion();
const _qBoneWorld = new THREE.Quaternion();
const _qSwing = new THREE.Quaternion();
const _qNewWorld = new THREE.Quaternion();
const _qDelta = new THREE.Quaternion();
const _eulerTmp = new THREE.Euler(0, 0, 0, 'YXZ');

export class TeacherAvatar {
  public readonly root = new THREE.Group();
  private modelGroup: THREE.Group | null = null;
  private stylusGroup: THREE.Group | null = null;
  private stylusTipMat: THREE.MeshStandardMaterial | null = null;
  private morphMeshes: MorphMeshRef[] = [];
  private outfitTextures: OriginalOutfitTexRef[] = [];
  private currentOutfitColor = 0x7c1d3d;

  private bones: Record<string, THREE.Bone> = {};
  private restQuat: Record<string, THREE.Quaternion> = {};
  private restPos: Record<string, THREE.Vector3> = {};

  // Stage & choreography
  private startupElapsed = 0;
  private isStartupDone = false;
  private targetZone: StageZone = 'center';
  private targetPosture: StagePosture = 'stand';
  private presentationActive = false;
  private presentationSide: 'left' | 'right' = 'left';
  private viewportAspect = 1.77;
  private writeHoldTimer = 0;

  // Mood & anger (0..100)
  private mood: TeacherMood = 'explaining';
  private angerLevel = 0;

  // Real-time lip sync, blinking, walking & eye saccades
  private lip: LipSyncLevels = { energy: 0, aa: 0, ee: 0, oo: 0, closed: 1 };
  private smoothLipEnergy = 0;
  private blinkTimer = 2.2;
  private blinkProgress = 0;
  private glanceTimer = 0;
  private saccadeTimer = 1.4;
  private eyeLookX = 0;
  private eyeLookY = 0;
  private idleTime = 0;
  private walkCycle = 0;
  private strideBlend = 0;

  // Damped pose state
  private curPosX = -0.02;
  private curPosY = 0;
  private curPosZ = -0.18;
  private curYaw = 0;
  private curHeadYaw = 0;
  private curHeadPitch = 0;
  private curHeadRoll = 0;
  private curSpineYaw = 0;
  private curSpinePitch = 0;

  // Smoothed 3D world IK hand targets
  private curRightHandWorld = new THREE.Vector3(0.24, 1.06, -0.28);
  private curLeftHandWorld = new THREE.Vector3(-0.24, 1.04, -0.30);
  private curPenEmissive = 1.2;

  private loader = new GLTFLoader();

  public async loadFromUrl(url: string, options: { glasses?: boolean; outfitColor?: number } = {}): Promise<void> {
    const gltf = await this.loader.loadAsync(url);
    this.mountLoadedScene(gltf.scene, options);
  }

  public async loadFromArrayBuffer(
    buffer: ArrayBuffer,
    options: { glasses?: boolean; outfitColor?: number } = {}
  ): Promise<void> {
    const gltf = await new Promise<any>((resolve, reject) => {
      this.loader.parse(buffer, '', resolve, reject);
    });
    this.mountLoadedScene(gltf.scene, options);
  }

  private mountLoadedScene(sceneRoot: THREE.Group, options: { glasses?: boolean; outfitColor?: number }): void {
    this.disposeCurrentModel();

    sceneRoot.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(sceneRoot);
    const rawH = Math.max(0.2, box.max.y - box.min.y);
    const normScale = 1.66 / rawH;
    sceneRoot.scale.setScalar(normScale);

    sceneRoot.updateMatrixWorld(true);
    const scaledBox = new THREE.Box3().setFromObject(sceneRoot);
    const cx = (scaledBox.min.x + scaledBox.max.x) / 2;
    const cz = (scaledBox.min.z + scaledBox.max.z) / 2;
    sceneRoot.position.set(-cx, -scaledBox.min.y, -cz);

    const wrapper = new THREE.Group();
    wrapper.add(sceneRoot);
    this.modelGroup = wrapper;
    this.root.add(wrapper);

    this.bones = {};
    this.restQuat = {};
    this.restPos = {};
    this.morphMeshes = [];
    this.outfitTextures = [];

    sceneRoot.traverse((obj) => {
      if ((obj as THREE.Bone).isBone) {
        const b = obj as THREE.Bone;
        const cleanName = b.name.replace(/^mixamorig:?/i, '');
        this.bones[cleanName] = b;
        this.bones[b.name] = b;
        b.rotation.order = 'YXZ';
        this.restQuat[cleanName] = b.quaternion.clone();
        this.restPos[cleanName] = b.position.clone();
      }
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.frustumCulled = false;
        const lowerName = (mesh.name || '').toLowerCase();

        if (lowerName.includes('glass')) {
          mesh.visible = options.glasses !== false;
        }

        // Collect separate dress meshes (top + bottom/skirt/coat/blazer) for vivid lossless recoloring
        const isDressPart =
          (lowerName.includes('outfit_top') ||
            lowerName.includes('outfit_bottom') ||
            lowerName.includes('coat') ||
            lowerName.includes('blazer') ||
            lowerName.includes('dress') ||
            lowerName.includes('skirt')) &&
          !lowerName.includes('footwear');

        if (isDressPart) {
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          mats.forEach((m) => {
            if (m && (m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
              const std = m as THREE.MeshStandardMaterial;
              this.outfitTextures.push({
                material: std,
                originalMap: std.map || null,
                generatedMap: null,
              });
            }
          });
        }

        if (mesh.morphTargetDictionary && mesh.morphTargetInfluences) {
          this.morphMeshes.push({
            mesh,
            dict: mesh.morphTargetDictionary,
          });
        }
      }
    });

    if (options.outfitColor) {
      this.setOutfitColor(options.outfitColor);
    }

    // Attach realistic world-scale Smartboard Stylus Pen to right hand
    this.attachStylusToRightHand();

    // Reset startup greeting posture -> smooth walk-back to stage
    this.startupElapsed = 0;
    this.isStartupDone = false;
    this.curPosX = -0.02;
    this.curPosY = 0;
    this.curPosZ = -0.18;
    this.curYaw = 0;
    this.curRightHandWorld.set(0.22, 1.05, -0.06);
    this.curLeftHandWorld.set(-0.22, 1.02, -0.08);
    this.root.position.set(this.curPosX, this.curPosY, this.curPosZ);
  }

  /**
   * Dynamically recolors top & bottom outfit meshes cleanly into the selected color
   * while preserving natural cloth shadows, seams, and folds (never turning maroon into mud).
   */
  public setOutfitColor(colorHex: number): void {
    this.currentOutfitColor = colorHex;
    const targetColor = new THREE.Color(colorHex);
    const tr = targetColor.r;
    const tg = targetColor.g;
    const tb = targetColor.b;

    for (const ref of this.outfitTextures) {
      const { material, originalMap } = ref;
      if (ref.generatedMap) {
        ref.generatedMap.dispose();
        ref.generatedMap = null;
      }

      if (originalMap && originalMap.image) {
        try {
          const img = originalMap.image as HTMLImageElement | HTMLCanvasElement | ImageBitmap;
          const srcW = (img as any).width || 512;
          const srcH = (img as any).height || 512;
          const w = Math.min(512, Math.max(64, srcW));
          const h = Math.min(512, Math.max(64, srcH));

          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img as CanvasImageSource, 0, 0, w, h);
            const imgData = ctx.getImageData(0, 0, w, h);
            const data = imgData.data;

            for (let i = 0; i < data.length; i += 4) {
              const a = data[i + 3];
              if (a < 8) continue;
              const r = data[i];
              const g = data[i + 1];
              const b = data[i + 2];
              const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;

              // Preserve folds & shading while lifting dark navy texture up to clean mid-tone
              // so colors like 0x7c1d3d (maroon) shine vividly without muddy black crush
              const shade = clamp(0.48 + Math.pow(lum, 0.52) * 0.82, 0.46, 1.24);
              data[i] = Math.min(255, Math.round(tr * 255 * shade));
              data[i + 1] = Math.min(255, Math.round(tg * 255 * shade));
              data[i + 2] = Math.min(255, Math.round(tb * 255 * shade));
            }

            ctx.putImageData(imgData, 0, 0);
            const tintedTex = new THREE.CanvasTexture(canvas);
            tintedTex.colorSpace = THREE.SRGBColorSpace;
            tintedTex.flipY = originalMap.flipY;
            tintedTex.needsUpdate = true;
            ref.generatedMap = tintedTex;
            material.map = tintedTex;
            material.color.setHex(0xffffff);
            material.roughness = 0.72;
            material.metalness = 0.04;
            material.needsUpdate = true;
            continue;
          }
        } catch {
          // Fallback to direct scalar tint below
        }
      }

      material.color.setHex(colorHex);
      material.needsUpdate = true;
    }
  }

  public getOutfitColor(): number {
    return this.currentOutfitColor;
  }

  private attachStylusToRightHand(): void {
    const rightHand = this.findBone('RightHand', 'mixamorig:RightHand');
    if (!rightHand) return;

    rightHand.updateWorldMatrix(true, false);
    const worldScale = new THREE.Vector3(1, 1, 1);
    rightHand.getWorldScale(worldScale);
    const invScale = 1 / Math.max(0.0002, worldScale.x);

    // Find hand landmark proportions inside RightHand local space
    const middle1 = this.findBone('RightHandMiddle1', 'mixamorig:RightHandMiddle1');
    const thumb1 = this.findBone('RightHandThumb1', 'mixamorig:RightHandThumb1');
    const index1 = this.findBone('RightHandIndex1', 'mixamorig:RightHandIndex1');

    const pen = new THREE.Group();
    pen.scale.setScalar(invScale);

    // Main anodized aluminum/titanium stylus barrel (~16.5cm real world length)
    const shaftGeo = new THREE.CylinderGeometry(0.0068, 0.0052, 0.165, 16);
    const shaftMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.25,
      metalness: 0.82,
    });
    const shaft = new THREE.Mesh(shaftGeo, shaftMat);
    shaft.position.set(0, 0.082, 0);
    pen.add(shaft);

    // Metallic champagne-gold grip collar
    const collarGeo = new THREE.CylinderGeometry(0.0074, 0.0074, 0.022, 16);
    const collarMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      roughness: 0.22,
      metalness: 0.9,
    });
    const collar = new THREE.Mesh(collarGeo, collarMat);
    collar.position.set(0, 0.125, 0);
    pen.add(collar);

    // Chrome top cap & pocket clip
    const capGeo = new THREE.CylinderGeometry(0.0064, 0.0068, 0.016, 14);
    const cap = new THREE.Mesh(capGeo, collarMat);
    cap.position.set(0, 0.002, 0);
    pen.add(cap);

    // Glowing cyan/emerald Smartboard laser nib + luminous halo
    const tipGeo = new THREE.ConeGeometry(0.0056, 0.028, 16);
    const tipMat = new THREE.MeshStandardMaterial({
      color: 0x67e8f9,
      emissive: 0x22d3ee,
      emissiveIntensity: 1.5,
      roughness: 0.18,
    });
    this.stylusTipMat = tipMat;
    const tip = new THREE.Mesh(tipGeo, tipMat);
    tip.position.set(0, 0.178, 0);
    pen.add(tip);

    const glowOrbGeo = new THREE.SphereGeometry(0.0075, 12, 12);
    const glowOrb = new THREE.Mesh(glowOrbGeo, tipMat);
    glowOrb.position.set(0, 0.192, 0);
    pen.add(glowOrb);

    // Anchor cleanly between thumb & index finger pinch in local hand coordinates
    if (thumb1 && index1 && middle1) {
      const pinchLocal = thumb1.position.clone().lerp(index1.position, 0.56);
      const handLen = middle1.position.length();
      pen.position.set(pinchLocal.x * 0.92, pinchLocal.y * 0.86, pinchLocal.z + handLen * 0.18);
    } else {
      pen.position.set(0.016 * invScale, 0.052 * invScale, 0.022 * invScale);
    }
    // Orient nib outward along index-thumb writing axis
    pen.rotation.set(Math.PI * 0.42, 0.1, -0.28);
    pen.visible = true;

    rightHand.add(pen);
    this.stylusGroup = pen;
  }

  private findBone(...names: string[]): THREE.Bone | null {
    for (const n of names) {
      if (this.bones[n]) return this.bones[n];
    }
    return null;
  }

  private applyRelativeEuler(bone: THREE.Bone | null, cleanName: string, dx: number, dy: number, dz: number): void {
    if (!bone) return;
    const rq = this.restQuat[cleanName];
    if (!rq) return;
    _eulerTmp.set(dx, dy, dz, 'YXZ');
    _qDelta.setFromEuler(_eulerTmp);
    bone.quaternion.copy(rq).multiply(_qDelta);
  }

  /**
   * True world-space Two-Bone Analytical IK Solver (Shoulder -> ForeArm -> Hand)
   * Resets to bind pose, then swings UpperArm and ForeArm in world space so the
   * wrist reliably reaches `targetWorldPos` while keeping the elbow at `poleWorldPos`.
   */
  private solveArmIK(isRight: boolean, targetWorldPos: THREE.Vector3, poleWorldPos: THREE.Vector3, weight = 1): void {
    const armKey = isRight ? 'RightArm' : 'LeftArm';
    const foreKey = isRight ? 'RightForeArm' : 'LeftForeArm';
    const handKey = isRight ? 'RightHand' : 'LeftHand';

    const arm = this.findBone(armKey, `mixamorig:${armKey}`);
    const foreArm = this.findBone(foreKey, `mixamorig:${foreKey}`);
    const hand = this.findBone(handKey, `mixamorig:${handKey}`);
    if (!arm || !foreArm || !hand || !arm.parent) return;

    const restArm = this.restQuat[armKey];
    const restFore = this.restQuat[foreKey];
    if (!restArm || !restFore) return;

    arm.quaternion.copy(restArm);
    foreArm.quaternion.copy(restFore);
    arm.parent.updateWorldMatrix(true, true);

    arm.getWorldPosition(_vS);
    foreArm.getWorldPosition(_vE);
    hand.getWorldPosition(_vW);

    const l1 = Math.max(0.12, _vS.distanceTo(_vE));
    const l2 = Math.max(0.12, _vE.distanceTo(_vW));

    _dirTarget.subVectors(targetWorldPos, _vS);
    const rawDist = _dirTarget.length();
    if (rawDist < 0.001) return;
    _dirTarget.divideScalar(rawDist);

    const maxReach = (l1 + l2) * 0.965;
    const minReach = Math.max(0.08, Math.abs(l1 - l2) + 0.04);
    const d = clamp(rawDist, minReach, maxReach);

    // Law of cosines for upper arm angle
    const cosAngle = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -0.99, 0.99);
    const sinAngle = Math.sqrt(Math.max(0, 1 - cosAngle * cosAngle));

    _toPole.subVectors(poleWorldPos, _vS);
    _orthoPole.copy(_toPole).addScaledVector(_dirTarget, -_toPole.dot(_dirTarget));
    if (_orthoPole.lengthSq() < 1e-5) {
      _orthoPole.set(isRight ? 1 : -1, -0.5, -0.2);
    }
    _orthoPole.normalize();

    _elbowIdeal
      .copy(_vS)
      .addScaledVector(_dirTarget, cosAngle * l1)
      .addScaledVector(_orthoPole, sinAngle * l1);

    // 1. Swing UpperArm toward ideal elbow position
    _curDir.subVectors(_vE, _vS).normalize();
    _desDir.subVectors(_elbowIdeal, _vS).normalize();
    _qSwing.setFromUnitVectors(_curDir, _desDir);

    arm.parent.getWorldQuaternion(_qParentWorld);
    arm.getWorldQuaternion(_qBoneWorld);
    _qNewWorld.multiplyQuaternions(_qSwing, _qBoneWorld);
    _qDelta.copy(_qParentWorld).invert().multiply(_qNewWorld);
    arm.quaternion.slerpQuaternions(restArm, _qDelta, clamp(weight, 0, 1));
    arm.updateWorldMatrix(true, true);

    // 2. Swing ForeArm so Hand points toward targetWorldPos
    foreArm.getWorldPosition(_vE);
    hand.getWorldPosition(_vW);
    _curDir.subVectors(_vW, _vE).normalize();
    _desDir.subVectors(targetWorldPos, _vE).normalize();
    _qSwing.setFromUnitVectors(_curDir, _desDir);

    arm.getWorldQuaternion(_qParentWorld);
    foreArm.getWorldQuaternion(_qBoneWorld);
    _qNewWorld.multiplyQuaternions(_qSwing, _qBoneWorld);
    _qDelta.copy(_qParentWorld).invert().multiply(_qNewWorld);
    foreArm.quaternion.slerpQuaternions(restFore, _qDelta, clamp(weight, 0, 1));
    foreArm.updateWorldMatrix(true, true);
  }

  public setStageCommand(zone?: StageZone, posture?: StagePosture): void {
    if (zone) this.targetZone = zone;
    if (posture) this.targetPosture = posture;
  }

  public setPresentationMode(active: boolean, side: 'left' | 'right' = 'left'): void {
    this.presentationActive = active;
    this.presentationSide = side;
  }

  public setViewportAspect(aspect: number): void {
    if (Number.isFinite(aspect) && aspect > 0.3) {
      this.viewportAspect = aspect;
    }
  }

  public updateMood(mood: TeacherMood, angerLevel: number): void {
    this.mood = mood;
    this.angerLevel = clamp(angerLevel, 0, 100);
  }

  public setLipSync(levels: LipSyncLevels): void {
    this.lip = levels;
  }

  private applyPenGripFingers(isWriting: boolean): void {
    const thumbCurl = isWriting ? 0.58 : 0.42;
    const indexCurl = isWriting ? 0.85 : 0.65;
    const middleCurl = isWriting ? 1.05 : 0.85;
    const ringCurl = isWriting ? 1.18 : 0.96;

    // Right hand grips the glowing Smartboard stylus naturally
    this.applyRelativeEuler(this.findBone('RightHandThumb1', 'mixamorig:RightHandThumb1'), 'RightHandThumb1', 0.25, 0.15, -thumbCurl * 0.55);
    this.applyRelativeEuler(this.findBone('RightHandThumb2', 'mixamorig:RightHandThumb2'), 'RightHandThumb2', 0.2, 0, -thumbCurl * 0.45);
    this.applyRelativeEuler(this.findBone('RightHandThumb3', 'mixamorig:RightHandThumb3'), 'RightHandThumb3', 0.18, 0, -thumbCurl * 0.35);

    this.applyRelativeEuler(this.findBone('RightHandIndex1', 'mixamorig:RightHandIndex1'), 'RightHandIndex1', indexCurl * 0.55, 0, 0);
    this.applyRelativeEuler(this.findBone('RightHandIndex2', 'mixamorig:RightHandIndex2'), 'RightHandIndex2', indexCurl * 0.72, 0, 0);
    this.applyRelativeEuler(this.findBone('RightHandIndex3', 'mixamorig:RightHandIndex3'), 'RightHandIndex3', indexCurl * 0.55, 0, 0);

    for (const prefix of ['RightHandMiddle', 'RightHandRing', 'RightHandPinky']) {
      this.applyRelativeEuler(this.findBone(`${prefix}1`, `mixamorig:${prefix}1`), `${prefix}1`, middleCurl * 0.6, 0, 0);
      this.applyRelativeEuler(this.findBone(`${prefix}2`, `mixamorig:${prefix}2`), `${prefix}2`, ringCurl * 0.7, 0, 0);
      this.applyRelativeEuler(this.findBone(`${prefix}3`, `mixamorig:${prefix}3`), `${prefix}3`, ringCurl * 0.5, 0, 0);
    }

    // Left hand natural relaxed open finger poise (never stiff flat)
    const lCurl = 0.22 + Math.sin(this.idleTime * 2.1) * 0.06;
    for (const prefix of ['LeftHandIndex', 'LeftHandMiddle', 'LeftHandRing', 'LeftHandPinky']) {
      this.applyRelativeEuler(this.findBone(`${prefix}1`, `mixamorig:${prefix}1`), `${prefix}1`, lCurl * 0.7, 0, 0);
      this.applyRelativeEuler(this.findBone(`${prefix}2`, `mixamorig:${prefix}2`), `${prefix}2`, lCurl * 0.85, 0, 0);
    }
  }

  public update(dt: number, inkCursor: InkCursor): void {
    if (!this.modelGroup) return;
    const stepDt = Math.min(dt, 0.05);
    this.idleTime += stepDt;

    if (inkCursor.active) {
      this.writeHoldTimer = 0.85;
    } else if (this.writeHoldTimer > 0) {
      this.writeHoldTimer = Math.max(0, this.writeHoldTimer - stepDt);
    }
    const isBoardWriting = inkCursor.active || this.writeHoldTimer > 0;
    const isSpeaking = Boolean(this.lip.isSpeaking) || this.lip.energy > 0.05;
    this.smoothLipEnergy = damp(this.smoothLipEnergy, this.lip.energy, 18, stepDt);

    // -----------------------------------------------------------------------
    // 1. Stage Position, Walking Locomotion & Board-Writing Approach
    // -----------------------------------------------------------------------
    let targetX = 0;
    let targetZ = -0.46;
    let targetYaw = 0;

    if (!this.isStartupDone) {
      this.startupElapsed += stepDt;
      if (this.startupElapsed < 0.9) {
        targetX = -0.02;
        targetZ = -0.18;
      } else if (this.startupElapsed < 2.2) {
        targetX = 0;
        targetZ = -0.46;
      } else {
        this.isStartupDone = true;
      }
    }

    if (this.isStartupDone) {
      if (this.presentationActive) {
        const cornerX = clamp(this.viewportAspect * 0.36, 0.34, 0.65);
        targetX = this.presentationSide === 'left' ? -cornerX : cornerX;
        targetZ = -0.52;
        targetYaw = this.presentationSide === 'left' ? 0.56 : -0.56;
      } else if (isBoardWriting) {
        // Walk up right beside the active writing stroke and turn 3/4 toward board so stylus physically touches/traces it!
        const writeOnRightCol = inkCursor.xNorm > 0.12;
        const boardX = clamp(inkCursor.xNorm * 0.65, -0.58, 0.58);
        targetX = clamp(boardX + (writeOnRightCol ? -0.32 : 0.34), -0.56, 0.56);
        targetZ = -0.78;
        targetYaw = writeOnRightCol ? 1.1 : -1.15;
      } else {
        const zoneMap: Record<StageZone, number> = {
          edge_left: -0.48,
          left: -0.26,
          center: 0,
          right: 0.26,
          edge_right: 0.48,
        };
        targetX = zoneMap[this.targetZone] ?? 0;
        targetZ = -0.46;
        targetYaw = targetX === 0 ? 0 : targetX < 0 ? 0.22 : -0.22;
      }
    }

    const prevX = this.curPosX;
    const prevZ = this.curPosZ;
    this.curPosX = damp(this.curPosX, targetX, isBoardWriting ? 3.2 : 2.8, stepDt);
    this.curPosZ = damp(this.curPosZ, targetZ, isBoardWriting ? 3.2 : 2.8, stepDt);
    this.curYaw = damp(this.curYaw, targetYaw, 3.6, stepDt);

    const vx = (this.curPosX - prevX) / Math.max(stepDt, 0.004);
    const vz = (this.curPosZ - prevZ) / Math.max(stepDt, 0.004);
    const moveSpeed = Math.hypot(vx, vz);

    const strideTarget = clamp(moveSpeed * 2.2, 0, 1);
    this.strideBlend = damp(this.strideBlend, strideTarget, 8, stepDt);
    if (this.strideBlend > 0.03) {
      this.walkCycle += stepDt * (5.2 + moveSpeed * 6.5);
    }

    const crouchY = this.targetPosture === 'crouch' ? -0.22 : 0;
    const walkBob = Math.abs(Math.sin(this.walkCycle)) * 0.024 * this.strideBlend;
    const targetY = crouchY + walkBob;
    this.curPosY = damp(this.curPosY, targetY, 6.5, stepDt);

    this.root.position.set(this.curPosX, this.curPosY, this.curPosZ);
    this.root.rotation.y = this.curYaw;

    // -----------------------------------------------------------------------
    // 2. Full-Body Lower Limb Walking Gait & Hip Weight Shift
    // -----------------------------------------------------------------------
    const weightShift = Math.sin(this.idleTime * 0.9) * 0.02 * (1 - this.strideBlend);
    const legSwing = Math.sin(this.walkCycle) * 0.34 * this.strideBlend;
    const lKneeFlex = Math.max(0, -Math.sin(this.walkCycle + 0.5)) * 0.48 * this.strideBlend + (this.targetPosture === 'crouch' ? 0.55 : 0.04);
    const rKneeFlex = Math.max(0, Math.sin(this.walkCycle + 0.5)) * 0.48 * this.strideBlend + (this.targetPosture === 'crouch' ? 0.55 : 0.04);

    const hips = this.findBone('Hips', 'mixamorig:Hips');
    const restHipsPos = this.restPos['Hips'];
    if (hips && restHipsPos) {
      _hipsPos.copy(restHipsPos);
      _hipsPos.x += weightShift;
      hips.position.copy(_hipsPos);
      this.applyRelativeEuler(
        hips,
        'Hips',
        this.targetPosture === 'crouch' ? 0.14 : 0,
        Math.sin(this.walkCycle) * 0.08 * this.strideBlend,
        weightShift * 1.4
      );
    }

    this.applyRelativeEuler(
      this.findBone('LeftUpLeg', 'mixamorig:LeftUpLeg'),
      'LeftUpLeg',
      legSwing + (this.targetPosture === 'crouch' ? -0.35 : -0.02),
      0,
      -weightShift * 0.8
    );
    this.applyRelativeEuler(
      this.findBone('RightUpLeg', 'mixamorig:RightUpLeg'),
      'RightUpLeg',
      -legSwing + (this.targetPosture === 'crouch' ? -0.35 : -0.02),
      0,
      -weightShift * 0.8
    );
    this.applyRelativeEuler(this.findBone('LeftLeg', 'mixamorig:LeftLeg'), 'LeftLeg', lKneeFlex, 0, 0);
    this.applyRelativeEuler(this.findBone('RightLeg', 'mixamorig:RightLeg'), 'RightLeg', rKneeFlex, 0, 0);
    this.applyRelativeEuler(
      this.findBone('LeftFoot', 'mixamorig:LeftFoot'),
      'LeftFoot',
      -legSwing * 0.35 - lKneeFlex * 0.3,
      0,
      0
    );
    this.applyRelativeEuler(
      this.findBone('RightFoot', 'mixamorig:RightFoot'),
      'RightFoot',
      legSwing * 0.35 - rKneeFlex * 0.3,
      0,
      0
    );

    // -----------------------------------------------------------------------
    // 3. Torso Breathing, Spine Lean & Organic Head/Eye Motion
    // -----------------------------------------------------------------------
    this.glanceTimer = (this.glanceTimer + stepDt) % 9.5;
    let desiredHeadYaw = -this.curYaw * 0.55;
    let desiredHeadPitch = Math.sin(this.idleTime * 1.35) * 0.025;
    let desiredHeadRoll = Math.sin(this.idleTime * 0.85) * 0.035;
    let desiredSpineYaw = 0;
    let desiredSpinePitch = Math.sin(this.idleTime * 1.8) * 0.015;

    if (isBoardWriting) {
      // Lean slightly toward Smartboard & glance dynamically between pen strokes and student
      desiredSpineYaw = this.curYaw < 0 ? -0.18 : 0.18;
      desiredSpinePitch = 0.06;
      const glanceBack = this.glanceTimer > 7.4;
      desiredHeadYaw = glanceBack ? -this.curYaw * 0.82 : (this.curYaw < 0 ? -0.22 : 0.22);
      desiredHeadPitch = glanceBack ? 0.02 : clamp(-inkCursor.yNorm * 0.24, -0.28, 0.22);
      desiredHeadRoll = 0.04;
    } else if (this.presentationActive && this.glanceTimer > 7.2) {
      desiredHeadYaw = this.presentationSide === 'left' ? -0.4 : 0.4;
      desiredHeadPitch = -0.05;
    } else if (isSpeaking) {
      desiredHeadYaw += Math.sin(this.idleTime * 2.6) * 0.075;
      desiredHeadPitch += Math.sin(this.idleTime * 4.4) * 0.045 * (0.4 + this.smoothLipEnergy);
      desiredHeadRoll = Math.sin(this.idleTime * 1.6) * 0.06;
      desiredSpineYaw = Math.sin(this.idleTime * 1.2) * 0.05;
    }

    this.curHeadYaw = damp(this.curHeadYaw, desiredHeadYaw, 4.2, stepDt);
    this.curHeadPitch = damp(this.curHeadPitch, desiredHeadPitch, 4.2, stepDt);
    this.curHeadRoll = damp(this.curHeadRoll, desiredHeadRoll, 3.8, stepDt);
    this.curSpineYaw = damp(this.curSpineYaw, desiredSpineYaw, 3.6, stepDt);
    this.curSpinePitch = damp(this.curSpinePitch, desiredSpinePitch, 3.6, stepDt);

    const spine = this.findBone('Spine', 'mixamorig:Spine');
    const spine1 = this.findBone('Spine1', 'mixamorig:Spine1');
    const spine2 = this.findBone('Spine2', 'mixamorig:Spine2');
    const neck = this.findBone('Neck', 'mixamorig:Neck');
    const head = this.findBone('Head', 'mixamorig:Head');

    this.applyRelativeEuler(
      spine,
      'Spine',
      (this.targetPosture === 'crouch' ? 0.18 : 0) + this.curSpinePitch * 0.35,
      this.curSpineYaw * 0.35,
      0
    );
    this.applyRelativeEuler(
      spine1,
      'Spine1',
      Math.sin(this.idleTime * 1.9) * 0.014 + this.curSpinePitch * 0.35,
      this.curSpineYaw * 0.35 - Math.sin(this.walkCycle) * 0.06 * this.strideBlend,
      0
    );
    this.applyRelativeEuler(
      spine2,
      'Spine2',
      Math.sin(this.idleTime * 1.9) * 0.018 + (this.angerLevel > 60 ? -0.05 : 0) + this.curSpinePitch * 0.3,
      this.curSpineYaw * 0.3 - Math.sin(this.walkCycle) * 0.08 * this.strideBlend,
      0
    );
    this.applyRelativeEuler(
      neck,
      'Neck',
      clamp(this.curHeadPitch * 0.35, -0.15, 0.15),
      clamp(this.curHeadYaw * 0.35, -0.28, 0.28),
      this.curHeadRoll * 0.35
    );
    this.applyRelativeEuler(
      head,
      'Head',
      clamp(this.curHeadPitch * 0.68, -0.32, 0.32),
      clamp(this.curHeadYaw * 0.65, -0.48, 0.48),
      this.curHeadRoll * 0.65
    );

    // Subtle natural eye saccades (micro gaze shifts)
    this.saccadeTimer -= stepDt;
    if (this.saccadeTimer <= 0) {
      this.saccadeTimer = 1.1 + Math.random() * 1.9;
      this.eyeLookX = isBoardWriting ? (this.curYaw < 0 ? -0.06 : 0.06) : (Math.random() - 0.5) * 0.06;
      this.eyeLookY = (Math.random() - 0.5) * 0.04;
    }
    this.applyRelativeEuler(this.findBone('LeftEye', 'mixamorig:LeftEye'), 'LeftEye', this.eyeLookY, this.eyeLookX, 0);
    this.applyRelativeEuler(this.findBone('RightEye', 'mixamorig:RightEye'), 'RightEye', this.eyeLookY, this.eyeLookX, 0);

    this.root.updateMatrixWorld(true);

    // -----------------------------------------------------------------------
    // 4. World-Space Two-Bone Arm IK: Stylus Board-Writing & Live Gestures
    // -----------------------------------------------------------------------
    if (this.stylusGroup) {
      this.stylusGroup.visible = true;
    }
    const penGlowTarget = inkCursor.active ? 2.8 : isSpeaking || this.presentationActive ? 1.85 : 1.15;
    this.curPenEmissive = damp(this.curPenEmissive, penGlowTarget, 10, stepDt);
    if (this.stylusTipMat) {
      this.stylusTipMat.emissiveIntensity = this.curPenEmissive;
    }

    const rArm = this.findBone('RightArm', 'mixamorig:RightArm');
    const rCenterX = this.curPosX;
    const rCenterZ = this.curPosZ;

    if (!this.isStartupDone && this.startupElapsed < 0.95) {
      // Friendly wave at student when entering the video call
      _targetR.set(rCenterX + 0.32, 1.38 + Math.sin(this.idleTime * 8) * 0.05, rCenterZ + 0.24);
      _targetL.set(rCenterX - 0.23, 1.05, rCenterZ + 0.14);
    } else if (isBoardWriting) {
      // Aim stylus pen at active Smartboard canvas stroke position behind Madam!
      const boardWorldX = clamp(inkCursor.xNorm * 0.72, -0.68, 0.68);
      const boardWorldY = clamp(1.26 + inkCursor.yNorm * 0.34 + Math.sin(this.idleTime * 16) * 0.015, 0.95, 1.66);
      const boardWorldZ = -1.16;
      _targetR.set(boardWorldX, boardWorldY, boardWorldZ);
      _targetL.set(rCenterX - 0.24, 1.06 + Math.sin(this.idleTime * 2.2) * 0.03, rCenterZ + 0.16);
    } else if (this.presentationActive) {
      const pointDir = this.presentationSide === 'left' ? 1 : -1;
      _targetR.set(rCenterX + pointDir * 0.34, 1.24 + Math.sin(this.idleTime * 1.8) * 0.04, rCenterZ - 0.12);
      _targetL.set(rCenterX - 0.22, 1.04 + Math.cos(this.idleTime * 1.5) * 0.025, rCenterZ + 0.16);
    } else if (this.angerLevel >= 55) {
      // Strict posture: firm emphatic gestures / hand poised near waist
      _targetR.set(rCenterX + 0.28, 1.15 + Math.sin(this.idleTime * 4.5) * 0.06, rCenterZ + 0.22);
      _targetL.set(rCenterX - 0.25, 0.98, rCenterZ + 0.08);
    } else if (isSpeaking) {
      // Lively, natural conversational hand gestures right inside the video frame!
      const beat = 0.05 + this.smoothLipEnergy * 0.09;
      _targetR.set(
        rCenterX + 0.22 + Math.sin(this.idleTime * 2.4) * 0.08,
        1.14 + Math.sin(this.idleTime * 3.8) * beat,
        rCenterZ + 0.24 + Math.cos(this.idleTime * 2.1) * 0.05
      );
      _targetL.set(
        rCenterX - 0.23 + Math.cos(this.idleTime * 2.1) * 0.07,
        1.09 + Math.cos(this.idleTime * 3.3) * beat * 0.85,
        rCenterZ + 0.22 + Math.sin(this.idleTime * 1.9) * 0.05
      );
    } else {
      // Relaxed poised teaching stance — hands comfortably visible around upper waist/chest holding stylus!
      _targetR.set(
        rCenterX + 0.2 + Math.sin(this.idleTime * 1.1) * 0.02,
        1.06 + Math.sin(this.idleTime * 1.6) * 0.015,
        rCenterZ + 0.2
      );
      _targetL.set(
        rCenterX - 0.21 + Math.cos(this.idleTime * 1.0) * 0.018,
        1.02 + Math.cos(this.idleTime * 1.5) * 0.015,
        rCenterZ + 0.16
      );
    }

    const handLambda = isBoardWriting ? 8.5 : 6.2;
    this.curRightHandWorld.x = damp(this.curRightHandWorld.x, _targetR.x, handLambda, stepDt);
    this.curRightHandWorld.y = damp(this.curRightHandWorld.y, _targetR.y, handLambda, stepDt);
    this.curRightHandWorld.z = damp(this.curRightHandWorld.z, _targetR.z, handLambda, stepDt);

    this.curLeftHandWorld.x = damp(this.curLeftHandWorld.x, _targetL.x, 5.4, stepDt);
    this.curLeftHandWorld.y = damp(this.curLeftHandWorld.y, _targetL.y, 5.4, stepDt);
    this.curLeftHandWorld.z = damp(this.curLeftHandWorld.z, _targetL.z, 5.4, stepDt);

    // Pole targets in Madam's rotated body frame so elbows stay naturally outward/back (zero torso clipping)
    const cosY = Math.cos(this.curYaw);
    const sinY = Math.sin(this.curYaw);
    if (rArm) {
      rArm.getWorldPosition(_vS);
      _poleR.set(_vS.x + cosY * 0.36 - sinY * 0.14, _vS.y - 0.38, _vS.z - sinY * 0.36 - cosY * 0.14);
      this.solveArmIK(true, this.curRightHandWorld, _poleR, 1);
    }
    const lArm = this.findBone('LeftArm', 'mixamorig:LeftArm');
    if (lArm) {
      lArm.getWorldPosition(_vS);
      _poleL.set(_vS.x - cosY * 0.36 - sinY * 0.14, _vS.y - 0.4, _vS.z + sinY * 0.36 - cosY * 0.14);
      this.solveArmIK(false, this.curLeftHandWorld, _poleL, 1);
    }

    // Subtle expressive wrist twist + authentic pen-holding finger curls
    const rHand = this.findBone('RightHand', 'mixamorig:RightHand');
    const lHand = this.findBone('LeftHand', 'mixamorig:LeftHand');
    this.applyRelativeEuler(
      rHand,
      'RightHand',
      isBoardWriting ? -0.35 : -0.12,
      isBoardWriting ? 0.18 : 0.08 + Math.sin(this.idleTime * 2.5) * 0.12 * (isSpeaking ? 1 : 0.25),
      isBoardWriting ? -0.22 : -0.15
    );
    this.applyRelativeEuler(
      lHand,
      'LeftHand',
      0.08,
      -0.12 + Math.cos(this.idleTime * 2.2) * 0.12 * (isSpeaking ? 1 : 0.2),
      0.16
    );
    this.applyPenGripFingers(isBoardWriting);

    // -----------------------------------------------------------------------
    // 5. Realistic Blinking + Multi-Formant Lip-Sync + Expressive Facial Morphs
    // -----------------------------------------------------------------------
    this.blinkTimer -= stepDt;
    if (this.blinkTimer <= 0) {
      this.blinkProgress += stepDt * 10.5;
      if (this.blinkProgress >= Math.PI) {
        this.blinkProgress = 0;
        this.blinkTimer = 2.2 + Math.random() * 2.6;
      }
    }
    const blinkVal = this.blinkProgress > 0 ? Math.sin(this.blinkProgress) : 0;

    const angerNorm = this.angerLevel / 100;
    const isWarm = this.angerLevel < 25 && (this.mood === 'happy' || this.mood === 'encouraging');
    const smileBase = isWarm ? 0.36 : Math.max(0, 0.18 - angerNorm * 0.25);
    const frownVal = this.angerLevel >= 50 ? clamp((this.angerLevel - 45) / 55, 0, 0.78) : 0;
    const browDownVal = this.angerLevel >= 25 ? clamp((this.angerLevel - 20) / 70, 0, 0.85) : 0;
    const browRaiseVal = isSpeaking && this.angerLevel < 30 ? clamp(this.smoothLipEnergy * 0.35 + Math.sin(this.idleTime * 2.5) * 0.1, 0, 0.4) : 0;
    const squintVal = Math.max(smileBase * 0.35, angerNorm * 0.38);

    // Boosted jaw + lip targets so natural syllables look unmistakable and crisp
    const jawOpenTarget = clamp(this.lip.energy * 0.62 + this.lip.aa * 0.52, 0, 0.82);
    const mouthOpenTarget = clamp(this.lip.energy * 0.48 + (this.lip.aa + this.lip.ee) * 0.28, 0, 0.75);
    const ppTarget = clamp((1 - clamp(this.lip.energy * 2.2, 0, 1)) * (isSpeaking ? 0.28 : 0), 0, 0.35);

    for (const { mesh, dict } of this.morphMeshes) {
      const inf = mesh.morphTargetInfluences;
      if (!inf) continue;

      const setMorph = (name: string, target: number, speed = 20) => {
        const idx = dict[name];
        if (idx !== undefined) {
          inf[idx] = damp(inf[idx] || 0, clamp(target, 0, 1), speed, stepDt);
        }
      };

      setMorph('eyeBlinkLeft', blinkVal, 30);
      setMorph('eyeBlinkRight', blinkVal, 30);
      setMorph('mouthSmileLeft', smileBase * (1 - jawOpenTarget * 0.35), 10);
      setMorph('mouthSmileRight', smileBase * (1 - jawOpenTarget * 0.35), 10);
      setMorph('mouthFrownLeft', frownVal, 10);
      setMorph('mouthFrownRight', frownVal, 10);
      setMorph('browDownLeft', browDownVal, 10);
      setMorph('browDownRight', browDownVal, 10);
      setMorph('browInnerUp', browRaiseVal, 12);
      setMorph('browOuterUpLeft', browRaiseVal * 0.75, 12);
      setMorph('browOuterUpRight', browRaiseVal * 0.75, 12);
      setMorph('cheekSquintLeft', squintVal, 10);
      setMorph('cheekSquintRight', squintVal, 10);

      // Rich ARKit + Oculus lip & teeth articulation
      setMorph('jawOpen', jawOpenTarget, 26);
      setMorph('mouthOpen', mouthOpenTarget, 26);
      setMorph('viseme_aa', clamp(this.lip.aa * 1.15, 0, 0.95), 26);
      setMorph('viseme_E', clamp(this.lip.ee * 1.1, 0, 0.9), 26);
      setMorph('viseme_I', clamp(this.lip.ee * 0.55, 0, 0.65), 24);
      setMorph('viseme_O', clamp(this.lip.oo * 1.15, 0, 0.9), 26);
      setMorph('viseme_U', clamp(this.lip.oo * 0.65, 0, 0.65), 24);
      setMorph('viseme_PP', ppTarget, 24);
      setMorph('viseme_sil', this.lip.closed, 24);
      setMorph('mouthFunnel', clamp(this.lip.oo * 0.68, 0, 0.75), 24);
      setMorph('mouthPucker', clamp(this.lip.oo * 0.42, 0, 0.5), 24);
      setMorph('mouthStretchLeft', clamp(this.lip.ee * 0.45, 0, 0.55), 24);
      setMorph('mouthStretchRight', clamp(this.lip.ee * 0.45, 0, 0.55), 24);
      setMorph('mouthLowerDownLeft', clamp(jawOpenTarget * 0.42, 0, 0.45), 24);
      setMorph('mouthLowerDownRight', clamp(jawOpenTarget * 0.42, 0, 0.45), 24);
    }
  }

  private disposeCurrentModel(): void {
    for (const ref of this.outfitTextures) {
      if (ref.generatedMap) {
        ref.generatedMap.dispose();
        ref.generatedMap = null;
      }
    }
    this.outfitTextures = [];

    if (this.stylusGroup) {
      this.stylusGroup.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          const m = o as THREE.Mesh;
          m.geometry?.dispose();
          if (Array.isArray(m.material)) m.material.forEach((mt) => mt.dispose());
          else m.material?.dispose();
        }
      });
      this.stylusGroup.removeFromParent();
      this.stylusGroup = null;
      this.stylusTipMat = null;
    }
    if (this.modelGroup) {
      this.modelGroup.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          const m = o as THREE.Mesh;
          m.geometry?.dispose();
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          mats.forEach((mat) => {
            if (!mat) return;
            Object.values(mat).forEach((val) => {
              if (val && typeof val === 'object' && 'isTexture' in val) {
                (val as THREE.Texture).dispose();
              }
            });
            mat.dispose();
          });
        }
      });
      this.modelGroup.removeFromParent();
      this.modelGroup = null;
    }
    this.morphMeshes = [];
    this.bones = {};
    this.restQuat = {};
    this.restPos = {};
  }

  public dispose(): void {
    this.disposeCurrentModel();
  }
}
