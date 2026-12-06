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
  if ($('control-hint')) $('control-hint').textContent = text;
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

function selectActiveLift(id) {
  activeLift = id === 'mall' ? 'mall' : 'hotel';
}

function handleCycleTimeOfDay() {
  if (!view) return;
  sfx.playButton();
  const mode = view.cycleTimeOfDay(controller);
  const label = mode.icon ? `${mode.icon} ${mode.label}` : mode.label;
  setText('game-time-of-day', label);
  if (game?.active) {
    game.message(`시간대 분위기 전환: ${label}`);
    game.messageUntil = performance.now() + 3500;
  }
}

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
// HUD prefs and unified panel state

const HUD_PREFS_KEY = 'liftStudio.hudPrefs';

function defaultHudPrefs() {
  let coarse = false;
  try {
    coarse = Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);
  } catch {}
  return {
    showKeys: false,
    showPad: coarse,
    showMinimap: true,
  };
}

function loadHudPrefs() {
  const defaults = defaultHudPrefs();
  try {
    const raw = window.localStorage?.getItem(HUD_PREFS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaults;
    return {
      showKeys: typeof parsed.showKeys === 'boolean' ? parsed.showKeys : defaults.showKeys,
      showPad: typeof parsed.showPad === 'boolean' ? parsed.showPad : defaults.showPad,
      showMinimap: typeof parsed.showMinimap === 'boolean' ? parsed.showMinimap : defaults.showMinimap,
    };
  } catch {
    return defaults;
  }
}

function saveHudPrefs(prefs) {
  try {
    window.localStorage?.setItem(HUD_PREFS_KEY, JSON.stringify(prefs));
  } catch {}
}

function applyHudPrefs(prefs) {
  document.body.classList.toggle('show-key-hints', Boolean(prefs.showKeys));
  document.body.classList.toggle('show-touch-pad', Boolean(prefs.showPad));
  document.body.classList.toggle('hide-minimap', !prefs.showMinimap);
  if ($('setting-show-keys')) $('setting-show-keys').checked = Boolean(prefs.showKeys);
  if ($('setting-show-pad')) $('setting-show-pad').checked = Boolean(prefs.showPad);
  if ($('setting-show-minimap')) $('setting-show-minimap').checked = Boolean(prefs.showMinimap);
}

const hudPrefs = loadHudPrefs();
applyHudPrefs(hudPrefs);

for (const [id, key] of [
  ['setting-show-keys', 'showKeys'],
  ['setting-show-pad', 'showPad'],
  ['setting-show-minimap', 'showMinimap'],
]) {
  const el = $(id);
  if (el) {
    el.onchange = (e) => {
      hudPrefs[key] = Boolean(e.target.checked);
      applyHudPrefs(hudPrefs);
      saveHudPrefs(hudPrefs);
    };
  }
}

function setQuickTravelOpen(open) {
  const menu = $('quick-travel-menu');
  const btn = $('quick-travel-btn');
  if (!menu) return;
  const next = Boolean(open);
  if (next) setSettingsOpen(false);
  menu.hidden = !next;
  if (btn) {
    btn.setAttribute('aria-expanded', String(next));
    btn.classList.toggle('active', next);
  }
}

function setSettingsOpen(open) {
  const panel = $('settings-panel');
  if (!panel) return;
  const next = Boolean(open);
  if (next) {
    setQuickTravelOpen(false);
    if (document.pointerLockElement) {
      try {
        document.exitPointerLock();
      } catch {}
    }
  }
  panel.hidden = !next;
  for (const btnId of ['topbar-settings-btn', 'hud-settings-btn']) {
    const btn = $(btnId);
    if (btn) {
      btn.setAttribute('aria-expanded', String(next));
      btn.classList.toggle('active', next);
    }
  }
}

if ($('topbar-settings-btn')) {
  $('topbar-settings-btn').onclick = (e) => {
    e.stopPropagation();
    setSettingsOpen($('settings-panel')?.hidden !== false);
  };
}
if ($('hud-settings-btn')) {
  $('hud-settings-btn').onclick = (e) => {
    e.stopPropagation();
    setSettingsOpen($('settings-panel')?.hidden !== false);
  };
}
if ($('settings-close-btn')) {
  $('settings-close-btn').onclick = () => setSettingsOpen(false);
}
if ($('quick-travel-btn')) {
  $('quick-travel-btn').onclick = (e) => {
    e.stopPropagation();
    setQuickTravelOpen($('quick-travel-menu')?.hidden !== false);
  };
}
for (const spotBtn of document.querySelectorAll('#quick-travel-menu [data-exp-spot]')) {
  spotBtn.addEventListener('click', () => setQuickTravelOpen(false));
}
if ($('vip-quest-tracker')) {
  $('vip-quest-tracker').onclick = () => {
    game?.openConciergeGuide?.();
  };
}

document.addEventListener('pointerdown', (e) => {
  const target = e.target;
  const settingsPanel = $('settings-panel');
  if (settingsPanel && !settingsPanel.hidden) {
    const insideSettings =
      settingsPanel.contains(target) ||
      target?.closest?.('#topbar-settings-btn, #hud-settings-btn');
    if (!insideSettings) setSettingsOpen(false);
  }
  const travelMenu = $('quick-travel-menu');
  if (travelMenu && !travelMenu.hidden) {
    const insideTravel =
      travelMenu.contains(target) || target?.closest?.('#quick-travel-btn');
    if (!insideTravel) setQuickTravelOpen(false);
  }
});

window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape') {
    if ($('settings-panel') && !$('settings-panel').hidden) {
      setSettingsOpen(false);
    }
    if ($('quick-travel-menu') && !$('quick-travel-menu').hidden) {
      setQuickTravelOpen(false);
    }
  }
});

