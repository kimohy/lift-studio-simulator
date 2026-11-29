import { PITCH } from './controller.js';
import { MALL_LIFT_2_X, MALL_LIFT_X, MALL_LIFT_Z } from './hotel-world.js';

function computeShaftAudioGain(player, ctrl, shaftX, shaftZ, maxVerticalRange) {
  if (!ctrl) return 0;
  const dx = player.x - shaftX;
  const dz = Math.max(0, player.z - shaftZ);
  const dist2D = Math.hypot(dx, dz);
  const fullRange = 2.6;
  const maxRange = 7.5;
  if (dist2D >= maxRange || Math.abs(dx) > 4.2) {
    return 0;
  }
  const horizontalGain =
    dist2D <= fullRange ? 1 : Math.max(0, 1 - (dist2D - fullRange) / (maxRange - fullRange));
  const playerY = typeof player.groundY === 'function' ? player.groundY(ctrl) : (player.floor - 5) * PITCH;
  const cabinY = (ctrl.position ?? 5 * PITCH) - 5 * PITCH;
  const dy = Math.abs(playerY - cabinY);
  if (dy >= maxVerticalRange) {
    return 0;
  }
  const verticalGain = dy <= 0.35 ? 1 : Math.max(0, 1 - (dy - 0.35) / (maxVerticalRange - 0.35));
  const combined = horizontalGain * verticalGain;
  return Math.round(combined * combined * 1000) / 1000;
}

/**
 * Computes the spatial audio gain (0.0 to 1.0) for elevator-related sounds
 * (voice announcements, arrival chimes, emergency alarm) based on the listener's
 * current mode, zone, horizontal distance to the shaft entrance, and vertical
 * distance to the elevator cabin.
 */
export function computeElevatorAudioGain(
  {
    gameActive = false,
    player = null,
    view = 'lobby',
    stairs = null,
    mallController = null,
    mallControllerB = null,
  } = {},
  controller
) {
  if (!controller) return 1;

  // Observer mode: audible when inspecting the elevator, silent in far exterior view
  if (!gameActive || !player) {
    if (view === 'exterior') return 0;
    return 1;
  }

  // Inside any elevator cabin or standing in a doorway threshold: 100% audible
  if (
    player.zone === 'cabin' ||
    player.inDoorway?.() ||
    player.zone === 'mallCabin' ||
    player.inMallDoorway?.()
  ) {
    return 1;
  }

  // Inside an enclosed guest room or far on the vehicle ramp: completely silent
  if (player.zone === 'room' || player.zone === 'ramp') {
    return 0;
  }

  // Inside the stairwell: if the stairwell door on the player's floor is closed, block sound
  if (player.zone === 'stairs' && stairs) {
    const door = stairs.doors?.[player.floor];
    if (door && door.open < 0.2) return 0;
  }

  const maxVerticalRange = PITCH * 2;
  let best = computeShaftAudioGain(player, controller, 0, 1.4, maxVerticalRange);

  if (player.zone !== 'stairs') {
    if (mallController) {
      best = Math.max(best, computeShaftAudioGain(player, mallController, MALL_LIFT_X, MALL_LIFT_Z + 1.2, maxVerticalRange));
    }
    if (mallControllerB) {
      best = Math.max(best, computeShaftAudioGain(player, mallControllerB, MALL_LIFT_2_X, MALL_LIFT_Z + 1.2, maxVerticalRange));
    }
  }

  return best;
}

/**
 * Lightweight procedural sound effects synthesizer using Web Audio API.
 * Requires zero external audio assets and degrades gracefully in headless/test environments.
 */
export class HotelSoundEffects {
  constructor(getContext = () => null, getVolume = () => 0.65, isEnabled = () => false) {
    this.getContext = getContext;
    this.getVolume = getVolume;
    this.isEnabled = isEnabled;
  }

