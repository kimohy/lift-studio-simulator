import * as THREE from 'three';
import { buildStylizedHuman } from './character-builder.js';
import { PITCH } from './controller.js';
import {
  avatarConfigFromPreset,
  avatarConfigToBuildOptions,
  normalizeAvatarConfig,
  serializeAvatarConfigKey,
} from './shared/avatar-config.js';
import { normalizeAvatarPreset } from './shared/avatar-presets.js';
import { getEmote } from './shared/phrases.js';

export function wrapAngle(a) {
  let out = a;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return out;
}

export function disposeObjectMaterials(root) {
  root?.traverse?.((obj) => {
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
}

function createNameplateSprite(nickname, connected = true) {
  const canvas = document.createElement('canvas');
  canvas.width = 280;
  canvas.height = 68;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = connected ? 'rgba(13, 21, 28, 0.84)' : 'rgba(42, 26, 26, 0.78)';
    ctx.strokeStyle = connected ? 'rgba(159, 230, 195, 0.72)' : 'rgba(255, 165, 130, 0.72)';
    ctx.lineWidth = 3;
    const r = 16;
    const w = canvas.width - 8;
    const h = canvas.height - 12;
    const x = 4;
    const y = 6;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = connected ? '#e8f5ee' : '#ffd8cb';
    ctx.font = '600 24px "Segoe UI", "Malgun Gothic", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const label = connected ? nickname : `${nickname} (재접속 중)`;
    ctx.fillText(label.slice(0, 18), canvas.width / 2, canvas.height / 2 + 1);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: true,
    depthWrite: false,
  });
  material.userData.ownDisposable = true;
  const sprite = new THREE.Sprite(material);
  sprite.name = 'Remote_Nameplate';
  sprite.position.set(0, 2.02, 0);
  sprite.scale.set(1.22, 0.3, 1);
  return sprite;
}

function wrapKoreanLines(text, maxChars = 13) {
  const words = String(text || '').trim().split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if (!cur) {
      cur = w;
    } else if (cur.length + 1 + w.length <= maxChars) {
      cur += ' ' + w;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 2);
}

export function createBubbleSprite(text, icon = '', { y = 2.44, scaleX = 1.85, scaleY = 0.6 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = 420;
  canvas.height = 136;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const x = 10;
    const y = 8;
    const w = canvas.width - 20;
    const h = canvas.height - 28;
    const r = 22;

    ctx.fillStyle = 'rgba(247, 252, 249, 0.96)';
    ctx.strokeStyle = 'rgba(46, 130, 102, 0.9)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(canvas.width / 2 + 14, y + h);
    ctx.lineTo(canvas.width / 2, y + h + 16);
    ctx.lineTo(canvas.width / 2 - 14, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    const fullText = icon ? `${icon} ${text}` : text;
    const lines = wrapKoreanLines(fullText, 15);
    ctx.fillStyle = '#122620';
    ctx.font = '700 26px "Segoe UI", "Malgun Gothic", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (lines.length === 1) {
      ctx.fillText(lines[0], canvas.width / 2, y + h / 2);
    } else {
      ctx.fillText(lines[0], canvas.width / 2, y + h / 2 - 17);
      ctx.fillText(lines[1], canvas.width / 2, y + h / 2 + 17);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: true,
    depthWrite: false,
  });
  material.userData.ownDisposable = true;
  const sprite = new THREE.Sprite(material);
  sprite.name = 'Remote_SpeechBubble';
  sprite.position.set(0, y, 0);
  sprite.scale.set(scaleX, scaleY, 1);
  return sprite;
}

export function applyAvatarEmotePose(rig, emote, swing, time, nowMs) {
  const { body, head, arms, elbows, legs } = rig;
  legs[0].rotation.x = swing;
  legs[1].rotation.x = -swing;

  if (emote) {
    const age = (nowMs - emote.startedAt) / 1000;
    const anim = emote.anim;
    if (anim === 'wave' || anim === 'cheer') {
      arms[0].rotation.x = anim === 'cheer' ? -0.45 : -swing * 0.4;
      arms[0].rotation.z = anim === 'cheer' ? -0.95 - Math.sin(age * 7) * 0.25 : -0.07;
      arms[1].rotation.x = -0.35;
      arms[1].rotation.z = 0.92 + Math.sin(age * 7.5) * 0.28;
      elbows[1].rotation.z = 1.65 + Math.sin(age * 8) * 0.2;
      head.rotation.x = -0.06;
    } else if (anim === 'clap') {
      const clapBeat = Math.abs(Math.sin(age * 9));
      arms[0].rotation.x = -0.85;
      arms[1].rotation.x = -0.85;
      arms[0].rotation.z = 0.24 - clapBeat * 0.18;
      arms[1].rotation.z = -0.24 + clapBeat * 0.18;
      elbows[0].rotation.x = -0.5;
      elbows[1].rotation.x = -0.5;
      head.rotation.x = Math.sin(age * 4) * 0.04;
    } else if (anim === 'bow') {
      const dip = Math.sin(Math.min(1, age / 1.4) * Math.PI) * 0.42;
      body.rotation.x = dip;
      head.rotation.x = dip * 0.5;
      arms[0].rotation.x = 0;
      arms[1].rotation.x = 0;
      arms[0].rotation.z = -0.05;
      arms[1].rotation.z = 0.05;
    } else {
      body.rotation.x = 0;
      arms[0].rotation.x = -swing * 0.5;
      arms[0].rotation.z = -0.07;
      arms[1].rotation.x = -0.95 + Math.sin(age * 5) * 0.12;
      arms[1].rotation.z = 0.22;
      elbows[1].rotation.x = -0.4;
      head.rotation.x = Math.sin(age * 4) * 0.05;
    }
  } else {
    body.rotation.x = 0;
    arms[0].rotation.x = -swing * 0.65;
    arms[1].rotation.x = swing * 0.65;
    arms[0].rotation.z = -0.07;
    arms[1].rotation.z = 0.07;
    elbows[0].rotation.x = 0;
    elbows[1].rotation.x = 0;
    elbows[1].rotation.z = 0;
    head.rotation.x = 0;
  }
  head.rotation.z = Math.sin(time * 0.9) * 0.018;
}