$('sound').onclick = () => {
  sound = !sound;
  if (!sound) stopChime();
  emergencyAlarm.setMasterGain(sound && !document.hidden ? Math.min(1, announcer.volume / 0.65) : 0);
  announcer.setEnabled(sound, observedAnnouncementCtrl);
  announcer.tune(controller);
  announcer.tune(mallController);
  announcer.tune(mallControllerB);
  if ($('voice-panel')) $('voice-panel').hidden = !sound;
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
    const msg = '멀티세션 접속 중에는 공유 월드를 초기화할 수 없습니다.';
    say(msg);
    if (game?.active) {
      game.message(msg);
      game.messageUntil = performance.now() + 3500;
    }
    return;
  }
  commands.send({ type: 'resetLifts' });
  emergencyAlarm.stop();
  stopChime();
  rate = 1;
  game?.reset();
  profileStore.clear();
  activeLift = 'hotel';
  lastAutoWing = 'hotel';
  observedAnnouncementCtrl = controller;
  announcer.reset(controller);
  if (game?.active) {
    game.message('1층 대기 상태로 초기화했습니다.');
    game.messageUntil = performance.now() + 3500;
  }
  updateUI();
};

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

function setText(id, value) {
  const el = $(id);
  if (el && el.textContent !== value) el.textContent = value;
}

function updateUI() {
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
      if ($('game-toggle')) $('game-toggle').disabled = false;
      game.enter();
      const params = new URLSearchParams(window.location.search);
      if (params.get('wing') === 'mall' || window.location.hash === '#mall') {
        setStartWing('mall');
        game.startMallExperience('mall-atrium');
      }
      const urlCode = cleanSessionCode(params.get('room') || params.get('code'));
      if (urlCode && !mpAutoAttempted) {
        mpAutoAttempted = true;
        if ($('welcome-code-input')) $('welcome-code-input').value = urlCode;
        if ($('mp-code-input')) $('mp-code-input').value = urlCode;
        runMultiplayerJoin('code', { code: urlCode, fromShareLink: true });
      }
    })
    .catch((error) => {
      console.error(error);
      $('loading').innerHTML =
        '<strong>3D 모델을 불러오지 못했습니다.</strong><span>페이지를 새로고침해 주세요.</span>';
    });
} catch (error) {
  console.error(error);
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
  const label = AVATAR_PRESETS[selectedAvatarPreset]?.label || '';
  if ($('mp-selected-avatar-label')) {
    $('mp-selected-avatar-label').textContent = label;
  }
  if ($('welcome-avatar-label')) {
    $('welcome-avatar-label').textContent = label;
  }
}

