import { AVATAR_PRESETS, getAvatarPreset, normalizeAvatarPreset } from './avatar-presets.js';

export const FACE_SHAPES = Object.freeze([
  Object.freeze({ id: 'oval', label: '계란형' }),
  Object.freeze({ id: 'round', label: '둥근형' }),
  Object.freeze({ id: 'sharp', label: '샤프형' }),
]);

export const EYE_STYLES = Object.freeze([
  Object.freeze({ id: 'classic', label: '클래식' }),
  Object.freeze({ id: 'round', label: '초롱초롱' }),
  Object.freeze({ id: 'gentle', label: '온화한 눈' }),
  Object.freeze({ id: 'sharp', label: '시크한 눈' }),
  Object.freeze({ id: 'wink', label: '윙크' }),
]);

export const EYEBROW_STYLES = Object.freeze([
  Object.freeze({ id: 'natural', label: '내추럴' }),
  Object.freeze({ id: 'arched', label: '아치형' }),
  Object.freeze({ id: 'thick', label: '짙은 눈썹' }),
  Object.freeze({ id: 'soft', label: '순한 일자' }),
]);

export const MOUTH_STYLES = Object.freeze([
  Object.freeze({ id: 'neutral', label: '차분함' }),
  Object.freeze({ id: 'smile', label: '미소' }),
  Object.freeze({ id: 'grin', label: '활짝 웃음' }),
  Object.freeze({ id: 'cat', label: '고양이 입' }),
]);

export const BLUSH_STYLES = Object.freeze([
  Object.freeze({ id: 'none', label: '없음' }),
  Object.freeze({ id: 'soft', label: '은은한 볼터치' }),
  Object.freeze({ id: 'rosy', label: '생기 발그레' }),
]);

export const GLASSES_STYLES = Object.freeze([
  Object.freeze({ id: 'none', label: '없음' }),
  Object.freeze({ id: 'round', label: '라운드 안경' }),
  Object.freeze({ id: 'square', label: '스퀘어 안경' }),
  Object.freeze({ id: 'sunglasses', label: '선글라스' }),
  Object.freeze({ id: 'visor', label: '미래형 바이저' }),
]);

export const FACIAL_HAIR_STYLES = Object.freeze([
  Object.freeze({ id: 'none', label: '없음' }),
  Object.freeze({ id: 'stubble', label: '가벼운 수염' }),
  Object.freeze({ id: 'mustache', label: '콧수염' }),
  Object.freeze({ id: 'beard', label: '턱수염' }),
]);

export const HAIR_STYLES = Object.freeze([
  Object.freeze({ id: 'short', label: '단정 쇼트' }),
  Object.freeze({ id: 'parted', label: '가르마 펌' }),
  Object.freeze({ id: 'bob', label: '단발 보브' }),
  Object.freeze({ id: 'long', label: '긴 생머리' }),
  Object.freeze({ id: 'ponytail', label: '포니테일' }),
  Object.freeze({ id: 'twinBuns', label: '트윈 번' }),
  Object.freeze({ id: 'spiky', label: '스파이키' }),
  Object.freeze({ id: 'curly', label: '컬리 웨이브' }),
  Object.freeze({ id: 'buzz', label: '버즈 컷' }),
]);

export const TOP_STYLES = Object.freeze([
  Object.freeze({ id: 'suit', label: '테일러드 수트' }),
  Object.freeze({ id: 'hoodie', label: '후드티' }),
  Object.freeze({ id: 'tshirt', label: '반팔 티셔츠' }),
  Object.freeze({ id: 'coat', label: '롱 코트' }),
  Object.freeze({ id: 'sweater', label: '터틀넥 니트' }),
  Object.freeze({ id: 'vest', label: '베스트 셔츠' }),
  Object.freeze({ id: 'dress', label: '원피스' }),
]);

export const BOTTOM_STYLES = Object.freeze([
  Object.freeze({ id: 'trousers', label: '슬랙스' }),
  Object.freeze({ id: 'jeans', label: '데님 진' }),
  Object.freeze({ id: 'shorts', label: '반바지' }),
  Object.freeze({ id: 'skirt', label: '플레어 스커트' }),
  Object.freeze({ id: 'pleatedSkirt', label: '플리츠 스커트' }),
]);

