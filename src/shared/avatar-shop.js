import {
  BAG_STYLES,
  BLUSH_STYLES,
  BOTTOM_STYLES,
  EYEBROW_STYLES,
  EYE_STYLES,
  FACIAL_HAIR_STYLES,
  FACE_SHAPES,
  GLASSES_STYLES,
  HAIR_STYLES,
  HAT_STYLES,
  MOUTH_STYLES,
  PROP_STYLES,
  SHOE_STYLES,
  TOP_STYLES,
  normalizeAvatarConfig,
} from './avatar-config.js';

export const STARTING_COINS = 300;

export const SHOP_CATEGORIES = Object.freeze([
  Object.freeze({
    category: 'faceShape',
    label: '얼굴형',
    tab: 'face',
    options: FACE_SHAPES,
    defaultFree: 'oval',
    prices: { oval: 0, round: 40, sharp: 40 },
  }),
  Object.freeze({
    category: 'eyeStyle',
    label: '눈 모양',
    tab: 'face',
    options: EYE_STYLES,
    defaultFree: 'classic',
    prices: { classic: 0, round: 50, gentle: 60, sharp: 70, wink: 90 },
  }),
  Object.freeze({
    category: 'eyebrowStyle',
    label: '눈썹',
    tab: 'face',
    options: EYEBROW_STYLES,
    defaultFree: 'natural',
    prices: { natural: 0, soft: 30, thick: 40, arched: 50 },
  }),
  Object.freeze({
    category: 'mouthStyle',
    label: '표정 · 입',
    tab: 'face',
    options: MOUTH_STYLES,
    defaultFree: 'smile',
    prices: { neutral: 0, smile: 0, grin: 60, cat: 80 },
  }),
  Object.freeze({
    category: 'blush',
    label: '볼터치',
    tab: 'face',
    options: BLUSH_STYLES,
    defaultFree: 'none',
    prices: { none: 0, soft: 50, rosy: 70 },
  }),
  Object.freeze({
    category: 'glasses',
    label: '안경 · 선글라스',
    tab: 'face',
    options: GLASSES_STYLES,
    defaultFree: 'none',
    prices: { none: 0, round: 90, square: 100, sunglasses: 140, visor: 220 },
  }),
  Object.freeze({
    category: 'facialHair',
    label: '수염',
    tab: 'face',
    options: FACIAL_HAIR_STYLES,
    defaultFree: 'none',
    prices: { none: 0, stubble: 40, mustache: 60, beard: 80 },
  }),
  Object.freeze({
    category: 'hairStyle',
    label: '헤어스타일',
    tab: 'hair',
    options: HAIR_STYLES,
    defaultFree: 'short',
    prices: {
      short: 0,
      long: 0,
      buzz: 40,
      parted: 70,
      bob: 80,
      ponytail: 100,
      curly: 110,
      spiky: 120,
      twinBuns: 150,
    },
  }),
  Object.freeze({
    category: 'topStyle',
    label: '상의',
    tab: 'outfit',
    options: TOP_STYLES,
    defaultFree: 'suit',
    prices: {
      suit: 0,
      tshirt: 0,
      hoodie: 120,
      sweater: 130,
      vest: 140,
      coat: 180,
      dress: 200,
    },
  }),
  Object.freeze({
    category: 'bottomStyle',
    label: '하의',
    tab: 'outfit',
    options: BOTTOM_STYLES,
    defaultFree: 'trousers',
    prices: {
      trousers: 0,
      shorts: 70,
      jeans: 80,
      skirt: 100,
      pleatedSkirt: 130,
    },
  }),
  Object.freeze({
    category: 'shoeStyle',
    label: '신발',
    tab: 'shoes',
    options: SHOE_STYLES,
    defaultFree: 'dress',
    prices: {
      dress: 0,
      loafers: 70,
      sandals: 80,
      sneakers: 120,
      boots: 150,
    },
  }),
  Object.freeze({
    category: 'hat',
    label: '모자 · 헤드웨어',
    tab: 'accessories',
    options: HAT_STYLES,
    defaultFree: 'none',
    prices: {
      none: 0,
      cap: 90,
      beanie: 100,
      bellhop: 120,
      beret: 130,
      fedora: 160,
      crown: 300,
    },
  }),
  Object.freeze({
    category: 'prop',
    label: '손 소품',
    tab: 'accessories',
    options: PROP_STYLES,
    defaultFree: 'none',
    prices: {
      none: 0,
      cup: 60,
      briefcase: 110,
      umbrella: 130,
      suitcase: 160,
    },
  }),
  Object.freeze({
    category: 'bag',
    label: '가방',
    tab: 'accessories',
    options: BAG_STYLES,
    defaultFree: 'none',
    prices: {
      none: 0,
      tote: 100,
      backpack: 150,
    },
  }),
]);

