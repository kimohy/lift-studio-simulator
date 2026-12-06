import { HotelAnnouncements } from './announcements.js';
import { floorMeta, MALL_MAX_FLOOR, MALL_VALID_FLOORS, mallFloorMeta } from './building.js';
import { computeCabinLoad, FLOORS, LiftController, PITCH } from './controller.js';
import { computeElevatorAudioGain, HotelSoundEffects } from './elevator-audio.js';
import { EmergencyAlarm } from './emergency-alarm.js';
import { GameMode } from './game-mode.js';
import { detectDefaultQuality } from './graphics-quality.js';
import { MALL_LIFT_2_X } from './hotel-world.js';
import { MultiplayerClient } from './net/multiplayer-client.js';
import { NetCommands } from './net/net-commands.js';
import { ProfileStore } from './profile-store.js';
import { LiftScene } from './scene.js';
import { AVATAR_PRESETS, normalizeAvatarPreset } from './shared/avatar-presets.js';
import { EMOTES, PHRASES, PHRASE_CATEGORIES, REPORT_REASONS, TOUR_SPOTS } from './shared/phrases.js';
import { LocalCommands } from './shared/world-commands.js';
import { WorldSim } from './shared/world-sim.js';

const $ = (id) => document.getElementById(id);

const controller = new LiftController();
const mallController = new LiftController({
  minFloor: 0,
  maxFloor: MALL_MAX_FLOOR,
  id: 'mall',
  label: '몰 전망 엘리베이터 A호기',
  startFloor: 5,
  allowedFloors: MALL_VALID_FLOORS,
});
const mallControllerB = new LiftController({
  minFloor: 0,
  maxFloor: MALL_MAX_FLOOR,
  id: 'mall-b',
  label: '몰 전망 엘리베이터 B호기',
  startFloor: 9,
  allowedFloors: MALL_VALID_FLOORS,
});
const sim = new WorldSim({ controller, mallController, mallControllerB });
let commands = new LocalCommands(sim);
const profileStore = new ProfileStore();
const liftId = (ctrl) => sim.liftIdOf(ctrl) ?? 'hotel';
let selectedAvatarPreset = profileStore.getAvatarPreset();
let activeCommTab = 'greet';
let commCooldownTimer = null;
let pendingRallySpotId = null;
let rallyBannerTimer = null;
let pendingWorldSnapshot = null;
let activeLift = 'hotel';
let lastAutoWing = 'hotel';
const isMallCtrl = (c) => c === mallController || c === mallControllerB;
const mallTag = (c) => (c === mallControllerB ? '몰 승강기 B호기' : '몰 승강기 A호기');
const getCurrentMallController = () => {
  if (game?.player?.zone === 'mallCabin') {
    return game.player.activeMallCar === 'B' ? mallControllerB : mallController;
  }
  if (game?.player?.mallDoorwayCar?.() === 'B') return mallControllerB;
  if (
    game?.player &&
    Math.abs(game.player.x - MALL_LIFT_2_X) < 1.6 &&
    game.player.z >= 9.0 &&
    game.player.z <= 14.5
  ) {
    return mallControllerB;
  }
  return mallController;
};
const resolveMallController = (data) =>
  data?.carIndex === 1 ? mallControllerB : data?.carIndex === 0 ? mallController : getCurrentMallController();
const getActiveController = () => (activeLift === 'mall' ? getCurrentMallController() : controller);
let view;
let game;
let rate = 1;
let sound = false;
let audioContext;

let observedAnnouncementCtrl = controller;

function getAnnouncementController() {
  if (game?.active && game.player) {
    const inMall =
      game.player.zone === 'mallCabin' || game.player.inMallDoorway?.() || game.player.x <= -14;
    return inMall ? getCurrentMallController() : controller;
  }
  return activeLift === 'mall' ? getCurrentMallController() : controller;
}

function getElevatorAudioGain() {
  return computeElevatorAudioGain(
    {
      gameActive: !!game?.active,
      player: game?.player ?? null,
      view: view?.view ?? 'lobby',
      stairs: game?.stairs ?? null,
      mallController,
      mallControllerB,
    },
    controller
  );
}

const names = {
  idle: '대기 중',
  moving: '운행 중',
  opening: '문 여는 중',
  open: '문 열림',
  closing: '문 닫는 중',
};

