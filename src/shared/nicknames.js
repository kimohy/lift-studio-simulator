export const NICKNAME_ADJECTIVES = Object.freeze([
  '상냥한',
  '명랑한',
  '우아한',
  '차분한',
  '유쾌한',
  '빛나는',
  '따뜻한',
  '산뜻한',
  '포근한',
  '든든한',
  '단정한',
  '행복한',
  '여유로운',
  '반가운',
  '깔끔한',
  '친절한',
]);

export const NICKNAME_NOUNS = Object.freeze([
  '투숙객',
  '여행자',
  '벨보이',
  '바리스타',
  '큐레이터',
  '스위트게스트',
  '탐험가',
  '라운지손님',
  '루프탑객',
  '시네마팬',
  '북러버',
  '산책가',
  'VIP게스트',
  '체크인러',
  '피아니스트',
  '아트리움객',
]);

const ADJ_SET = new Set(NICKNAME_ADJECTIVES);
const NOUN_SET = new Set(NICKNAME_NOUNS);

/**
 * Generate a safe preset-combination Korean nickname without accepting arbitrary user input.
 */
export function generateNickname(usedNames = new Set(), rng = Math.random) {
  const taken = usedNames instanceof Set ? usedNames : new Set(usedNames || []);
  const total = NICKNAME_ADJECTIVES.length * NICKNAME_NOUNS.length;
  const start = Math.floor(Math.max(0, Math.min(0.999999, rng())) * total);

  for (let offset = 0; offset < total; offset++) {
    const idx = (start + offset) % total;
    const adj = NICKNAME_ADJECTIVES[Math.floor(idx / NICKNAME_NOUNS.length)];
    const noun = NICKNAME_NOUNS[idx % NICKNAME_NOUNS.length];
    const candidate = `${adj} ${noun}`;
    if (!taken.has(candidate)) return candidate;
  }

  const baseAdj = NICKNAME_ADJECTIVES[start % NICKNAME_ADJECTIVES.length];
  const baseNoun = NICKNAME_NOUNS[Math.floor(start / NICKNAME_ADJECTIVES.length) % NICKNAME_NOUNS.length];
  for (let n = 1; n <= 99; n++) {
    const candidate = `${baseAdj} ${baseNoun}#${String(n).padStart(2, '0')}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${baseAdj} ${baseNoun}#${Date.now() % 1000}`;
}

export function isValidGeneratedNickname(name) {
  if (typeof name !== 'string') return false;
  const trimmed = name.trim();
  const base = trimmed.replace(/#\d{2,3}$/, '');
  const parts = base.split(' ');
  if (parts.length !== 2) return false;
  return ADJ_SET.has(parts[0]) && NOUN_SET.has(parts[1]);
}
