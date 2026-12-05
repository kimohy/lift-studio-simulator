import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { LiftController } from '../src/controller.js';
import { GameMode } from '../src/game-mode.js';
import { LocalPlayerView } from '../src/local-player-view.js';
import { WalkingPlayer } from '../src/player.js';
import { ProfileStore } from '../src/profile-store.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

function makeMockElement(id) {
  const classes = new Set();
  return {
    id,
    textContent: '',
    value: '',
    disabled: false,
    hidden: false,
    style: {},
    attributes: new Map(),
    setAttribute(k, v) {
      this.attributes.set(k, String(v));
    },
    getAttribute(k) {
      return this.attributes.get(k) ?? null;
    },
    addEventListener() {},
    dispatchEvent() {},
    append() {},
    classList: {
      toggle(cls, force) {
        if (force === undefined) {
          if (classes.has(cls)) classes.delete(cls);
          else classes.add(cls);
        } else if (force) {
          classes.add(cls);
        } else {
          classes.delete(cls);
        }
      },
      add: (cls) => classes.add(cls),
      remove: (cls) => classes.delete(cls),
      contains: (cls) => classes.has(cls),
    },
  };
}

function setupMockEnv() {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevEvent = globalThis.Event;
  const elements = new Map();

  globalThis.Event = class MockEvent {
    constructor(type) {
      this.type = type;
    }
  };

  globalThis.document = {
    getElementById: (id) => {
      if (!elements.has(id)) elements.set(id, makeMockElement(id));
      return elements.get(id);
    },
    createElement: () => ({
      width: 420,
      height: 136,
      getContext: () => ({
        clearRect() {},
        beginPath() {},
        moveTo() {},
        lineTo() {},
        quadraticCurveTo() {},
        closePath() {},
        fill() {},
        stroke() {},
        fillText() {},
      }),
    }),
    body: {
      classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
    },
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {},
    pointerLockElement: null,
  };

  globalThis.window = {
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false }),
  };

  return {
    elements,
    restore() {
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
      globalThis.Event = prevEvent;
    },
  };
}

test('ProfileStore persists camera mode and rejects invalid values', () => {
  const store = new ProfileStore({ storage: createMemoryStorage() });
  assert.equal(store.getCameraMode(), null);
  assert.equal(store.setCameraMode('second'), false);
  assert.equal(store.setCameraMode('first'), true);
  assert.equal(store.getCameraMode(), 'first');
  assert.equal(store.setCameraMode('third'), true);
  assert.equal(store.getCameraMode(), 'third');
});

test('LocalPlayerView switches across 12 presets, tracks movement/facing, and triggers local emote bubbles', () => {
  const env = setupMockEnv();
  try {
    const scene = new THREE.Scene();
    const lp = new LocalPlayerView(scene, { preset: 0 });
    assert.equal(lp.avatarPreset, 0);
    assert.ok(lp.rig);
    assert.equal(scene.children.includes(lp.root), true);

    assert.equal(lp.setAvatarPreset(11), 11);
    assert.equal(lp.avatarPreset, 11);

    const player = new WalkingPlayer();
    const ctrl = new LiftController();

    lp.update({ dt: 0.05, time: 0.1, player, controller: ctrl, isMoving: false, visible: true });
    assert.equal(lp.root.visible, true);
    assert.equal(lp.rig.root.position.x, player.x);
    assert.equal(lp.rig.root.position.z, player.z);

    // Move player along +X and verify facing rotates smoothly toward +X (-PI/2 for facingDir=-1)
    player.x += 0.6;
    lp.update({ dt: 0.2, time: 0.3, player, controller: ctrl, isMoving: true, visible: true });
    assert.ok(lp.walkPhase > 0);
    assert.ok(lp.visualYaw < -0.1, `expected visualYaw to rotate toward +X (-PI/2), got ${lp.visualYaw}`);

    // Trigger emote + speech bubble and expire cleanly
    assert.equal(lp.triggerEmote('wave'), true);
    assert.ok(lp.emote);
    assert.ok(lp.bubbleSprite);

    lp.update({ dt: 0.05, time: 0.35, player, controller: ctrl, isMoving: false, visible: true });
    assert.ok(Math.abs(lp.rig.arms[1].rotation.z) > 0.5);

    lp.update({ dt: 0.05, time: 0.4, player, controller: ctrl, isMoving: false, visible: false });
    assert.equal(lp.root.visible, false);

    lp.dispose();
  } finally {
    env.restore();
  }
});