/**
 * Renders and smoothly interpolates remote multiplayer participants in 3D space.
 */
export class RemotePlayersView {
  constructor(scene) {
    this.root = new THREE.Group();
    this.root.name = 'Remote_Players';
    this.root.userData.dynamic = true;
    scene.add(this.root);
    this.entries = new Map();
  }

  setPlayers(playersMap) {
    const incoming = playersMap instanceof Map ? playersMap : new Map();

    for (const [id, entry] of this.entries) {
      if (!incoming.has(id)) {
        this.disposeEntry(entry);
        this.entries.delete(id);
      }
    }

    for (const [id, data] of incoming) {
      const presetIdx = normalizeAvatarPreset(data.avatarPreset);
      const avatarConfig = data.avatarConfig
        ? normalizeAvatarConfig(data.avatarConfig, presetIdx)
        : avatarConfigFromPreset(presetIdx);
      const configKey = serializeAvatarConfigKey(avatarConfig, presetIdx);
      const existing = this.entries.get(id);
      if (!existing || existing.avatarConfigKey !== configKey) {
        if (existing) this.disposeEntry(existing);
        const created = this.buildEntry(id, data, presetIdx, avatarConfig, configKey);
        this.entries.set(id, created);
      } else {
        if (existing.nickname !== data.nickname || existing.connected !== Boolean(data.connected)) {
          existing.nickname = data.nickname;
          existing.connected = Boolean(data.connected);
          if (existing.nameplate) {
            existing.rig.root.remove(existing.nameplate);
            disposeObjectMaterials(existing.nameplate);
          }
          existing.nameplate = createNameplateSprite(existing.nickname, existing.connected);
          existing.rig.root.add(existing.nameplate);
        }
        existing.target = { ...data, avatarPreset: presetIdx, avatarConfig };
      }
    }
  }

  buildEntry(id, data, presetIdx, avatarConfig = null, configKey = '') {
    const resolvedConfig = avatarConfig || avatarConfigFromPreset(presetIdx);
    const rig = buildStylizedHuman({
      name: `RemotePlayer_${id}`,
      ...avatarConfigToBuildOptions(resolvedConfig, presetIdx),
      facingDir: -1,
    });

    const nameplate = createNameplateSprite(data.nickname || '투숙객', data.connected !== false);
    rig.root.add(nameplate);
    rig.root.position.set(data.x ?? 0, data.y ?? 0, data.z ?? 2.65);
    rig.root.rotation.y = data.yaw ?? 0;
    this.root.add(rig.root);

    return {
      sessionId: id,
      avatarPreset: presetIdx,
      avatarConfig: resolvedConfig,
      avatarConfigKey: configKey || serializeAvatarConfigKey(resolvedConfig, presetIdx),
      nickname: data.nickname || '투숙객',
      connected: data.connected !== false,
      rig,
      nameplate,
      x: data.x ?? 0,
      y: data.y ?? 0,
      z: data.z ?? 2.65,
      yaw: data.yaw ?? 0,
      floor: data.floor ?? 5,
      zone: data.zone || 'lobby',
      walkPhase: 0,
      bubbleSprite: null,
      bubbleUntil: 0,
      emote: null,
      target: { ...data, avatarPreset: presetIdx, avatarConfig: resolvedConfig },
    };
  }

  clearEntryBubble(entry) {
    if (!entry?.bubbleSprite) return;
    entry.rig?.root?.remove?.(entry.bubbleSprite);
    disposeObjectMaterials(entry.bubbleSprite);
    entry.bubbleSprite = null;
    entry.bubbleUntil = 0;
  }