function renderMultiplayerHUD() {
  const connected = mpClient.status === 'connected';
  const connecting = mpClient.status === 'connecting';
  const reconnecting = mpClient.status === 'reconnecting';
  const online = connected || reconnecting;
  const nick = mpClient.selfPlayer?.nickname || '투숙객';
  const hasCode = Boolean(mpClient.roomCode);

  const toggleBtn = $('mp-toggle-btn');
  if (toggleBtn) {
    toggleBtn.classList.toggle('online', connected);
    toggleBtn.classList.toggle('connecting', connecting || reconnecting);
    toggleBtn.classList.toggle('fallback', !online && !connecting && mpFallbackMode);
    toggleBtn.textContent = connected
      ? `🟢 ${mpClient.players.size}/${mpClient.maxClients}명`
      : connecting
        ? '🔄 접속 중...'
        : reconnecting
          ? '🔄 재연결 중'
          : mpFallbackMode
            ? '⚪ 단독 체험'
            : '🌐 멀티세션';
  }

  for (const id of ['welcome-join-code-btn', 'welcome-create-room-btn', 'welcome-quick-join-btn']) {
    if ($(id)) $(id).disabled = connecting;
  }

  const welcomeStatus = $('welcome-mp-status');
  if (welcomeStatus) {
    welcomeStatus.classList.toggle('online', connected);
    welcomeStatus.classList.toggle('connecting', connecting || reconnecting);
    welcomeStatus.classList.toggle('fallback', !online && !connecting && (mpFallbackMode || Boolean(mpLastError)));
    if (connected) {
      welcomeStatus.textContent = `🟢 연결 완료 · ${nick} (${mpClient.players.size}/${mpClient.maxClients}명)`;
    } else if (connecting) {
      welcomeStatus.textContent = mpConnectingText || '🔄 멀티세션에 연결하는 중...';
    } else if (reconnecting) {
      welcomeStatus.textContent = '🔄 멀티세션 재연결 중...';
    } else if (mpLastError) {
      welcomeStatus.textContent = `⚠️ ${mpLastError}`;
    } else if (mpFallbackMode) {
      welcomeStatus.textContent = '⚠️ 멀티세션 접속에 문제가 있어 단독 체험으로 진행할 수 있습니다.';
    } else {
      welcomeStatus.textContent = '공개 세션에 바로 입장하거나 세션 코드를 입력해 참여하세요.';
    }
  }
  if ($('welcome-solo-btn')) {
    $('welcome-solo-btn').hidden = online || connecting || (!mpFallbackMode && !mpLastError);
  }

  const pill = $('mp-status-pill');
  if (pill) {
    pill.hidden = !online;
    if (online) {
      if ($('mp-status-text')) {
        $('mp-status-text').textContent = reconnecting
          ? `🔄 재연결 중 · ${nick}`
          : `🟢 ${mpClient.players.size}/${mpClient.maxClients} · ${nick}`;
      }
      if ($('mp-code-chip')) {
        $('mp-code-chip').hidden = !hasCode;
        if (hasCode) $('mp-code-chip').textContent = `🔑 ${mpClient.roomCode}`;
      }
      if ($('mp-share-link-btn')) {
        $('mp-share-link-btn').hidden = !hasCode;
      }
    }
  }

  if ($('mp-join-panel')) $('mp-join-panel').hidden = online;
  if ($('mp-active-panel')) $('mp-active-panel').hidden = !online;
  if (online && $('mp-active-summary')) {
    const modeLabel = mpClient.isPrivate ? '비공개 세션' : '공개 세션';
    const codePart = hasCode ? ` (${mpClient.roomCode})` : '';
    $('mp-active-summary').textContent = `${modeLabel}${codePart} · ${mpClient.players.size}/${mpClient.maxClients}명 접속 중`;
  }
  if (online && $('mp-player-list')) {
    renderPlayerList();
  }
  if (!online && $('mp-comm-drawer')) {
    $('mp-comm-drawer').hidden = true;
  }
  if ($('mp-copy-code-btn')) {
    $('mp-copy-code-btn').hidden = !(online && hasCode);
  }
  if ($('mp-copy-link-btn')) {
    $('mp-copy-link-btn').hidden = !(online && hasCode);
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

let mpAutoAttempted = false;
let mpFallbackMode = false;
let mpWasConnected = false;
let mpUserInitiatedLeave = false;
let mpLastError = '';
let mpConnectingText = '';
let mpCreatedSession = false;
let mpJoinedByShareLink = false;
let selectedStartWing = 'hotel';

function cleanSessionCode(raw) {
  const cleaned = String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  return cleaned.length === 6 ? cleaned : '';
}

function setStartWing(wing) {
  selectedStartWing = wing === 'mall' ? 'mall' : 'hotel';
  const isMall = selectedStartWing === 'mall';
  $('welcome-wing-hotel')?.classList.toggle('active', !isMall);
  $('welcome-wing-hotel')?.setAttribute('aria-pressed', String(!isMall));
  $('welcome-wing-mall')?.classList.toggle('active', isMall);
  $('welcome-wing-mall')?.setAttribute('aria-pressed', String(isMall));
  if ($('welcome-solo-btn')) {
    $('welcome-solo-btn').textContent = isMall
      ? '🛍️ 단독 체험으로 시작하기 (몰)'
      : '🏨 단독 체험으로 시작하기 (호텔)';
  }
}

function enterSoloExperience() {
  game?.dismissWelcome?.();
  if (selectedStartWing === 'mall') {
    game?.startMallExperience?.('mall-atrium');
  } else if (view?.ready && !game?.active) {
    game?.enter?.();
  }
}

function getShareUrl(code = mpClient.roomCode) {
  if (!code || typeof window === 'undefined' || !window.location) return '';
  const url = new URL(window.location.href);
  url.searchParams.set('room', code);
  url.searchParams.delete('code');
  return url.toString();
}

function syncRoomUrl(code) {
  try {
    if (typeof window === 'undefined' || !window.location || !window.history?.replaceState) return;
    const url = new URL(window.location.href);
    if (code) {
      url.searchParams.set('room', code);
      url.searchParams.delete('code');
    } else {
      url.searchParams.delete('room');
      url.searchParams.delete('code');
    }
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  } catch {}
}

async function runMultiplayerJoin(mode, { code = '', fromShareLink = false } = {}) {
  if (mpClient.status === 'connecting') return false;
  mpFallbackMode = false;
  mpLastError = '';
  mpCreatedSession = mode === 'create';
  mpJoinedByShareLink = Boolean(fromShareLink);
  mpConnectingText =
    mode === 'create'
      ? '🔄 새 세션을 생성하는 중...'
      : mode === 'code'
        ? fromShareLink
          ? `🔗 공유 링크 세션 (${cleanSessionCode(code)})에 입장하는 중...`
          : `🔑 세션 코드 (${cleanSessionCode(code) || '...'}) 확인 중...`
        : '⚡ 공개 세션에 연결하는 중...';
  renderMultiplayerHUD();

  const JOIN_TIMEOUT_MS = 5000;
  let timer = null;
  try {
    const joinPromise =
      mode === 'create'
        ? mpClient.createPrivateRoom(selectedAvatarPreset, profileStore.getGuestToken())
        : mode === 'code'
          ? mpClient.joinByCode(code, selectedAvatarPreset, profileStore.getGuestToken())
          : mpClient.quickJoin(selectedAvatarPreset, profileStore.getGuestToken());

    await Promise.race([
      joinPromise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('서버 응답 시간이 초과되었습니다.')), JOIN_TIMEOUT_MS);
      }),
    ]);
    if (timer) clearTimeout(timer);
    return true;
  } catch (err) {
    if (timer) clearTimeout(timer);
    if (mpClient.status === 'connected') return true;
    mpClient._reconnectStop = true;
    await mpClient.leave({ silent: true }).catch(() => {});
    mpFallbackMode = true;
    const rawMsg = err?.message || '';
    mpLastError =
      rawMsg && !/fetch|network|websocket|timeout/i.test(rawMsg)
        ? rawMsg
        : '멀티세션 접속에 문제가 있어 단독 체험으로 전환할 수 있습니다.';
    mpConnectingText = '';
    mpClient.setStatus('offline');
    setMpDialogStatus(mpLastError, true);
    return false;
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
      mpFallbackMode = false;
      mpLastError = '';
      mpConnectingText = '';
      mpWasConnected = true;
      mpUserInitiatedLeave = false;
      commands = new NetCommands(sim, mpClient.room);
      game?.setCommands?.(commands);
      game?.setPlayerId?.(mpClient.sessionId);
      syncOnlineControls(true);
      setMpDialogStatus('');
      $('mp-dialog')?.close?.();
      game?.dismissWelcome?.();
      if (selectedStartWing === 'mall') {
        game?.startMallExperience?.('mall-atrium');
      } else if (view?.ready && !game?.active) {
        game?.enter?.();
      }
      if (mpClient.roomCode) {
        syncRoomUrl(mpClient.roomCode);
      }
      if (game?.player) {
        mpClient.sendPose(game.player, controller, mallController, mallControllerB, false, true);
      }
      const nick = detail?.player?.nickname || mpClient.selfPlayer?.nickname || '투숙객';
      const codeNote = mpClient.roomCode ? ` · 코드: ${mpClient.roomCode}` : '';
      const extraHint = mpCreatedSession
        ? ' (좌측 상단 🔗 링크로 친구를 초대하세요)'
        : mpJoinedByShareLink
          ? ' (공유 링크로 입장 완료)'
          : '';
      mpCreatedSession = false;
      mpJoinedByShareLink = false;
      const msg = `🌐 멀티세션 입장 [${nick}]${codeNote}${extraHint}`;
      say(msg);
      if (game?.active) {
        game.message(msg);
        game.messageUntil = performance.now() + 6000;
      }
    } else if (status === 'offline') {
      const droppedUnexpectedly = mpWasConnected && !mpUserInitiatedLeave;
      mpWasConnected = false;
      mpUserInitiatedLeave = false;
      mpConnectingText = '';
      if (droppedUnexpectedly) {
        mpFallbackMode = true;
        mpLastError = '멀티세션 연결이 끊겨 단독 체험 모드로 전환했습니다.';
        syncRoomUrl(null);
      }
      pendingWorldSnapshot = null;
      commands = new LocalCommands(sim);
      game?.setCommands?.(commands);
      game?.setPlayerId?.('local');
      game?.setRemotePlayers?.(new Map());
      view?.setRemotePlayers?.(new Map());
      syncOnlineControls(false);
      if (droppedUnexpectedly && game?.active) {
        game.message('⚠️ 멀티세션 연결이 끊겨 단독 체험 모드로 전환했습니다.');
        game.messageUntil = performance.now() + 5000;
      }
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
  const msg = `📋 세션 코드 [${mpClient.roomCode}]를 복사했습니다.`;
  say(msg);
  if (game?.active) {
    game.message(msg);
    game.messageUntil = performance.now() + 4000;
  }
  setMpDialogStatus(msg);
}

