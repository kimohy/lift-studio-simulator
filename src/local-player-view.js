import * as THREE from 'three';
import { buildStylizedHuman } from './character-builder.js';
import {
  applyAvatarEmotePose,
  createBubbleSprite,
  disposeObjectMaterials,
  wrapAngle,
} from './remote-players-view.js';
import {
  avatarConfigFromPreset,
  avatarConfigToBuildOptions,
  normalizeAvatarConfig,
  serializeAvatarConfigKey,
} from './shared/avatar-config.js';
import { normalizeAvatarPreset } from './shared/avatar-presets.js';
import { getEmote } from './shared/phrases.js';

/**
 * Renders the local player's 3D character avatar in 3rd-person view,
 * including walk/swim motion, customized avatar appearance, speech bubbles, and emotes.
 */
export class LocalPlayerView {
  constructor(scene, { preset = 0, avatarConfig = null } = {}) {
    this.root = new THREE.Group();
    this.root.name = 'Local_Player';
    this.root.userData.dynamic = true;
    scene.add(this.root);

    this.avatarPreset = -1;
    this.avatarConfig = null;
    this.avatarConfigKey = '';
    this.rig = null;
    this.visualYaw = 0;
    this.walkPhase = 0;
    this.prevX = null;
    this.prevZ = null;
    this.bubbleSprite = null;
    this.bubbleUntil = 0;
    this.emote = null;

    if (avatarConfig) {
      this.setAvatarConfig(avatarConfig);
    } else {
      this.setAvatarPreset(preset);
    }
  }

  _disposeRig() {
    if (!this.rig?.root) return;
    if (this.bubbleSprite) {
      this.rig.root.remove(this.bubbleSprite);
    }
    this.root.remove(this.rig.root);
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

  setAvatarConfig(config, fallbackPreset = 0) {
    const normalized = normalizeAvatarConfig(config, fallbackPreset);
    const nextKey = serializeAvatarConfigKey(normalized);
    if (nextKey === this.avatarConfigKey && this.rig) {
      return this.avatarConfig;
    }

    const existingPos = this.rig?.root?.position?.clone() || null;
    this._disposeRig();

    const rig = buildStylizedHuman({
      name: 'LocalPlayer_Avatar',
      ...avatarConfigToBuildOptions(normalized),
      facingDir: -1,
    });
    if (existingPos) {
      rig.root.position.copy(existingPos);
    }
    rig.root.rotation.y = this.visualYaw;
    if (this.bubbleSprite) {
      rig.root.add(this.bubbleSprite);
    }
    this.root.add(rig.root);
    this.rig = rig;
    this.avatarPreset = normalized.preset;
    this.avatarConfig = normalized;
    this.avatarConfigKey = nextKey;
    return this.avatarConfig;
  }

  setAvatarPreset(presetIdx) {
    const idx = normalizeAvatarPreset(presetIdx);
    this.setAvatarConfig(avatarConfigFromPreset(idx), idx);
    return this.avatarPreset;
  }

  clearBubble() {
    if (!this.bubbleSprite) return;
    this.rig?.root?.remove?.(this.bubbleSprite);
    disposeObjectMaterials(this.bubbleSprite);
    this.bubbleSprite = null;
    this.bubbleUntil = 0;
  }

  showBubble({ text = '', icon = '', durationMs = 4500 } = {}) {
    if (!this.rig || !text) return false;
    this.clearBubble();
    const sprite = createBubbleSprite(text, icon, { y: 2.18, scaleX: 1.65, scaleY: 0.54 });
    sprite.name = 'Local_SpeechBubble';
    this.bubbleSprite = sprite;
    this.bubbleUntil = (typeof performance !== 'undefined' ? performance.now() : Date.now()) + durationMs;
    this.rig.root.add(sprite);
    return true;
  }

  triggerEmote(emoteId) {
    const emote = getEmote(emoteId);
    if (!this.rig || !emote) return false;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.emote = {
      id: emote.id,
      anim: emote.anim,
      startedAt: now,
      until: now + emote.durationMs,
    };
    this.showBubble({
      text: emote.label,
      icon: emote.icon,
      durationMs: emote.durationMs,
    });
    return true;
  }

  update({
    dt = 1 / 60,
    time = 0,
    player = null,
    controller = null,
    mallController = null,
    mallControllerB = null,
    pool = null,
    isMoving = false,
    visible = true,
  } = {}) {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (this.bubbleSprite && nowMs >= this.bubbleUntil) {
      this.clearBubble();
    }
    if (this.emote && nowMs >= this.emote.until) {
      this.emote = null;
    }

    if (!visible || !player || !this.rig) {
      this.root.visible = false;
      return;
    }
    this.root.visible = true;

    const clampedDt = Math.min(Math.max(dt || 0, 0), 0.1);
    const groundY = player.groundY(controller, mallController, mallControllerB);
    const inWater = Boolean(pool && player.zone === 'pool' && pool.isWater(player.x, player.z, player.floor));

    const firstFrame = this.prevX === null || this.prevZ === null;
    const dx = firstFrame ? 0 : player.x - this.prevX;
    const dz = firstFrame ? 0 : player.z - this.prevZ;
    const stepDist = Math.hypot(dx, dz);
    this.prevX = player.x;
    this.prevZ = player.z;

    const turnAlpha = 1 - Math.exp(-14 * clampedDt);
    if (firstFrame || stepDist > 2.5) {
      this.visualYaw = player.yaw;
    } else if (player.zone === 'cabin' || player.zone === 'mallCabin') {
      const diff = wrapAngle(player.yaw - this.visualYaw);
      this.visualYaw = wrapAngle(this.visualYaw + diff * turnAlpha);
    } else if (isMoving && stepDist > 1e-4) {
      const moveYaw = Math.atan2(-dx, -dz);
      const diff = wrapAngle(moveYaw - this.visualYaw);
      this.visualYaw = wrapAngle(this.visualYaw + diff * turnAlpha);
    }

    const activeMove = Boolean(isMoving && stepDist > 1e-4);
    if (activeMove) {
      this.walkPhase += Math.max(clampedDt * 7.5, stepDist * 3.6);
    }

    const walkAmp = activeMove ? 1 : 0;
    const swing = Math.sin(this.walkPhase) * (inWater ? 0.55 : 0.44) * walkAmp;
    const bob = inWater ? Math.sin(time * 2.4) * 0.025 : Math.abs(Math.cos(this.walkPhase)) * 0.02 * walkAmp;
    const renderY = (inWater ? groundY - 0.52 : groundY) + bob;

    this.rig.root.position.set(player.x, renderY, player.z);
    this.rig.root.rotation.y = this.visualYaw;

    applyAvatarEmotePose(this.rig, this.emote, swing, time, nowMs);
    if (inWater && !this.emote) {
      this.rig.body.rotation.x = 0.25;
      this.rig.arms[0].rotation.x = -0.75 + swing * 0.7;
      this.rig.arms[1].rotation.x = -0.75 - swing * 0.7;
    }
  }

  dispose() {
    this.clearBubble();
    this._disposeRig();
    this.root.parent?.remove?.(this.root);
  }
}