export const SHOE_STYLES = Object.freeze([
  Object.freeze({ id: 'dress', label: '드레스 구두' }),
  Object.freeze({ id: 'sneakers', label: '스니커즈' }),
  Object.freeze({ id: 'boots', label: '앵클 부츠' }),
  Object.freeze({ id: 'loafers', label: '로퍼' }),
  Object.freeze({ id: 'sandals', label: '리조트 샌들' }),
]);

export const HAT_STYLES = Object.freeze([
  Object.freeze({ id: 'none', label: '없음' }),
  Object.freeze({ id: 'bellhop', label: '벨보이 모자' }),
  Object.freeze({ id: 'cap', label: '볼캡' }),
  Object.freeze({ id: 'beanie', label: '니트 비니' }),
  Object.freeze({ id: 'beret', label: '베레모' }),
  Object.freeze({ id: 'fedora', label: '페도라' }),
  Object.freeze({ id: 'crown', label: '미니 크라운' }),
]);

export const PROP_STYLES = Object.freeze([
  Object.freeze({ id: 'none', label: '없음' }),
  Object.freeze({ id: 'cup', label: '커피 컵' }),
  Object.freeze({ id: 'briefcase', label: '브리프케이스' }),
  Object.freeze({ id: 'suitcase', label: '캐리어' }),
  Object.freeze({ id: 'umbrella', label: '클래식 우산' }),
]);

export const BAG_STYLES = Object.freeze([
  Object.freeze({ id: 'none', label: '없음' }),
  Object.freeze({ id: 'tote', label: '쇼핑 토트백' }),
  Object.freeze({ id: 'backpack', label: '백팩' }),
]);

export const SKIN_PALETTE = Object.freeze([
  0xf5d6c1, 0xebbfa0, 0xe0b99c, 0xd9ae8e,
  0xcfa483, 0xb88462, 0x916143, 0x67422d,
]);

export const EYE_PALETTE = Object.freeze([
  0x1a1c20, 0x3b2a1e, 0x2b5a84, 0x2f6e56,
  0x5b4b7a, 0x7a4b2a, 0x4b5661, 0x8b2e3b,
]);

export const LIP_PALETTE = Object.freeze([
  0xb97166, 0xc97b7b, 0xa8555c, 0xd98a7c,
  0x8c4749, 0xca6d85,
]);

export const HAIR_PALETTE = Object.freeze([
  0x1b191b, 0x231d1d, 0x3b2820, 0x5c3c28,
  0x8a5b32, 0xc99c58, 0xe4cb8a, 0x8d2e2e,
  0x4b6a88, 0x5c4778, 0x4b786a, 0xd4d8de,
]);

export const OUTFIT_PALETTE = Object.freeze([
  0x2b4156, 0x1f2633, 0x6d3238, 0x27574c,
  0x455364, 0x825b32, 0xb8ad9b, 0x2f7d8b,
  0x2c2233, 0x5d4032, 0xebe3d5, 0x3f4c6b,
  0x8b3a52, 0x2d6a4f, 0xd47f42, 0x181a1f,
]);

export const ACCENT_PALETTE = Object.freeze([
  0xc9ab6e, 0x9fe6c3, 0x6dc5ff, 0xff6b8b,
  0xffd17a, 0xf4e3c1, 0x7ef7e1, 0xe2e8f0,
]);

export const SHOE_PALETTE = Object.freeze([
  0x1e2328, 0x3c291f, 0x6b422a, 0xebe8e1,
  0x2f435a, 0x7a2b32, 0x2e5848, 0x4f5660,
]);

function makeSet(items) {
  return new Set(items.map((item) => item.id));
}

const FACE_SHAPE_SET = makeSet(FACE_SHAPES);
const EYE_STYLE_SET = makeSet(EYE_STYLES);
const EYEBROW_STYLE_SET = makeSet(EYEBROW_STYLES);
const MOUTH_STYLE_SET = makeSet(MOUTH_STYLES);
const BLUSH_STYLE_SET = makeSet(BLUSH_STYLES);
const GLASSES_STYLE_SET = makeSet(GLASSES_STYLES);
const FACIAL_HAIR_SET = makeSet(FACIAL_HAIR_STYLES);
const HAIR_STYLE_SET = makeSet(HAIR_STYLES);
const TOP_STYLE_SET = makeSet(TOP_STYLES);
const BOTTOM_STYLE_SET = makeSet(BOTTOM_STYLES);
const SHOE_STYLE_SET = makeSet(SHOE_STYLES);
const HAT_STYLE_SET = makeSet(HAT_STYLES);
const PROP_STYLE_SET = makeSet(PROP_STYLES);
const BAG_STYLE_SET = makeSet(BAG_STYLES);