export function getItemKey(category, id) {
  return `${category}:${id}`;
}

const catalogList = [];
const catalogMap = new Map();
const categoryMetaMap = new Map();
const freeKeys = [];

for (const meta of SHOP_CATEGORIES) {
  categoryMetaMap.set(meta.category, meta);
  for (const opt of meta.options) {
    const price = Number(meta.prices[opt.id] ?? 0);
    const key = getItemKey(meta.category, opt.id);
    const entry = Object.freeze({
      key,
      category: meta.category,
      categoryLabel: meta.label,
      tab: meta.tab,
      id: opt.id,
      label: opt.label,
      price,
    });
    catalogList.push(entry);
    catalogMap.set(key, entry);
    if (price <= 0) {
      freeKeys.push(key);
    }
  }
}

export const SHOP_CATALOG = Object.freeze(catalogList);
export const DEFAULT_OWNED_ITEMS = Object.freeze(freeKeys);

export function getShopItem(category, id) {
  return catalogMap.get(getItemKey(category, id)) ?? null;
}

export function getItemPrice(category, id) {
  return getShopItem(category, id)?.price ?? 0;
}

export function isItemOwned(ownedSet, category, id) {
  const item = getShopItem(category, id);
  if (!item || item.price <= 0) return true;
  if (!ownedSet) return false;
  if (typeof ownedSet.has === 'function') return ownedSet.has(item.key);
  if (Array.isArray(ownedSet)) return ownedSet.includes(item.key);
  return false;
}

export function getUnownedItemsInConfig(config, ownedSet) {
  const normalized = normalizeAvatarConfig(config);
  const items = [];
  let totalCost = 0;
  for (const meta of SHOP_CATEGORIES) {
    const val = normalized[meta.category];
    if (!isItemOwned(ownedSet, meta.category, val)) {
      const item = getShopItem(meta.category, val);
      if (item) {
        items.push(item);
        totalCost += item.price;
      }
    }
  }
  return { items, totalCost };
}

export function sanitizeEquippedConfig(config, ownedSet, fallbackConfig = null) {
  const normalized = normalizeAvatarConfig(config);
  const fallback = fallbackConfig ? normalizeAvatarConfig(fallbackConfig) : null;
  const out = { ...normalized };
  for (const meta of SHOP_CATEGORIES) {
    const val = out[meta.category];
    if (!isItemOwned(ownedSet, meta.category, val)) {
      const fbVal = fallback?.[meta.category];
      out[meta.category] = fbVal && isItemOwned(ownedSet, meta.category, fbVal) ? fbVal : meta.defaultFree;
    }
  }
  return normalizeAvatarConfig(out, out.preset);
}

export function isPlayerInMall(player) {
  return Boolean(player && (player.zone === 'mallCabin' || player.x <= -12.0));
}

export function canEquipAvatarAtLocation({ inMall = false, fromShop = false } = {}) {
  return !inMall && !fromShop;
}

export function shopThemeToStudioTab(theme) {
  switch (theme) {
    case 'eyewear':
      return 'face';
    case 'beauty':
      return 'hair';
    case 'sneakers':
      return 'shoes';
    case 'streetwear':
    case 'chanel':
      return 'outfit';
    case 'hermes':
    case 'watchJewelry':
    case 'apple':
    case 'galaxy':
    case 'playstation':
    case 'lego':
      return 'accessories';
    default:
      return 'shop';
  }
}
