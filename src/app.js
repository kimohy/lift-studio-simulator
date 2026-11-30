import { HotelAnnouncements } from './announcements.js';
import { floorMeta, MALL_MAX_FLOOR, MALL_VALID_FLOORS, mallFloorMeta } from './building.js';
import { computeCabinLoad, FLOORS, LiftController, PITCH } from './controller.js';
import { computeElevatorAudioGain, HotelSoundEffects } from './elevator-audio.js';
import { EmergencyAlarm } from './emergency-alarm.js';
import { GameMode } from './game-mode.js';
import { MALL_LIFT_2_X } from './hotel-world.js';
import { LiftScene } from './scene.js';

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
let mallBManualUntil = 0;
let mallBNextAmbient = 10;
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
    if (mc === mallControllerB) mallBManualUntil = controller.time + 45;
    mc.callHall(floor, direction);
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
    if (mc === mallControllerB) mallBManualUntil = controller.time + 45;
    let accEnabledNow = false;
    if (data?.accessible && !mc.accessibleMode) {
      mc.toggleAccessibleMode(true);
      sfx.playKeycard?.(true);
      accEnabledNow = true;
    }
    const res = mc.toggleCar(floor, { allowCancel: true });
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
    if (mc === mallControllerB) mallBManualUntil = controller.time + 45;
    if (data?.accessible && !mc.accessibleMode) {
      mc.toggleAccessibleMode(true);
      sfx.playKeycard?.(true);
    }
    const opened = mc.openDoor();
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
    if (mc === mallControllerB) mallBManualUntil = controller.time + 45;
    const closed = mc.closeDoor();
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
    if (mc === mallControllerB) mallBManualUntil = controller.time + 45;
    mc.toggleAlarm();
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
  if (targetCtrl === mallControllerB) mallBManualUntil = controller.time + 45;
  if (['cabinLight', 'cabinFan', 'cabinMusic', 'cabinIntercom', 'cabinVip', 'cabinAccessible', 'cabinMirror'].includes(action)) {
    if (action === 'cabinIntercom') sfx.playIntercom();
    else if (action === 'cabinVip' || action === 'cabinAccessible') sfx.playKeycard(true);
    else if (action !== 'cabinMusic') sfx.playButton();
    if (game?.active && (targetCtrl === controller || (action === 'cabinAccessible' && isMallCtrl(targetCtrl)))) {
      game.interactCabin(action, targetCtrl);
      if (action === 'cabinMusic') sfx.playMusic(targetCtrl.cabinMusicTrack.id);
    } else if (action === 'cabinLight') {
      say(targetCtrl.cycleCabinLight().message);
    } else if (action === 'cabinFan') {
      say(targetCtrl.cycleCabinFan().message);
    } else if (action === 'cabinMusic') {
      const res = targetCtrl.cycleCabinMusic();
      sfx.playMusic(res.track.id);
      say(res.message);
    } else if (action === 'cabinIntercom') {
      say(targetCtrl.callIntercom().message);
    } else if (action === 'cabinAccessible') {
      say(targetCtrl.toggleAccessibleMode().message);
    } else if (action === 'cabinVip') {
      const vip = targetCtrl.toggleVipMode();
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
    const res = targetCtrl.pressTenKey(data?.key ?? floor);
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
      targetCtrl.toggleAccessibleMode(true);
    }
    const res = targetCtrl.toggleCar(floor, { allowCancel: true });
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
    targetCtrl.callHall(floor, direction);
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
      targetCtrl.toggleAccessibleMode(true);
    }
    const opened = targetCtrl.openDoor();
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
      targetCtrl.closeDoor()
        ? '문을 닫습니다.'
        : targetCtrl.obstruction
          ? '감지선이 차단되어 문을 닫을 수 없습니다.'
          : '문이 열려 있을 때 사용할 수 있습니다.'
    );
  }
  if (action === 'alarm') {
    targetCtrl.toggleAlarm();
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
    if (targetCtrl === mallControllerB) mallBManualUntil = controller.time + 45;
    const count = targetCtrl.clearCarCalls();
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
  c.setObstruction(!c.obstructionSources.has('manual'));
  say(
    c.obstructionSources.has('manual')
      ? '감지선을 차단했습니다. 문이 닫히면 다시 열립니다.'
      : `감지선이 복구되었습니다. ${c.doorDwellSeconds}초 후 문이 닫힙니다.`
  );
  updateUI();
};

$('pause').onclick = () => {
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
  controller.reset();
  if (!game) {
    mallController.reset();
    mallControllerB.reset();
  }
  mallBManualUntil = 0;
  mallBNextAmbient = 10;
  emergencyAlarm.stop();
  stopChime();
  rate = 1;
  $('time-scale').value = '1';
  game?.reset();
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
  game = new GameMode(view, controller, mallController, mallControllerB);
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

// Public inspection API for the simulator; no external machinery or network control.
window.liftStudio = {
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

function frame(now) {
  const dt = document.hidden ? 0 : Math.min((now - last) / 1000, 0.1);
  last = now;
  game?.beforeStep();
  game?.npcs?.update(dt * rate, controller, game?.active ? game.player : null);
  game?.robot?.update(dt * rate, controller);
  controller.tick(dt * rate);
  mallController.tick(dt * rate);
  mallControllerB.tick(dt * rate);
  if (
    !controller.paused &&
    mallControllerB.state === 'idle' &&
    mallControllerB.door === 0 &&
    mallControllerB.car.size === 0 &&
    mallControllerB.up.size === 0 &&
    mallControllerB.down.size === 0 &&
    controller.time >= mallBManualUntil &&
    controller.time >= mallBNextAmbient
  ) {
    const nearCarB =
      (game?.player?.zone === 'mallCabin' && game.player.activeMallCar === 'B') ||
      (game?.player && Math.abs(game.player.x - MALL_LIFT_2_X) < 3.0 && game.player.z >= 9.0 && game.player.z <= 14.5);
    if (!nearCarB) {
      const patrolStops = [4, 5, 7, 9, 11, 13];
      const candidates = patrolStops.filter((f) => f !== mallControllerB.floor);
      const nextF = candidates[Math.floor(controller.time) % candidates.length] ?? 5;
      mallControllerB.callCar(nextF);
    }
    mallBNextAmbient = controller.time + 16;
  }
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
  if (game?.active && game.player) {
    const inMallNow = game.player.zone === 'mallCabin' || game.player.x <= -12.5;
    const wing = inMallNow ? 'mall' : 'hotel';
    if (wing !== lastAutoWing) {
      lastAutoWing = wing;
      selectActiveLift(wing, true);
    }
  }
  uiElapsed += dt;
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