export function normalizeColorInt(value, fallback = 0x2b4156) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const intVal = Math.floor(value);
    if (intVal >= 0 && intVal <= 0xffffff) return intVal;
  }
  if (typeof value === 'string') {
    const cleaned = value.trim().replace(/^#/, '');
    if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
      return parseInt(cleaned, 16);
    }
  }
  return fallback;
}

export function colorIntToHex(value, fallback = 0x2b4156) {
  return '#' + normalizeColorInt(value, fallback).toString(16).padStart(6, '0');
}

function pickEnum(value, allowedSet, fallback) {
  return typeof value === 'string' && allowedSet.has(value) ? value : fallback;
}

export function avatarConfigFromPreset(presetIndex = 0) {
  const idx = normalizeAvatarPreset(presetIndex);
  const p = getAvatarPreset(idx);
  return {
    preset: idx,
    skinColor: p.skinColor,
    faceShape: 'oval',
    eyeStyle: 'classic',
    eyeColor: 0x1a1c20,
    eyebrowStyle: 'natural',
    mouthStyle: 'smile',
    lipColor: 0xb97166,
    blush: 'none',
    glasses: 'none',
    facialHair: 'none',
    hairStyle: p.longHair ? 'long' : 'short',
    hairColor: p.hairColor,
    topStyle: p.id === 'ivory-resort' || p.id === 'rooftop-resort' ? 'coat' : 'suit',
    topColor: p.coatColor,
    innerColor: 0xf2f0ea,
    accentColor: p.accentColor,
    bottomStyle: 'trousers',
    bottomColor: p.trouserColor,
    shoeStyle: idx === 4 || idx === 8 ? 'loafers' : 'dress',
    shoeColor: 0x1e2328,
    hat: p.hat && HAT_STYLE_SET.has(p.hat) ? p.hat : 'none',
    hatColor: p.coatColor,
    prop: p.prop && PROP_STYLE_SET.has(p.prop) ? p.prop : 'none',
    bag: p.bagColor ? 'tote' : 'none',
    bagColor: p.bagColor ?? 0x5ca4a9,
  };
}

export const DEFAULT_AVATAR_CONFIG = Object.freeze(avatarConfigFromPreset(0));

export function normalizeAvatarConfig(input = null, fallbackPreset = 0) {
  const basePreset =
    input && typeof input === 'object' && input.preset !== undefined
      ? normalizeAvatarPreset(input.preset)
      : normalizeAvatarPreset(fallbackPreset);
  const base = avatarConfigFromPreset(basePreset);
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return base;
  }

  return {
    preset: basePreset,
    skinColor: normalizeColorInt(input.skinColor, base.skinColor),
    faceShape: pickEnum(input.faceShape, FACE_SHAPE_SET, base.faceShape),
    eyeStyle: pickEnum(input.eyeStyle, EYE_STYLE_SET, base.eyeStyle),
    eyeColor: normalizeColorInt(input.eyeColor, base.eyeColor),
    eyebrowStyle: pickEnum(input.eyebrowStyle, EYEBROW_STYLE_SET, base.eyebrowStyle),
    mouthStyle: pickEnum(input.mouthStyle, MOUTH_STYLE_SET, base.mouthStyle),
    lipColor: normalizeColorInt(input.lipColor, base.lipColor),
    blush: pickEnum(input.blush, BLUSH_STYLE_SET, base.blush),
    glasses: pickEnum(input.glasses, GLASSES_STYLE_SET, base.glasses),
    facialHair: pickEnum(input.facialHair, FACIAL_HAIR_SET, base.facialHair),
    hairStyle: pickEnum(input.hairStyle, HAIR_STYLE_SET, base.hairStyle),
    hairColor: normalizeColorInt(input.hairColor, base.hairColor),
    topStyle: pickEnum(input.topStyle, TOP_STYLE_SET, base.topStyle),
    topColor: normalizeColorInt(input.topColor, base.topColor),
    innerColor: normalizeColorInt(input.innerColor, base.innerColor),
    accentColor: normalizeColorInt(input.accentColor, base.accentColor),
    bottomStyle: pickEnum(input.bottomStyle, BOTTOM_STYLE_SET, base.bottomStyle),
    bottomColor: normalizeColorInt(input.bottomColor, base.bottomColor),
    shoeStyle: pickEnum(input.shoeStyle, SHOE_STYLE_SET, base.shoeStyle),
    shoeColor: normalizeColorInt(input.shoeColor, base.shoeColor),
    hat: pickEnum(input.hat, HAT_STYLE_SET, base.hat),
    hatColor: normalizeColorInt(input.hatColor, base.hatColor),
    prop: pickEnum(input.prop, PROP_STYLE_SET, base.prop),
    bag: pickEnum(input.bag, BAG_STYLE_SET, base.bag),
    bagColor: normalizeColorInt(input.bagColor, base.bagColor),
  };
}