test('GameMode defaults to 3rd-person camera, caps cabin distance, handles wall collision, and toggles cleanly to 1st-person', () => {
  const env = setupMockEnv();
  try {
    const camPos = { x: 0, y: 0, z: 0 };
    const camRot = { x: 0, y: 0, z: 0 };
    const mockCamera = {
      position: {
        set(x, y, z) {
          camPos.x = x;
          camPos.y = y;
          camPos.z = z;
        },
      },
      rotation: {
        order: 'YXZ',
        set(x, y, z) {
          camRot.x = x;
          camRot.y = y;
          camRot.z = z;
        },
      },
      fov: 58,
      updateMatrixWorld() {},
      updateProjectionMatrix() {},
    };

    let resolverImpl = null;
    const mockView = {
      ready: true,
      view: 'lobby',
      canvas: { tabIndex: 0, focus() {}, addEventListener() {}, style: {} },
      camera: mockCamera,
      resize() {},
      setView() {},
      applyVisibility() {},
      getInteraction: () => null,
      resolveThirdPersonCamera(pivot, desiredPos) {
        if (resolverImpl) return resolverImpl(pivot, desiredPos);
        const dx = desiredPos.x - pivot.x;
        const dy = desiredPos.y - pivot.y;
        const dz = desiredPos.z - pivot.z;
        return { ...desiredPos, distance: Math.hypot(dx, dy, dz) };
      },
    };

    const ctrl = new LiftController();
    const gm = new GameMode(mockView, ctrl);
    assert.equal(gm.cameraMode, 'third');
    gm.enter();

    // 3rd-person in lobby: camera sits behind player along -forward vector and reach extends
    const fwdX = -Math.sin(gm.player.yaw);
    const fwdZ = -Math.cos(gm.player.yaw);
    const behindDot = (camPos.x - gm.player.x) * -fwdX + (camPos.z - gm.player.z) * -fwdZ;
    assert.ok(behindDot > 1.5, `expected camera behind player in 3rd-person, got behindDot=${behindDot}`);
    assert.equal(gm.shouldShowLocalAvatar(), true);
    assert.ok(gm.getInteractionMaxDistance() > 4.2);
    assert.equal(env.elements.get('game-camera-mode').textContent, '🎥 3인칭');
    assert.equal(env.elements.get('game-mode-eyebrow').textContent, 'THIRD PERSON');

    // Tight cabin zone caps camera pullback to <= 1.35m + shoulder/lift clamp
    gm.player.zone = 'cabin';
    gm.player.x = 0;
    gm.player.z = 0.2;
    gm.applyCamera();
    assert.ok(gm.currentCamDistance <= 1.45, `expected compact cabin distance, got ${gm.currentCamDistance}`);

    // Wall collision closer than 0.55m hides local avatar to prevent clipping
    resolverImpl = (pivot) => ({ x: pivot.x, y: pivot.y, z: pivot.z + 0.35, distance: 0.35 });
    gm.applyCamera();
    assert.equal(gm.shouldShowLocalAvatar(), false);
    resolverImpl = null;

    // Toggle to 1st-person -> camera at exact eye height, local avatar hidden
    gm.player.zone = 'lobby';
    gm.player.z = 2.65;
    const toggled = gm.toggleCameraMode({ announce: false });
    assert.equal(toggled, 'first');
    assert.equal(gm.shouldShowLocalAvatar(), false);
    assert.equal(gm.getInteractionMaxDistance(), 4.2);
    assert.equal(camPos.z, gm.player.z);
    assert.equal(camPos.y, gm.player.eyeY(ctrl));
    assert.equal(env.elements.get('game-camera-mode').textContent, '👁️ 1인칭');
    assert.equal(env.elements.get('game-mode-eyebrow').textContent, 'FIRST PERSON');
  } finally {
    env.restore();
  }
});