  showBubble(sessionId, { text = '', icon = '', durationMs = 4500 } = {}) {
    const entry = this.entries.get(sessionId);
    if (!entry || !text) return false;
    this.clearEntryBubble(entry);
    const sprite = createBubbleSprite(text, icon);
    entry.bubbleSprite = sprite;
    entry.bubbleUntil = (typeof performance !== 'undefined' ? performance.now() : Date.now()) + durationMs;
    entry.rig.root.add(sprite);
    return true;
  }

  triggerEmote(sessionId, emoteId) {
    const entry = this.entries.get(sessionId);
    const emote = getEmote(emoteId);
    if (!entry || !emote) return false;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    entry.emote = {
      id: emote.id,
      anim: emote.anim,
      startedAt: now,
      until: now + emote.durationMs,
    };
    this.showBubble(sessionId, {
      text: emote.label,
      icon: emote.icon,
      durationMs: emote.durationMs,
    });
    return true;
  }

  disposeEntry(entry) {
    if (!entry?.rig?.root) return;
    this.clearEntryBubble(entry);
    this.root.remove(entry.rig.root);
    disposeObjectMaterials(entry.nameplate);
    entry.rig.root.traverse?.((obj) => {
      if (obj.material && obj.material.userData?.ownDisposable) {
        obj.material.map?.dispose?.();
        obj.material.dispose?.();
      }
    });
  }

  clear() {
    for (const entry of this.entries.values()) {
      this.disposeEntry(entry);
    }
    this.entries.clear();
  }

  update(dt, time, visibleFloor, viewMode, controller = null, mallController = null, mallControllerB = null) {
    if (viewMode === 'controller') {
      this.root.visible = false;
      return;
    }
    this.root.visible = true;

    const clampedDt = Math.min(Math.max(dt || 0, 0), 0.1);
    const alpha = 1 - Math.exp(-12 * clampedDt);
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();

    for (const entry of this.entries.values()) {
      if (entry.bubbleSprite && nowMs >= entry.bubbleUntil) {
        this.clearEntryBubble(entry);
      }
      if (entry.emote && nowMs >= entry.emote.until) {
        entry.emote = null;
      }

      const t = entry.target;
      if (!t || t.zone === 'room') {
        entry.rig.root.visible = false;
        continue;
      }

      let visible = false;
      if (t.zone === 'cabin' || t.zone === 'mallCabin') {
        visible = true;
      } else if (viewMode === 'shaft') {
        visible = t.z <= 4.0 || t.x <= -14.0;
      } else if (viewMode === 'lobby') {
        visible = t.floor === visibleFloor && t.z <= 4.0;
      } else if (viewMode === 'exterior') {
        visible = t.floor === 5 && t.z >= 16;
      } else {
        visible = Math.abs((t.floor ?? 5) - visibleFloor) <= 1 || t.x <= -14.0;
      }

      entry.rig.root.visible = visible;

      const dist = Math.hypot((t.x ?? 0) - entry.x, (t.z ?? 0) - entry.z);
      const snap = dist > 6.0 || t.floor !== entry.floor || t.zone !== entry.zone;

      if (snap) {
        entry.x = t.x ?? 0;
        entry.y = t.y ?? 0;
        entry.z = t.z ?? 0;
        entry.yaw = t.yaw ?? 0;
        entry.floor = t.floor ?? 5;
        entry.zone = t.zone || 'lobby';
      } else {
        entry.x += ((t.x ?? 0) - entry.x) * alpha;
        entry.z += ((t.z ?? 0) - entry.z) * alpha;
        entry.y += ((t.y ?? 0) - entry.y) * alpha;
        const yawDiff = wrapAngle((t.yaw ?? 0) - entry.yaw);
        entry.yaw = wrapAngle(entry.yaw + yawDiff * alpha);
      }

      let renderY = entry.y;
      if (entry.zone === 'cabin' && controller) {
        renderY = controller.position - 5 * PITCH;
      } else if (entry.zone === 'mallCabin') {
        const mc = t.activeMallCar === 'B' ? mallControllerB : mallController;
        if (mc) renderY = mc.position - 5 * PITCH;
      }

      const stepDist = snap ? 0 : Math.hypot(((t.x ?? 0) - entry.x) * alpha, ((t.z ?? 0) - entry.z) * alpha);
      const isWalking = Boolean(t.moving) || (!snap && dist > 0.04);
      if (isWalking) {
        entry.walkPhase += Math.max(clampedDt * 7.5, stepDist * 3.6);
      }

      const walkAmp = isWalking ? 1 : 0;
      const swing = Math.sin(entry.walkPhase) * 0.44 * walkAmp;
      const bob = Math.abs(Math.cos(entry.walkPhase)) * 0.02 * walkAmp;

      const { root } = entry.rig;
      root.position.set(entry.x, renderY + bob, entry.z);
      root.rotation.y = entry.yaw;
      applyAvatarEmotePose(entry.rig, entry.emote, swing, time, nowMs);
    }
  }
}