const clock = (t) =>
  `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

function say(text) {
  $('control-hint').textContent = text;
}

const emergencyAlarm = new EmergencyAlarm();
const chimes = new Set();

function stopChime() {
  for (const osc of chimes) {
    try {
      osc.stop();
    } catch {}
  }
  chimes.clear();
}

function beep() {
  if (!sound || !audioContext || announcer.volume === 0) return;
  const level = announcer.volume * getElevatorAudioGain();
  if (level <= 0.001) return;
  const t = audioContext.currentTime;
  [880, 659.25].forEach((hz, i) => {
    const osc = audioContext.createOscillator();
    const gain = audioContext.createGain();
    chimes.add(osc);
    osc.onended = () => {
      chimes.delete(osc);
      osc.disconnect();
      gain.disconnect();
    };
    osc.type = 'sine';
    osc.frequency.value = hz;
    gain.gain.setValueAtTime(0, t + i * 0.22);
    const peak = Math.max(0.001, 0.1 * level);
    gain.gain.linearRampToValueAtTime(peak, t + i * 0.22 + 0.015);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak * 0.01), t + i * 0.22 + 0.65);
    osc.connect(gain);
    gain.connect(audioContext.destination);
    osc.start(t + i * 0.22);
    osc.stop(t + i * 0.22 + 0.7);
  });
}

let voiceErrorUntil = 0;

const announcer = new HotelAnnouncements({
  onCaption: ({ ko, en }) => {
    $('voice-ko').textContent = ko;
    $('voice-en').textContent = en;
  },
  onStatus: (text) => {
    if (String(text).includes('재생할 수 없')) {
      voiceErrorUntil = performance.now() + 5000;
    }
    $('voice-status').textContent = text;
  },
  onChime: beep,
  getProximityGain: getElevatorAudioGain,
});

const sfx = new HotelSoundEffects(
  () => audioContext,
  () => announcer.volume,
  () => sound
);

function act(action, floor, direction, data) {
  if (action === 'roomDoor') {
    sfx.playKeycard(game?.stay?.canAccess('301') || game?.player?.zone === 'room');
    game?.toggleRoomDoor();
    return;
  }
  if (
    [
      'roomTV',
      'roomLight',
      'roomCurtain',
      'roomShower',
      'roomBed',
      'roomArmchair',
      'roomDeskWork',
      'roomCoffee',
      'roomMinibar',
      'roomSafe',
      'roomWardrobe',
      'roomThermostat',
      'roomAudio',
      'roomMirror',
      'roomToilet',
      'roomPhone',
      'roomDiffuser',
      'roomSuitcase',
      'roomPrivacy',
      'roomServiceOrder',
      'roomFood',
    ].includes(action)
  ) {
    if (action === 'roomShower' || action === 'roomCoffee' || action === 'roomToilet' || action === 'roomDiffuser') {
      sfx.playWater();
    } else if (action === 'roomServiceOrder' || action === 'roomPhone') {
      sfx.playRobot();
    } else if (action === 'roomSafe' || action === 'roomPrivacy') {
      sfx.playKeycard(true);
    } else {
      sfx.playButton();
    }
    game?.interactRoom(action);
    return;
  }
  if (['poolSwim', 'poolJacuzzi', 'poolLight', 'poolSunbed', 'poolBar', 'poolTelescope', 'poolSwimmer'].includes(action)) {
    if (action === 'poolSwim' || action === 'poolJacuzzi' || action === 'poolSwimmer') {
      sfx.playSplash();
      sfx.playWater();
    } else if (action === 'poolTelescope') {
      sfx.playOpticZoom();
    } else {
      sfx.playButton();
    }
    game?.interactPool(action, data);
    return;
  }
  if (['cafeOrder', 'cafeSit', 'loungeSit'].includes(action)) {
    if (action === 'cafeOrder' && game?.holdingCoffee) {
      sfx.playCoffeeSip();
    } else {
      sfx.playButton();
    }
    game?.interactLobby(action, data);
    return;
  }
  if (action === 'parkingCar') {
    sfx.playCarChirp();
    game?.interactParking(data);
    return;
  }
  if (action === 'escalatorStop') {
    sfx.playBuzzer();
    const stopped = game ? game.toggleEscalatorStop() : false;
    const msg = stopped
      ? '🚨 [에스컬레이터 비상정지] 안전 스위치가 작동되어 에스컬레이터 운행이 긴급 정지되었습니다. (재클릭 시 복구)'
      : '🟢 [에스컬레이터 정상가동] 비상정지 스위치가 해제되어 에스컬레이터가 정상 운행합니다.';
    say(msg);
    if (game?.active) game.message(msg);
    return;
  }
  if (action === 'floorAmenity') {
    sfx.playAmenity?.();
    const res = game?.interactFloorAmenity?.(floor ?? data?.floorIndex);
    if (res?.message) say(res.message);
    return;
  }
  if (action === 'otherRoomDoor') {
    sfx.playKeycard(true);
    game?.inspectOtherRoom(data);
    return;
  }
  if (action === 'suiteExit') {
    sfx.playButton();
    game?.exitSuite(data);
    return;
  }
  if (action === 'suiteAmenity') {
    sfx.playAmenity?.() ?? sfx.playButton();
    game?.interactSuiteAmenity(data);
    return;
  }
  if (action === 'hotelLounge') {
    sfx.playCoffeeSip?.() ?? sfx.playButton();
    game?.interactHotelLounge(data);
    return;
  }
  if (action === 'staff') {
    sfx.playKeycard(true);
    game?.talkToStaff(data);
    return;
  }
  if (action === 'npc') {
    sfx.playButton();
    game?.talkToNPC(data);
    return;
  }
  if (action === 'robot') {
    sfx.playRobot();
    game?.talkToRobot();
    return;
  }
  if (action === 'stairDoor') {
    sfx.playButton();
    game?.toggleStairDoor(floor);
    return;
  }
  if (action === 'automaticDoor') {
    sfx.playButton();
    const msg = '✨ 프리미엄 적외선 모션 센서가 장착된 자동 유리문입니다. 접근 시 자동으로 부드럽게 개폐됩니다.';
    say(msg);
    if (game?.active) game.message(msg);
    return;
  }
  if (
    [
      'mallWaterfall',
      'mallLibrary',
      'mallCafe',
      'mallShop',
      'mallSkybridge',
      'mallFood',
      'mallForest',
      'mallMediaWall',
      'mallParking',
      'mallConcierge',
      'mallCinemaTicket',
      'mallCinemaSnack',
      'mallCinemaGate',
      'mallCinemaScreen',
      'mallCinemaSeat',
      'mallPerson',
      'mallSpiralSlide',
      'mallKineticShow',
      'mallFountainShow',
      'mallPiano',
      'mallPhotoBooth',
      'mallDjBooth',
      'mallLibrarySeat',
      'mallBowling',
      'mallArcade',
      'mallRhythmFloor',
      'mallTeamLab',
      'mallRobotDog',
      'mallSushiBelt',
      'mallTeppanyaki',
      'mallMatchaCone',
      'mallCinemaSwitch',
      'mallCampfire',
      'mallWishingWell',
      'mallSupercarDrive',
      'mallLedStep',
      'mallDiningSeat',
    ].includes(action)
  ) {
    if (action === 'mallWaterfall' || action === 'mallFountainShow') sfx.playWater?.();
    else if (action === 'mallPiano') sfx.playPianoChord?.() ?? sfx.playAmenity?.();
    else if (action === 'mallPhotoBooth') sfx.playCameraShutter?.() ?? sfx.playButton();
    else if (action === 'mallBowling' || action === 'mallArcade' || action === 'mallRhythmFloor') {
      sfx.playArcadeWin?.() ?? sfx.playAmenity?.();
    } else if (action === 'mallSpiralSlide') sfx.playSlideWhoosh?.() ?? sfx.playWater?.();
    else if (action === 'mallWishingWell') sfx.playCoinSplash?.() ?? sfx.playWater?.();
    else if (action === 'mallSupercarDrive') sfx.playCarIgnition?.() ?? sfx.playCarChirp?.();
    else if (action === 'mallRobotDog') sfx.playRobot?.() ?? sfx.playButton();
    else if (action === 'mallCafe' || action === 'mallCinemaSnack' || action === 'mallMatchaCone') {
      sfx.playCoffeeSip?.() ?? sfx.playButton();
    } else if (action === 'mallCinemaTicket' || action === 'mallCinemaGate') {
      sfx.playKeycard?.(true) ?? sfx.playButton();
    } else if (action === 'mallParking') sfx.playCarChirp?.() ?? sfx.playButton();
    else if (action === 'mallPerson') sfx.playButton();
    else sfx.playAmenity?.() ?? sfx.playButton();
    const res = game?.interactMall?.(action, data);
    if (res?.message) say(res.message);
    return;
  }
  if (action === 'mallHall') {
    sfx.playButton();
    const mc = resolveMallController(data);
    commands.send({ type: 'callHall', lift: liftId(mc), floor, dir: direction });
    const code = floor < 5 ? FLOORS[floor] : mallFloorMeta(floor).mallCode;
    const msg = `🛍️ [${mallTag(mc)}] ${code} ${direction === 1 ? '상행' : '하행'} 호출이 등록되었습니다.`;
    say(msg);
    if (game?.active) game.message(msg);
    updateUI();
    return;
  }
  if (action === 'mallCar') {
    sfx.playButton();
    game?.stepInsideMallCabinIfInDoorway?.();
    const mc = resolveMallController(data);
    const id = liftId(mc);
    let accEnabledNow = false;
    if (data?.accessible && !mc.accessibleMode) {
      commands.send({ type: 'toggleAccessibleMode', lift: id, force: true });
      sfx.playKeycard?.(true);
      accEnabledNow = true;
    }
    const res = commands.send({ type: 'toggleCar', lift: id, floor, allowCancel: true });
    const fIdx = res.floor ?? floor;
    const code = fIdx < 5 ? FLOORS[fIdx] : mallFloorMeta(fIdx).mallCode;
    const tag = mallTag(mc);
    const accPrefix = accEnabledNow ? '♿ ' : '';
    const msg =
      res.action === 'cancelled'
        ? `🛍️ [${tag}] ${code} 목적지 선택을 취소했습니다.`
        : res.action === 'locked'
          ? `🛍️ [${tag}] ${code} 감속 구간에 진입해 취소할 수 없습니다.`
          : res.action === 'invalid'
            ? `🛍️ [${tag}] B5~M5F 범위의 층만 선택할 수 있습니다.`
            : `🛍️ [${tag}] ${accPrefix}${code} 목적지가 등록되었습니다.${mc.accessibleMode ? ' · ♿ 문 열림 7.5초 연장' : ''}`;
    say(msg);
    if (game?.active) game.message(msg);
    announcer.observe(observedAnnouncementCtrl);
    updateUI();
    return;
  }
  if (action === 'mallOpen') {
    sfx.playButton();
    const mc = resolveMallController(data);
    const id = liftId(mc);
    if (data?.accessible && !mc.accessibleMode) {
      commands.send({ type: 'toggleAccessibleMode', lift: id, force: true });
      sfx.playKeycard?.(true);
    }
    const opened = commands.send({ type: 'openDoor', lift: id });
    const tag = mallTag(mc);
    const msg = opened
      ? mc.accessibleMode
        ? `🛍️ [${tag}] ♿ 장애인 배려 모드로 문을 열고 대기 시간을 7.5초로 연장합니다.`
        : `🛍️ [${tag}] 문을 엽니다.`
      : `🛍️ [${tag}] 운행 중에는 문을 열 수 없습니다.`;
    say(msg);
    if (game?.active) game.message(msg);
    announcer.observe(observedAnnouncementCtrl);
    updateUI();
    return;
  }
  if (action === 'mallClose') {
    sfx.playButton();
    game?.stepInsideMallCabinIfInDoorway?.();
    const mc = resolveMallController(data);
    const closed = commands.send({ type: 'closeDoor', lift: liftId(mc) });
    const tag = mallTag(mc);
    const msg = closed
      ? `🛍️ [${tag}] 문을 닫습니다.`
      : mc.obstruction
        ? `🛍️ [${tag}] 출입문 감지선에 장애물이 있어 문을 닫을 수 없습니다.`
        : `🛍️ [${tag}] 문이 열려 있을 때 사용할 수 있습니다.`;
    say(msg);
    if (game?.active) game.message(msg);
    announcer.observe(observedAnnouncementCtrl);
    updateUI();
    return;
  }
  if (action === 'mallAlarm') {
    sfx.playBuzzer?.();
    const mc = resolveMallController(data);
    commands.send({ type: 'toggleAlarm', lift: liftId(mc) });
    emergencyAlarm.setEnabled(controller.alarm || mallController.alarm || mallControllerB.alarm);
    const tag = mallTag(mc);
    const msg = mc.alarm ? `🚨 [${tag}] 비상 경보가 울립니다.` : `🟢 [${tag}] 비상 호출을 해제했습니다.`;
    say(msg);
    if (game?.active) game.message(msg);
    announcer.observe(observedAnnouncementCtrl);
    updateUI();
    return;
  }
  const targetCtrl =
    data?.targetCtrl || (data?.mall ? resolveMallController(data) : data?.fromSidebar ? getActiveController() : controller);
  const targetLift = liftId(targetCtrl);
  if (targetCtrl === mallControllerB) sim.markMallBManual();
  if (['cabinLight', 'cabinFan', 'cabinMusic', 'cabinIntercom', 'cabinVip', 'cabinAccessible', 'cabinMirror'].includes(action)) {
    if (action === 'cabinIntercom') sfx.playIntercom();
    else if (action === 'cabinVip' || action === 'cabinAccessible') sfx.playKeycard(true);
    else if (action !== 'cabinMusic') sfx.playButton();
    if (game?.active && (targetCtrl === controller || (action === 'cabinAccessible' && isMallCtrl(targetCtrl)))) {
      game.interactCabin(action, targetCtrl);
      if (action === 'cabinMusic') sfx.playMusic(targetCtrl.cabinMusicTrack.id);
    } else if (action === 'cabinLight') {
      say(commands.send({ type: 'cycleCabinLight', lift: targetLift }).message);
    } else if (action === 'cabinFan') {
      say(commands.send({ type: 'cycleCabinFan', lift: targetLift }).message);
    } else if (action === 'cabinMusic') {
      const res = commands.send({ type: 'cycleCabinMusic', lift: targetLift });
      sfx.playMusic(res.track.id);
      say(res.message);
    } else if (action === 'cabinIntercom') {
      say(commands.send({ type: 'callIntercom', lift: targetLift }).message);
    } else if (action === 'cabinAccessible') {
      say(commands.send({ type: 'toggleAccessibleMode', lift: targetLift }).message);
    } else if (action === 'cabinVip') {
      const vip = commands.send({ type: 'toggleVipMode', lift: targetLift });
      say(
        vip
          ? 'VIP 직통 운행 모드가 켜졌습니다. 카 내부 목적층 호출만 직통으로 처리합니다.'
          : 'VIP 직통 운행 모드를 해제했습니다. 승강장 호출을 정상 처리합니다.'
      );
    } else if (action === 'cabinMirror') {
      say('엘리베이터 전면 크리스탈 거울을 점검합니다.');
    }
    updateUI();
    return;
  }
  if (action === 'tenKey') {
    sfx.playButton();
    if (isMallCtrl(targetCtrl)) game?.stepInsideMallCabinIfInDoorway?.();
    else game?.stepInsideCabinIfInDoorway();
    const res = commands.send({ type: 'pressTenKey', lift: targetLift, key: data?.key ?? floor });
    if (res?.message) {
      let msg = res.message;
      if (isMallCtrl(targetCtrl) && Number.isInteger(res.floor) && res.floor >= 5) {
        const mCode = mallFloorMeta(res.floor).mallCode;
        const hLabel = `${FLOORS[res.floor]}F`;
        if (targetCtrl.tenKeyDisplay?.startsWith(hLabel)) {
          targetCtrl.tenKeyDisplay = mCode + targetCtrl.tenKeyDisplay.slice(hLabel.length);
        }
        msg = msg.replace(`${FLOORS[res.floor]}층`, mCode);
      }
      say(msg);
      if (game?.active) game.message(msg);
    }
    announcer.observe(observedAnnouncementCtrl);
    updateUI();
    return;
  }
  if (action === 'car') {
    sfx.playButton();
    if (isMallCtrl(targetCtrl)) game?.stepInsideMallCabinIfInDoorway?.();
    else game?.stepInsideCabinIfInDoorway();
    if (data?.accessible && !targetCtrl.accessibleMode) {
      commands.send({ type: 'toggleAccessibleMode', lift: targetLift, force: true });
    }
    const res = commands.send({ type: 'toggleCar', lift: targetLift, floor, allowCancel: true });
    const accPrefix = data?.accessible ? '♿ [장애인용 가로 조작반] ' : '';
    const isMall = isMallCtrl(targetCtrl);
    const liftPrefix = isMall ? `🛍️ [${mallTag(targetCtrl)}] ` : '';
    const floorText = isMall && floor >= 5 && MALL_VALID_FLOORS.includes(floor) ? mallFloorMeta(floor).mallCode : `${FLOORS[floor] ?? floor}층`;
    if (res.action === 'invalid') {
      const msg = `${liftPrefix}${FLOORS[floor] ?? floor}층은 해당 엘리베이터 운행 구간(${isMall ? 'B5~M5F' : 'B5~10F'})이 아닙니다.`;
      say(msg);
      if (game?.active) game.message(msg);
    } else if (res.action === 'cancelled') {
      const msg = `${liftPrefix}${accPrefix}${floorText} 목적지 선택을 취소했습니다.`;
      say(msg);
      if (game?.active) game.message(msg);
    } else if (res.action === 'locked') {
      const msg = `${liftPrefix}${accPrefix}${floorText}은(는) 이미 감속 구간에 진입해 취소할 수 없습니다.`;
      say(msg);
      if (game?.active) game.message(msg);
    } else {
      const eta = targetCtrl.etaToFloor(floor);
      const etaStr = eta ? ` (약 ${eta}초)` : '';
      const accTail = targetCtrl.accessibleMode ? ' · ♿ 문 열림 7.5초 연장' : '';
      const msg = `${liftPrefix}${accPrefix}${floorText} 목적지가 등록되었습니다.${etaStr}${accTail}`;
      say(msg);
      if (game?.active) game.message(msg);
    }
  }
  if (action === 'hall') {
    sfx.playButton();
    commands.send({ type: 'callHall', lift: targetLift, floor, dir: direction });
    const liftPrefix = isMallCtrl(targetCtrl) ? `🛍️ [${mallTag(targetCtrl)}] ` : '';
    say(
      targetCtrl.vipMode
        ? `${liftPrefix}VIP 직통 모드가 켜져 있어 승강장 호출이 보류됩니다.`
        : `${liftPrefix}${FLOORS[floor]}층 ${direction === 1 ? '상행' : '하행'} 호출이 등록되었습니다.`
    );
  }
  if (action === 'open') {
    sfx.playButton();
    if (data?.accessible && !targetCtrl.accessibleMode) {
      commands.send({ type: 'toggleAccessibleMode', lift: targetLift, force: true });
    }
    const opened = commands.send({ type: 'openDoor', lift: targetLift });
    const liftPrefix = isMallCtrl(targetCtrl) ? `🛍️ [${mallTag(targetCtrl)}] ` : '';
    const msg = opened
      ? targetCtrl.accessibleMode
        ? `${liftPrefix}♿ 장애인 배려 모드로 문을 열고 대기 시간을 7.5초로 연장합니다.`
        : `${liftPrefix}문을 열고 대기 시간을 연장합니다.`
      : `${liftPrefix}운행 중에는 문을 열 수 없습니다.`;
    say(msg);
    if (game?.active) game.message(msg);
  }
  if (action === 'close') {
    sfx.playButton();
    if (isMallCtrl(targetCtrl)) game?.stepInsideMallCabinIfInDoorway?.();
    else game?.stepInsideCabinIfInDoorway();
    say(
      commands.send({ type: 'closeDoor', lift: targetLift })
        ? '문을 닫습니다.'
        : targetCtrl.obstruction
          ? '감지선이 차단되어 문을 닫을 수 없습니다.'
          : '문이 열려 있을 때 사용할 수 있습니다.'
    );
  }
  if (action === 'alarm') {
    commands.send({ type: 'toggleAlarm', lift: targetLift });
    emergencyAlarm.setEnabled(controller.alarm || mallController.alarm || mallControllerB.alarm);
    say(
      targetCtrl.alarm
        ? '비상 경보가 울립니다. 버튼을 다시 누르면 해제됩니다.'
        : '비상 호출 신호를 해제했습니다.'
    );
  }
  announcer.observe(observedAnnouncementCtrl);
  updateUI();
}

const rowButtons = [];
const rowElements = [];
const carButtons = [];
const accCarButtons = [];
const tenKeyButtons = [];

for (let i = 14; i >= 0; i--) {
  const meta = floorMeta(i, FLOORS[i]);
  const row = document.createElement('div');
  row.className = 'floor-row' + (i < 5 ? ' basement' : '');
  row.dataset.floor = i;
  row.title = meta.title;
  row.innerHTML = `<span class="floor-name">${FLOORS[i]}<small>F</small><small class="floor-purpose">${meta.badge}</small></span><span class="floor-track"><span class="car-marker"></span></span><div class="hall-controls"></div>`;

  for (const dir of [1, -1]) {
    const b = document.createElement('button');
    b.textContent = dir === 1 ? '▲' : '▼';
    b.disabled = (dir === 1 && i === 14) || (dir === -1 && i === 0);
    b.setAttribute('aria-label', `${FLOORS[i]}층 ${dir === 1 ? '상행' : '하행'} 호출`);
    b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', () => act('hall', i, dir, { fromSidebar: true }));
    row.querySelector('.hall-controls').append(b);
    rowButtons.push({ b, i, dir });
  }
  const marker = row.querySelector('.car-marker');
  rowElements.push({ row, floor: i, marker });
  $('floor-list').append(row);
}

for (const i of [12, 13, 14, 9, 10, 11, 6, 7, 8, 3, 4, 5, 0, 1, 2]) {
  const meta = floorMeta(i, FLOORS[i]);
  const b = document.createElement('button');
  b.textContent = FLOORS[i];
  b.dataset.carFloor = i;
  b.title = `${meta.title} (다시 클릭 시 취소)`;
  b.className = i === 5 ? 'home' : '';
  b.setAttribute('aria-label', `${FLOORS[i]}층 목적지`);
  b.setAttribute('aria-pressed', 'false');
  b.addEventListener('click', () => act('car', i, 0, { fromSidebar: true }));
  $('car-buttons').append(b);
  carButtons.push({ b, i });
}

if ($('accessible-car-buttons')) {
  for (const i of [5, 6, 7, 8, 9, 10, 11, 12, 0, 1, 2, 3, 4, 13, 14]) {
    const meta = floorMeta(i, FLOORS[i]);
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = FLOORS[i];
    b.dataset.accFloor = i;
    b.title = `♿ 장애인용 가로형 버튼 · ${meta.title} (문 열림 7.5초 연장)`;
    b.className = i === 5 ? 'home' : '';
    b.setAttribute('aria-label', `장애인용 ${FLOORS[i]}층 목적지`);
    b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', () => act('car', i, 0, { accessible: true, fromSidebar: true }));
    $('accessible-car-buttons').append(b);
    accCarButtons.push({ b, i });
  }
}

if ($('tenkey-buttons')) {
  const tenKeySpecs = [
    { key: '1', label: '1', sub: '1F/10F', title: '1층 (이어서 0 입력 시 10층)' },
    { key: '2', label: '2', sub: '2F', title: '2층 선택/취소' },
    { key: '3', label: '3', sub: '3F', title: '3층 (301호) 선택/취소' },
    { key: '4', label: '4', sub: '4F', title: '4층 선택/취소' },
    { key: '5', label: '5', sub: '5F', title: '5층 선택/취소' },
    { key: '6', label: '6', sub: '6F', title: '6층 선택/취소' },
    { key: '7', label: '7', sub: '7F', title: '7층 선택/취소' },
    { key: '8', label: '8', sub: '8F', title: '8층 선택/취소' },
    { key: '9', label: '9', sub: '9F', title: '9층 선택/취소' },
    { key: 'B', label: 'B', sub: '지하', title: '지하 층 접두키 (B 입력 후 1~5)', cls: 'tenkey-prefix' },
    { key: '0', label: '0', sub: '10F', title: '10층 (1→0 또는 단독 입력)' },
    { key: 'ENT', label: '↵', sub: '확인', title: '입력 번호 즉시 확정 (1층 확정)', cls: 'tenkey-enter' },
    { key: 'CLR', label: '✕ 입력 초기화 / 전체 취소 (CLR)', sub: '', title: '입력 중인 번호 초기화 또는 목적층 일괄 취소', cls: 'tenkey-clear' },
  ];
  for (const spec of tenKeySpecs) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.tenkey = spec.key;
    b.title = `🔢 10키 조작반 · ${spec.title}`;
    if (spec.cls) b.className = spec.cls;
    b.innerHTML = spec.sub ? `<span>${spec.label}</span><small>${spec.sub}</small>` : `<span>${spec.label}</span>`;
    b.setAttribute('aria-label', `10키 ${spec.title}`);
    b.addEventListener('click', () => act('tenKey', 0, 0, { key: spec.key, fromSidebar: true }));
    $('tenkey-buttons').append(b);
    tenKeyButtons.push({ b, key: spec.key });
  }
}

$('open-door').onclick = () => act('open', 0, 0, { fromSidebar: true });
$('close-door').onclick = () => act('close', 0, 0, { fromSidebar: true });
$('alarm').onclick = () => act('alarm', 0, 0, { fromSidebar: true });

if ($('accessible-mode')) {
  $('accessible-mode').onclick = () => act('cabinAccessible', 0, 0, { fromSidebar: true });
}
if ($('accessible-open')) {
  $('accessible-open').onclick = () => act('open', 0, 0, { accessible: true, fromSidebar: true });
}
if ($('vip-mode')) {
  $('vip-mode').onclick = () => act('cabinVip', 0, 0, { fromSidebar: true });
}
if ($('cabin-light')) {
  $('cabin-light').onclick = () => act('cabinLight', 0, 0, { fromSidebar: true });
}
if ($('cabin-fan')) {
  $('cabin-fan').onclick = () => act('cabinFan', 0, 0, { fromSidebar: true });
}
if ($('cabin-music')) {
  $('cabin-music').onclick = () => act('cabinMusic', 0, 0, { fromSidebar: true });
}
if ($('cabin-intercom')) {
  $('cabin-intercom').onclick = () => act('cabinIntercom', 0, 0, { fromSidebar: true });
}
if ($('cabin-clear')) {
  $('cabin-clear').onclick = () => {
    sfx.playButton();
    const targetCtrl = getActiveController();
    const count = commands.send({ type: 'clearCarCalls', lift: liftId(targetCtrl) });
    const msg = count > 0 ? `내부 목적층 선택 ${count}건을 모두 취소했습니다.` : '취소할 내부 목적층 호출이 없습니다.';
    say(msg);
    if (game?.active) game.message(msg);
    updateUI();
  };
}

function selectActiveLift(id, silent = false) {
  activeLift = id === 'mall' ? 'mall' : 'hotel';
  const isMall = activeLift === 'mall';
  $('select-hotel-lift')?.classList.toggle('active', !isMall);
  $('select-hotel-lift')?.setAttribute('aria-pressed', String(!isMall));
  $('select-mall-lift')?.classList.toggle('active', isMall);
  $('select-mall-lift')?.setAttribute('aria-pressed', String(isMall));
  setText('cop-panel-title', isMall ? '내부 조작반 · 몰 (B5–M5F)' : '내부 조작반');
  queueKey = '';
  eventKey = '';
  if (!silent) {
    say(
      isMall
        ? '🛍️ 쇼핑몰 전망 엘리베이터(B5–M5F 시네마) 제어 패널로 전환했습니다.'
        : '🏨 호텔 메인 엘리베이터(B5–10F) 제어 패널로 전환했습니다.'
    );
  }
  updateUI();
}
if ($('select-hotel-lift')) $('select-hotel-lift').onclick = () => selectActiveLift('hotel');
if ($('select-mall-lift')) $('select-mall-lift').onclick = () => selectActiveLift('mall');

function handleCycleTimeOfDay() {
  if (!view) return;
  sfx.playButton();
  const mode = view.cycleTimeOfDay(controller);
  const label = mode.icon ? `${mode.icon} ${mode.label}` : mode.label;
  setText('time-of-day', label);
  setText('game-time-of-day', label);
  say(`호텔 시간대 조명을 '${label}' 모드로 전환했습니다.`);
  if (game?.active) {
    game.message(`시간대 분위기 전환: ${label}`);
    game.messageUntil = performance.now() + 3500;
  }
}

if ($('time-of-day')) $('time-of-day').onclick = handleCycleTimeOfDay;
if ($('game-time-of-day')) $('game-time-of-day').onclick = handleCycleTimeOfDay;

function syncQualityButton(preset) {
  const btn = $('game-quality');
  if (!btn || !preset) return;
  btn.textContent = preset.buttonLabel;
  btn.title = `그래픽 화질: ${preset.label} (클릭하여 전환)`;
  btn.setAttribute('aria-label', `그래픽 화질: ${preset.label}`);
  btn.classList.toggle('quality-low', preset.id === 'low');
  btn.classList.toggle('quality-high', preset.id === 'high');
}

if ($('game-quality')) {
  $('game-quality').onclick = () => {
    if (!view?.cycleGraphicsQuality) return;
    sfx.playButton();
    const preset = view.cycleGraphicsQuality(controller);
    profileStore.setGraphicsQuality(preset.id);
    syncQualityButton(preset);
    say(`그래픽 화질을 '${preset.label}' 모드로 전환했습니다.`);
    if (game?.active) {
      game.message(`그래픽 화질: ${preset.label}`);
      game.messageUntil = performance.now() + 3500;
    }
  };
}
if ($('game-camera-mode')) {
  $('game-camera-mode').onclick = () => {
    sfx.playButton();
    game?.toggleCameraMode?.({ announce: true });
  };
}
if ($('topbar-guide')) {
  $('topbar-guide').onclick = () => {
    if (!game?.active) game?.enter();
    game?.openConciergeGuide(true);
  };
}
if ($('toggle-backend')) {
  $('toggle-backend').onclick = () => {
    const show = !document.body.classList.contains('show-simulator-backend');
    window.liftStudio.setSimulatorBackendVisible(show);
    $('toggle-backend').setAttribute('aria-pressed', String(show));
    $('toggle-backend').classList.toggle('active', show);
  };
}

$('obstruction').onclick = () => {
  const c = getActiveController();
  commands.send({
    type: 'setObstruction',
    lift: liftId(c),
    on: !c.obstructionSources.has('manual'),
    source: 'manual',
  });
  say(
    c.obstructionSources.has('manual')
      ? '감지선을 차단했습니다. 문이 닫히면 다시 열립니다.'
      : `감지선이 복구되었습니다. ${c.doorDwellSeconds}초 후 문이 닫힙니다.`
  );
  updateUI();
};

$('pause').onclick = () => {
  if (mpClient?.status === 'connected' || mpClient?.status === 'reconnecting') {
    say('멀티세션에서는 시뮬레이션을 일시정지할 수 없습니다.');
    return;
  }
  const next = !controller.paused;
  controller.paused = next;
  mallController.paused = next;
  mallControllerB.paused = next;
  if (next) stopChime();
  announcer.observe(observedAnnouncementCtrl);
  updateUI();
};

$('time-scale').onchange = (e) => {
  rate = Number(e.target.value);
};

$('sound').onclick = () => {
  sound = !sound;
  if (!sound) stopChime();
  emergencyAlarm.setMasterGain(sound && !document.hidden ? Math.min(1, announcer.volume / 0.65) : 0);
  announcer.setEnabled(sound, observedAnnouncementCtrl);
  announcer.tune(controller);
  announcer.tune(mallController);
  announcer.tune(mallControllerB);
  $('voice-panel').hidden = !sound;
  $('sound').textContent = sound ? '음성 안내 끄기' : '음성 안내 켜기';
  $('sound').setAttribute('aria-pressed', String(sound));
  if (sound) {
    try {
      audioContext ??= new AudioContext();
      audioContext.resume().catch(() => {});
    } catch {}
  }
  updateUI();
};

$('voice-volume').oninput = (e) => {
  announcer.volume = Number(e.target.value) / 100;
  announcer.syncProximity();
  emergencyAlarm.setMasterGain(sound && !document.hidden ? Math.min(1, announcer.volume / 0.65) : 0);
  $('voice-volume-value').textContent = e.target.value + '%';
};

if ($('voice-extend-dwell')) {
  $('voice-extend-dwell').onchange = (e) => {
    announcer.setExtendDoorTiming(e.target.checked, observedAnnouncementCtrl);
    announcer.tune(controller);
    announcer.tune(mallController);
    announcer.tune(mallControllerB);
    updateUI();
  };
}

document.addEventListener('visibilitychange', () => {
  stopChime();
  emergencyAlarm.setMasterGain(sound && !document.hidden ? Math.min(1, announcer.volume / 0.65) : 0);
  announcer.reset(observedAnnouncementCtrl);
});

$('reset').onclick = () => {
  if (mpClient?.status === 'connected' || mpClient?.status === 'reconnecting') {
    say('멀티세션 접속 중에는 공유 월드를 초기화할 수 없습니다.');
    return;
  }
  commands.send({ type: 'resetLifts' });
  emergencyAlarm.stop();
  stopChime();
  rate = 1;
  $('time-scale').value = '1';
  game?.reset();
  profileStore.clear();
  activeLift = 'hotel';
  lastAutoWing = 'hotel';
  observedAnnouncementCtrl = controller;
  announcer.reset(controller);
  if (view && !game?.active) view.setView(view.view, controller);
  say('1층 대기 상태로 초기화했습니다.');
  updateUI();
};

const captions = {
  exterior: '호텔 · 그랜드 아트리움 몰 외관',
  lobby: '승강장 · 카 위치 따라가기',
  cabin: '탑승 시점 · 내부 버튼 직접 조작',
  mall: '그랜드 아트리움 몰 · 중정·스카이브리지·사운즈 포레스트 (B5—M5F)',
  shaft: 'B5—10F · 승강로와 균형추',
  controller: '제어반 · 운행 상태 실시간 연동',
};

const viewButtons = [...document.querySelectorAll('[data-view]')];
for (const b of viewButtons) {
  b.onclick = () => {
    for (const btn of viewButtons) {
      btn.classList.toggle('selected', btn === b);
      btn.setAttribute('aria-pressed', String(btn === b));
    }
    view?.setView(b.dataset.view, controller);
    $('view-caption').textContent = captions[b.dataset.view];
  };
}

window.addEventListener('keydown', (e) => {
  if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.target.closest?.('input,select,textarea,button,a,[contenteditable="true"],dialog,[role="dialog"]')) return;
  const welcome = $('experience-welcome');
  if (welcome && !welcome.hidden) return;
  const inHotelLift = game?.player?.zone === 'cabin' || game?.player?.inDoorway?.();
  const inMallLift = game?.player?.zone === 'mallCabin' || game?.player?.inMallDoorway?.();
  const canUseTenKey = !game?.active || inHotelLift || inMallLift;
  if (!canUseTenKey) return;
  const targetCtrl = game?.active ? (inMallLift ? getCurrentMallController() : controller) : getActiveController();

  if (/^(Digit|Numpad)[0-9]$/.test(e.code)) {
    e.preventDefault();
    act('tenKey', 0, 0, { key: e.code.slice(-1), targetCtrl });
  } else if (e.code === 'KeyB' || e.code === 'NumpadSubtract' || e.code === 'Minus') {
    e.preventDefault();
    act('tenKey', 0, 0, { key: 'B', targetCtrl });
  } else if (e.code === 'Enter' || e.code === 'NumpadEnter') {
    e.preventDefault();
    act('tenKey', 0, 0, { key: 'ENT', targetCtrl });
  } else if (e.code === 'Backspace' || e.code === 'Delete') {
    e.preventDefault();
    act('tenKey', 0, 0, { key: 'CLR', targetCtrl });
  }
});

let queueKey = '';
let eventKey = '';
let lastSpeedText = '';

function setText(id, value) {
  const el = $(id);
  if (el && el.textContent !== value) el.textContent = value;
}

function updateUI() {
  const isMall = activeLift === 'mall';
  const c = getActiveController();
  const arrow = c.direction === 1 ? '↑' : c.direction === -1 ? '↓' : '—';
  const fmtFloor = (idx) => (isMall && idx >= 5 ? mallFloorMeta(idx).mallCode : FLOORS[idx]);

  setText('big-floor', fmtFloor(c.floor));
  setText('panel-floor', fmtFloor(c.floor));
  setText('big-direction', arrow);
  setText('panel-direction', arrow);

  setText('state-badge', c.paused ? '일시정지' : names[c.state]);
  $('state-badge').classList.toggle('moving', c.state === 'moving');

  setText(
    'panel-state',
    c.alarm
      ? 'ALARM'
      : c.paused
        ? 'PAUSED'
        : c.state === 'moving'
          ? c.direction > 0
            ? 'GOING UP'
            : 'GOING DOWN'
          : c.state === 'idle'
            ? 'READY'
            : c.state.toUpperCase()
  );

  const speedText = Math.abs(c.velocity).toFixed(2);
  if (speedText !== lastSpeedText) {
    lastSpeedText = speedText;
    $('speed-value').innerHTML = `${speedText} <small>m/s</small>`;
  }
  const eta = c.target !== null ? c.etaToFloor(c.target) : null;
  setText('target-value', c.target !== null ? `${fmtFloor(c.target)}${eta ? ` (${eta}s)` : ''}` : '—');
  setText('door-value', c.door === 0 ? '닫힘' : c.door === 1 ? '열림' : `${Math.round(c.door * 100)}%`);

  setText('interlock', c.door === 0 ? '잠금' : '해제');
  setText('drive', c.state === 'moving' ? (c.direction > 0 ? '상행 구동' : '하행 구동') : '대기');
  setText('brake', c.state === 'moving' ? '해제' : '체결');
  setText('sensor', c.obstruction ? '차단 감지' : '정상');
  setText('cabin-env', `${c.cabinLightMode.label} · ${c.cabinFanMode.id.toUpperCase()}`);
  setText('logic-state', c.vipMode ? `${c.state.toUpperCase()} · VIP` : c.state.toUpperCase());

  $('sensor').classList.toggle('warn', c.obstruction);
  $('interlock').classList.toggle('warn', c.door > 0);
  $('controller-led').style.background = c.alarm ? 'var(--red)' : 'var(--cyan)';

  $('pause').textContent = c.paused ? '▶' : 'Ⅱ';
  $('pause').setAttribute('aria-pressed', String(c.paused));
  $('pause').setAttribute('aria-label', c.paused ? '시뮬레이션 재생' : '시뮬레이션 일시정지');
  document.body.classList.toggle('paused', c.paused);

  for (const { b, i } of carButtons) {
    const allowed = !isMall || MALL_VALID_FLOORS.includes(i);
    const active = allowed && c.car.has(i);
    const label = isMall && allowed && i >= 5 ? mallFloorMeta(i).mallCode : FLOORS[i];
    if (b.textContent !== label) b.textContent = label;
    if (b.disabled !== !allowed) b.disabled = !allowed;
    if (b._lastActive !== active) {
      b._lastActive = active;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    }
  }

  for (const { b, i } of accCarButtons) {
    const allowed = !isMall || MALL_VALID_FLOORS.includes(i);
    const active = allowed && c.car.has(i);
    const label = isMall && allowed && i >= 5 ? mallFloorMeta(i).mallCode : FLOORS[i];
    if (b.textContent !== label) b.textContent = label;
    if (b.disabled !== !allowed) b.disabled = !allowed;
    if (b._lastActive !== active) {
      b._lastActive = active;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    }
  }

  if ($('tenkey-display')) {
    setText(
      'tenkey-display',
      c.tenKeyBuffer
        ? `${c.tenKeyBuffer}_`
        : c.tenKeyDisplay && c.tenKeyDisplay !== 'READY'
          ? c.tenKeyDisplay
          : `${fmtFloor(c.floor)} READY`
    );
  }
  const mallDigitToFloor = { 1: 5, 2: 7, 3: 9, 4: 11, 5: 13 };
  for (const { b, key } of tenKeyButtons) {
    const disabled = isMall && (/^[6-9]$/.test(key) || key === '0');
    if (b.disabled !== disabled) b.disabled = disabled;
    const active =
      !disabled &&
      ((key === 'B' && c.tenKeyBuffer === 'B') ||
        (key === '1' && (c.tenKeyBuffer === '1' || c.car.has(5))) ||
        (!isMall && key === '0' && c.car.has(14)) ||
        (isMall ? Boolean(mallDigitToFloor[key] && c.car.has(mallDigitToFloor[key])) : /^[2-9]$/.test(key) && c.car.has(Number(key) + 4)));
    if (b._lastActive !== active) {
      b._lastActive = active;
      b.classList.toggle('active', active);
    }
  }

  for (const { b, i, dir } of rowButtons) {
    const atTop = dir === 1 && i === (isMall ? MALL_MAX_FLOOR : 14);
    const outOfRange = (isMall && !MALL_VALID_FLOORS.includes(i)) || atTop || (dir === -1 && i === 0);
    if (b.disabled !== outOfRange) b.disabled = outOfRange;
    const active = !outOfRange && (dir === 1 ? c.up : c.down).has(i);
    if (b._lastActive !== active) {
      b._lastActive = active;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    }
  }

  const continuousFloor = c.position / PITCH;
  const subFloorOffset = continuousFloor - c.floor;
  for (const { row, floor, marker } of rowElements) {
    const mallValid = MALL_VALID_FLOORS.includes(floor);
    const mallOut = isMall && !mallValid;
    row.classList.toggle('mall-disabled', mallOut);
    const purpose = row.querySelector('.floor-purpose');
    if (purpose) {
      const badgeText = isMall && mallValid
        ? mallFloorMeta(floor, FLOORS[floor]).mallCode
        : isMall
          ? '보이드'
          : floorMeta(floor, FLOORS[floor]).badge;
      if (purpose.textContent !== badgeText) purpose.textContent = badgeText;
    }
    const isCurrent = !mallOut && floor === c.floor;
    if (row._lastCurrent !== isCurrent) {
      row._lastCurrent = isCurrent;
      row.classList.toggle('current', isCurrent);
    }
    if (isCurrent && marker) {
      const tf = `translateY(${(-subFloorOffset * 100).toFixed(1)}%)`;
      if (marker._lastTf !== tf) {
        marker._lastTf = tf;
        marker.style.transform = tf;
      }
    }
  }

  const load = computeCabinLoad({
    gameActive: !!game?.active,
    player: game?.player ?? null,
    npcs: game?.npcs ?? null,
    robot: game?.robot ?? null,
    cabinZone: isMall ? 'mallCabin' : 'cabin',
  });
  setText('cabin-load', load.summary);
  setText('load-sensor', `${load.weightKg}kg (${load.percent}%)`);
  $('load-sensor')?.classList.toggle('warn', load.percent >= 80);

  for (const [id, on] of [
    ['obstruction', c.obstructionSources.has('manual')],
    ['alarm', c.alarm],
    ['vip-mode', c.vipMode],
    ['accessible-mode', c.accessibleMode],
    ['cabin-light', c.cabinLightIndex > 0],
    ['cabin-fan', c.cabinFanMode.speed > 0],
    ['cabin-music', c.cabinMusicTrack.playing],
    ['cabin-intercom', c.time < (c.intercomActiveUntil || 0)],
  ]) {
    if ($(id)) {
      $(id).classList.toggle('active', on);
      $(id).setAttribute('aria-pressed', String(on));
    }
  }

  const pending = c.pending();
  const q = pending.map((n) => `${n}:${c.car.has(n)}:${c.up.has(n)}:${c.down.has(n)}`).join(',');
  if (queueKey !== q || !$('queue').children.length) {
    queueKey = q;
    $('queue').replaceChildren();
    if (!pending.length) {
      const e = document.createElement('span');
      e.className = 'empty';
      e.textContent = '등록된 호출이 없습니다.';
      $('queue').append(e);
    } else {
      for (const n of pending) {
        const e = document.createElement('span');
        e.className = 'queue-chip';
        e.textContent = fmtFloor(n) + (!isMall || n < 5 ? 'F' : '') + (c.up.has(n) ? ' ↑' : '') + (c.down.has(n) ? ' ↓' : '');
        $('queue').append(e);
      }
    }
  }

  const ek = c.events
    .slice(0, 3)
    .map((e) => `${e.time}${e.message}`)
    .join('|');
  if (ek !== eventKey) {
    eventKey = ek;
    $('events').replaceChildren();
    for (const event of c.events.slice(0, 3)) {
      const e = document.createElement('div');
      e.className = 'event ' + event.type;
      const t = document.createElement('time');
      t.textContent = clock(event.time);
      const text = document.createElement('span');
      text.textContent = event.message;
      e.append(t, text);
      $('events').append(e);
    }
  }
  if (sound && performance.now() >= voiceErrorUntil) {
    const prox = getElevatorAudioGain();
    setText(
      'voice-status',
      prox <= 0.001
        ? '엘리베이터와 멀어져 안내 음성이 들리지 않습니다.'
        : prox < 0.99
          ? `엘리베이터 근처 · 음량 ${Math.round(prox * 100)}%`
          : 'AI로 제작한 고정 안내 음성입니다.'
    );
  }
  setText('event-clock', clock(c.time));
}

function revealFallbackBackend() {
  document.body.classList.add('show-simulator-backend');
  for (const el of document.querySelectorAll('.simulator-backend')) {
    el.hidden = false;
  }
}

try {
  view = new LiftScene($('scene'), act);
  view.sfx = sfx;
  const initialQuality = view.setGraphicsQuality(
    profileStore.getGraphicsQuality() || detectDefaultQuality(),
    controller
  );
  syncQualityButton(initialQuality);
  game = new GameMode(view, controller, mallController, mallControllerB, sim);
  view.setLocalAvatarPreset?.(selectedAvatarPreset);
  const savedCamMode = profileStore.getCameraMode();
  game.setCameraMode(savedCamMode || 'third', { announce: false });
  game.onCameraModeChange = (mode) => profileStore.setCameraMode(mode);
  if (profileStore.load(game.stay, game.room)) {
    game.lastKnownVipTierId = game.stay?.vipTier?.id || 'classic';
    game.updateKeycardUI?.();
    if (sim.world) sim.world.cinemaGateOpen = Boolean(game.stay?.cinemaGateOpen);
  }
  window.addEventListener('pagehide', () => {
    if (game) {
      profileStore.save(game.stay, game.room);
      const token = mpClient?.guestToken || profileStore.getGuestToken();
      if (token && mpClient?.status === 'connected') {
        mpClient.flushProfileHttp({
          token,
          stay: game.stay.toJSON(),
          room: game.room.toJSON(),
          avatarPreset: selectedAvatarPreset,
          keepalive: true,
        });
      }
    }
  });
  view
    .load()
    .then(() => {
      $('game-toggle').disabled = false;
      game.enter();
      const params = new URLSearchParams(window.location.search);
      if (params.get('wing') === 'mall' || window.location.hash === '#mall') {
        game.startMallExperience('mall-atrium');
      }
    })
    .catch((error) => {
      console.error(error);
      revealFallbackBackend();
      $('loading').innerHTML =
        '<strong>3D 모델을 불러오지 못했습니다.</strong><span>페이지를 새로고침해 주세요. 조작반은 계속 사용할 수 있습니다.</span>';
    });
} catch (error) {
  console.error(error);
  revealFallbackBackend();
  $('loading').innerHTML =
    '<strong>3D 화면을 시작할 수 없습니다.</strong><span>브라우저의 그래픽 가속을 확인해 주세요.</span>';
}

function setMpDialogStatus(text, isError = false) {
  const el = $('mp-dialog-status');
  if (!el) return;
  if (!text) {
    el.hidden = true;
    el.textContent = '';
    el.classList.remove('error');
    return;
  }
  el.hidden = false;
  el.textContent = text;
  el.classList.toggle('error', Boolean(isError));
}

function renderAvatarGrid() {
  const grid = $('mp-avatar-grid');
  if (!grid) return;
  grid.innerHTML = '';
  for (let i = 0; i < AVATAR_PRESETS.length; i++) {
    const preset = AVATAR_PRESETS[i];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mp-avatar-btn' + (i === selectedAvatarPreset ? ' selected' : '');
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(i === selectedAvatarPreset));
    const hex = '#' + preset.coatColor.toString(16).padStart(6, '0');
    btn.innerHTML = `<span class="mp-avatar-swatch" style="background:${hex}"></span><span>${preset.label}</span>`;
    btn.onclick = () => {
      selectedAvatarPreset = normalizeAvatarPreset(i);
      profileStore.setAvatarPreset(selectedAvatarPreset);
      view?.setLocalAvatarPreset?.(selectedAvatarPreset);
      renderAvatarGrid();
      if ($('mp-selected-avatar-label')) {
        $('mp-selected-avatar-label').textContent = preset.label;
      }
      if (mpClient.status === 'connected') {
        mpClient.setAvatar(selectedAvatarPreset);
      }
    };
    grid.appendChild(btn);
  }
  if ($('mp-selected-avatar-label')) {
    $('mp-selected-avatar-label').textContent = AVATAR_PRESETS[selectedAvatarPreset]?.label || '';
  }
}

function renderMultiplayerHUD() {
  const connected = mpClient.status === 'connected';
  const reconnecting = mpClient.status === 'reconnecting';
  const online = connected || reconnecting;

  if ($('mp-toggle-btn')) {
    $('mp-toggle-btn').classList.toggle('online', online);
    $('mp-toggle-btn').textContent = connected
      ? `🌐 ${mpClient.players.size}/${mpClient.maxClients}명`
      : reconnecting
        ? '🔄 재연결 중'
        : '🌐 멀티세션';
  }

  const pill = $('mp-status-pill');
  if (pill) {
    pill.hidden = !online;
    if (online) {
      const nick = mpClient.selfPlayer?.nickname || '투숙객';
      if ($('mp-status-text')) {
        $('mp-status-text').textContent = reconnecting
          ? `🔄 재연결 중 · ${nick}`
          : `🟢 ${mpClient.players.size}/${mpClient.maxClients} · ${nick}`;
      }
      if ($('mp-code-chip')) {
        const hasCode = Boolean(mpClient.isPrivate && mpClient.roomCode);
        $('mp-code-chip').hidden = !hasCode;
        if (hasCode) $('mp-code-chip').textContent = `🔑 ${mpClient.roomCode}`;
      }
    }
  }

  if ($('mp-join-panel')) $('mp-join-panel').hidden = online;
  if ($('mp-active-panel')) $('mp-active-panel').hidden = !online;
  if (online && $('mp-active-summary')) {
    const modeLabel = mpClient.isPrivate && mpClient.roomCode ? `비공개 방 (${mpClient.roomCode})` : '공개 세션';
    $('mp-active-summary').textContent = `${modeLabel} · ${mpClient.players.size}/${mpClient.maxClients}명 접속 중`;
  }
  if (online && $('mp-player-list')) {
    renderPlayerList();
  }
  if (!online && $('mp-comm-drawer')) {
    $('mp-comm-drawer').hidden = true;
  }
  if ($('mp-copy-code-btn')) {
    $('mp-copy-code-btn').hidden = !(online && mpClient.isPrivate && mpClient.roomCode);
  }
}

function renderPlayerList() {
  const list = $('mp-player-list');
  if (!list) return;
  const sig = [...mpClient.players.values()]
    .map(
      (p) =>
        `${p.sessionId}:${p.nickname}:${p.isHost || p.sessionId === mpClient.hostSessionId ? 1 : 0}:${mpClient.isMuted(p.sessionId) ? 1 : 0}`
    )
    .join('|');
  if (list.dataset.sig === sig) return;
  list.dataset.sig = sig;
  list.innerHTML = '';
  for (const p of mpClient.players.values()) {
    const li = document.createElement('li');
    li.className = 'mp-player-row';
    const isSelf = p.sessionId === mpClient.sessionId;
    const isHost = Boolean(p.isHost || p.sessionId === mpClient.hostSessionId);

    const nameSpan = document.createElement('span');
    nameSpan.textContent = `${isHost ? '👑 ' : isSelf ? '★ ' : ''}${p.nickname}${isHost ? ' (호스트)' : ''}${isSelf ? ' (나)' : ''}`;
    li.appendChild(nameSpan);

    if (!isSelf) {
      const controls = document.createElement('div');
      controls.className = 'mp-player-controls';

      const muted = mpClient.isMuted(p.sessionId);
      const muteBtn = document.createElement('button');
      muteBtn.type = 'button';
      muteBtn.className = 'mp-mini-btn';
      muteBtn.dataset.muteSession = p.sessionId;
      muteBtn.textContent = muted ? '🔊 해제' : '🔇 뮤트';
      muteBtn.onclick = () => {
        const nowMuted = mpClient.toggleMute(p.sessionId);
        setMpDialogStatus(
          nowMuted ? `🔇 [${p.nickname}] 님의 대화와 이모트를 뮤트했습니다.` : `🔊 [${p.nickname}] 님의 뮤트를 해제했습니다.`
        );
      };
      controls.appendChild(muteBtn);

      const select = document.createElement('select');
      select.className = 'mp-report-select';
      select.setAttribute('aria-label', `${p.nickname} 신고 사유`);
      for (const reason of REPORT_REASONS) {
        const opt = document.createElement('option');
        opt.value = reason.id;
        opt.textContent = reason.label;
        select.appendChild(opt);
      }
      controls.appendChild(select);

      const reportBtn = document.createElement('button');
      reportBtn.type = 'button';
      reportBtn.className = 'mp-mini-btn danger';
      reportBtn.dataset.reportSession = p.sessionId;
      reportBtn.textContent = '🚨 신고';
      reportBtn.onclick = async () => {
        reportBtn.disabled = true;
        const res = await mpClient.reportPlayer(p.sessionId, select.value);
        reportBtn.disabled = false;
        if (res?.ok) {
          setMpDialogStatus(`🚨 [${p.nickname}] 님에 대한 신고가 접수되었습니다.`);
        } else {
          const errText =
            res?.error === 'report_rate_limited'
              ? '신고는 10초 간격으로만 제출할 수 있습니다.'
              : '신고를 접수할 수 없습니다.';
          setMpDialogStatus(errText, true);
        }
      };
      controls.appendChild(reportBtn);

      li.appendChild(controls);
    }

    list.appendChild(li);
  }
}

function renderCommFeed(items = mpClient.getVisibleFeed()) {
  const list = $('mp-feed-list');
  if (!list) return;
  list.innerHTML = '';
  const recent = items.slice(-5);
  if (recent.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'mp-feed-item';
    empty.textContent = '아직 대화 기록이 없습니다. 위 문장을 눌러 인사해 보세요.';
    list.appendChild(empty);
    return;
  }
  for (const item of recent) {
    const li = document.createElement('li');
    li.className = 'mp-feed-item';
    const strong = document.createElement('strong');
    strong.textContent = `${item.nickname}: `;
    li.appendChild(strong);
    li.appendChild(document.createTextNode(item.text));
    list.appendChild(li);
  }
  list.scrollTop = list.scrollHeight;
}

function scheduleCommCooldownRefresh() {
  const remaining = mpClient.getCommCooldownRemainingMs();
  if (commCooldownTimer) {
    clearTimeout(commCooldownTimer);
    commCooldownTimer = null;
  }
  if (remaining > 0) {
    commCooldownTimer = setTimeout(() => {
      commCooldownTimer = null;
      renderCommDrawer();
    }, remaining + 30);
  }
}

function renderCommDrawer() {
  const tabsEl = $('mp-comm-tabs');
  const gridEl = $('mp-comm-grid');
  const cdEl = $('mp-comm-cooldown');
  if (!tabsEl || !gridEl) return;

  const coolingDown = mpClient.getCommCooldownRemainingMs() > 0;
  if (cdEl) cdEl.hidden = !coolingDown;

  tabsEl.innerHTML = '';
  const allTabs = [
    ...PHRASE_CATEGORIES.map((c) => ({ id: c.id, label: `${c.icon} ${c.label}` })),
    { id: 'emote', label: '😄 이모트' },
  ];
  if (mpClient.isHost) {
    allTabs.push({ id: 'tour', label: '📣 투어 소집' });
  } else if (activeCommTab === 'tour') {
    activeCommTab = 'greet';
  }
  for (const tab of allTabs) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mp-comm-tab' + (tab.id === activeCommTab ? ' active' : '');
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(tab.id === activeCommTab));
    btn.textContent = tab.label;
    btn.onclick = () => {
      activeCommTab = tab.id;
      renderCommDrawer();
    };
    tabsEl.appendChild(btn);
  }

  gridEl.innerHTML = '';
  const isEmote = activeCommTab === 'emote';
  const isTour = activeCommTab === 'tour' && mpClient.isHost;
  gridEl.classList.toggle('emotes', isEmote);

  if (isTour) {
    for (const spot of TOUR_SPOTS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mp-comm-btn';
      btn.dataset.tourSpotId = spot.id;
      btn.textContent = `📣 ${spot.label}`;
      btn.onclick = async () => {
        btn.disabled = true;
        const res = await mpClient.sendTourRally(spot.id);
        btn.disabled = false;
        if (!res?.ok && res?.error === 'rally_rate_limited') {
          say('투어 소집은 5초 간격으로 전송할 수 있습니다.');
        }
      };
      gridEl.appendChild(btn);
    }
  } else if (isEmote) {
    for (const emote of EMOTES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mp-comm-btn';
      btn.dataset.emoteId = emote.id;
      btn.disabled = coolingDown;
      btn.textContent = `${emote.icon} ${emote.label}`;
      btn.onclick = () => {
        const res = mpClient.sendEmote(emote.id);
        if (res.ok) {
          renderCommDrawer();
          scheduleCommCooldownRefresh();
        }
      };
      gridEl.appendChild(btn);
    }
  } else {
    const list = PHRASES.filter((p) => p.category === activeCommTab);
    for (const phrase of list) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mp-comm-btn';
      btn.dataset.phraseId = phrase.id;
      btn.disabled = coolingDown;
      btn.textContent = phrase.ko;
      btn.onclick = () => {
        const res = mpClient.sendPhrase(phrase.id);
        if (res.ok) {
          renderCommDrawer();
          scheduleCommCooldownRefresh();
        }
      };
      gridEl.appendChild(btn);
    }
  }
}

function toggleCommDrawer(force) {
  const drawer = $('mp-comm-drawer');
  if (!drawer) return;
  if (mpClient.status !== 'connected') {
    drawer.hidden = true;
    return;
  }
  const open = typeof force === 'boolean' ? force : drawer.hidden;
  drawer.hidden = !open;
  if (open) {
    renderCommDrawer();
    renderCommFeed();
  }
}

function syncOnlineControls(online) {
  if ($('pause')) $('pause').disabled = online;
  if ($('reset')) $('reset').disabled = online;
  if ($('time-scale')) {
    $('time-scale').disabled = online || Boolean(game?.active);
    if (online) {
      rate = 1;
      $('time-scale').value = '1';
    }
  }
  if (online) {
    controller.paused = false;
    mallController.paused = false;
    mallControllerB.paused = false;
  }
}

const mpClient = new MultiplayerClient({
  onWorldSnapshot(world, meta = {}) {
    if (meta?.isInitial) {
      pendingWorldSnapshot = null;
      sim.applySnapshot(world);
      emergencyAlarm.setEnabled(controller.alarm || mallController.alarm || mallControllerB.alarm);
      return;
    }
    pendingWorldSnapshot = world;
  },
  onPlayersChange(remotePlayers, _allPlayers, meta = {}) {
    view?.setRemotePlayers?.(remotePlayers);
    game?.setRemotePlayers?.(remotePlayers);
    if (!meta?.posesOnly) {
      renderMultiplayerHUD();
    }
  },
  onNotice(msg) {
    say(msg);
    if (game?.active) {
      game.message(msg);
      game.messageUntil = performance.now() + 4500;
    }
  },
  onFeedChange(visibleFeed) {
    renderCommFeed(visibleFeed);
  },
  onProfileLoaded({ guestToken, profile }) {
    if (guestToken) {
      profileStore.setGuestToken(guestToken);
    }
    if (profile) {
      selectedAvatarPreset = normalizeAvatarPreset(profile.avatarPreset);
      profileStore.setAvatarPreset(selectedAvatarPreset);
      view?.setLocalAvatarPreset?.(selectedAvatarPreset);
      renderAvatarGrid();
      if (profile.stay && game?.stay) {
        game.stay.loadJSON(profile.stay);
        if (profile.room && game.room) {
          game.room.loadJSON(profile.room);
        }
        game.lastKnownVipTierId = game.stay?.vipTier?.id || 'classic';
        game.updateKeycardUI?.();
        profileStore.save(game.stay, game.room);
      } else if (game?.stay && (game.stay.points > 0 || game.stay.keycard)) {
        mpClient.saveProfile({
          stay: game.stay.toJSON(),
          room: game.room?.toJSON?.(),
          avatarPreset: selectedAvatarPreset,
          force: true,
        });
      }
    }
  },
  onTourRally(item) {
    if (!item?.spotId) return;
    pendingRallySpotId = item.spotId;
    const banner = $('mp-rally-banner');
    const textEl = $('mp-rally-text');
    if (textEl) {
      textEl.textContent = `📣 [${item.nickname}] 님이 '${item.label}'(으)로 투어를 소집했습니다!`;
    }
    if (banner) {
      banner.hidden = false;
      if (rallyBannerTimer) clearTimeout(rallyBannerTimer);
      rallyBannerTimer = setTimeout(() => {
        rallyBannerTimer = null;
        banner.hidden = true;
      }, 15000);
    }
    say(`📣 [${item.nickname}] ${item.text}`);
  },
  onCommEvent(item) {
    if (!item) return;
    if (!item.isSelf) {
      if (item.kind === 'emote') {
        view?.triggerRemoteEmote?.(item.sessionId, item.emoteId);
      } else {
        view?.showRemoteBubble?.(item.sessionId, { text: item.text, durationMs: 4500 });
      }
    } else if (item.kind === 'emote') {
      view?.triggerLocalEmote?.(item.emoteId);
    } else {
      view?.showLocalBubble?.({ text: item.text, durationMs: 4500 });
    }
    const line = `💬 [${item.nickname}] ${item.text}`;
    say(line);
    if (game?.active) {
      game.message(line);
      game.messageUntil = performance.now() + 4500;
    }
  },
  onStateChange(status, detail) {
    if (status === 'connected') {
      commands = new NetCommands(sim, mpClient.room);
      game?.setCommands?.(commands);
      game?.setPlayerId?.(mpClient.sessionId);
      syncOnlineControls(true);
      setMpDialogStatus('');
      $('mp-dialog')?.close?.();
      game?.dismissWelcome?.();
      if (view?.ready && !game?.active) {
        game?.enter?.();
      }
      if (game?.player) {
        mpClient.sendPose(game.player, controller, mallController, mallControllerB, false, true);
      }
      const nick = detail?.player?.nickname || mpClient.selfPlayer?.nickname || '투숙객';
      const codeNote = detail?.isPrivate && detail?.roomCode ? ` · 초대 코드: ${detail.roomCode}` : '';
      const msg = `🌐 멀티세션에 입장했습니다! 닉네임: [${nick}]${codeNote}`;
      say(msg);
      if (game?.active) {
        game.message(msg);
        game.messageUntil = performance.now() + 5500;
      }
    } else if (status === 'offline') {
      pendingWorldSnapshot = null;
      commands = new LocalCommands(sim);
      game?.setCommands?.(commands);
      game?.setPlayerId?.('local');
      game?.setRemotePlayers?.(new Map());
      view?.setRemotePlayers?.(new Map());
      syncOnlineControls(false);
    } else if (status === 'reconnecting') {
      setMpDialogStatus(typeof detail === 'string' ? detail : '재연결 중...');
    } else if (status === 'connecting') {
      setMpDialogStatus(typeof detail === 'string' ? detail : '세션 연결 중...');
    }
    renderMultiplayerHUD();
  },
});

function openMpLobby() {
  renderAvatarGrid();
  renderMultiplayerHUD();
  setMpDialogStatus('');
  const dlg = $('mp-dialog');
  if (dlg && !dlg.open) {
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.setAttribute('open', '');
  }
}

function closeMpLobby() {
  const dlg = $('mp-dialog');
  if (!dlg) return;
  if (typeof dlg.close === 'function') dlg.close();
  else dlg.removeAttribute('open');
}

function copyRoomCode() {
  if (!mpClient.roomCode) return;
  navigator.clipboard?.writeText?.(mpClient.roomCode).catch(() => {});
  const msg = `📋 비공개 방 초대 코드 [${mpClient.roomCode}]를 복사했습니다.`;
  say(msg);
  if (game?.active) {
    game.message(msg);
    game.messageUntil = performance.now() + 4000;
  }
  setMpDialogStatus(msg);
}

renderAvatarGrid();
renderMultiplayerHUD();
renderCommDrawer();
renderCommFeed([]);

if ($('mp-toggle-btn')) $('mp-toggle-btn').onclick = openMpLobby;
if ($('welcome-mp-btn')) $('welcome-mp-btn').onclick = openMpLobby;
if ($('mp-avatar-open-btn')) $('mp-avatar-open-btn').onclick = openMpLobby;
if ($('mp-comm-toggle-btn')) $('mp-comm-toggle-btn').onclick = () => toggleCommDrawer();
if ($('mp-comm-close')) $('mp-comm-close').onclick = () => toggleCommDrawer(false);
if ($('mp-rally-go-btn')) {
  $('mp-rally-go-btn').onclick = () => {
    if (pendingRallySpotId) {
      game?.fastTravelTo?.(pendingRallySpotId);
    }
    if ($('mp-rally-banner')) $('mp-rally-banner').hidden = true;
  };
}
if ($('mp-rally-close-btn')) {
  $('mp-rally-close-btn').onclick = () => {
    if ($('mp-rally-banner')) $('mp-rally-banner').hidden = true;
  };
}
if ($('mp-dialog-close')) $('mp-dialog-close').onclick = closeMpLobby;
if ($('mp-code-chip')) $('mp-code-chip').onclick = copyRoomCode;
if ($('mp-copy-code-btn')) $('mp-copy-code-btn').onclick = copyRoomCode;

window.addEventListener('keydown', (e) => {
  if (e.code !== 'KeyT' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (mpClient.status === 'connected') {
    e.preventDefault();
    toggleCommDrawer();
  }
});

if ($('mp-quick-join-btn')) {
  $('mp-quick-join-btn').onclick = async () => {
    try {
      setMpDialogStatus('공개 세션에 연결하는 중...');
      await mpClient.quickJoin(selectedAvatarPreset, profileStore.getGuestToken());
    } catch (err) {
      mpClient.setStatus('offline');
      setMpDialogStatus(err?.message || '멀티세션 서버에 연결할 수 없습니다. (오프라인 모드 유지)', true);
    }
  };
}

if ($('mp-create-private-btn')) {
  $('mp-create-private-btn').onclick = async () => {
    try {
      setMpDialogStatus('비공개 방을 생성하는 중...');
      await mpClient.createPrivateRoom(selectedAvatarPreset, profileStore.getGuestToken());
    } catch (err) {
      mpClient.setStatus('offline');
      setMpDialogStatus(err?.message || '비공개 방을 생성할 수 없습니다.', true);
    }
  };
}

if ($('mp-join-code-btn')) {
  $('mp-join-code-btn').onclick = async () => {
    try {
      const code = $('mp-code-input')?.value ?? '';
      setMpDialogStatus('초대 코드를 확인하는 중...');
      await mpClient.joinByCode(code, selectedAvatarPreset, profileStore.getGuestToken());
    } catch (err) {
      mpClient.setStatus('offline');
      setMpDialogStatus(err?.message || '코드로 입장할 수 없습니다.', true);
    }
  };
}

const handleLeaveSession = async () => {
  if (game && mpClient.guestToken) {
    profileStore.save(game.stay, game.room);
    await mpClient.flushProfileHttp({
      token: mpClient.guestToken,
      stay: game.stay.toJSON(),
      room: game.room.toJSON(),
      avatarPreset: selectedAvatarPreset,
    });
  }
  await mpClient.leave();
  say('멀티세션에서 나와 오프라인 체험으로 전환했습니다.');
};
if ($('mp-leave-btn')) $('mp-leave-btn').onclick = handleLeaveSession;
if ($('mp-modal-leave-btn')) $('mp-modal-leave-btn').onclick = handleLeaveSession;

// Public inspection API for the simulator; no external machinery or network control.
window.liftStudio = {
  sim,
  get commands() {
    return commands;
  },
  multiplayer: mpClient,
  profileStore,
  controller,
  mallController,
  mallControllerB,
  announcer,
  emergencyAlarm,
  sfx,
  getElevatorAudioGain,
  get view() {
    return view;
  },
  get modelReady() {
    return !!view?.ready;
  },
  get game() {
    return game;
  },
  getCameraMode() {
    return game?.cameraMode ?? null;
  },
  setCameraMode(mode) {
    return game?.setCameraMode?.(mode, { announce: false }) ?? null;
  },
  getGraphicsQuality() {
    return view?.quality?.id ?? null;
  },
  setGraphicsQuality(id) {
    if (!view?.setGraphicsQuality) return null;
    const preset = view.setGraphicsQuality(id, controller);
    profileStore.setGraphicsQuality(preset.id);
    syncQualityButton(preset);
    return preset.id;
  },
  setSimulatorBackendVisible(visible) {
    const show = Boolean(visible);
    document.body.classList.toggle('show-simulator-backend', show);
    for (const el of document.querySelectorAll('.simulator-backend')) {
      el.hidden = !show;
    }
    if ($('toggle-backend')) {
      $('toggle-backend').setAttribute('aria-pressed', String(show));
      $('toggle-backend').classList.toggle('active', show);
    }
    view?.resize?.();
    return show;
  },
  version: '2.1.0',
};

let last = performance.now();
let uiElapsed = 0;
let lastProfileSave = last;

function frame(now) {
  const dt = document.hidden ? 0 : Math.min((now - last) / 1000, 0.1);
  last = now;
  const online = mpClient.status === 'connected' || mpClient.status === 'reconnecting';
  if (online && pendingWorldSnapshot) {
    sim.reconcileSnapshot(pendingWorldSnapshot);
    pendingWorldSnapshot = null;
    emergencyAlarm.setEnabled(controller.alarm || mallController.alarm || mallControllerB.alarm);
  }
  game?.beforeStep();
  const activeSimPlayers =
    game?.active && game.player
      ? online
        ? [game.player, ...mpClient.remotePlayers.values()]
        : [game.player]
      : [];
  sim.step(dt * rate, activeSimPlayers);
  const proximityGain = getElevatorAudioGain();
  emergencyAlarm.setMasterGain(sound && !document.hidden ? Math.min(1, announcer.volume / 0.65) : 0);
  emergencyAlarm.setProximityGain(proximityGain);
  announcer.syncProximity();
  const nextAnnCtrl = getAnnouncementController();
  if (nextAnnCtrl !== observedAnnouncementCtrl) {
    announcer.switchController(nextAnnCtrl);
    observedAnnouncementCtrl = nextAnnCtrl;
  }
  announcer.observe(observedAnnouncementCtrl);
  game?.update(dt);
  if (mpClient.status === 'connected' && game?.player) {
    mpClient.sendPose(
      game.player,
      controller,
      mallController,
      mallControllerB,
      game.isMoving,
      game.consumePoseJump?.() ?? false
    );
  }
  if (game?.active && game.player) {
    const inMallNow = game.player.zone === 'mallCabin' || game.player.x <= -12.5;
    const wing = inMallNow ? 'mall' : 'hotel';
    if (wing !== lastAutoWing) {
      lastAutoWing = wing;
      selectActiveLift(wing, true);
    }
  }
  uiElapsed += dt;
  if (now - lastProfileSave >= 10000) {
    lastProfileSave = now;
    if (game) {
      profileStore.save(game.stay, game.room);
      if (mpClient.status === 'connected') {
        mpClient.saveProfile({
          stay: game.stay.toJSON(),
          room: game.room.toJSON(),
          avatarPreset: selectedAvatarPreset,
        });
      }
    }
  }
  view?.update(controller, mallController, mallControllerB, dt * rate);
  view?.render();
  if (uiElapsed > (game?.active ? 0.22 : 0.08)) {
    updateUI();
    uiElapsed = 0;
  }
  requestAnimationFrame(frame);
}

updateUI();
requestAnimationFrame(frame);
