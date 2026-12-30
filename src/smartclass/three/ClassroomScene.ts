import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SmartBoardCanvas } from './SmartBoardCanvas';
import { TeacherAvatar, type LipSyncLevels } from './TeacherAvatar';
import type { StagePosture, StageZone, TeacherMood } from '../types';

export const CAMERA_POS = new THREE.Vector3(0, 1.26, 0.94);
export const CAMERA_LOOK = new THREE.Vector3(0, 1.18, -1.35);
export const CAMERA_FOV = 46;

function detectSoftwareWebGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class ClassroomScene {
  private container: HTMLElement;
  private boardCanvasEl: HTMLCanvasElement;
  private avatarCanvasEl: HTMLCanvasElement;
  private smartBoard: SmartBoardCanvas;
  private avatar: TeacherAvatar;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private pmremEnv: THREE.Texture | null = null;
  private isSoftwareGl: boolean;
  private clock = new THREE.Clock();
  private frameId = 0;
  private disposed = false;
  private hasOverlayOpen = false;
  private lipReader: (() => LipSyncLevels) | null = null;

  constructor(
    container: HTMLElement,
    boardCanvasEl: HTMLCanvasElement,
    avatarCanvasEl: HTMLCanvasElement
  ) {
    this.container = container;
    this.boardCanvasEl = boardCanvasEl;
    this.avatarCanvasEl = avatarCanvasEl;
    this.isSoftwareGl = detectSoftwareWebGl();

    this.smartBoard = new SmartBoardCanvas(boardCanvasEl);
    this.avatar = new TeacherAvatar();

    this.scene = new THREE.Scene();
    const aspect = Math.max(0.5, (container.clientWidth || 1280) / Math.max(1, container.clientHeight || 720));
    this.camera = new THREE.PerspectiveCamera(CAMERA_FOV, aspect, 0.08, 25);
    this.camera.position.copy(CAMERA_POS);
    this.camera.lookAt(CAMERA_LOOK);
    this.avatar.setViewportAspect(aspect);

    this.renderer = new THREE.WebGLRenderer({
      canvas: avatarCanvasEl,
      alpha: true,
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));

    // Mandatory Studio RoomEnvironment for crisp eyes/glasses/fabric shading
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.pmremEnv = pmrem.fromScene(roomEnv, 0.04).texture;
    this.scene.environment = this.pmremEnv;
    roomEnv.dispose();
    pmrem.dispose();

    // Warm studio 3-point lighting tuned for South Asian portrait warmth
    const hemi = new THREE.HemisphereLight(0xfff7ed, 0x1e293b, 0.72);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1e0, 1.55);
    keyLight.position.set(1.2, 2.1, 1.8);
    this.scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xbae6fd, 0.65);
    fillLight.position.set(-1.5, 1.4, 1.2);
    this.scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.55);
    rimLight.position.set(0.3, 1.9, -1.6);
    this.scene.add(rimLight);

    this.scene.add(this.avatar.root);
    this.handleResize();
    window.addEventListener('resize', this.handleResize);
    this.startLoop();
  }

  public getSmartBoard(): SmartBoardCanvas {
    return this.smartBoard;
  }

  public async loadAvatarUrl(url: string, opts: { glasses?: boolean; outfitColor?: number } = {}): Promise<void> {
    await this.avatar.loadFromUrl(url, opts);
  }

  public async loadAvatarBuffer(
    buffer: ArrayBuffer,
    opts: { glasses?: boolean; outfitColor?: number } = {}
  ): Promise<void> {
    await this.avatar.loadFromArrayBuffer(buffer, opts);
  }

  public setLipSyncReader(reader: () => LipSyncLevels): void {
    this.lipReader = reader;
  }

  public setOverlayActive(active: boolean, side: 'left' | 'right' = 'left'): void {
    this.hasOverlayOpen = active;
    this.avatar.setPresentationMode(active, side);
  }

  public setStageCommand(zone?: StageZone, posture?: StagePosture): void {
    this.avatar.setStageCommand(zone, posture);
  }

  public updateMood(mood: TeacherMood, angerLevel: number): void {
    this.avatar.updateMood(mood, angerLevel);
  }

  public setOutfitColor(colorHex: number): void {
    this.avatar.setOutfitColor(colorHex);
  }

  public handleResize = (): void => {
    const w = Math.max(320, this.container.clientWidth || window.innerWidth);
    const h = Math.max(240, this.container.clientHeight || window.innerHeight);
    const aspect = w / h;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.smartBoard.resize(w, h);
    this.avatar.setViewportAspect(aspect);
  };

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;
    const dt = Math.min(this.clock.getDelta(), 0.08);

    if (this.lipReader) {
      this.avatar.setLipSync(this.lipReader());
    }
    if (!this.hasOverlayOpen) {
      this.smartBoard.updateAndDraw(dt, true);
    } else {
      // Keep clean dark matte backdrop behind overlays & standing teacher
      this.smartBoard.updateAndDraw(dt, true);
    }
    this.avatar.update(dt, this.smartBoard.getInkCursor());
    this.renderer.render(this.scene, this.camera);

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = window.requestAnimationFrame(this.tick);
    }
  };

  private startLoop(): void {
    this.clock.start();
    if (this.isSoftwareGl) {
      this.frameId = window.setTimeout(this.tick, 20);
    } else {
      this.frameId = window.requestAnimationFrame(this.tick);
    }
  }

  public dispose(): void {
    this.disposed = true;
    window.removeEventListener('resize', this.handleResize);
    if (this.frameId) {
      window.cancelAnimationFrame(this.frameId);
      window.clearTimeout(this.frameId);
    }
    this.avatar.dispose();
    this.pmremEnv?.dispose();
    this.renderer.dispose();
  }
}
