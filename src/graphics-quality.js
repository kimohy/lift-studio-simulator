export const QUALITY_ORDER = ['low', 'medium', 'high'];

export const QUALITY_PRESETS = {
  low: {
    id: 'low',
    label: '저화질 (모바일 절전)',
    buttonLabel: '⚡ 저화질',
    maxPixelRatio: 0.85,
    maxPixels: 750000,
    postProcessing: false,
    weatherParticles: false,
    cameraFar: 145,
    environmentIntensity: 0.38,
  },
  medium: {
    id: 'medium',
    label: '표준',
    buttonLabel: '✨ 표준',
    maxPixelRatio: 1.15,
    maxPixels: 1550000,
    postProcessing: false,
    weatherParticles: true,
    cameraFar: 220,
    environmentIntensity: 0.55,
  },
  high: {
    id: 'high',
    label: '고화질 (PC)',
    buttonLabel: '💎 고화질',
    maxPixelRatio: 1.6,
    maxPixels: 2600000,
    postProcessing: true,
    weatherParticles: true,
    cameraFar: 260,
    environmentIntensity: 0.68,
  },
};

export function normalizeQualityId(id) {
  if (typeof id !== 'string') return null;
  const trimmed = id.trim().toLowerCase();
  return Object.hasOwn(QUALITY_PRESETS, trimmed) ? trimmed : null;
}

export function getQualityPreset(id) {
  return QUALITY_PRESETS[normalizeQualityId(id) || 'medium'];
}

export function detectDefaultQuality(env = null) {
  const nav = env?.navigator ?? (typeof globalThis !== 'undefined' ? globalThis.navigator : null);
  const win = env?.window ?? (typeof globalThis !== 'undefined' ? globalThis.window : null);

  const userAgent = String(env?.userAgent ?? nav?.userAgent ?? '');
  const maxTouchPoints = Number(env?.maxTouchPoints ?? nav?.maxTouchPoints ?? 0) || 0;
  const innerWidth = Number(env?.innerWidth ?? win?.innerWidth ?? 0) || 0;
  const hardwareConcurrency = Number(env?.hardwareConcurrency ?? nav?.hardwareConcurrency ?? 0) || 0;
  const deviceMemory = Number(env?.deviceMemory ?? nav?.deviceMemory ?? 0) || 0;
  const coarsePointer =
    typeof env?.coarsePointer === 'boolean'
      ? env.coarsePointer
      : Boolean(win?.matchMedia?.('(pointer: coarse)')?.matches);

  if (/Mobi|Android|iPhone|iPad|iPod/i.test(userAgent)) return 'low';
  if (coarsePointer) return 'low';
  if (maxTouchPoints > 0 && innerWidth > 0 && innerWidth <= 900) return 'low';
  if (hardwareConcurrency > 0 && hardwareConcurrency <= 4 && deviceMemory > 0 && deviceMemory <= 4) {
    return 'low';
  }
  return 'medium';
}

export function computeEffectivePixelRatio({
  devicePixelRatio = 1,
  width = 1280,
  height = 720,
  preset = QUALITY_PRESETS.medium,
} = {}) {
  const safeDpr = Math.max(Number(devicePixelRatio) || 1, 0.5);
  const activePreset = getQualityPreset(preset?.id ?? preset);
  const safeW = Number(width);
  const safeH = Number(height);
  if (!Number.isFinite(safeW) || !Number.isFinite(safeH) || safeW <= 0 || safeH <= 0) {
    return Math.max(0.5, Math.min(safeDpr, activePreset.maxPixelRatio));
  }
  const budgetRatio = Math.sqrt(activePreset.maxPixels / (safeW * safeH));
  return Math.max(0.5, Math.min(safeDpr, activePreset.maxPixelRatio, budgetRatio));
}
