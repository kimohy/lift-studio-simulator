import * as THREE from 'three';
import { buildStylizedHuman } from './character-builder.js';
import { avatarConfigToBuildOptions, normalizeAvatarConfig, serializeAvatarConfigKey } from './shared/avatar-config.js';

/**
 * Interactive 3D studio stage for inspecting and rotating the customized character avatar.
 */
export class AvatarPreviewStage {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = null;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 30);
    this.rig = null;
    this.configKey = '';
    this.yaw = 0.25;
    this.targetYaw = 0.25;
    this.focusMode = 'full'; // 'full' | 'face'
    this.camCurrentY = 0.96;
    this.camCurrentZ = 2.65;
    this.lookCurrentY = 0.94;
    this.rafId = null;
    this.running = false;
    this._dragging = false;
    this._lastX = 0;
    this._clockStart = typeof performance !== 'undefined' ? performance.now() : Date.now();

    this._initScene();
    this._bindPointerEvents();
  }

  _initScene() {
    this.scene.background = new THREE.Color(0x101920);
    const hemi = new THREE.HemisphereLight(0xf6fbff, 0x263440, 1.35);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff5e4, 1.55);
    keyLight.position.set(2.4, 3.6, 2.8);
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x78d9ff, 0.9);
    rimLight.position.set(-2.6, 2.2, -2.0);
    this.scene.add(rimLight);

    const pedestalGeo = new THREE.CylinderGeometry(0.68, 0.74, 0.08, 36);
    const pedestalMat = new THREE.MeshStandardMaterial({ color: 0x1b2b36, roughness: 0.35, metalness: 0.4 });
    const pedestal = new THREE.Mesh(pedestalGeo, pedestalMat);
    pedestal.position.y = -0.04;
    this.scene.add(pedestal);

    const ringGeo = new THREE.RingGeometry(0.66, 0.69, 48);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xc9ab6e, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.002;
    this.scene.add(ring);

    this.camera.position.set(0, this.camCurrentY, this.camCurrentZ);
    this.camera.lookAt(0, this.lookCurrentY, 0);
  }

  _ensureRenderer() {
    if (this.renderer || !this.canvas) return;
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.resize();
  }

  _bindPointerEvents() {
    if (!this.canvas) return;
    const onDown = (e) => {
      this._dragging = true;
      this._lastX = e.clientX ?? e.touches?.[0]?.clientX ?? 0;
    };
    const onMove = (e) => {
      if (!this._dragging) return;
      const x = e.clientX ?? e.touches?.[0]?.clientX ?? this._lastX;
      const dx = x - this._lastX;
      this._lastX = x;
      this.targetYaw += dx * 0.012;
    };
    const onUp = () => {
      this._dragging = false;
    };

    this.canvas.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    this._cleanupListeners = () => {
      this.canvas?.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }

  resize() {
    if (!this.canvas || !this.renderer) return;
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(220, Math.round(rect.width || this.canvas.width || 300));
    const h = Math.max(240, Math.round(rect.height || this.canvas.height || 360));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setFocusMode(mode) {
    this.focusMode = mode === 'face' ? 'face' : 'full';
    if (this.focusMode === 'face') {
      this.targetYaw = 0;
    }
  }

  setAvatarConfig(config) {
    const normalized = normalizeAvatarConfig(config);
    const key = serializeAvatarConfigKey(normalized);
    if (key === this.configKey && this.rig) return;

    this._disposeRig();
    const rig = buildStylizedHuman({
      name: 'StudioPreview_Avatar',
      ...avatarConfigToBuildOptions(normalized),
      facingDir: 1,
    });
    rig.root.rotation.y = this.yaw;
    this.scene.add(rig.root);
    this.rig = rig;
    this.configKey = key;
  }

  _disposeRig() {
    if (!this.rig?.root) return;
    this.scene.remove(this.rig.root);
    this.rig.root.traverse?.((obj) => {
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m && m.userData?.ownDisposable) {
            m.map?.dispose?.();
            m.dispose?.();
          }
        }
      }
    });
    this.rig = null;
  }

  start() {
    this._ensureRenderer();
    this.resize();
    if (this.running) return;
    this.running = true;
    const loop = () => {
      if (!this.running) return;
      this.renderFrame();
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  renderFrame() {
    if (!this.renderer) return;
    const t = ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - this._clockStart) / 1000;
    this.yaw += (this.targetYaw - this.yaw) * 0.16;

    const targetCamY = this.focusMode === 'face' ? 1.56 : 0.98;
    const targetCamZ = this.focusMode === 'face' ? 1.05 : 2.65;
    const targetLookY = this.focusMode === 'face' ? 1.53 : 0.94;

    this.camCurrentY += (targetCamY - this.camCurrentY) * 0.14;
    this.camCurrentZ += (targetCamZ - this.camCurrentZ) * 0.14;
    this.lookCurrentY += (targetLookY - this.lookCurrentY) * 0.14;

    this.camera.position.set(0, this.camCurrentY, this.camCurrentZ);
    this.camera.lookAt(0, this.lookCurrentY, 0);

    if (this.rig) {
      this.rig.root.rotation.y = this.yaw;
      this.rig.body.position.y = Math.sin(t * 2.1) * 0.008;
      this.rig.head.rotation.y = Math.sin(t * 0.9) * 0.06;
    }
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.stop();
    this._cleanupListeners?.();
    this._disposeRig();
    this.renderer?.dispose?.();
    this.renderer = null;
  }
}