function randomItem(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function randomizeAvatarConfig() {
  const preset = Math.floor(Math.random() * AVATAR_PRESETS.length);
  const topColor = randomItem(OUTFIT_PALETTE);
  return normalizeAvatarConfig({
    preset,
    skinColor: randomItem(SKIN_PALETTE),
    faceShape: randomItem(FACE_SHAPES).id,
    eyeStyle: randomItem(EYE_STYLES).id,
    eyeColor: randomItem(EYE_PALETTE),
    eyebrowStyle: randomItem(EYEBROW_STYLES).id,
    mouthStyle: randomItem(MOUTH_STYLES).id,
    lipColor: randomItem(LIP_PALETTE),
    blush: randomItem(BLUSH_STYLES).id,
    glasses: Math.random() < 0.45 ? randomItem(GLASSES_STYLES).id : 'none',
    facialHair: Math.random() < 0.25 ? randomItem(FACIAL_HAIR_STYLES).id : 'none',
    hairStyle: randomItem(HAIR_STYLES).id,
    hairColor: randomItem(HAIR_PALETTE),
    topStyle: randomItem(TOP_STYLES).id,
    topColor,
    innerColor: randomItem([0xf2f0ea, 0x1b1e24, 0xd8e2ec, 0xf3dec2, 0x2d3b45]),
    accentColor: randomItem(ACCENT_PALETTE),
    bottomStyle: randomItem(BOTTOM_STYLES).id,
    bottomColor: randomItem(OUTFIT_PALETTE),
    shoeStyle: randomItem(SHOE_STYLES).id,
    shoeColor: randomItem(SHOE_PALETTE),
    hat: Math.random() < 0.4 ? randomItem(HAT_STYLES).id : 'none',
    hatColor: topColor,
    prop: Math.random() < 0.4 ? randomItem(PROP_STYLES).id : 'none',
    bag: Math.random() < 0.45 ? randomItem(BAG_STYLES).id : 'none',
    bagColor: randomItem(ACCENT_PALETTE),
  });
}

export function serializeAvatarConfigKey(config, fallbackPreset = 0) {
  const c = normalizeAvatarConfig(config, fallbackPreset);
  return [
    c.preset,
    c.skinColor,
    c.faceShape,
    c.eyeStyle,
    c.eyeColor,
    c.eyebrowStyle,
    c.mouthStyle,
    c.lipColor,
    c.blush,
    c.glasses,
    c.facialHair,
    c.hairStyle,
    c.hairColor,
    c.topStyle,
    c.topColor,
    c.innerColor,
    c.accentColor,
    c.bottomStyle,
    c.bottomColor,
    c.shoeStyle,
    c.shoeColor,
    c.hat,
    c.hatColor,
    c.prop,
    c.bag,
    c.bagColor,
  ].join('|');
}

export function avatarConfigToBuildOptions(config, fallbackPreset = 0) {
  const c = normalizeAvatarConfig(config, fallbackPreset);
  return {
    coatColor: c.topColor,
    trouserColor: c.bottomColor,
    skinColor: c.skinColor,
    hairColor: c.hairColor,
    accentColor: c.accentColor,
    shirtColor: c.innerColor,
    longHair: c.hairStyle === 'long' || c.hairStyle === 'ponytail' || c.hairStyle === 'bob',
    hat: c.hat === 'none' ? null : c.hat,
    prop: c.prop === 'none' ? null : c.prop,
    bagColor: c.bag !== 'none' ? c.bagColor : null,
    avatarConfig: c,
  };
}

export function getOptionLabel(catalog, id) {
  return catalog.find((item) => item.id === id)?.label || id;
}