  tone(freq, duration = 0.08, { type = 'sine', delay = 0, gainScale = 0.08, endFreq = null } = {}) {
    if (!this.isEnabled?.()) return false;
    const ctx = this.getContext?.();
    const vol = Number(this.getVolume?.() ?? 0.65);
    if (!ctx || vol <= 0.001) return false;
    try {
      if (ctx.state === 'suspended') {
        ctx.resume?.().catch?.(() => {});
      }
      const t = (ctx.currentTime ?? 0) + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime?.(freq, t);
      if (endFreq && osc.frequency.exponentialRampToValueAtTime) {
        osc.frequency.exponentialRampToValueAtTime(endFreq, t + duration);
      } else {
        osc.frequency.value = freq;
      }
      const peak = Math.max(0.001, gainScale * vol);
      gain.gain.setValueAtTime?.(0.0001, t);
      gain.gain.linearRampToValueAtTime?.(peak, t + 0.01);
      gain.gain.exponentialRampToValueAtTime?.(0.0001, t + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.onended = () => {
        try {
          osc.disconnect?.();
          gain.disconnect?.();
        } catch {}
      };
      osc.start(t);
      osc.stop(t + duration + 0.01);
      return true;
    } catch {
      return false;
    }
  }

  playButton() {
    return this.tone(1046.5, 0.055, { type: 'sine', gainScale: 0.06, endFreq: 1318.5 });
  }

  playKeycard(granted = true) {
    if (granted === false) {
      const a = this.tone(260, 0.08, { type: 'sawtooth', gainScale: 0.06 });
      const b = this.tone(190, 0.13, { type: 'sawtooth', delay: 0.095, gainScale: 0.065 });
      return a || b;
    }
    const a = this.tone(987.77, 0.075, { type: 'triangle', gainScale: 0.075 });
    const b = this.tone(1479.98, 0.12, { type: 'triangle', delay: 0.085, gainScale: 0.085 });
    return a || b;
  }

  playRobot() {
    const a = this.tone(783.99, 0.065, { type: 'sine', gainScale: 0.065 });
    const b = this.tone(1174.66, 0.075, { type: 'sine', delay: 0.07, gainScale: 0.07 });
    const c = this.tone(1567.98, 0.11, { type: 'sine', delay: 0.145, gainScale: 0.075 });
    return a || b || c;
  }

  playWater() {
    const a = this.tone(320, 0.14, { type: 'sine', gainScale: 0.055, endFreq: 580 });
    const b = this.tone(480, 0.16, { type: 'sine', delay: 0.06, gainScale: 0.05, endFreq: 260 });
    return a || b;
  }

  playIntercom() {
    const a = this.tone(880, 0.08, { type: 'sine', gainScale: 0.08 });
    const b = this.tone(1320, 0.12, { type: 'sine', delay: 0.09, gainScale: 0.075, endFreq: 1760 });
    return a || b;
  }

  playMusic(trackId = 'chanson') {
    if (trackId === 'off') {
      return this.tone(330, 0.12, { type: 'sine', gainScale: 0.05, endFreq: 165 });
    }
    if (trackId === 'bossa') {
      const a = this.tone(349.23, 0.14, { type: 'triangle', gainScale: 0.06 });
      const b = this.tone(440.0, 0.14, { type: 'triangle', delay: 0.08, gainScale: 0.06 });
      const c = this.tone(523.25, 0.16, { type: 'triangle', delay: 0.16, gainScale: 0.065 });
      const d = this.tone(587.33, 0.22, { type: 'triangle', delay: 0.24, gainScale: 0.07 });
      return a || b || c || d;
    }
    if (trackId === 'strings') {
      const a = this.tone(659.25, 0.12, { type: 'sawtooth', gainScale: 0.045 });
      const b = this.tone(830.61, 0.12, { type: 'sawtooth', delay: 0.08, gainScale: 0.045 });
      const c = this.tone(987.77, 0.14, { type: 'sawtooth', delay: 0.16, gainScale: 0.05 });
      const d = this.tone(1318.51, 0.24, { type: 'sawtooth', delay: 0.24, gainScale: 0.055 });
      return a || b || c || d;
    }
    // Default 'chanson' / piano arpeggio
    const a = this.tone(523.25, 0.15, { type: 'sine', gainScale: 0.06 });
    const b = this.tone(659.25, 0.15, { type: 'sine', delay: 0.09, gainScale: 0.065 });
    const c = this.tone(783.99, 0.16, { type: 'sine', delay: 0.18, gainScale: 0.07 });
    const d = this.tone(987.77, 0.25, { type: 'sine', delay: 0.27, gainScale: 0.075 });
    return a || b || c || d;
  }

  playDoorMove() {
    return this.tone(260, 0.35, { type: 'sine', gainScale: 0.045, endFreq: 340 });
  }

  playDoorLatch() {
    const a = this.tone(140, 0.06, { type: 'triangle', gainScale: 0.08, endFreq: 90 });
    const b = this.tone(220, 0.04, { type: 'sine', delay: 0.02, gainScale: 0.05 });
    return a || b;
  }

  playEscalatorRoll() {
    const a = this.tone(90, 0.22, { type: 'triangle', gainScale: 0.035, endFreq: 85 });
    const b = this.tone(180, 0.18, { type: 'sine', delay: 0.05, gainScale: 0.025, endFreq: 170 });
    return a || b;
  }

  playCarChirp() {
    const a = this.tone(2100, 0.06, { type: 'sine', gainScale: 0.07 });
    const b = this.tone(2100, 0.08, { type: 'sine', delay: 0.09, gainScale: 0.075 });
    return a || b;
  }

  playCoffeeSip() {
    const a = this.tone(380, 0.12, { type: 'sine', gainScale: 0.055, endFreq: 280 });
    const b = this.tone(540, 0.09, { type: 'sine', delay: 0.06, gainScale: 0.04, endFreq: 360 });
    return a || b;
  }

  playSplash() {
    const a = this.tone(520, 0.16, { type: 'sine', gainScale: 0.06, endFreq: 220 });
    const b = this.tone(360, 0.22, { type: 'triangle', delay: 0.04, gainScale: 0.055, endFreq: 160 });
    return a || b;
  }

  playOpticZoom() {
    return this.tone(1150, 0.25, { type: 'sine', gainScale: 0.045, endFreq: 1650 });
  }

  playBuzzer() {
    return this.tone(440, 0.22, { type: 'sawtooth', gainScale: 0.07 });
  }

  playFootstep(surface = 'marble', sprint = false) {
    const scale = sprint ? 1.25 : 1.0;
    if (surface === 'water') {
      const a = this.tone(340, 0.09, { type: 'sine', gainScale: 0.032 * scale, endFreq: 190 });
      const b = this.tone(480, 0.07, { type: 'triangle', delay: 0.025, gainScale: 0.024 * scale, endFreq: 260 });
      return a || b;
    }
    if (surface === 'wood') {
      const a = this.tone(165, 0.045, { type: 'triangle', gainScale: 0.038 * scale, endFreq: 82 });
      const b = this.tone(290, 0.028, { type: 'sine', delay: 0.008, gainScale: 0.022 * scale, endFreq: 140 });
      return a || b;
    }
    if (surface === 'concrete') {
      return this.tone(130, 0.05, { type: 'triangle', gainScale: 0.036 * scale, endFreq: 68 });
    }
    if (surface === 'metal') {
      const a = this.tone(240, 0.04, { type: 'triangle', gainScale: 0.032 * scale, endFreq: 110 });
      const b = this.tone(620, 0.022, { type: 'sine', gainScale: 0.016 * scale, endFreq: 310 });
      return a || b;
    }
    // Default 'marble' / polished luxury stone
    const a = this.tone(210, 0.038, { type: 'sine', gainScale: 0.034 * scale, endFreq: 95 });
    const b = this.tone(780, 0.02, { type: 'triangle', delay: 0.005, gainScale: 0.018 * scale, endFreq: 420 });
    return a || b;
  }

  playAmenity() {
    const a = this.tone(659.25, 0.09, { type: 'sine', gainScale: 0.06 });
    const b = this.tone(987.77, 0.14, { type: 'sine', delay: 0.075, gainScale: 0.068 });
    const c = this.tone(1318.51, 0.18, { type: 'triangle', delay: 0.15, gainScale: 0.072 });
    return a || b || c;
  }

  playQuestComplete() {
    const notes = [523.25, 659.25, 783.99, 987.77, 1174.66];
    let ok = false;
    notes.forEach((freq, idx) => {
      const played = this.tone(freq, 0.22, {
        type: 'triangle',
        delay: idx * 0.075,
        gainScale: 0.065 + idx * 0.004,
      });
      if (played) ok = true;
    });
    return ok;
  }

  playCarIgnition() {
    const chirp1 = this.tone(1820, 0.055, { type: 'sine', gainScale: 0.065 });
    const chirp2 = this.tone(2180, 0.065, { type: 'sine', delay: 0.075, gainScale: 0.07 });
    const starter = this.tone(95, 0.28, { type: 'sawtooth', delay: 0.16, gainScale: 0.045, endFreq: 165 });
    const purr = this.tone(142, 0.42, { type: 'triangle', delay: 0.36, gainScale: 0.055, endFreq: 88 });
    return chirp1 || chirp2 || starter || purr;
  }

  playWeatherChime() {
    const a = this.tone(587.33, 0.14, { type: 'sine', gainScale: 0.05, endFreq: 783.99 });
    const b = this.tone(880, 0.18, { type: 'triangle', delay: 0.09, gainScale: 0.055, endFreq: 1174.66 });
    return a || b;
  }

  playPianoChord() {
    const notes = [261.63, 329.63, 392.0, 493.88];
    let ok = false;
    notes.forEach((f, i) => {
      if (this.tone(f, 0.45, { type: 'sine', delay: i * 0.065, gainScale: 0.062 })) ok = true;
    });
    return ok;
  }

  playCameraShutter() {
    const a = this.tone(1600, 0.045, { type: 'triangle', gainScale: 0.075, endFreq: 900 });
    const b = this.tone(2200, 0.065, { type: 'sine', delay: 0.055, gainScale: 0.055 });
    return a || b;
  }

  playArcadeWin() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    let ok = false;
    notes.forEach((f, i) => {
      const type = i === notes.length - 1 ? 'square' : 'triangle';
      if (this.tone(f, 0.16, { type, delay: i * 0.07, gainScale: 0.05 })) ok = true;
    });
    return ok;
  }

  playSlideWhoosh() {
    const a = this.tone(680, 0.35, { type: 'sine', gainScale: 0.065, endFreq: 220 });
    const b = this.tone(920, 0.28, { type: 'triangle', delay: 0.06, gainScale: 0.035, endFreq: 310 });
    return a || b;
  }

  playCoinSplash() {
    const a = this.tone(1480, 0.08, { type: 'sine', gainScale: 0.06 });
    const b = this.tone(1975, 0.11, { type: 'sine', delay: 0.055, gainScale: 0.055 });
    const c = this.tone(420, 0.18, { type: 'sine', delay: 0.13, gainScale: 0.05, endFreq: 240 });
    return a || b || c;
  }
}