function copyShareLink() {
  const url = getShareUrl(mpClient.roomCode);
  if (!url) return;
  navigator.clipboard?.writeText?.(url).catch(() => {});
  const msg = `🔗 공유 링크를 복사했습니다! (${mpClient.roomCode})`;
  say(msg);
  if (game?.active) {
    game.message(msg);
    game.messageUntil = performance.now() + 4500;
  }
  setMpDialogStatus(`🔗 공유 링크를 복사했습니다: ${url}`);
}

renderAvatarGrid();
renderMultiplayerHUD();
renderCommDrawer();
renderCommFeed([]);

if ($('mp-toggle-btn')) $('mp-toggle-btn').onclick = openMpLobby;
if ($('welcome-mp-btn')) $('welcome-mp-btn').onclick = openMpLobby;
if ($('welcome-wing-hotel')) $('welcome-wing-hotel').onclick = () => setStartWing('hotel');
if ($('welcome-wing-mall')) $('welcome-wing-mall').onclick = () => setStartWing('mall');
if ($('welcome-code-input')) {
  $('welcome-code-input').addEventListener('input', (e) => {
    e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  });
  $('welcome-code-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      $('welcome-join-code-btn')?.click();
    }
  });
}
if ($('welcome-join-code-btn')) {
  $('welcome-join-code-btn').onclick = () => {
    const code = $('welcome-code-input')?.value ?? '';
    runMultiplayerJoin('code', { code });
  };
}
if ($('welcome-create-room-btn')) {
  $('welcome-create-room-btn').onclick = () => runMultiplayerJoin('create');
}
if ($('welcome-quick-join-btn')) {
  $('welcome-quick-join-btn').onclick = () => runMultiplayerJoin('quick');
}
if ($('welcome-solo-btn')) {
  $('welcome-solo-btn').onclick = enterSoloExperience;
}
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
if ($('mp-share-link-btn')) $('mp-share-link-btn').onclick = copyShareLink;
if ($('mp-copy-link-btn')) $('mp-copy-link-btn').onclick = copyShareLink;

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
  $('mp-quick-join-btn').onclick = () => runMultiplayerJoin('quick');
}

if ($('mp-create-private-btn')) {
  $('mp-create-private-btn').onclick = () => runMultiplayerJoin('create');
}

if ($('mp-join-code-btn')) {
  $('mp-join-code-btn').onclick = () => {
    const code = $('mp-code-input')?.value ?? '';
    runMultiplayerJoin('code', { code });
  };
}

const handleLeaveSession = async () => {
  mpUserInitiatedLeave = true;
  mpFallbackMode = false;
  mpLastError = '';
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
  syncRoomUrl(null);
  say('멀티세션에서 나와 단독 체험 모드로 전환했습니다.');
  if (game?.active) {
    game.message('⚪ 멀티세션에서 나와 단독 체험 모드로 전환했습니다.');
    game.messageUntil = performance.now() + 4000;
  }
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
  version: '2.5.0',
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
