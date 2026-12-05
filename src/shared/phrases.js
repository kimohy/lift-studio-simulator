export const PHRASE_CATEGORIES = Object.freeze([
  Object.freeze({ id: 'greet', label: '인사', icon: '👋' }),
  Object.freeze({ id: 'lift', label: '엘리베이터', icon: '🛗' }),
  Object.freeze({ id: 'guide', label: '안내·추천', icon: '🧭' }),
  Object.freeze({ id: 'thanks', label: '감사·반응', icon: '✨' }),
]);

export const PHRASES = Object.freeze([
  // 인사 (greet)
  Object.freeze({ id: 'greet.hello', category: 'greet', ko: '안녕하세요! 반가워요.', en: 'Hello! Nice to meet you.' }),
  Object.freeze({ id: 'greet.welcome', category: 'greet', ko: '그랜드 호텔에 오신 걸 환영합니다!', en: 'Welcome to the Grand Hotel!' }),
  Object.freeze({ id: 'greet.good_day', category: 'greet', ko: '즐거운 투어 되세요!', en: 'Have a wonderful tour!' }),
  Object.freeze({ id: 'greet.bye', category: 'greet', ko: '먼저 가볼게요. 다음에 또 만나요!', en: 'Heading out now. See you around!' }),
  Object.freeze({ id: 'greet.nice_avatar', category: 'greet', ko: '아바타 스타일이 멋지네요!', en: 'Your avatar style looks great!' }),

  // 엘리베이터 (lift)
  Object.freeze({ id: 'lift.going_up', category: 'lift', ko: '올라갑니다! 같이 타실래요?', en: 'Going up! Want to ride together?' }),
  Object.freeze({ id: 'lift.going_down', category: 'lift', ko: '내려갑니다! 문 잡아드릴게요.', en: 'Going down! Holding the door.' }),
  Object.freeze({ id: 'lift.hold_door', category: 'lift', ko: '잠시만요! 문 좀 잡아주세요.', en: 'Hold the door, please!' }),
  Object.freeze({ id: 'lift.which_floor', category: 'lift', ko: '몇 층으로 가시나요?', en: 'Which floor are you heading to?' }),
  Object.freeze({ id: 'lift.arrived', category: 'lift', ko: '목적층에 도착했습니다!', en: 'We have arrived at the floor!' }),

  // 안내·추천 (guide)
  Object.freeze({ id: 'guide.cafe', category: 'guide', ko: '1층 그랜드 카페 커피 추천해요.', en: 'I recommend the 1F Grand Cafe coffee.' }),
  Object.freeze({ id: 'guide.pool', category: 'guide', ko: '10층 루프탑 인피니티 풀 야경이 좋아요!', en: 'The 10F Rooftop Infinity Pool view is amazing!' }),
  Object.freeze({ id: 'guide.library', category: 'guide', ko: '몰 M2F 별마당 도서관 구경해 보세요.', en: 'Check out the M2F Starfield Library in the Mall.' }),
  Object.freeze({ id: 'guide.cinema', category: 'guide', ko: '몰 M5F IMAX 영화관으로 가볼까요?', en: 'Shall we head to the M5F IMAX Cinema?' }),
  Object.freeze({ id: 'guide.follow', category: 'guide', ko: '이쪽으로 따라오세요!', en: 'Please follow me this way!' }),

  // 감사·반응 (thanks)
  Object.freeze({ id: 'thanks.ty', category: 'thanks', ko: '감사합니다!', en: 'Thank you!' }),
  Object.freeze({ id: 'thanks.np', category: 'thanks', ko: '천만에요!', en: "You're welcome!" }),
  Object.freeze({ id: 'thanks.awesome', category: 'thanks', ko: '정말 멋지네요!', en: 'That is awesome!' }),
  Object.freeze({ id: 'thanks.wait', category: 'thanks', ko: '잠시만 기다려 주세요.', en: 'Just a moment, please.' }),
  Object.freeze({ id: 'thanks.ok', category: 'thanks', ko: '좋아요! 알겠습니다.', en: 'Sounds good!' }),
]);

export const EMOTES = Object.freeze([
  Object.freeze({ id: 'wave', icon: '👋', label: '인사', anim: 'wave', durationMs: 3200 }),
  Object.freeze({ id: 'clap', icon: '👏', label: '박수', anim: 'clap', durationMs: 3200 }),
  Object.freeze({ id: 'bow', icon: '🙇', label: '정중 인사', anim: 'bow', durationMs: 2800 }),
  Object.freeze({ id: 'cheer', icon: '🎉', label: '환호', anim: 'cheer', durationMs: 3400 }),
  Object.freeze({ id: 'thumbsup', icon: '👍', label: '최고', anim: 'thumbsup', durationMs: 3000 }),
  Object.freeze({ id: 'coffee', icon: '☕', label: '커피 타임', anim: 'toast', durationMs: 3200 }),
  Object.freeze({ id: 'camera', icon: '📸', label: '포토 타임', anim: 'pose', durationMs: 3200 }),
  Object.freeze({ id: 'music', icon: '🎵', label: '리듬 타기', anim: 'groove', durationMs: 3600 }),
]);

export const REPORT_REASONS = Object.freeze([
  Object.freeze({ id: 'door_block', label: '엘리베이터 문 고의 차단' }),
  Object.freeze({ id: 'spam', label: '반복 도배·방해' }),
  Object.freeze({ id: 'follow', label: '지속 따라다니기·방해' }),
  Object.freeze({ id: 'other', label: '기타 운영 확인 요청' }),
]);

export const TOUR_SPOTS = Object.freeze([
  Object.freeze({ id: 'lobby-reception', label: '🏨 1F 호텔 로비', floor: 5 }),
  Object.freeze({ id: 'grand-cafe', label: '☕ 1F 그랜드 카페', floor: 5 }),
  Object.freeze({ id: 'room-301', label: '🛏️ 3F 301호 스위트', floor: 7 }),
  Object.freeze({ id: 'rooftop-pool', label: '🏊 10F 루프탑 풀', floor: 14 }),
  Object.freeze({ id: 'mall-atrium', label: '🛍️ M1F 몰 중정', floor: 5 }),
  Object.freeze({ id: 'mall-library', label: '📚 M2F 별마당 도서관', floor: 7 }),
  Object.freeze({ id: 'mall-skybridge', label: '🌉 M3F 스카이브리지', floor: 9 }),
  Object.freeze({ id: 'mall-cinema', label: '🎬 M5F IMAX·슬라이드', floor: 13 }),
]);

const PHRASE_MAP = new Map(PHRASES.map((p) => [p.id, p]));
const EMOTE_MAP = new Map(EMOTES.map((e) => [e.id, e]));
const REASON_MAP = new Map(REPORT_REASONS.map((r) => [r.id, r]));
const TOUR_SPOT_MAP = new Map(TOUR_SPOTS.map((s) => [s.id, s]));

export function getPhrase(id) {
  return typeof id === 'string' ? PHRASE_MAP.get(id) ?? null : null;
}

export function getEmote(id) {
  return typeof id === 'string' ? EMOTE_MAP.get(id) ?? null : null;
}

export function getReportReason(id) {
  return typeof id === 'string' ? REASON_MAP.get(id) ?? null : null;
}

export function getTourSpot(id) {
  return typeof id === 'string' ? TOUR_SPOT_MAP.get(id) ?? null : null;
}
