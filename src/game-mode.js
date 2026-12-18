import { floorMeta, floorUsage, MALL_MAX_FLOOR, MALL_VALID_FLOORS, mallFloorMeta, normalizeMallFloor } from './building.js';
import { FLOORS, LiftController } from './controller.js';
import { Escalators } from './escalator.js';
import { GuestRoom } from './guest-room.js';
import { HotelNPCSystem } from './hotel-npcs.js';
import { FAST_TRAVEL_SPOTS, MALL_FAST_TRAVEL_SPOTS, HOTEL_ROOMS, HOTEL_ROOM_CATEGORIES, HotelStay, getHotelRoomSpec } from './hotel-stay.js';
import { EXECUTIVE_LOUNGE_FLOORS, HotelWorld, MALL_LIFT_X, MALL_LIFT_2_X, MALL_LIFT_Z } from './hotel-world.js';
import { WalkingPlayer } from './player.js';
import { RooftopPool } from './rooftop-pool.js';
import { ServiceRobot } from './service-robot.js';
import { LocalCommands } from './shared/world-commands.js';
import { WorldSim } from './shared/world-sim.js';
import { Stairwell } from './stairs.js';

const MALL_ACTIONS = new Set([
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
]);

const $ = (id) =>
  typeof document !== 'undefined' && typeof document.getElementById === 'function'
    ? document.getElementById(id)
    : null;

const MOVE_KEYS = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ShiftLeft',
  'ShiftRight',
]);

export class GameMode {
  constructor(view, controller, mallController = null, mallControllerB = null, sim = null) {
    this.view = view;
    this.sim = sim;
    this.controller = controller || sim?.lifts?.hotel;
    this.mallController =
      mallController ||
      sim?.lifts?.mall ||
      new LiftController({
        minFloor: 0,
        maxFloor: MALL_MAX_FLOOR,
        id: 'mall',
        label: '몰 전망 엘리베이터 A호기',
        startFloor: 5,
        allowedFloors: MALL_VALID_FLOORS,
      });
    this.mallControllerB =
      mallControllerB ||
      sim?.lifts?.mallB ||
      new LiftController({
        minFloor: 0,
        maxFloor: MALL_MAX_FLOOR,
        id: 'mall-b',
        label: '몰 전망 엘리베이터 B호기',
        startFloor: 9,
        allowedFloors: MALL_VALID_FLOORS,
      });
    view.game = this;

    this.stay = new HotelStay();
    this.room = new GuestRoom(this.stay);
    this.pool = new RooftopPool();
    this.stairs = new Stairwell();
    this.world = sim?.world || new HotelWorld();
    this.escalators = sim?.escalators || new Escalators();
    this.npcs = sim?.npcs || new HotelNPCSystem(this.world);
    const robotNotify = (msg) => {
      if (this.active) {
        this.message(msg);
        this.messageUntil = performance.now() + 6500;
      }
    };
    if (sim?.robot) {
      this.robot = sim.robot;
      this.robot.room = this.room;
      this.robot.onNotify = robotNotify;
    } else {
      this.robot = new ServiceRobot(this.room, { onNotify: robotNotify });
    }
    if (!this.sim) {
      this.sim = new WorldSim({
        controller: this.controller,
        mallController: this.mallController,
        mallControllerB: this.mallControllerB,
        escalators: this.escalators,
        world: this.world,
        npcs: this.npcs,
        robot: this.robot,
      });
    }
    this.commands = new LocalCommands(this.sim);
    this.playerId = 'local';
    this.remotePlayers = new Map();
    this._poseJumped = false;
    this.player = new WalkingPlayer(
      this.stairs,
      this.world,
      this.escalators,
      this.room,
      this.pool,
      this.mallController,
      this.mallControllerB
    );

    this.startInLobby();
    this.active = false;
    this.keys = new Set();
    this.virtualKeys = new Set();
    this._touchPointerSets = [];
    this.dragging = false;
    this.pointerDownInfo = null;
    this.hoverTime = 0;
    this.cursor = { x: 0, y: 0 };
    this.currentHit = null;
    this.isTouch = Boolean(window.matchMedia?.('(pointer: coarse)').matches);
    document.body.classList.toggle('touch-device', this.isTouch);
    this.previousView = 'lobby';
    this.holdingCoffee = false;
    this.telescopeZoom = false;
    this.cameraMode = 'third';
    this.thirdPersonDistance = 3.1;
    this.currentCamDistance = 3.1;
    this._localAvatarProximityHidden = false;
    this.onCameraModeChange = null;
    this.escalatorSoundTimer = 0;
    this.walkBobPhase = 0;
    this.footstepDist = 0;
    this.isMoving = false;
    this.camOffset = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
    this.lastKnownVipTierId = this.stay.vipTier?.id || 'classic';
    this.toastUntil = 0;
    this.pendingCheckInStaffId = 'reception-a';
    this.selectedCheckInRoom = '301';
    this.activeCheckInCategory = 'all';

    for (const dialogId of ['keycard-dialog', 'checkin-dialog', 'concierge-dialog', 'floor-directory-dialog']) {
      const dialog = $(dialogId);
      if (dialog && $('viewport')) {
        $('viewport').append(dialog);
      }
    }

    $('floor-directory-button')?.addEventListener('click', () => {
      this.openFloorDirectory();
    });
    $('game-minimap-wrap')?.addEventListener('click', () => {
      this.openFloorDirectory();
    });
    $('game-weather')?.addEventListener('click', () => {
      this.cycleWeatherMode();
    });
    $('floor-directory-close')?.addEventListener('click', () => {
      $('floor-directory-dialog')?.close?.();
    });

    const canvas = view.canvas;
    canvas.tabIndex = 0;

    window.addEventListener('keydown', (e) => {
      const welcome = $('experience-welcome');
      if (welcome && !welcome.hidden) return;
      if (e.code === 'Tab' && this.view.ready && !e.repeat && this.active) {
        const dlg = $('concierge-dialog');
        if (dlg?.open) {
          e.preventDefault();
          dlg.close?.();
          return;
        }
      }
      if (e.code === 'Escape' && this.active) {
        for (const id of ['checkin-dialog', 'concierge-dialog', 'floor-directory-dialog', 'keycard-dialog']) {
          const dlg = $(id);
          if (dlg?.open) {
            e.preventDefault();
            dlg.close?.();
            return;
          }
        }
      }
      if (e.target.closest?.('input,select,textarea,[contenteditable="true"],dialog,[role="dialog"]')) return;
      if (e.code === 'Tab' && this.view.ready && !e.repeat) {
        e.preventDefault();
        if (this.active) {
          this.openConciergeGuide();
        } else {
          this.enter();
        }
        return;
      }
      if (!this.active) return;
      if (e.code === 'Escape') {
        if (this.telescopeZoom) {
          this.telescopeZoom = false;
          this.restoreDefaultFOV();
          this.message('🔭 망원경 시야를 종료했습니다.');
          return;
        }
        if (document.body.classList.contains('game-fullscreen')) {
          this.leaveFullscreen();
          return;
        }
      }
      if (e.code === 'KeyG' && !e.repeat) {
        e.preventDefault();
        this.openConciergeGuide();
        return;
      }
      if (e.code === 'KeyV' && !e.repeat) {
        e.preventDefault();
        this.toggleCameraMode({ announce: true });
        return;
      }
      if (e.code === 'KeyM' && !e.repeat) {
        e.preventDefault();
        this.openFloorDirectory();
        return;
      }
      if (e.code === 'KeyE' && !e.repeat) {
        e.preventDefault();
        this.triggerCurrentHit();
        return;
      }
      if (e.code === 'KeyF' && !e.repeat) {
        e.preventDefault();
        if (this.currentHit) {
          this.triggerCurrentHit();
        } else {
          this.openFloorDirectory();
        }
        return;
      }
      if (MOVE_KEYS.has(e.code)) {
        e.preventDefault();
        this.dismissWelcome();
        this.keys.add(e.code);
      }
    });

    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.clearInput());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.clearInput();
    });

    document.addEventListener('pointerlockchange', () => {
      this.clearInput();
      const locked = document.pointerLockElement === canvas;
      document.body.classList.toggle('pointer-locked', locked);
      if ($('game-lock')) {
        $('game-lock').textContent = locked ? '마우스 해제 (Esc)' : '마우스 고정';
      }
    });

    canvas.addEventListener('contextmenu', (e) => {
      if (this.active) e.preventDefault();
    });

    const endPointer = (e) => {
      if (!this.pointerDownInfo) return;
      if (e && e.pointerId !== undefined && e.pointerId !== this.pointerDownInfo.id) return;
      const wasTouch = this.pointerDownInfo.touch;
      const id = this.pointerDownInfo.id;
      this.dragging = false;
      this.pointerDownInfo = null;
      try {
        if (canvas.hasPointerCapture?.(id)) {
          canvas.releasePointerCapture?.(id);
        }
      } catch {}
      if (wasTouch) {
        this.cursor = { x: 0, y: 0 };
        this.updateHUD();
      }
    };

    const updateCanvasRect = () => {
      if (typeof canvas.getBoundingClientRect === 'function') {
        this._canvasRect = canvas.getBoundingClientRect();
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', updateCanvasRect);
      window.addEventListener('scroll', updateCanvasRect, { passive: true });
    }

    canvas.addEventListener('pointerdown', (e) => {
      if (!this.active) return;
      updateCanvasRect();
      if (e.pointerType === 'touch') {
        this.isTouch = true;
        document.body.classList.add('touch-device');
      }
      canvas.focus({ preventScroll: true });
      if (e.button === 2) {
        this.dragging = true;
        this.dismissWelcome();
        this.pointerDownInfo = {
          id: e.pointerId,
          button: 2,
          touch: false,
          startX: e.clientX,
          startY: e.clientY,
          lastX: e.clientX,
          lastY: e.clientY,
        };
        try {
          canvas.setPointerCapture?.(e.pointerId);
        } catch {}
      } else if (e.button === 0 && document.pointerLockElement !== canvas && !this.pointerDownInfo) {
        this.pointerDownInfo = {
          id: e.pointerId,
          button: 0,
          touch: e.pointerType === 'touch',
          startX: e.clientX,
          startY: e.clientY,
          lastX: e.clientX,
          lastY: e.clientY,
        };
      }
    });

    window.addEventListener('pointerup', endPointer, true);
    window.addEventListener('pointercancel', endPointer, true);
    canvas.addEventListener('lostpointercapture', endPointer);

    canvas.addEventListener('pointermove', (e) => {
      if (!this.active) return;
      const rect = this._canvasRect || canvas.getBoundingClientRect();
      if (e.pointerType !== 'touch' && rect && rect.width > 0 && rect.height > 0) {
        this.cursor = {
          x: ((e.clientX - rect.left) / rect.width) * 2 - 1,
          y: -((e.clientY - rect.top) / rect.height) * 2 + 1,
        };
      }

      if (document.pointerLockElement === canvas) {
        this.dismissWelcome();
        this.player.look(e.movementX, e.movementY);
        this.applyCamera();
        return;
      }

      if (this.pointerDownInfo && e.pointerId === this.pointerDownInfo.id) {
        if (!this.pointerDownInfo.touch && typeof e.buttons === 'number') {
          const expectedMask = this.pointerDownInfo.button === 2 ? 2 : 1;
          if ((e.buttons & expectedMask) === 0) {
            endPointer(e);
            return;
          }
        }
        const dx = e.clientX - this.pointerDownInfo.lastX;
        const dy = e.clientY - this.pointerDownInfo.lastY;
        this.pointerDownInfo.lastX = e.clientX;
        this.pointerDownInfo.lastY = e.clientY;
        const dragThreshold = this.pointerDownInfo.touch ? 10 : 8;

        if (
          !this.dragging &&
          Math.hypot(e.clientX - this.pointerDownInfo.startX, e.clientY - this.pointerDownInfo.startY) > dragThreshold
        ) {
          this.dragging = true;
          this.dismissWelcome();
          try {
            canvas.setPointerCapture?.(e.pointerId);
          } catch {}
        }

        if (this.dragging) {
          const sens = this.pointerDownInfo.touch ? 1.85 : 1.0;
          this.player.look((e.movementX || dx) * sens, (e.movementY || dy) * sens);
          this.applyCamera();
          if (this.pointerDownInfo.touch) {
            this.cursor = { x: 0, y: 0 };
          }
        }
      }
    });

    canvas.addEventListener(
      'wheel',
      (e) => {
        if (!this.active) return;
        e.preventDefault();
        if (this.cameraMode === 'third' && !this.telescopeZoom) {
          const delta = Math.sign(e.deltaY);
          if (delta !== 0) {
            this.thirdPersonDistance = Math.max(1.4, Math.min(5.0, this.thirdPersonDistance + delta * 0.25));
            this.applyCamera();
          }
        }
      },
      { passive: false }
    );

    this.bindTouchControls();

    $('game-target')?.addEventListener('click', () => {
      if (this.active) this.triggerCurrentHit();
    });

    $('keycard-button')?.addEventListener('click', () => {
      const dialog = $('keycard-dialog');
      if (this.stay.keycard && dialog) {
        this.clearInput();
        if (document.pointerLockElement) document.exitPointerLock();
        this.updateKeycardUI();
        if (!dialog.open) dialog.showModal?.();
      }
    });
    $('keycard-close')?.addEventListener('click', () => $('keycard-dialog')?.close());
    $('keycard-go-room')?.addEventListener('click', () => {
      $('keycard-dialog')?.close();
      this.fastTravelToAssignedRoom();
    });
    $('keycard-change-room')?.addEventListener('click', () => {
      $('keycard-dialog')?.close();
      this.openCheckInDialog('reception-a', '프런트 리셉션');
    });
    $('checkin-close')?.addEventListener('click', () => $('checkin-dialog')?.close());
    $('checkin-confirm-btn')?.addEventListener('click', () => {
      this.completeCheckIn(this.pendingCheckInStaffId, this.selectedCheckInRoom, { goToRoom: false });
    });
    $('checkin-confirm-go-btn')?.addEventListener('click', () => {
      this.completeCheckIn(this.pendingCheckInStaffId, this.selectedCheckInRoom, { goToRoom: true });
    });
    $('guide-button')?.addEventListener('click', () => this.openConciergeGuide());
    $('concierge-close')?.addEventListener('click', () => $('concierge-dialog')?.close());
    $('game-toggle')?.addEventListener('click', () => (this.active ? this.exit() : this.enter()));
    $('game-fullscreen')?.addEventListener('click', () => this.toggleFullscreen());
    document.addEventListener('fullscreenchange', () => this.syncFullscreen());
    $('game-exit')?.addEventListener('click', () => this.exit());
    $('start-hotel-exp')?.addEventListener('click', () => this.startHotelExperience('lobby-start'));
    $('hud-hotel-exp')?.addEventListener('click', () => this.startHotelExperience('lobby-start'));
    $('welcome-hotel-btn')?.addEventListener('click', () => this.startHotelExperience('lobby-start'));
    $('start-mall-exp')?.addEventListener('click', () => this.startMallExperience('mall-atrium'));
    $('hud-mall-exp')?.addEventListener('click', () => this.startMallExperience('mall-atrium'));
    $('welcome-mall-btn')?.addEventListener('click', () => this.startMallExperience('mall-atrium'));
    $('welcome-close')?.addEventListener('click', () => this.dismissWelcome());
    for (const btn of document.querySelectorAll?.('[data-exp-spot]') ?? []) {
      btn.addEventListener('click', () => {
        const spot = btn.dataset.expSpot;
        if (!spot) return;
        this.dismissWelcome();
        this.fastTravelTo(spot);
      });
    }
    $('game-lock')?.addEventListener('click', () => {
      if (document.pointerLockElement === canvas) {
        document.exitPointerLock();
        return;
      }
      try {
        Promise.resolve(canvas.requestPointerLock()).catch(() =>
          this.message('화면을 드래그하면 시점을 바꿀 수 있습니다.')
        );
      } catch {
        this.message('화면을 드래그해 시점을 바꿀 수 있습니다.');
      }
    });
  }

  openConciergeGuide() {
    const dialog = $('concierge-dialog');
    if (!dialog) return;
    this.clearInput();
    if (document.pointerLockElement) document.exitPointerLock();
    this.renderConciergeGuide();
    if (!dialog.open) dialog.showModal?.();
  }

  renderConciergeGuide() {
    const status = this.stay.getChecklistStatus();
    if ($('concierge-progress')) {
      $('concierge-progress').textContent = `${status.doneCount} / ${status.totalCount} 완료 (${status.percent}%)`;
    }
    const listEl = $('concierge-checklist');
    if (listEl) {
      listEl.replaceChildren();
      for (const item of status.items) {
        const li = document.createElement('li');
        li.className = item.done ? 'done' : '';
        li.textContent = `${item.done ? '✓ ' : '○ '}${item.title}`;
        listEl.append(li);
      }
    }
    const questStatus = this.stay.getQuestStatus?.();
    if (questStatus) {
      if ($('concierge-quest-progress')) {
        $('concierge-quest-progress').textContent = `${this.stay.vipTier.badge} · ${this.stay.points} PTS (${questStatus.doneCount}/${questStatus.totalCount} 퀘스트)`;
      }
      const questListEl = $('concierge-quests');
      if (questListEl) {
        questListEl.replaceChildren();
        for (const q of questStatus.items) {
          const li = document.createElement('li');
          li.className = q.done ? 'done' : '';
          li.innerHTML = `<strong>${q.done ? '✓ ' : '🎯 '}${q.title} <em>+${q.rewardPoints}P</em></strong><small>${q.desc}</small>`;
          questListEl.append(li);
        }
      }
    }
    const spotsEl = $('concierge-spots');
    if (spotsEl && !spotsEl.children.length) {
      for (const spot of [...FAST_TRAVEL_SPOTS, ...MALL_FAST_TRAVEL_SPOTS]) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'fast-travel-btn';
        btn.dataset.spotId = spot.id;
        btn.innerHTML = `<strong>${spot.label}</strong><small>${spot.subtitle}</small>`;
        btn.addEventListener('click', () => {
          $('concierge-dialog')?.close?.();
          this.fastTravelTo(spot.id);
        });
        spotsEl.append(btn);
      }
    }
  }

  getMallController(carIndex = null) {
    if (carIndex === 1) return this.mallControllerB || this.mallController;
    if (carIndex === 0) return this.mallController;
    if (this.player?.zone === 'mallCabin') {
      return this.player.activeMallCar === 'B'
        ? this.mallControllerB || this.mallController
        : this.mallController;
    }
    if (this.player?.mallDoorwayCar?.() === 'B') {
      return this.mallControllerB || this.mallController;
    }
    if (
      this.player &&
      this.player.x <= -14 &&
      this.player.z >= 7 &&
      this.player.z <= 16 &&
      Math.abs(this.player.x - MALL_LIFT_2_X) < Math.abs(this.player.x - MALL_LIFT_X)
    ) {
      return this.mallControllerB || this.mallController;
    }
    return this.mallController;
  }

  get obstructionSource() {
    return `player:${this.playerId || 'local'}`;
  }

  setCommands(cmds) {
    this.commands = cmds || new LocalCommands(this.sim);
  }

  setPlayerId(id) {
    this.clearPlayerObstruction();
    this.playerId = id || 'local';
  }

  setRemotePlayers(playersMap) {
    this.remotePlayers = playersMap instanceof Map ? playersMap : new Map();
  }

  consumePoseJump() {
    const jumped = Boolean(this._poseJumped);
    this._poseJumped = false;
    return jumped;
  }

  clearPlayerObstruction() {
    const src = this.obstructionSource;
    if (this.commands) {
      this.commands.send({ type: 'setObstruction', lift: 'hotel', on: false, source: src });
      if (this.mallController) this.commands.send({ type: 'setObstruction', lift: 'mall', on: false, source: src });
      if (this.mallControllerB) this.commands.send({ type: 'setObstruction', lift: 'mallB', on: false, source: src });
      return;
    }
    this.controller?.setObstruction?.(false, src);
    this.mallController?.setObstruction?.(false, src);
    this.mallControllerB?.setObstruction?.(false, src);
  }

  syncDoorObstruction() {
    const src = this.obstructionSource;
    const hotelOn = this.player.blocksDoor(this.controller);
    const mallOn = this.mallController ? this.player.blocksMallDoor(this.mallController, 'A') : false;
    const mallBOn = this.mallControllerB ? this.player.blocksMallDoor(this.mallControllerB, 'B') : false;
    if (this.commands) {
      this.commands.send({ type: 'setObstruction', lift: 'hotel', on: hotelOn, source: src });
      if (this.mallController) this.commands.send({ type: 'setObstruction', lift: 'mall', on: mallOn, source: src });
      if (this.mallControllerB) this.commands.send({ type: 'setObstruction', lift: 'mallB', on: mallBOn, source: src });
      return;
    }
    this.controller?.setObstruction?.(hotelOn, src);
    this.mallController?.setObstruction?.(mallOn, src);
    this.mallControllerB?.setObstruction?.(mallBOn, src);
  }

  fastTravelTo(spotId) {
    const spot = [...FAST_TRAVEL_SPOTS, ...MALL_FAST_TRAVEL_SPOTS].find((s) => s.id === spotId);
    if (!spot) return { ok: false, message: '이동할 위치를 찾을 수 없습니다.' };
    if (!this.active && this.view?.ready) {
      this.enter();
    }
    this.player.leaveDoorway();
    this.slideRide = null;
    this.clearPlayerObstruction();
    this._poseJumped = true;

    let blocked301 = false;
    if (spot.id === 'room-301') {
      if (!this.stay.keycard) {
        this.stay.checkIn('reception-a');
        this.updateKeycardUI();
      }
      if (this.stay.canAccess('301')) {
        this.room.target = 1;
        this.room.open = 1;
        this.stay.completeMilestone('room301');
      } else {
        blocked301 = true;
      }
    } else if (spot.id === 'rooftop-pool') {
      this.stay.completeMilestone('rooftopPool');
    }
    if (spot.floor !== 5) {
      this.stay.completeMilestone('verticalTransit');
    }

    Object.assign(this.player, {
      floor: spot.floor,
      zone: blocked301 ? 'lobby' : spot.zone,
      x: blocked301 ? -1.38 : spot.x,
      z: blocked301 ? 2.9 : spot.z,
      yaw: blocked301 ? 0 : spot.yaw,
      pitch: blocked301 ? 0 : spot.pitch,
      worldY: (spot.floor - 5) * 3.5,
      stairY: (spot.floor - 5) * 3.5,
      escalatorY: (spot.floor - 5) * 3.5,
    });
    this.view?.applyVisibility?.(this.controller);
    this.applyCamera();
    const msg = blocked301
      ? `🔑 현재 ${this.stay.keycard.room}호 키카드를 소지 중이라 301호 문 앞 복도로 이동했습니다.`
      : `✨ [${spot.label}](으)로 빠르게 이동했습니다.`;
    this.message(msg);
    this.messageUntil = performance.now() + 4500;
    this.updateHUD();
    return { ok: true, spot, message: msg };
  }

  openFloorDirectory() {
    const dialog = $('floor-directory-dialog');
    if (!dialog) return;
    this.clearInput();
    if (document.pointerLockElement) document.exitPointerLock();
    this.renderFloorDirectory();
    if (!dialog.open) dialog.showModal?.();
  }

  renderFloorDirectory() {
    const listEl = $('floor-directory-list');
    if (!listEl) return;
    listEl.replaceChildren();

    const currentLiftFloor = this.controller.floor;
    const isMoving = this.controller.state === 'moving';
    const liftDir = this.controller.direction > 0 ? '▲ 상행' : this.controller.direction < 0 ? '▼ 하행' : '대기';
    const mallLiftFloor = this.mallController.floor;
    const mallMoving = this.mallController.state === 'moving';
    const mallDir =
      this.mallController.direction > 0 ? '▲ 상행' : this.mallController.direction < 0 ? '▼ 하행' : '대기';
    const mallLiftB = this.mallControllerB;
    const mallLiftBFloor = mallLiftB?.floor;
    const mallBMoving = mallLiftB?.state === 'moving';
    const mallBDir = mallLiftB?.direction > 0 ? '▲ 상행' : mallLiftB?.direction < 0 ? '▼ 하행' : '대기';
    const playerFloor = this.player.floor;

    for (let f = 14; f >= 0; f--) {
      const meta = floorMeta(f, FLOORS[f]);
      const usage = floorUsage(f);
      const hasMall = MALL_VALID_FLOORS.includes(f);
      const mallInfo = hasMall ? mallFloorMeta(f, FLOORS[f]) : null;
      const row = document.createElement('div');
      row.className = 'directory-row' + (f < 5 ? ' basement' : '') + (f === playerFloor ? ' player-here' : '');

      const badges = [];
      if (f === playerFloor) {
        badges.push('<span class="dir-badge player">👤 현재 내 위치</span>');
      }
      if (f === currentLiftFloor) {
        badges.push(
          `<span class="dir-badge lift">🏨 호텔 승강기 (${isMoving ? liftDir : this.controller.door > 0 ? '문 열림' : '대기'})</span>`
        );
      }
      if (hasMall && f === mallLiftFloor) {
        badges.push(
          `<span class="dir-badge mall-lift">🛍️ 몰 A호기 (${mallMoving ? mallDir : this.mallController.door > 0 ? '문 열림' : '대기'})</span>`
        );
      }
      if (hasMall && mallLiftB && f === mallLiftBFloor) {
        badges.push(
          `<span class="dir-badge mall-lift">🛍️ 몰 B호기 (${mallBMoving ? mallBDir : mallLiftB.door > 0 ? '문 열림' : '대기'})</span>`
        );
      }

      row.innerHTML = `
        <div class="dir-floor-badge">${FLOORS[f]}<small>F</small></div>
        <div class="dir-floor-info">
          <div class="dir-floor-title">
            <strong>${f === 14 ? meta.sideKo : usage.ko}</strong>
            <span class="dir-en">${f === 14 ? meta.sideEn : usage.en}</span>
          </div>
          <div class="dir-floor-desc">${meta.desc}${mallInfo ? ` · <strong>[그랜드 몰 7m]</strong> ${mallInfo.ko}` : f >= 6 ? ` · [그랜드 몰 ${mallFloorMeta(f).mallCode} 2배 층고 오픈 보이드]` : ''}</div>
          ${badges.length ? `<div class="dir-badges">${badges.join(' ')}</div>` : ''}
        </div>
        <div class="dir-actions">
          <button type="button" class="dir-teleport-btn" data-floor="${f}">호텔 이동</button>
          ${hasMall ? `<button type="button" class="dir-teleport-mall-btn" data-mall-floor="${f}">몰 (${mallInfo.mallCode})</button>` : ''}
        </div>
      `;

      row.querySelector('.dir-teleport-btn')?.addEventListener('click', () => {
        $('floor-directory-dialog')?.close?.();
        this.fastTravelToFloor(f);
      });
      row.querySelector('.dir-teleport-mall-btn')?.addEventListener('click', () => {
        $('floor-directory-dialog')?.close?.();
        this.fastTravelToMallFloor(f);
      });

      listEl.append(row);
    }
  }

  fastTravelToMallFloor(floorIndex) {
    const f = normalizeMallFloor(floorIndex);
    if (!this.active && this.view?.ready) {
      this.enter();
    }
    this.player.leaveDoorway();
    this.slideRide = null;
    this.clearPlayerObstruction();
    this._poseJumped = true;
    if (f !== 5) this.stay.completeMilestone('verticalTransit');

    Object.assign(this.player, {
      floor: f,
      zone: 'lobby',
      x: -28.0,
      z: 12.6,
      yaw: Math.PI,
      pitch: -0.05,
      worldY: (f - 5) * 3.5,
      stairY: (f - 5) * 3.5,
      escalatorY: (f - 5) * 3.5,
    });

    this.view?.applyVisibility?.(this.controller);
    this.applyCamera();
    const mInfo = mallFloorMeta(f, FLOORS[f]);
    const msg = `🛍️ [${mInfo.ko}](으)로 빠르게 이동했습니다.`;
    this.message(msg);
    this.messageUntil = performance.now() + 4500;
    this.updateHUD();
    return { ok: true, floor: f, message: msg };
  }

  fastTravelToFloor(floorIndex) {
    if (!this.active && this.view?.ready) {
      this.enter();
    }
    this.player.leaveDoorway();
    this.slideRide = null;
    this.clearPlayerObstruction();
    this._poseJumped = true;

    let targetX = 0;
    let targetZ = 2.65;
    let zone = 'lobby';
    let yaw = Math.PI;

    if (floorIndex === 14) {
      targetX = 0;
      targetZ = 3.6;
      zone = 'pool';
      this.stay.completeMilestone('rooftopPool');
    }

    if (floorIndex !== 5) {
      this.stay.completeMilestone('verticalTransit');
    }

    Object.assign(this.player, {
      floor: floorIndex,
      zone,
      x: targetX,
      z: targetZ,
      yaw,
      pitch: -0.04,
      worldY: (floorIndex - 5) * 3.5,
      stairY: (floorIndex - 5) * 3.5,
      escalatorY: (floorIndex - 5) * 3.5,
    });

    this.view?.applyVisibility?.(this.controller);
    this.applyCamera();
    const floorLabel = FLOORS[floorIndex] + 'F';
    const usageLabel = floorIndex === 14 ? floorMeta(14, '10').sideKo : floorUsage(floorIndex).ko;
    const msg = `✨ [${floorLabel} · ${usageLabel}](으)로 빠르게 이동했습니다.`;
    this.message(msg);
    this.messageUntil = performance.now() + 4500;
    this.updateHUD();
    return { ok: true, floor: floorIndex, message: msg };
  }

  triggerCurrentHit() {
    const ndc = document.pointerLockElement === this.view.canvas || this.isTouch ? { x: 0, y: 0 } : this.cursor;
    const hit = this.currentHit || this.view.getInteraction(ndc, 4.2);
    if (hit && hit.userData?.action) {
      this.view.onAction?.(hit.userData.action, hit.userData.floorIndex, hit.userData.direction, hit.userData);
      this.updateHUD();
    }
  }

  bindTouchControls() {
    this._touchPointerSets = [];
    for (const btn of document.querySelectorAll('[data-move]')) {
      const code = btn.dataset.move;
      const activePointers = new Set();
      this._touchPointerSets.push(activePointers);
      const press = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.pointerType === 'touch') {
          this.isTouch = true;
          document.body.classList.add('touch-device');
        }
        activePointers.add(e.pointerId);
        try {
          btn.setPointerCapture(e.pointerId);
        } catch {}
        this.virtualKeys.add(code);
        btn.classList.add('active');
      };
      const release = (e) => {
        activePointers.delete(e.pointerId);
        if (activePointers.size === 0) {
          this.virtualKeys.delete(code);
          btn.classList.remove('active');
        }
      };
      btn.addEventListener('pointerdown', press);
      btn.addEventListener('pointerup', release);
      btn.addEventListener('pointercancel', release);
      btn.addEventListener('lostpointercapture', release);
    }
  }

  isFullscreen() {
    return document.fullscreenElement === $('viewport') || document.body.classList.contains('game-fullscreen');
  }

  syncFullscreen() {
    const on = this.isFullscreen();
    if ($('game-fullscreen')) {
      $('game-fullscreen').textContent = on ? '전체화면 해제' : '전체화면';
      $('game-fullscreen').setAttribute('aria-pressed', String(on));
    }
    this.clearInput();
    if (this.active) this.view.canvas.focus({ preventScroll: true });
    requestAnimationFrame(() => this.view.resize());
  }

  leaveFullscreen() {
    document.body.classList.remove('game-fullscreen');
    if (document.fullscreenElement === $('viewport')) {
      document.exitFullscreen().catch(() => {});
    }
    this.syncFullscreen();
  }

  async toggleFullscreen() {
    if (!this.active || this.fullscreenPending) return;
    if (this.isFullscreen()) {
      this.leaveFullscreen();
      return;
    }
    this.fullscreenPending = true;
    try {
      if (!$('viewport').requestFullscreen) throw new Error('Fullscreen unavailable');
      await $('viewport').requestFullscreen();
      if (!this.active) this.leaveFullscreen();
    } catch {
      if (this.active) {
        document.body.classList.add('game-fullscreen');
        this.message('화면을 확장했습니다. Esc를 누르면 돌아갑니다.');
      }
    } finally {
      this.fullscreenPending = false;
      this.syncFullscreen();
    }
  }

  startInLobby() {
    Object.assign(this.player, { x: 0, z: 12, yaw: Math.PI, pitch: -0.04 });
  }

  dismissWelcome() {
    const welcome = $('experience-welcome');
    if (welcome) welcome.hidden = true;
  }

  startHotelExperience(spotId = 'lobby-reception') {
    this.dismissWelcome();
    if (!this.active && this.view?.ready) {
      this.enter();
    }
    if (spotId === 'lobby-start') {
      this.player.leaveDoorway?.();
      this.clearPlayerObstruction();
      Object.assign(this.player, {
        floor: 5,
        zone: 'lobby',
        x: 0,
        z: 12,
        yaw: Math.PI,
        pitch: -0.04,
        worldY: 0,
        stairY: 0,
        escalatorY: 0,
      });
      this.view?.applyVisibility?.(this.controller);
      this.applyCamera();
      const msg = '🏨 그랜드 호텔 1층 로비 체험을 시작합니다. 리셉션·카페·301호·루프탑 풀을 자유롭게 둘러보세요!';
      this.message(msg);
      this.messageUntil = performance.now() + 4500;
      this.showToast?.({
        badge: '🏨 GRAND HOTEL EXPERIENCE',
        title: '그랜드 호텔 체험 시작',
        subtitle: '1F 그랜드 로비 · 리셉션 체크인 · 301호 스위트 · 10F 루프탑 풀',
        duration: 3200,
      });
      this.updateHUD();
      return { ok: true, spotId: 'lobby-start', message: msg };
    }
    const res = this.fastTravelTo(spotId);
    this.showToast?.({
      badge: '🏨 GRAND HOTEL EXPERIENCE',
      title: res?.spot?.label || '그랜드 호텔 체험',
      subtitle: res?.spot?.subtitle || 'WASD로 이동하고 E 또는 클릭으로 상호작용하세요',
      duration: 3200,
    });
    return res;
  }

  startMallExperience(spotId = 'mall-atrium') {
    this.dismissWelcome();
    const res = this.fastTravelTo(spotId);
    this.showToast?.({
      badge: '🛍️ THE GRAND ATRIUM MALL',
      title: res?.spot?.label || '그랜드 아트리움 몰 체험 시작',
      subtitle: res?.spot?.subtitle || '워터폴 가든 · 별마당 도서관 · 스카이브리지 · M5F IMAX 영화관',
      duration: 3400,
    });
    return res;
  }

  clearInput() {
    this.keys.clear();
    this.virtualKeys.clear();
    for (const ptrSet of this._touchPointerSets ?? []) {
      ptrSet.clear();
    }
    const activePointerId = this.pointerDownInfo?.id;
    const canvas = this.view?.canvas;
    if (activePointerId !== undefined && canvas) {
      try {
        if (canvas.hasPointerCapture?.(activePointerId)) {
          canvas.releasePointerCapture?.(activePointerId);
        }
      } catch {}
    }
    this.dragging = false;
    this.pointerDownInfo = null;
    if (typeof document !== 'undefined') {
      for (const btn of document.querySelectorAll?.('[data-move].active') ?? []) {
        btn.classList.remove('active');
      }
    }
  }

  hasKey(code) {
    return this.keys.has(code) || this.virtualKeys.has(code);
  }

  message(text) {
    if ($('game-target')) $('game-target').textContent = text;
    this.messageUntil = performance.now() + 2200;
  }

  enter() {
    if (!this.view.ready) return;
    this.previousView = this.view.view === 'game' ? 'lobby' : this.view.view;
    this.active = true;
    this.clearInput();
    this.player.sync(this.controller);

    document.body.classList.add('game-active');
    if ($('game-hud')) $('game-hud').hidden = false;
    if ($('game-toggle')) {
      $('game-toggle').textContent = '관찰 모드';
      $('game-toggle').setAttribute('aria-pressed', 'true');
    }

    if ($('time-scale')) {
      $('time-scale').value = '1';
      $('time-scale').dispatchEvent(new Event('change'));
      $('time-scale').disabled = true;
    }

    this.view.setView('game', this.controller);
    this.syncCameraModeUI();
    this.applyCamera();
    this.view.canvas.focus({ preventScroll: true });
    this.view.resize();
    this.message('그랜드 호텔 & 아트리움 몰에 오신 것을 환영합니다. WASD 이동 · 클릭/E 상호작용');
    this.updateHUD();
  }

  restoreDefaultFOV() {
    if (!this.view?.camera) return;
    if (typeof this.view.updateCameraFOV === 'function') {
      this.view.updateCameraFOV();
    } else {
      this.view.camera.fov = 65;
      this.view.camera.updateProjectionMatrix?.();
    }
  }

  exit() {
    if (!this.active) return;
    this.player.leaveDoorway();
    this.slideRide = null;
    this.clearPlayerObstruction();
    this._poseJumped = true;
    this.active = false;
    this.clearInput();
    this.leaveFullscreen();
    if (this.telescopeZoom) {
      this.telescopeZoom = false;
      this.restoreDefaultFOV();
    }

    if (typeof document !== 'undefined' && document.pointerLockElement === this.view.canvas) {
      document.exitPointerLock();
    }
    document.body.classList.remove('game-active', 'pointer-locked');
    if ($('game-hud')) $('game-hud').hidden = true;
    if ($('game-toggle')) {
      $('game-toggle').textContent = '호텔 체험 시작';
      $('game-toggle').setAttribute('aria-pressed', 'false');
    }
    if ($('time-scale')) $('time-scale').disabled = false;

    this.view.setView(this.previousView, this.controller);
    this.view.canvas.style.cursor = '';
    this.view.resize();
  }

  reset() {
    this.stay?.reset?.();
    this.lastKnownVipTierId = this.stay?.vipTier?.id || 'classic';
    this.updateKeycardUI?.();
    this.room.reset();
    this.pool.reset();
    this.player.reset();
    this.startInLobby();
    this.stairs.reset();
    if (this.escalators) this.escalators.stopped = false;
    if (this.world) {
      this.world.openRooms?.clear?.();
      this.world.cinemaGateOpen = false;
    }
    this.view?.gameRoom?.traverse?.((obj) => {
      if (obj.name?.startsWith('Door_pivot_')) {
        obj.rotation.y = 0;
      }
    });
    this.view?.mallScene?.reset?.();
    this.view?.hotelScene?.resetTimers?.();
    this.view?.rooftopPoolView?.resetTimers?.();
    this.mallController?.reset();
    this.mallControllerB?.reset();
    this.npcs.reset(this.controller);
    this.robot.reset(this.controller);
    this.slideRide = null;
    this.walkBobPhase = 0;
    this.footstepDist = 0;
    this.isMoving = false;
    this.camOffset = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
    this.clearInput();
    this.holdingCoffee = false;
    if (this.telescopeZoom) {
      this.telescopeZoom = false;
      this.restoreDefaultFOV();
    }
    this.clearPlayerObstruction();
    if (typeof document !== 'undefined' && document.pointerLockElement === this.view.canvas) {
      document.exitPointerLock();
    }
    if (this.active) {
      this.view.setView('game', this.controller);
      this.applyCamera();
      this.updateHUD();
    }
  }

  beforeStep() {
    if (this.active) {
      this.player.sync(this.controller, this.mallController, this.mallControllerB);
      this.syncDoorObstruction();
    }
  }

  captureCameraPose() {
    const p = this.player;
    return {
      x: p.x,
      y: p.eyeY(this.controller),
      z: p.z,
      yaw: p.yaw,
      pitch: p.pitch,
    };
  }

  commitCameraLerp(prev) {
    if (!prev) return;
    const p = this.player;
    const curY = p.eyeY(this.controller);
    this.camOffset = {
      x: Math.max(-2.5, Math.min(2.5, prev.x - p.x)),
      y: Math.max(-1.5, Math.min(1.5, prev.y - curY)),
      z: Math.max(-2.5, Math.min(2.5, prev.z - p.z)),
      yaw: 0,
      pitch: Math.max(-0.4, Math.min(0.4, prev.pitch - p.pitch)),
    };
  }

  detectSurfaceMaterial() {
    const p = this.player;
    if (p.zone === 'pool' && this.pool?.isWater(p.x, p.z, p.floor)) return 'water';
    if (p.zone === 'room' || p.zone === 'pool') return 'wood';
    if (p.zone === 'cabin' || p.zone === 'escalator' || p.zone === 'stairs') return 'metal';
    if (p.floor < 5 || p.zone === 'ramp') return 'concrete';
    return 'marble';
  }

  notifyQuestProgress(newlyCompletedQuests = []) {
    const queued = this.stay?.consumeQuestNotifications?.() ?? [];
    const merged = [];
    const seen = new Set();
    for (const q of [...queued, ...(newlyCompletedQuests ?? [])]) {
      if (q && !seen.has(q.id)) {
        seen.add(q.id);
        merged.push(q);
      }
    }
    if (merged.length > 0) {
      this.view?.sfx?.playQuestComplete?.();
      const q = merged[0];
      this.showToast({
        badge: '🏆 CONCIERGE QUEST COMPLETE',
        title: q.title,
        subtitle: `+${q.rewardPoints} VIP PTS 획득 · 현재 ${this.stay.vipTier.badge} (${this.stay.points} PTS)`,
      });
    }
    const curTier = this.stay?.vipTier;
    if (curTier && this.lastKnownVipTierId && curTier.id !== this.lastKnownVipTierId) {
      this.lastKnownVipTierId = curTier.id;
      this.view?.sfx?.playQuestComplete?.();
      this.showToast({
        badge: '👑 VIP MEMBERSHIP TIER UP!',
        title: `${curTier.badge} 등급 승급을 축하합니다!`,
        subtitle: `${curTier.perk || '호텔 전 층 VIP 컨시어지 특전이 활성화되었습니다.'}`,
      });
    }
  }

  showToast({ badge = '🏆 GRAND HOTEL VIP', title = '', subtitle = '', duration = 4200 } = {}) {
    const toastEl = $('game-toast');
    if (toastEl) {
      if ($('game-toast-badge')) $('game-toast-badge').textContent = badge;
      if ($('game-toast-title')) $('game-toast-title').textContent = title;
      if ($('game-toast-sub')) $('game-toast-sub').textContent = subtitle;
      toastEl.hidden = false;
    }
    this.toastUntil = performance.now() + duration;
  }

  cycleWeatherMode() {
    if (!this.view?.cycleWeather) return null;
    const mode = this.view.cycleWeather(this.controller);
    this.view.sfx?.playWeatherChime?.();
    if ($('game-weather')) {
      $('game-weather').textContent = mode.label;
    }
    this.message(`${mode.label} · ${mode.desc}`);
    this.messageUntil = performance.now() + 4000;
    return mode;
  }

  update(dt) {
    if (!this.active) return;
    const forward =
      Number(this.hasKey('KeyW') || this.hasKey('ArrowUp')) -
      Number(this.hasKey('KeyS') || this.hasKey('ArrowDown'));
    const strafe =
      Number(this.hasKey('KeyD') || this.hasKey('ArrowRight')) -
      Number(this.hasKey('KeyA') || this.hasKey('ArrowLeft'));
    const sprint = this.hasKey('ShiftLeft') || this.hasKey('ShiftRight');

    const prevX = this.player.x;
    const prevZ = this.player.z;

    if (!this.controller.paused) this.stairs.update(dt, this.player);
    if (!this.controller.paused) this.room.update(dt, this.player);
    if (!this.slideRide) {
      this.escalators.carry(this.player, dt, this.controller);
      this.player.move(forward, strafe, dt, this.controller, sprint, this.mallController, this.mallControllerB);
    }
    this.syncDoorObstruction();

    const stepMoved = Math.hypot(this.player.x - prevX, this.player.z - prevZ);
    this.isMoving = (forward !== 0 || strafe !== 0) && stepMoved > 1e-4;
    if (this.isMoving && !this.controller.paused) {
      this.walkBobPhase = (this.walkBobPhase || 0) + stepMoved * (sprint ? 4.2 : 3.5);
      this.footstepDist = (this.footstepDist || 0) + stepMoved;
      const stepStride = sprint ? 1.05 : 0.78;
      if (this.footstepDist >= stepStride) {
        this.footstepDist %= stepStride;
        this.view.sfx?.playFootstep?.(this.detectSurfaceMaterial(), sprint);
      }
    } else if (!this.isMoving) {
      this.footstepDist = 0;
    }

    if (this.camOffset) {
      const decay = Math.exp(-Math.max(0, dt) * 11);
      this.camOffset.x *= decay;
      this.camOffset.y *= decay;
      this.camOffset.z *= decay;
      this.camOffset.pitch *= decay;
      if (
        Math.abs(this.camOffset.x) < 1e-4 &&
        Math.abs(this.camOffset.y) < 1e-4 &&
        Math.abs(this.camOffset.z) < 1e-4
      ) {
        this.camOffset.x = 0;
        this.camOffset.y = 0;
        this.camOffset.z = 0;
        this.camOffset.pitch = 0;
      }
    }

    if (this.slideRide) {
      this.slideRide.t += dt;
      if (this.slideRide.t >= this.slideRide.duration) {
        this.slideRide = null;
        this.view?.applyVisibility?.(this.controller);
      }
    }
    this.applyCamera();

    // Auto-reset telescope zoom if walking or stepped away
    if (this.telescopeZoom) {
      const moved = forward !== 0 || strafe !== 0;
      const distFromTelescope = Math.hypot(this.player.x - 7.4, this.player.z - 25.1);
      const farFromTelescope =
        this.player.floor !== 14 ||
        !['pool', 'lobby'].includes(this.player.zone) ||
        distFromTelescope > 2.2;
      if (moved || farFromTelescope) {
        this.telescopeZoom = false;
        this.restoreDefaultFOV();
        this.view.sfx?.playOpticZoom?.();
        this.message('🔭 망원경에서 물러나 시야가 기본 배율로 복귀했습니다.');
        this.messageUntil = performance.now() + 3000;
      }
    }

    if (this.player.zone === 'escalator' && !this.escalators.stopped && !this.controller.paused) {
      this.escalatorSoundTimer = (this.escalatorSoundTimer || 0) + dt;
      if (this.escalatorSoundTimer >= 0.5) {
        this.escalatorSoundTimer = 0;
        this.view.sfx?.playEscalatorRoll?.();
      }
    } else {
      this.escalatorSoundTimer = 0;
    }

    if (this.player.floor !== 5 && !this.stay.completed.has('verticalTransit')) {
      this.stay.completeMilestone('verticalTransit');
    }
    if (this.player.zone === 'room' && !this.stay.completed.has('room301')) {
      this.stay.completeMilestone('room301');
    }
    if (this.player.zone === 'pool' && !this.stay.completed.has('rooftopPool')) {
      this.stay.completeMilestone('rooftopPool');
    }
    if (this.stay.pendingQuestNotifications?.length > 0) {
      this.notifyQuestProgress();
    }

    if (
      !this.world.cinemaGateOpen &&
      this.player.floor === 13 &&
      this.player.zone === 'lobby' &&
      this.player.x >= -43.3 &&
      this.player.x <= -40.5 &&
      this.player.z >= 12.8 &&
      this.player.z <= 13.55 &&
      performance.now() > (this._cinemaGateHintUntil ?? 0)
    ) {
      this._cinemaGateHintUntil = performance.now() + 3500;
      this.message(
        this.stay.cinemaTicket
          ? '🎟️ 발권된 QR 티켓을 소지 중입니다! 앞쪽 검표 게이트 리더기를 클릭하면 상영관 문이 열립니다.'
          : '🚫 [티켓 검표 게이트] 북측 [무인 발권 키오스크]에서 먼저 영화 티켓을 발권한 뒤 검표 후 입장해 주세요.'
      );
      this.messageUntil = performance.now() + 3400;
    }

    this.hoverTime += dt;
    if (this.hoverTime > 0.12) {
      this.hoverTime = 0;
      this.updateHUD();
    }
  }

  setCameraMode(mode, { announce = false } = {}) {
    if (mode !== 'first' && mode !== 'third') return this.cameraMode;
    this.cameraMode = mode;
    this._localAvatarProximityHidden = false;
    this.syncCameraModeUI();
    this.applyCamera();
    if (announce && this.active) {
      this.message(
        mode === 'third'
          ? '🎥 3인칭 시점으로 전환했습니다. (마우스 휠로 거리 조절 · V키 전환)'
          : '👁️ 1인칭 시점으로 전환했습니다. (V키로 3인칭 복귀)'
      );
      this.messageUntil = performance.now() + 3000;
    }
    return this.cameraMode;
  }

  toggleCameraMode({ announce = true } = {}) {
    const next = this.cameraMode === 'third' ? 'first' : 'third';
    this.setCameraMode(next, { announce });
    this.onCameraModeChange?.(next);
    return next;
  }

  shouldShowLocalAvatar() {
    return Boolean(
      this.active &&
        this.cameraMode === 'third' &&
        !this.telescopeZoom &&
        !this.slideRide &&
        !this._localAvatarProximityHidden
    );
  }

  getInteractionMaxDistance() {
    if (this.cameraMode === 'third' && !this.telescopeZoom && !this.slideRide) {
      return Math.min(9.0, 4.2 + (this.currentCamDistance || 0));
    }
    return 4.2;
  }

  syncCameraModeUI() {
    const isThird = this.cameraMode === 'third';
    const btn = $('game-camera-mode');
    if (btn) {
      btn.textContent = isThird ? '🎥 3인칭' : '👁️ 1인칭';
      btn.setAttribute('aria-pressed', String(isThird));
      btn.classList.toggle('third-person', isThird);
      btn.title = isThird
        ? '시점 전환: 현재 3인칭 (클릭 또는 V키로 1인칭 전환)'
        : '시점 전환: 현재 1인칭 (클릭 또는 V키로 3인칭 전환)';
    }
    const eyebrow = $('game-mode-eyebrow');
    if (eyebrow) {
      eyebrow.textContent = isThird ? 'THIRD PERSON' : 'FIRST PERSON';
    }
  }

  applyCamera() {
    if (!this.view?.camera) return;
    if (this.slideRide) {
      this.currentCamDistance = 0;
      this._localAvatarProximityHidden = false;
      const u = Math.max(0, Math.min(1, this.slideRide.t / this.slideRide.duration));
      const ang = u * Math.PI * 2 * 3.0;
      const rad = 1.8 + 0.2 * u;
      const curY = this.slideRide.startY * (1 - u) + 1.65 * u;
      this.view.camera.position.set(-37.2 + Math.cos(ang) * rad, curY, 14.9 + Math.sin(ang) * rad);
      this.view.camera.rotation.order = 'YXZ';
      this.view.camera.rotation.set(-0.24 * (1 - u) - 0.05 * u, -ang + Math.PI * u, 0.06 * (1 - u));
      this.view.camera.updateMatrixWorld();
      return;
    }
    const p = this.player;
    const ox = this.camOffset?.x || 0;
    const oy = this.camOffset?.y || 0;
    const oz = this.camOffset?.z || 0;
    const opitch = this.camOffset?.pitch || 0;

    if (this.cameraMode === 'first' || this.telescopeZoom) {
      this.currentCamDistance = 0;
      this._localAvatarProximityHidden = false;
      const bobY = this.isMoving ? Math.sin((this.walkBobPhase || 0) * 2) * 0.018 : 0;
      const bobRoll = this.isMoving ? Math.cos(this.walkBobPhase || 0) * 0.0035 : 0;

      this.view.camera.position.set(p.x + ox, p.eyeY(this.controller) + oy + bobY, p.z + oz);
      this.view.camera.rotation.order = 'YXZ';
      this.view.camera.rotation.set(p.pitch + opitch, p.yaw, bobRoll);
      this.view.camera.updateMatrixWorld();
      return;
    }

    const pivot = {
      x: p.x + ox,
      y: p.eyeY(this.controller) + oy - 0.12,
      z: p.z + oz,
    };
    const clampedPitch = Math.max(-0.95, Math.min(0.85, p.pitch + opitch));
    const inTightZone =
      p.zone === 'cabin' || p.zone === 'mallCabin' || p.zone === 'stairs' || p.zone === 'room';
    const maxZoneDist =
      p.zone === 'cabin' || p.zone === 'mallCabin'
        ? 1.35
        : p.zone === 'stairs'
          ? 1.85
          : this.thirdPersonDistance;
    const desiredDist = Math.min(this.thirdPersonDistance, maxZoneDist);
    const shoulderOffset = inTightZone ? 0 : 0.28;
    const liftY = inTightZone ? 0.08 : 0.2;

    const cosP = Math.cos(clampedPitch);
    const fwdX = -Math.sin(p.yaw) * cosP;
    const fwdY = Math.sin(clampedPitch);
    const fwdZ = -Math.cos(p.yaw) * cosP;
    const rightX = Math.cos(p.yaw);
    const rightZ = -Math.sin(p.yaw);

    const desiredPos = {
      x: pivot.x - fwdX * desiredDist + rightX * shoulderOffset,
      y: pivot.y - fwdY * desiredDist + liftY,
      z: pivot.z - fwdZ * desiredDist + rightZ * shoulderOffset,
    };

    const resolved =
      typeof this.view.resolveThirdPersonCamera === 'function'
        ? this.view.resolveThirdPersonCamera(pivot, desiredPos)
        : { ...desiredPos, distance: desiredDist };

    const minCamY = p.groundY(this.controller) + 0.35;
    const camY = Math.max(minCamY, resolved.y);
    this.currentCamDistance = resolved.distance;
    this._localAvatarProximityHidden = resolved.distance < 0.55;

    this.view.camera.position.set(resolved.x, camY, resolved.z);
    this.view.camera.rotation.order = 'YXZ';
    this.view.camera.rotation.set(clampedPitch, p.yaw, 0);
    this.view.camera.updateMatrixWorld();
  }

  accepts(data) {
    if (!this.active) return true;
    if (data.action === 'floorAmenity') {
      return !['cabin', 'mallCabin'].includes(this.player.zone) && data.floorIndex === this.player.floor;
    }
    if (data.action === 'mallCinemaScreen' || data.action === 'mallCinemaSwitch') {
      return (
        this.player.floor === 13 &&
        this.player.zone === 'lobby' &&
        this.player.x <= -39.5 &&
        this.player.z >= 13.8
      );
    }
    if (MALL_ACTIONS.has(data.action)) {
      return (
        !['cabin', 'mallCabin'].includes(this.player.zone) &&
        (!Number.isInteger(data.floorIndex) || data.floorIndex === this.player.floor)
      );
    }
    if (data.action === 'mallHall') {
      return this.player.zone === 'lobby' && data.floorIndex === this.player.floor;
    }
    if (['mallCar', 'mallOpen', 'mallClose', 'mallAlarm'].includes(data.action)) {
      const carKey = data.carIndex === 1 ? 'B' : data.carIndex === 0 ? 'A' : this.player.mallDoorwayCar?.() ?? this.player.activeMallCar;
      const mc = carKey === 'B' ? this.getMallController(1) : this.getMallController(0);
      return (
        (this.player.zone === 'mallCabin' && this.player.activeMallCar === carKey) ||
        (this.player.inMallDoorway(carKey) && mc.aligned() && mc.floor === this.player.floor)
      );
    }
    if (
      data.action === 'cabinAccessible' &&
      (data.mall || this.player.zone === 'mallCabin' || this.player.inMallDoorway?.())
    ) {
      const carKey = data.carIndex === 1 ? 'B' : data.carIndex === 0 ? 'A' : this.player.mallDoorwayCar?.() ?? this.player.activeMallCar;
      const mc = carKey === 'B' ? this.getMallController(1) : this.getMallController(0);
      return (
        (this.player.zone === 'mallCabin' && this.player.activeMallCar === carKey) ||
        (this.player.inMallDoorway?.(carKey) && mc.aligned() && mc.floor === this.player.floor)
      );
    }
    if (data.action === 'roomDoor' || data.action === 'roomPrivacy') {
      return this.player.floor === 7 && ['lobby', 'room'].includes(this.player.zone);
    }
    if (
      [
        'roomTV',
        'roomLight',
        'roomCurtain',
        'roomShower',
        'roomBed',
        'roomArmchair',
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
        'roomDeskWork',
        'roomServiceOrder',
        'roomFood',
      ].includes(data.action)
    ) {
      return this.player.floor === 7 && this.player.zone === 'room';
    }
    if (['poolSwim', 'poolJacuzzi', 'poolLight', 'poolSunbed', 'poolBar', 'poolTelescope', 'poolSwimmer'].includes(data.action)) {
      return this.player.floor === 14 && ['lobby', 'pool'].includes(this.player.zone);
    }
    if (data.action === 'escalatorStop') {
      return true;
    }
    if (['cafeOrder', 'cafeSit', 'loungeSit'].includes(data.action)) {
      return this.player.floor === 5 && this.player.zone === 'lobby';
    }
    if (data.action === 'parkingCar') {
      return this.player.floor < 5 && this.player.floor === data.floorIndex && this.player.zone === 'lobby';
    }
    if (data.action === 'otherRoomDoor') return this.player.zone === 'lobby' && data.floorIndex === this.player.floor;
    if (['suiteAmenity', 'suiteExit', 'hotelLounge'].includes(data.action)) {
      return !['cabin', 'mallCabin'].includes(this.player.zone) && data.floorIndex === this.player.floor;
    }
    if (data.action === 'staff') return this.player.zone === 'lobby' && this.player.floor === 5;
    if (data.action === 'npc') {
      const npc = this.npcs.getNPC(data.npcId);
      return !!npc && (npc.floor === this.player.floor || (npc.zone === 'cabin' && this.player.zone === 'cabin'));
    }
    if (data.action === 'robot') {
      return (
        this.robot.floor === this.player.floor ||
        (this.robot.zone === 'cabin' && this.player.zone === 'cabin')
      );
    }
    if (data.action === 'stairDoor') return !['cabin', 'mallCabin'].includes(this.player.zone) && data.floorIndex === this.player.floor;
    if (data.action === 'automaticDoor') return !['cabin', 'mallCabin'].includes(this.player.zone) && data.floorIndex === this.player.floor;
    if (data.action === 'hall') return this.player.zone === 'lobby' && data.floorIndex === this.player.floor;
    return (
      this.player.zone === 'cabin' ||
      (this.player.inDoorway() && this.controller.aligned() && this.controller.floor === this.player.floor)
    );
  }

  stepInsideCabinIfInDoorway() {
    if (!this.active || !this.player.inDoorway()) return;
    if (this.controller.aligned() && this.controller.floor === this.player.floor && this.controller.door > 0.5) {
      this.player.z = 0.42;
      this.player.zone = 'cabin';
      if (this.commands) {
        this.commands.send({ type: 'setObstruction', lift: 'hotel', on: false, source: this.obstructionSource });
      } else {
        this.controller.setObstruction(false, this.obstructionSource);
      }
      this.applyCamera();
    }
  }

  stepInsideMallCabinIfInDoorway() {
    const doorCar = this.player.mallDoorwayCar?.();
    if (!this.active || !doorCar) return;
    const mc = doorCar === 'B' ? this.getMallController(1) : this.getMallController(0);
    if (!mc) return;
    if (mc.aligned() && mc.floor === this.player.floor && mc.door > 0.5) {
      this.player.z = MALL_LIFT_Z + 0.55;
      this.player.activeMallCar = doorCar;
      this.player.zone = 'mallCabin';
      const liftId = this.sim?.liftIdOf(mc) ?? (doorCar === 'B' ? 'mallB' : 'mall');
      if (this.commands) {
        this.commands.send({ type: 'setObstruction', lift: liftId, on: false, source: this.obstructionSource });
      } else {
        mc.setObstruction(false, this.obstructionSource);
      }
      this.applyCamera();
    }
  }

  interactMall(action, data = {}) {
    if (!this.active) return;
    const isSeatAction = ['mallLibrarySeat', 'mallDiningSeat', 'mallCinemaSeat'].includes(action);
    const prevPose = isSeatAction
      ? {
          x: this.player.x,
          z: this.player.z,
          yaw: this.player.yaw,
          pitch: this.player.pitch,
          zone: this.player.zone,
        }
      : null;
    const res = this.stay.interactMall(action, data, this.player);
    if (this.commands) {
      this.commands.send({ type: 'setCinemaGate', open: Boolean(this.stay.cinemaGateOpen) });
    } else if (this.world) {
      this.world.cinemaGateOpen = Boolean(this.stay.cinemaGateOpen);
    }
    if (prevPose && this.world && !this.world.canOccupy(this.player.floor, this.player.x, this.player.z)) {
      Object.assign(this.player, prevPose);
    }
    const mallScene = this.view?.mallScene;
    const t = this.controller?.time ?? 0;
    if (mallScene) {
      mallScene.setCinemaGateState?.(this.stay.cinemaGateOpen, this.stay.cinemaTicket);
      if (action === 'mallFountainShow') mallScene.triggerFountainShow(t);
      else if (action === 'mallKineticShow') mallScene.triggerKineticShow(t);
      else if (action === 'mallBowling') mallScene.triggerBowlingStrike(t);
      else if (action === 'mallTeppanyaki') mallScene.triggerTeppanyakiFlame(t);
      else if (action === 'mallRobotDog') mallScene.triggerRobotDogTrick(t);
      else if (action === 'mallCinemaSwitch' || action === 'mallCinemaScreen') {
        mallScene.setCinemaMovie(res.cinemaMovieIndex ?? 0);
      }
    }
    if (res.slideRide) {
      this.slideRide = {
        t: 0,
        duration: 2.1,
        startY: (res.slideRide.startFloor - 5) * 3.5,
      };
      this.view?.applyVisibility?.(this.controller);
    }
    if (res.photoFlash) {
      this.showToast?.({
        badge: '📸 FLASH! 4-CUT STUDIO',
        title: '인생네컷 포토카드 인화 완료!',
        subtitle: '+70 VIP PTS · 오른손 포토카드를 확인하세요',
        duration: 3200,
      });
    } else if (action === 'mallCinemaTicket' && res.ok) {
      this.showToast?.({
        badge: '🎟️ KIOSK TICKET ISSUED',
        title: `${res.cinemaTicket?.title || 'IMAX 4K'} 발권 완료!`,
        subtitle: `${res.cinemaTicket?.seat || 'VIP B열 3번'} · 게이트 QR 리더기를 스캔하세요`,
        duration: 3600,
      });
    } else if (action === 'mallCinemaSnack' && res.ok) {
      this.showToast?.({
        badge: '🍿 CONCESSION KIOSK PICKUP',
        title: '시네마 매점 콤보 수령!',
        subtitle: res.cinemaSnack || '카라멜 팝콘 & 음료 · 오른손에 착용됨',
        duration: 3400,
      });
    } else if (action === 'mallCinemaGate' && res.ok) {
      this.applyCamera();
      this.showToast?.({
        badge: '✅ TICKET VERIFIED · HALL 1',
        title: 'QR 티켓 검표 완료 · 상영관 입장!',
        subtitle: `${res.cinemaTicket?.title || 'IMAX LASER'} · 원하시는 VIP 리클라이너 좌석을 클릭해 착석하세요`,
        duration: 3800,
      });
    }
    this.notifyQuestProgress?.(res.newlyCompletedQuests);
    this.message(res.message);
    this.messageUntil = performance.now() + 5500;
    if (['mallCinemaSeat', 'mallLibrarySeat', 'mallDiningSeat', 'mallSupercarDrive'].includes(action)) {
      this.applyCamera();
    }
    this.updateHUD();
    return res;
  }

  interactFloorAmenity(floorIndex) {
    if (!this.active) return;
    const f = floorIndex ?? this.player.floor;
    const res = this.stay.useFloorAmenity(f);
    this.notifyQuestProgress(res.newlyCompletedQuests);
    this.message(res.message);
    this.messageUntil = performance.now() + 5500;
    this.updateHUD();
    return res;
  }

  updateKeycardUI() {
    const card = this.stay?.keycard;
    const btn = $('keycard-button');
    if (!card) {
      if (btn) btn.hidden = true;
      return;
    }
    const spec = getHotelRoomSpec(card.room);
    if (btn) {
      btn.hidden = false;
      btn.textContent = `키카드 · ${card.room}호`;
    }
    if ($('keycard-room-badge')) {
      $('keycard-room-badge').textContent = spec?.badge || 'GUEST KEY CARD';
    }
    if ($('keycard-room-num')) {
      $('keycard-room-num').textContent = card.room;
    }
    if ($('keycard-room-floor')) {
      $('keycard-room-floor').innerHTML =
        `${card.floor}층 · ${spec?.nameKo || '호텔 객실'}<br>${spec?.floorEn || `Floor ${card.floor}`} · ${spec?.nameEn || 'Guest Suite'}`;
    }
    if ($('keycard-note')) {
      $('keycard-note').textContent =
        `${card.floor}층 ${card.room}호 문 또는 카드 리더를 클릭해 객실에 들어가세요.`;
    }
  }

  openCheckInDialog(staffId = 'reception-a', staffName = '프런트 리셉션') {
    this.pendingCheckInStaffId = /^reception-/.test(staffId ?? '') ? staffId : 'reception-a';
    this.selectedCheckInRoom = this.stay.keycard?.room || this.selectedCheckInRoom || '301';
    const dialog = $('checkin-dialog');
    if (!dialog) {
      this.completeCheckIn(this.pendingCheckInStaffId, this.selectedCheckInRoom, { goToRoom: false });
      return;
    }
    this.clearInput();
    if (document.pointerLockElement) document.exitPointerLock();
    if ($('checkin-greeting')) {
      $('checkin-greeting').textContent = this.stay.keycard
        ? `${staffName}: "현재 ${this.stay.keycard.room}호 키카드를 보유 중입니다. 변경하실 객실(201~901호 · 9F 단독 펜트하우스 포함)을 선택해 주세요."`
        : `${staffName}: "그랜드 호텔에 오신 것을 환영합니다! 원하시는 층과 객실 타입을 선택해 주세요."`;
    }
    this.renderCheckInDialog();
    if (!dialog.open) dialog.showModal?.();
  }

  renderCheckInDialog() {
    const tabsEl = $('checkin-category-tabs');
    const gridEl = $('checkin-room-grid');
    if (!tabsEl || !gridEl) return;

    tabsEl.replaceChildren();
    for (const cat of HOTEL_ROOM_CATEGORIES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'checkin-tab-btn' + (cat.id === this.activeCheckInCategory ? ' active' : '');
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(cat.id === this.activeCheckInCategory));
      btn.textContent = cat.label;
      btn.addEventListener('click', () => {
        this.activeCheckInCategory = cat.id;
        this.renderCheckInDialog();
      });
      tabsEl.append(btn);
    }

    const filtered =
      this.activeCheckInCategory === 'all'
        ? HOTEL_ROOMS
        : HOTEL_ROOMS.filter((r) => r.category === this.activeCheckInCategory);

    gridEl.replaceChildren();
    const currentAssigned = this.stay.keycard?.room || null;
    for (const spec of filtered) {
      const isSelected = spec.room === this.selectedCheckInRoom;
      const isAssigned = spec.room === currentAssigned;
      const cardBtn = document.createElement('button');
      cardBtn.type = 'button';
      cardBtn.dataset.room = spec.room;
      cardBtn.className =
        'checkin-room-card' +
        (isSelected ? ' selected' : '') +
        (isAssigned ? ' assigned' : '') +
        (spec.featured ? ' featured' : '');
      cardBtn.setAttribute('role', 'option');
      cardBtn.setAttribute('aria-selected', String(isSelected));
      cardBtn.innerHTML = `
        <div class="checkin-card-top">
          <div class="checkin-room-no">${spec.room}호 <small>${spec.floorLabel}F</small></div>
          <span class="checkin-room-badge">${isAssigned ? '현재 배정 · ' : ''}${spec.badge}</span>
        </div>
        <div class="checkin-room-title">${spec.nameKo}</div>
        <div class="checkin-room-meta">${spec.bed} · ${spec.view}</div>
        <div class="checkin-room-features">${spec.features.map((f) => `<span>${f}</span>`).join('')}</div>
        <div class="checkin-room-price">${spec.price} / 1박</div>
      `;
      cardBtn.addEventListener('click', () => {
        this.selectedCheckInRoom = spec.room;
        this.renderCheckInDialog();
      });
      cardBtn.addEventListener('dblclick', () => {
        this.selectedCheckInRoom = spec.room;
        this.completeCheckIn(this.pendingCheckInStaffId, spec.room, { goToRoom: false });
      });
      gridEl.append(cardBtn);
    }

    const activeSpec = getHotelRoomSpec(this.selectedCheckInRoom) || HOTEL_ROOMS[2];
    if ($('checkin-selected-summary')) {
      $('checkin-selected-summary').innerHTML = `
        선택 객실: <strong>${activeSpec.floorLabel}층 ${activeSpec.room}호 · ${activeSpec.nameKo}</strong> (${activeSpec.bed} · ${activeSpec.price})
      `;
    }
    if ($('checkin-confirm-btn')) {
      $('checkin-confirm-btn').textContent =
        currentAssigned === activeSpec.room
          ? `🔑 ${activeSpec.room}호 키카드 재확인`
          : `🔑 ${activeSpec.room}호 키카드 발급`;
    }
  }

  completeCheckIn(staffId = 'reception-a', roomNumber = '301', { goToRoom = false } = {}) {
    const card = this.stay.checkIn(staffId, roomNumber);
    if (!card) return null;
    const spec = getHotelRoomSpec(card.room);
    this.selectedCheckInRoom = card.room;
    this.updateKeycardUI();
    $('checkin-dialog')?.close?.();
    this.view?.sfx?.playKeycard?.(true);
    this.view?.hotelScene?.waveStaff?.(staffId, this.controller.time);
    this.notifyQuestProgress(this.stay.evaluateQuests?.());
    const roomLabel = spec ? `${spec.floorLabel}층 ${spec.room}호 (${spec.nameKo})` : `${card.floor}층 ${card.room}호`;
    this.showToast?.({
      badge: '🔑 CHECK-IN COMPLETE',
      title: `${roomLabel} 체크인 완료`,
      subtitle: '키카드가 발급되었습니다 · 엘리베이터를 타고 객실로 이동하세요',
    });
    this.message(`체크인이 완료되었습니다! ${roomLabel} 키카드를 받았습니다. Welcome to Grand Hotel.`);
    this.messageUntil = performance.now() + 6500;
    this.updateHUD();
    if (goToRoom) {
      this.fastTravelToAssignedRoom();
    }
    return card;
  }

  fastTravelToAssignedRoom() {
    const spec = this.stay.getCheckedInRoomSpec();
    if (!spec) return;
    if (!this.active && this.view?.ready) {
      this.enter();
    }
    if (spec.room === '301') {
      this.fastTravelTo('room-301');
      return;
    }
    this.player.leaveDoorway();
    this.slideRide = null;
    this.clearPlayerObstruction();
    this._poseJumped = true;
    this.stay.completeMilestone('verticalTransit');
    Object.assign(this.player, {
      floor: spec.floorIndex,
      zone: 'lobby',
      x: spec.doorX,
      z: 2.65,
      yaw: Math.PI,
      pitch: -0.04,
      worldY: (spec.floorIndex - 5) * 3.5,
      stairY: (spec.floorIndex - 5) * 3.5,
      escalatorY: (spec.floorIndex - 5) * 3.5,
    });
    this.view?.applyVisibility?.(this.controller);
    this.applyCamera();
    this.message(`🚪 ${spec.floorLabel}층 ${spec.room}호 [${spec.nameKo}] 문 앞에 도착했습니다. 방문을 클릭해 키카드로 입장하세요!`);
    this.messageUntil = performance.now() + 5500;
    this.updateHUD();
  }

  talkToStaff(data) {
    if (!this.active || this.player.floor !== 5 || !data?.staffId) return;
    const quests = this.stay.recordSocial?.(`staff:${data.staffId}`);
    this.notifyQuestProgress(quests);
    this.view.hotelScene?.waveStaff(data.staffId, this.controller.time);
    if (/^reception-/.test(data.staffId)) {
      this.openCheckInDialog(data.staffId, data.staffName || '프런트 직원');
      return;
    }
    this.message(data.dialogue);
    this.messageUntil = performance.now() + 6500;
  }

  talkToNPC(data) {
    if (!this.active || !data?.npcId) return;
    const reply = this.npcs.interact(data.npcId, this.player, this.controller.time);
    const quests = this.stay.recordSocial?.(`npc:${data.npcId}`);
    this.notifyQuestProgress(quests);
    if (reply) {
      this.message(reply);
      this.messageUntil = performance.now() + 5500;
    }
  }

  talkToRobot() {
    if (!this.active) return;
    this.stay.completeMilestone('roomService');
    const quests = this.stay.evaluateQuests?.();
    this.notifyQuestProgress(quests);
    const reply = this.robot.interact(this.controller.time);
    if (reply) {
      this.message(reply);
      this.messageUntil = performance.now() + 6000;
    }
  }

  interactLobby(action, data) {
    if (!this.active || this.player.floor !== 5) return;
    if (action === 'cafeOrder') {
      if (this.holdingCoffee) {
        this.holdingCoffee = false;
        this.stay.addEnergy?.(8);
        const msg = `☕ [${this.stay.lastCafeItem || '스페셜티 커피'}]를 한 모금 음미합니다. 깊고 풍부한 아로마와 부드러운 여운이 감돕니다.`;
        this.message(msg);
      } else {
        const res = this.stay.orderCafe();
        this.holdingCoffee = true;
        this.message(res.message);
      }
    } else if (action === 'cafeSit') {
      const prev = this.captureCameraPose();
      const res = this.stay.sitAtCafe(this.player, data?.seatX, data?.seatZ, data?.seatYaw ?? data?.yaw);
      this.commitCameraLerp(prev);
      this.applyCamera();
      this.message(res.message);
    } else if (action === 'loungeSit') {
      const prev = this.captureCameraPose();
      const res = this.stay.sitAtLounge(this.player, data?.seatX, data?.seatZ, data?.seatYaw ?? data?.yaw);
      this.commitCameraLerp(prev);
      this.applyCamera();
      this.message(res.message);
    }
    this.notifyQuestProgress();
    this.messageUntil = performance.now() + 5000;
  }

  interactParking(data) {
    if (!this.active || this.player.floor >= 5 || !data) return;
    if (typeof data.carX === 'number' && typeof data.carZ === 'number') {
      const prev = this.captureCameraPose();
      const sideOffset = data.carX < 0 ? 1.55 : -1.55;
      const targetX = data.carX + sideOffset;
      const targetZ = data.carZ;
      if (this.world.canOccupy(this.player.floor, targetX, targetZ, this.player.zone)) {
        this.player.x = targetX;
        this.player.z = targetZ;
        this.player.yaw = Math.atan2(this.player.x - data.carX, this.player.z - data.carZ);
        this.player.pitch = -0.08;
        this.commitCameraLerp(prev);
        this.applyCamera();
      }
    }
    const res = this.stay.inspectCar(data);
    this.notifyQuestProgress(this.stay.evaluateQuests?.());
    this.view.sfx?.playCarIgnition?.();
    if (data.mall) {
      this.view.mallScene?.flashCarLights?.(data.carId, this.controller.time);
    } else {
      this.view.hotelScene?.flashCarLights?.(data.carId, this.controller.time);
    }
    this.message(res.message);
    this.messageUntil = performance.now() + 5000;
  }

  interactRoom(action) {
    if (!this.active || this.player.floor !== 7) return;
    if (action !== 'roomPrivacy' && this.player.zone !== 'room') return;
    if (this.player.zone === 'room') this.stay.completeMilestone('room301');
    const newlyCompleted = this.stay.recordRoomAction?.(action);
    this.notifyQuestProgress(newlyCompleted);
    if (action === 'roomTV') {
      this.message(this.room.cycleTV().message);
    } else if (action === 'roomLight') {
      this.message(this.room.cycleLight().message);
    } else if (action === 'roomCurtain') {
      this.message(this.room.toggleCurtain().message);
    } else if (action === 'roomShower') {
      this.message(this.room.toggleShower().message);
    } else if (action === 'roomBed') {
      const prev = this.captureCameraPose();
      const res = this.room.restOnBed(this.player);
      this.commitCameraLerp(prev);
      this.applyCamera();
      this.message(res.message);
    } else if (action === 'roomArmchair') {
      const prev = this.captureCameraPose();
      const res = this.room.sitArmchair(this.player);
      this.commitCameraLerp(prev);
      this.applyCamera();
      this.message(res.message);
    } else if (action === 'roomDeskWork') {
      const prev = this.captureCameraPose();
      const res = this.room.sitDesk(this.player);
      this.commitCameraLerp(prev);
      this.applyCamera();
      this.message(res.message);
    } else if (action === 'roomCoffee') {
      this.message(this.room.brewCoffee().message);
    } else if (action === 'roomMinibar') {
      this.message(this.room.useMinibar().message);
    } else if (action === 'roomSafe') {
      this.message(this.room.toggleSafe().message);
    } else if (action === 'roomWardrobe') {
      this.message(this.room.toggleWardrobe().message);
    } else if (action === 'roomThermostat') {
      this.message(this.room.cycleThermostat().message);
    } else if (action === 'roomAudio') {
      this.message(this.room.cycleAudio().message);
    } else if (action === 'roomMirror') {
      this.message(this.room.toggleVanityMirror().message);
    } else if (action === 'roomToilet') {
      this.message(this.room.flushToilet().message);
    } else if (action === 'roomPhone') {
      const res = this.room.callConciergePhone();
      if (res.turndown) {
        this.stay.addPoints?.(60, 'room:vipTurndown');
        this.stay.addEnergy?.(25);
        this.showToast({
          badge: '🥂 VIP TURNDOWN SERVICE',
          title: '301호 나이트 턴다운 & 그랑 크뤼 샴페인 세팅',
          subtitle: '무드 조명 · 재즈 트리오 · 라벤더 아로마 · 샴페인 트레이 준비 완료',
        });
      }
      this.message(res.message);
    } else if (action === 'roomDiffuser') {
      this.message(this.room.cycleDiffuser().message);
    } else if (action === 'roomSuitcase') {
      this.message(this.room.toggleSuitcase().message);
    } else if (action === 'roomPrivacy') {
      this.message(this.room.cyclePrivacySign().message);
    } else if (action === 'roomServiceOrder') {
      this.stay.completeMilestone('roomService');
      this.notifyQuestProgress();
      const res = this.commands ? this.commands.send({ type: 'orderRoomService' }) : this.robot.orderRoomService();
      this.message(res.message);
      this.messageUntil = performance.now() + 6500;
      return;
    } else if (action === 'roomFood') {
      this.stay.completeMilestone('roomService');
      this.notifyQuestProgress();
      this.message(this.room.consumeFood().message);
    }
    this.messageUntil = performance.now() + 4500;
  }

  interactPool(action, data) {
    if (!this.active || this.player.floor !== 14) return;
    this.stay.completeMilestone('rooftopPool');
    const newlyCompleted = this.stay.recordRooftopAction?.(action);
    this.notifyQuestProgress(newlyCompleted);
    if (action === 'poolSwim') {
      const prev = this.captureCameraPose();
      const res = this.pool.toggleSwim(this.player);
      this.commitCameraLerp(prev);
      this.applyCamera();
      this.message(res.message);
    } else if (action === 'poolJacuzzi') {
      const prev = this.captureCameraPose();
      const res = this.pool.toggleJacuzzi(this.player);
      this.commitCameraLerp(prev);
      this.applyCamera();
      this.message(res.message);
    } else if (action === 'poolLight') {
      this.message(this.pool.cyclePoolLight().message);
    } else if (action === 'poolSunbed') {
      const prev = this.captureCameraPose();
      const res = this.pool.restOnSunbed(this.player, data?.restX, data?.restZ);
      this.commitCameraLerp(prev);
      this.applyCamera();
      this.message(res.message);
    } else if (action === 'poolBar') {
      this.message(this.pool.orderPoolDrink().message);
    } else if (action === 'poolTelescope') {
      this.telescopeZoom = !this.telescopeZoom;
      if (this.view.camera) {
        if (this.telescopeZoom) {
          this.view.camera.fov = 22;
          this.view.camera.updateProjectionMatrix();
        } else {
          this.restoreDefaultFOV();
        }
      }
      this.view.sfx?.playOpticZoom?.();
      this.message(
        this.telescopeZoom
          ? '🔭 [스카이라인 전망 망원경] 3배 고배율 줌 렌즈로 시티 파노라마 전경을 관측합니다! (이동하거나 재클릭 시 기본 시야 복귀)'
          : '🔭 망원경에서 물러나 루프탑 스카이풀 전경으로 시야를 복귀합니다.'
      );
    } else if (action === 'poolSwimmer') {
      const res = this.view.rooftopPoolView?.interactSwimmer(data?.swimmerId, this.player);
      const quests = this.stay.recordSocial?.(`swimmer:${data?.swimmerId}`);
      this.notifyQuestProgress(quests);
      if (res?.message) {
        this.message(res.message);
      }
    }
    this.messageUntil = performance.now() + 5000;
  }

  toggleEscalatorStop() {
    return this.commands ? this.commands.send({ type: 'toggleEscalatorStop' }) : this.escalators.toggleStop();
  }

  toggleRoomDoor() {
    if (!this.active || this.player.floor !== 7) return;
    const result = this.room.toggle(this.player);
    if (this.player.zone === 'room') this.stay.completeMilestone('room301');
    this.message(result.message);
  }

  inspectOtherRoom(data) {
    if (!this.active || !data?.room) return;
    const room = String(data.room);
    const f = data.floorIndex ?? this.player.floor;
    const pivot = this.view?.gameRoom?.getObjectByName?.(`Door_pivot_${room}`);
    const pivotR = this.view?.gameRoom?.getObjectByName?.(`Door_pivot_${room}_R`);
    const isOpen = this.world?.isRoomOpen?.(room);

    // Clicking door from inside an already-open room (including threshold z > 3.42) steps back into the corridor & closes door
    const inWestLounge =
      EXECUTIVE_LOUNGE_FLOORS.includes(f) &&
      this.player.x <= -2.68 &&
      this.player.z <= 7.55;
    const inThisRoomOrThreshold =
      !inWestLounge &&
      this.player.z > 3.42 &&
      (room === '901'
        ? true
        : room === '302'
          ? this.player.x >= 7.5
          : room.endsWith('01')
            ? this.player.x < 0
            : this.player.x > 0);
    if (isOpen && this.player.floor === f && inThisRoomOrThreshold) {
      if (this.commands) this.commands.send({ type: 'setRoomOpen', room, open: false });
      else this.world?.setRoomOpen?.(room, false);
      if (pivot) pivot.rotation.y = 0;
      if (pivotR) pivotR.rotation.y = 0;
      const prev = this.captureCameraPose();
      this.player.x = room === '901' ? 0 : room.endsWith('01') ? -1.38 : 1.38;
      this.player.z = room === '901' ? 2.65 : 2.85;
      this.player.yaw = 0;
      this.player.pitch = -0.04;
      this.player.zone = 'lobby';
      this.commitCameraLerp(prev);
      this.applyCamera();
      this.message(`🚪 ${room}호 객실을 나와 복도로 이동했습니다.`);
      this.messageUntil = performance.now() + 4000;
      this.updateHUD();
      return;
    }

    if (!isOpen && !this.stay.canAccess(room)) {
      this.message(
        this.stay.keycard
          ? `🔒 ${room}호는 출입할 수 없습니다. 1층 리셉션에서 체크인한 배정 객실(${this.stay.keycard.room}호)만 입장 가능합니다.`
          : `🔒 ${room}호는 체크인 후 입장할 수 있습니다. 먼저 1층 리셉션에서 체크인하여 객실 키카드를 발급받으세요.`
      );
      this.messageUntil = performance.now() + 4500;
      this.updateHUD();
      return;
    }

    const nextOpen = !isOpen;
    if (this.commands) this.commands.send({ type: 'setRoomOpen', room, open: nextOpen });
    else this.world?.setRoomOpen?.(room, nextOpen);
    if (pivot) pivot.rotation.y = nextOpen ? -Math.PI / 2 : 0;
    if (pivotR) pivotR.rotation.y = nextOpen ? Math.PI / 2 : 0;

    if (nextOpen) {
      const prev = this.captureCameraPose();
      if (room === '302') {
        this.player.x = 8.9;
        this.player.z = 5.0;
        this.player.yaw = Math.PI * 0.72;
      } else if (room === '901') {
        this.player.x = 0;
        this.player.z = 4.8;
        this.player.yaw = Math.PI;
      } else {
        this.player.x = room.endsWith('01') ? -1.38 : 1.38;
        this.player.z = 4.65;
        this.player.yaw = Math.PI;
      }
      this.player.pitch = -0.04;
      this.player.zone = 'lobby';
      this.commitCameraLerp(prev);
      this.applyCamera();
      const spec = getHotelRoomSpec(room);
      const isAssigned = this.stay.canAccess(room);
      if (isAssigned) {
        this.stay.completeMilestone('room301');
        this.notifyQuestProgress(this.stay.evaluateQuests?.());
        this.message(`🔑 [키카드 인증 완료 · ${room}호] 배정받으신 ${spec?.nameKo || '스위트'}에 오신 것을 환영합니다!`);
      } else {
        const label = spec?.nameKo || (f === 13 ? '로열 프레지덴셜 펜트하우스' : f >= 11 ? '스카이 프리미어 스위트' : f >= 9 ? '주니어 스위트' : room.endsWith('02') ? '패밀리 트윈 룸' : '디럭스 킹 룸');
        this.message(`🚪 ${room}호 [${label}] 객실 투어 열람 (현재 배정 객실: ${this.stay.keycard ? `${this.stay.keycard.room}호` : '미배정'})`);
      }
    } else {
      this.message(`🚪 ${room}호 문을 닫았습니다.`);
    }
    this.messageUntil = performance.now() + 4500;
    this.updateHUD();
  }

  exitSuite(data) {
    if (!this.active || !data?.room) return;
    const room = String(data.room);
    if (this.commands) this.commands.send({ type: 'setRoomOpen', room, open: false });
    else this.world?.setRoomOpen?.(room, false);
    const pivot = this.view?.gameRoom?.getObjectByName?.(`Door_pivot_${room}`);
    const pivotR = this.view?.gameRoom?.getObjectByName?.(`Door_pivot_${room}_R`);
    if (pivot) pivot.rotation.y = 0;
    if (pivotR) pivotR.rotation.y = 0;
    const prev = this.captureCameraPose();
    this.player.x = room === '901' ? 0 : room.endsWith('01') ? -1.38 : 1.38;
    this.player.z = room === '901' ? 2.65 : 2.85;
    this.player.yaw = 0;
    this.player.pitch = -0.04;
    this.player.zone = 'lobby';
    this.commitCameraLerp(prev);
    this.applyCamera();
    this.message(`🚪 ${room}호에서 엘리베이터 홀 복도로 나왔습니다.`);
    this.messageUntil = performance.now() + 3800;
    this.updateHUD();
  }

  interactSuiteAmenity(data) {
    if (!this.active) return;
    const prev = this.captureCameraPose();
    const res = this.stay.interactSuite(data, this.player);
    this.commitCameraLerp(prev);
    this.applyCamera();
    this.notifyQuestProgress(res.newlyCompletedQuests);
    this.message(res.message);
    this.messageUntil = performance.now() + 5000;
    this.updateHUD();
    return res;
  }

  interactHotelLounge(data) {
    if (!this.active) return;
    const prev = this.captureCameraPose();
    const res = this.stay.interactHotelLounge(data, this.player);
    this.commitCameraLerp(prev);
    this.applyCamera();
    this.notifyQuestProgress(res.newlyCompletedQuests);
    this.message(res.message);
    this.messageUntil = performance.now() + 5000;
    this.updateHUD();
    return res;
  }

  interactCabin(action, targetCtrl = null) {
    if (!this.active) return;
    const isMallTarget =
      targetCtrl === this.mallController ||
      targetCtrl === this.mallControllerB ||
      this.player.zone === 'mallCabin' ||
      this.player.inMallDoorway?.();
    if (action === 'cabinAccessible' && isMallTarget) {
      this.stepInsideMallCabinIfInDoorway?.();
      const mc =
        targetCtrl === this.mallController || targetCtrl === this.mallControllerB
          ? targetCtrl
          : this.getMallController();
      const liftId = this.sim?.liftIdOf(mc) ?? 'mall';
      const res = this.commands
        ? this.commands.send({ type: 'toggleAccessibleMode', lift: liftId })
        : mc.toggleAccessibleMode();
      this.message(res.message);
      this.messageUntil = performance.now() + 4500;
      return;
    }
    this.stepInsideCabinIfInDoorway();
    if (action === 'cabinLight') {
      this.message(
        (this.commands
          ? this.commands.send({ type: 'cycleCabinLight', lift: 'hotel' })
          : this.controller.cycleCabinLight()
        ).message
      );
    } else if (action === 'cabinFan') {
      this.message(
        (this.commands
          ? this.commands.send({ type: 'cycleCabinFan', lift: 'hotel' })
          : this.controller.cycleCabinFan()
        ).message
      );
    } else if (action === 'cabinMusic') {
      this.message(
        (this.commands
          ? this.commands.send({ type: 'cycleCabinMusic', lift: 'hotel' })
          : this.controller.cycleCabinMusic()
        ).message
      );
    } else if (action === 'cabinIntercom') {
      this.message(
        (this.commands
          ? this.commands.send({ type: 'callIntercom', lift: 'hotel' })
          : this.controller.callIntercom()
        ).message
      );
    } else if (action === 'cabinAccessible') {
      this.message(
        (this.commands
          ? this.commands.send({ type: 'toggleAccessibleMode', lift: 'hotel' })
          : this.controller.toggleAccessibleMode()
        ).message
      );
    } else if (action === 'cabinVip') {
      const vip = this.commands
        ? this.commands.send({ type: 'toggleVipMode', lift: 'hotel' })
        : this.controller.toggleVipMode();
      this.message(
        vip
          ? '★ 엘리베이터 VIP 직통 운전 모드가 켜졌습니다. 내부 선택 층으로 논스톱 직행합니다.'
          : '☆ 엘리베이터 VIP 직통 운전 모드를 해제했습니다.'
      );
    } else if (action === 'cabinMirror') {
      const robeText = this.room.wearingRobe
        ? '구김 없는 순면 호텔 배스로브(가운) 차림이 아주 편안해 보입니다. 🥼'
        : '단정한 호텔 투어 복장이 엘리베이터 크리스탈 거울에 비칩니다. ✨';
      this.message(`🪞 엘리베이터 전면 거울을 바라보며 옷매무새를 정돈합니다. ${robeText}`);
    }
    this.messageUntil = performance.now() + 4500;
  }

  toggleStairDoor(floor) {
    if (!this.active || floor !== this.player.floor || this.player.zone === 'cabin') return;
    const ok = this.stairs.toggleDoor(floor, this.player);
    this.message(
      !ok
        ? '출입문에서 조금 떨어진 뒤 닫아 주세요.'
        : this.stairs.doors[floor].target
          ? '계단실 문을 엽니다. WASD로 걸어서 이동하세요.'
          : '계단실 문을 닫습니다.'
    );
  }

  stairLocation() {
    const level = this.player.stairY / 3.5 + 5;
    const near = Math.round(level);
    if (Math.abs(level - near) < 0.025) {
      return `${FLOORS[near]}층 · ${floorUsage(near).ko} · 계단실`;
    }
    const lower = Math.floor(level);
    return `${FLOORS[lower]}층 ↔ ${FLOORS[lower + 1]}층 · 계단`;
  }

  getActionHint(d) {
    const p = this.player;
    switch (d.action) {
      case 'floorAmenity':
        return `✨ ${d.amenityName || '층별 컨시어지'} · 이용하기`;
      case 'roomDoor':
        return `301호 · ${
          this.room.target ? '문 닫기' : this.stay.canAccess('301') || p.zone === 'room' ? '문 열기' : '키카드 필요 (1F 체크인)'
        }`;
      case 'roomTV':
        return `스마트 TV (${this.room.tvMode.toUpperCase()}) · 채널/전원 전환`;
      case 'roomLight':
        return '객실 조명 · 분위기 전환';
      case 'roomCurtain':
        return `전동 커튼 · ${this.room.curtainTarget ? '닫기' : '열기'}`;
      case 'roomShower':
        return `레인 샤워기 · ${this.room.showerOn ? '잠그기' : '물 틀기'}`;
      case 'roomBed':
        return '킹사이즈 침대 · 휴식하기';
      case 'roomArmchair':
        return '라운지 암체어 · 시티뷰 감상 🪑';
      case 'roomDeskWork':
        return `워크 데스크 (${this.room.workLaptopOn ? '켜짐' : '대기'}) · 노트북 사용 💻`;
      case 'roomCoffee':
        return '에스프레소 머신 · 커피 추출 ☕';
      case 'roomMinibar':
        return `미니바 냉장고 · ${this.room.minibarTarget ? '문 닫기' : '음료 꺼내기 🥂'}`;
      case 'roomSafe':
        return `디지털 금고 · ${this.room.safeTarget ? '잠그기 🔒' : '열기 🔐'}`;
      case 'roomWardrobe':
        return `옷장 · ${this.room.wearingRobe ? '외출복 환복 👔' : '배스로브 착용 🥼'}`;
      case 'roomThermostat':
        return `온도조절기 (${this.room.acMode.temp}°C · ${this.room.acMode.mode}) 🌡️`;
      case 'roomAudio':
        return `블루투스 스피커 (${this.room.audioTrack.label}) 🎵`;
      case 'roomMirror':
        return `욕실 터치 거울 · 조명 ${this.room.mirrorLit ? '끄기' : '켜기'} 🪞`;
      case 'roomToilet':
        return '스마트 비데 · 물내림 & UV 살균 🚽';
      case 'roomPhone':
        return '컨시어지 직통 전화 · 서비스 요청 ☎️';
      case 'roomDiffuser':
        return `아로마 디퓨저 (${this.room.diffuserScent.label}) 🌿`;
      case 'roomSuitcase':
        return `여행용 캐리어 · ${this.room.suitcaseTarget ? '닫기' : '열기'} 🧳`;
      case 'roomPrivacy':
        return `객실 사인 (${this.room.privacyMode.label}) 전환 🔔`;
      case 'roomServiceOrder':
        return '컨시어지 태블릿 · 룸서비스 로봇 주문 🤖';
      case 'roomFood':
        return `룸서비스 (${this.room.foodItem}) · 식사하기 ☕🥐`;
      case 'poolSwim':
        return `인피니티 풀 · ${this.pool.inPool(p.x, p.z) ? '데크로 나오기' : '입수하기 🏊'}`;
      case 'poolJacuzzi':
        return `온수 자쿠지 · ${this.pool.inJacuzzi(p.x, p.z) ? '버블 전환' : '입수하기 ♨️'}`;
      case 'poolLight':
        return `풀 컨트롤 (${this.pool.lightMode.label}) · 조명/분수 전환 ✨`;
      case 'poolSunbed':
        return '선베드 / 카바나 · 휴식하기 🏖️';
      case 'poolBar':
        return '스카이 풀 바 · 칵테일/음료 주문 🍹';
      case 'poolTelescope':
        return `🔭 전망 망원경 · ${this.telescopeZoom ? '기본 시야 복귀' : '파노라마 줌 관측'}`;
      case 'poolSwimmer':
        return `${d.swimmerName} (${d.statusLabel || '수영 중'}) · 대화하기 🏊`;
      case 'cafeOrder':
        return this.holdingCoffee
          ? `☕ [${this.stay.lastCafeItem || '커피'}] 마시기`
          : `${d.cafeLabel || 'Grand Café'} · 커피 & 베이커리 주문 ☕`;
      case 'escalatorStop':
        return `🚨 비상정지 스위치 · ${this.escalators.stopped ? '재가동' : '정지'}`;
      case 'cafeSit':
        return `${d.cafeLabel || '카페 테이블'} · 착석하기 ☕`;
      case 'loungeSit':
        return `${d.loungeLabel || '라운지 소파'} · 휴식하기 🛋️`;
      case 'parkingCar':
        return `${d.carModel || d.carName || '주차 차량'} (${d.bayLabel || d.floorLabel || '주차장'}) · 스마트키 확인 🚗`;
      case 'otherRoomDoor': {
        const isOpen = this.world?.isRoomOpen?.(d.room);
        const assigned = this.stay.canAccess(d.room);
        if (assigned) {
          return `🔑 ${d.room}호 · 내 배정 객실 ${isOpen ? '닫기 / 복도 이동 🚪' : '키카드로 열기'}`;
        }
        if (isOpen) {
          return `🚪 ${d.room}호 · 문 닫기`;
        }
        return `🔒 ${d.room}호 · 체크인 필요 (${this.stay.keycard ? `배정 객실: ${this.stay.keycard.room}호` : '1층 리셉션 체크인'})`;
      }
      case 'suiteExit':
        return `${d.room}호 · 복도로 나가기 🚪`;
      case 'suiteAmenity':
        return d.label || `${d.room}호 스위트 체험 ✨`;
      case 'hotelLounge':
        return d.label || '이그제큐티브 클럽 라운지 이용 🥂';
      case 'staff':
        return `${d.staffName} · ${d.staffId.startsWith('reception-') ? (this.stay.keycard ? '객실 변경 · 체크인 🔑' : '체크인 · 객실 선택 🔑') : '대화하기'}`;
      case 'npc':
        return `${d.npcName} (${this.npcs.statusLabel(this.npcs.getNPC(d.npcId) || {})}) · 대화하기`;
      case 'robot':
        return `${d.robotName} (${this.robot.statusLabel()}) · 상호작용`;
      case 'stairDoor':
        return `${FLOORS[d.floorIndex]}층 계단 문 · ${this.stairs.doors[d.floorIndex].target ? '닫기' : '열기'}`;
      case 'automaticDoor':
        return '자동 슬라이딩 도어 · 접근 시 자동 개폐 🚪';
      case 'hall':
        return `${FLOORS[d.floorIndex]}층 ${d.direction === 1 ? '▲ 상행' : '▼ 하행'} 호출`;
      case 'car':
        return `${d.accessible ? '♿ ' : ''}${FLOORS[d.floorIndex]}층 ${this.controller.car.has(d.floorIndex) ? '선택 취소' : '선택'}`;
      case 'tenKey': {
        const k = d.key;
        const desc =
          k === 'B'
            ? '지하(B1~B5) 접두키'
            : k === 'ENT'
              ? '입력 확정'
              : k === 'CLR'
                ? '초기화 / 호출 취소'
                : k === '0'
                  ? '10층 선택'
                  : k === '1'
                    ? '1층 (1→0: 10층)'
                    : `${k}층 선택/취소`;
        return `🔢 10키 [${k}] · ${desc}`;
      }
      case 'cabinAccessible': {
        const ctrl =
          d.mall || this.player.zone === 'mallCabin' || this.player.inMallDoorway?.()
            ? this.getMallController(d.carIndex)
            : this.controller;
        return `♿ 장애인용 조작반 · 배려 모드 (${ctrl?.accessibleMode ? '켜짐' : '꺼짐'})`;
      }
      case 'cabinLight':
        return `💡 무드 조명 (${this.controller.cabinLightMode.label})`;
      case 'cabinFan':
        return `🌀 청정 환기 (${this.controller.cabinFanMode.label})`;
      case 'cabinMusic':
        return `🎵 라운지 오디오 (${this.controller.cabinMusicTrack.label})`;
      case 'cabinIntercom':
        return '🎙️ 컨시어지 인터폰 통화';
      case 'cabinVip':
        return `★ VIP 직통 운행 (${this.controller.vipMode ? '켜짐' : '꺼짐'})`;
      case 'cabinMirror':
        return '🪞 엘리베이터 거울 확인';
      case 'mallHall': {
        const mcCode = d.floorIndex < 5 ? FLOORS[d.floorIndex] : mallFloorMeta(d.floorIndex).mallCode;
        const unitLabel = d.carIndex === 1 ? 'B호기' : 'A호기';
        return `🛍️ 몰 ${unitLabel} · ${mcCode} ${d.direction === 1 ? '▲ 상행' : '▼ 하행'} 호출`;
      }
      case 'mallCar': {
        const mcCode = d.floorIndex < 5 ? FLOORS[d.floorIndex] : mallFloorMeta(d.floorIndex).mallCode;
        const mc = this.getMallController(d.carIndex);
        const unitLabel = d.carIndex === 1 ? 'B호기' : 'A호기';
        return `🛍️ 몰 ${unitLabel} ${mcCode} ${mc?.car?.has(d.floorIndex) ? '선택 취소' : '선택'}`;
      }
      case 'mallOpen':
        return `🛍️ 몰 ${d.carIndex === 1 ? 'B호기' : 'A호기'} 문 열림`;
      case 'mallClose':
        return `🛍️ 몰 ${d.carIndex === 1 ? 'B호기' : 'A호기'} 문 닫힘`;
      case 'mallAlarm':
        return `🛍️ 몰 ${d.carIndex === 1 ? 'B호기' : 'A호기'} 비상 호출`;
      case 'mallPerson':
        return `💬 ${d.personName || '몰 방문객'} (${d.roleLabel || '게스트'}) · 대화하기`;
      case 'mallCinemaTicket':
        return '🎟️ 영화 예매 무인 발권 키오스크 · QR 티켓 발권';
      case 'mallCinemaSnack':
        return '🍿 매점 셀프 오더 키오스크 · 팝콘/음료 콤보 구매';
      case 'mallCinemaGate':
        return this.stay?.cinemaGateOpen
          ? '✅ IMAX 상영관 검표 완료 · 입장 가능'
          : this.stay?.cinemaTicket
            ? `🎟️ QR 티켓 스캔 검표 · 상영관 입장 (${this.stay.cinemaTicket.seat})`
            : '🚫 스마트 검표 게이트 (무인 키오스크 티켓 발권 필요)';
      case 'mallCinemaScreen':
      case 'mallCinemaSeat':
      case 'mallSpiralSlide':
      case 'mallKineticShow':
      case 'mallFountainShow':
      case 'mallPiano':
      case 'mallPhotoBooth':
      case 'mallDjBooth':
      case 'mallLibrarySeat':
      case 'mallBowling':
      case 'mallArcade':
      case 'mallRhythmFloor':
      case 'mallTeamLab':
      case 'mallRobotDog':
      case 'mallSushiBelt':
      case 'mallTeppanyaki':
      case 'mallMatchaCone':
      case 'mallCinemaSwitch':
      case 'mallCampfire':
      case 'mallWishingWell':
      case 'mallSupercarDrive':
      case 'mallLedStep':
      case 'mallDiningSeat':
      case 'mallWaterfall':
      case 'mallLibrary':
      case 'mallCafe':
      case 'mallShop':
      case 'mallSkybridge':
      case 'mallFood':
      case 'mallForest':
      case 'mallMediaWall':
      case 'mallParking':
      case 'mallConcierge':
        return `✨ ${d.label || '그랜드 아트리움 몰'} · 즐기기`;
      default:
        return `${d.accessible ? '♿ ' : d.tenKey ? '🔢 ' : ''}${{ open: '문 열림', close: '문 닫힘', alarm: '비상 호출' }[d.action] || '상호작용'}`;
    }
  }

  updateHUD() {
    const p = this.player;
    const c = this.controller;
    const mc = this.getMallController();
    const carLabel = p.activeMallCar === 'B' ? 'B호기' : 'A호기';
    const inMall = p.zone === 'mallCabin' || p.x <= -12.0;
    const mcCode = mc ? (mc.floor < 5 ? FLOORS[mc.floor] : mallFloorMeta(mc.floor).mallCode) : 'M1F';
    const pMallCode = p.floor < 5 ? FLOORS[p.floor] : mallFloorMeta(p.floor).mallCode;
    const locText =
      p.zone === 'cabin'
        ? `호텔 엘리베이터 안 · ${FLOORS[c.floor]}층${c.state === 'moving' ? ' 이동 중' : ''}`
        : p.zone === 'mallCabin'
          ? `몰 전망 엘리베이터 ${carLabel} 안 · ${mcCode}${mc.state === 'moving' ? ' 이동 중' : ''}`
          : p.zone === 'room'
            ? `3층 · 301호 객실${this.room.wearingRobe ? ' (호텔 가운 🥼)' : ''}${this.room.privacyMode.id === 'dnd' ? ' · 🔕 DND' : this.room.privacyMode.id === 'makeup' ? ' · 🧹 정비요청' : ''}`
            : p.zone === 'pool'
              ? this.pool.inPool(p.x, p.z)
                ? '10층 · 루프탑 인피니티 풀 (수영 중 🏊)'
                : this.pool.inJacuzzi(p.x, p.z)
                  ? '10층 · 루프탑 온수 자쿠지 스파 ♨️'
                  : '10층 · 루프탑 인피니티 풀 & 스카이 바'
              : p.zone === 'escalator'
                ? `${FLOORS[p.floor]}층 · 에스컬레이터`
                : p.zone === 'stairs'
                  ? this.stairLocation()
                  : (() => {
                      const loc = this.world.location(p);
                      if (inMall) {
                        return loc.startsWith(pMallCode) || loc.startsWith('그랜드 몰') ? loc : `${pMallCode} · ${loc}`;
                      }
                      const prefix = `${FLOORS[p.floor]}층`;
                      return loc.startsWith(prefix) ? loc : `${prefix} · ${loc}`;
                    })();
    $('player-location').textContent = locText;

    const hudLift = inMall && mc ? mc : c;
    const hudLiftName = inMall && mc ? (mc === this.mallControllerB ? '몰 B호기' : '몰 A호기') : '엘리베이터';
    const hudFloorCode = inMall && mc ? mcCode : `${FLOORS[hudLift.floor]}층`;
    $('game-lift-state').textContent = `${hudLiftName} ${hudFloorCode} · ${
      hudLift.state === 'moving' ? (hudLift.direction > 0 ? '올라가는 중' : '내려가는 중') : hudLift.door > 0 ? '문 열림' : '대기'
    }`;

    if ($('vip-tier-badge')) {
      $('vip-tier-badge').textContent = `${this.stay.vipTier.badge} · ${this.stay.points} PTS · 🪙 ${this.stay.coins} · ⚡${this.stay.energy}%`;
    }
    if ($('vip-quest-tracker')) {
      const qs = this.stay.getQuestStatus?.();
      if (qs) {
        $('vip-quest-tracker').textContent =
          qs.doneCount >= qs.totalCount
            ? `👑 전 퀘스트 마스터 달성! (${qs.doneCount}/${qs.totalCount})`
            : `🎯 미션 (${qs.doneCount}/${qs.totalCount}): ${qs.activeQuest?.title || ''}`;
      }
    }

    const now = performance.now();
    if (this.toastUntil && now >= this.toastUntil) {
      this.toastUntil = 0;
      if ($('game-toast')) $('game-toast').hidden = true;
    }

    if (now - (this.lastMinimapAt || 0) > 220) {
      this.lastMinimapAt = now;
      this.renderMinimap();
    }

    const guideBtn = $('guide-button');
    if (guideBtn) {
      const status = this.stay.getChecklistStatus();
      guideBtn.textContent = `투어 가이드 · ${status.doneCount}/${status.totalCount}`;
    }

    for (const id of ['start-hotel-exp', 'hud-hotel-exp']) {
      const el = $(id);
      if (el) {
        el.classList?.toggle('active', !inMall);
        el.setAttribute?.('aria-pressed', String(!inMall));
      }
    }
    for (const id of ['start-mall-exp', 'hud-mall-exp']) {
      const el = $(id);
      if (el) {
        el.classList?.toggle('active', inMall);
        el.setAttribute?.('aria-pressed', String(inMall));
      }
    }
    if ($('experience-heading')) {
      $('experience-heading').textContent = inMall ? '그랜드 아트리움 몰 체험' : '그랜드 호텔 체험';
    }

    const ndc =
      document.pointerLockElement === this.view.canvas || this.isTouch
        ? { x: 0, y: 0 }
        : this.cursor;
    const hit = this.view.getInteraction(ndc, this.getInteractionMaxDistance());
    this.currentHit = hit;
    this.view.canvas.style.cursor = hit ? 'pointer' : this.dragging ? 'grabbing' : 'crosshair';
    $('game-crosshair')?.classList.toggle('targeted', !!hit);
    $('game-target')?.classList.toggle('actionable', !!hit);

    if (performance.now() < (this.messageUntil || 0)) return;

    let text;
    if (hit) {
      text = this.getActionHint(hit.userData);
    } else if (p.inDoorway() || p.inMallDoorway()) {
      text = '출입문 감지선 · 안쪽이나 승강장으로 한 걸음 이동하세요';
    } else if (p.zone === 'cabin') {
      text =
        c.state === 'moving'
          ? `${FLOORS[c.target ?? c.floor]}층으로 이동 중`
          : '층 버튼 · 10키 패드 · 편의 버튼을 클릭하세요';
    } else if (p.zone === 'mallCabin') {
      text =
        mc?.state === 'moving'
          ? `몰 ${mc.floor < 5 ? FLOORS[mc.floor] : mallFloorMeta(mc.floor).mallCode}(으)로 이동 중`
          : '몰 전망 엘리베이터 · 내부 층 버튼을 클릭하세요 (B5~M5F 영화관)';
    } else if (p.zone === 'room') {
      text = '301호 스위트 · 객실 내 가구와 스마트 기기를 클릭해 이용하세요';
    } else if (p.zone === 'pool') {
      text = this.pool.inPool(p.x, p.z)
        ? '🏊 수영 중 · 사다리나 수면을 클릭하면 데크로 나옵니다'
        : '10F 루프탑 풀 & 스카이 바 · 시설을 클릭해 이용하세요';
    } else if (p.zone === 'escalator') {
      text = '에스컬레이터 자동 이동 중';
    } else if (p.zone === 'stairs') {
      text = '계단실 · WASD로 층간 이동';
    } else if (p.zone === 'ramp') {
      text = '차량 경사로 · WASD로 주차 층간 이동';
    } else {
      text = '대상을 바라보고 클릭 또는 [E] 키로 상호작용';
    }
    $('game-target').textContent = text;
  }

  renderMinimap() {
    const p = this.player;
    const c = this.controller;
    const mc = this.getMallController();
    const mcA = this.mallController;
    const mcB = this.mallControllerB;
    const inMall = p.zone === 'mallCabin' || p.x <= -14.0;
    const f = p.zone === 'cabin' ? c.floor : p.zone === 'mallCabin' ? mc.floor : p.floor;
    if ($('minimap-caption')) {
      if (inMall && f <= MALL_MAX_FLOOR) {
        const mMeta = mallFloorMeta(f, FLOORS[f]);
        const shortMallMap = {
          5: 'M1F · 아트리움',
          7: 'M2F · 별마당',
          9: 'M3F · 테크/브리지',
          11: 'M4F · 고메/포레스트',
          13: 'M5F · IMAX 시네마',
        };
        $('minimap-caption').textContent = shortMallMap[f] || `${mMeta.mallCode} · 몰 주차장`;
      } else {
        const hotelUsage = f === 14 ? '루프탑 풀' : floorUsage(f).ko;
        $('minimap-caption').textContent = `${FLOORS[f]}F · ${hotelUsage} RADAR`;
      }
    }
    const canvas = $('game-minimap');
    const ctx = canvas?.getContext?.('2d');
    if (!ctx?.fillRect || !ctx?.arc) return;

    const W = canvas.width || 144;
    const H = canvas.height || 144;
    ctx.clearRect?.(0, 0, W, H);
    ctx.fillStyle = '#0b141a';
    ctx.fillRect(0, 0, W, H);

    // Coordinate transform: Mall radar covers x ∈ [-52..-10], Hotel radar covers x ∈ [-14..12]
    const mapX = inMall ? (wx) => 12 + (wx + 51) * 2.9 : (wx) => W / 2 - wx * 4.6;
    const mapZ = inMall ? (wz) => 12 + (wz - 3) * 3.1 : (wz) => 22 + wz * 3.8;

    // 1. Floor zone background
    ctx.strokeStyle = '#284556';
    ctx.lineWidth = 1.5;
    if (inMall) {
      ctx.fillStyle = f < 5 ? '#151f26' : '#142a33';
      ctx.fillRect(mapX(-50), mapZ(4), 36 * 2.9, 32 * 3.1);
      ctx.strokeRect(mapX(-50), mapZ(4), 36 * 2.9, 32 * 3.1);
      // Wide Central Atrium Void (M2F=7, M3F=9, M4F=11) or Twin Lightwells North of Escalators (M5F Cinema=13)
      if (f === 7 || f === 9 || f === 11) {
        ctx.fillStyle = '#0b141a';
        ctx.fillRect(mapX(-40), mapZ(12.8), 18 * 2.9, 14.4 * 3.1);
        ctx.strokeRect(mapX(-40), mapZ(12.8), 18 * 2.9, 14.4 * 3.1);
      } else if (f === 13) {
        ctx.fillStyle = '#2a1622';
        ctx.fillRect(mapX(-50), mapZ(13), 10.5 * 2.9, 22 * 3.1);
        ctx.fillStyle = '#1b412e';
        ctx.fillRect(mapX(-32), mapZ(26), 17 * 2.9, 9 * 3.1);
        ctx.fillStyle = '#0b141a';
        ctx.fillRect(mapX(-34.6), mapZ(13.2), 3.4 * 2.9, 3.0 * 3.1);
        ctx.fillRect(mapX(-25.6), mapZ(13.2), 3.4 * 2.9, 3.0 * 3.1);
      } else if (f === 5) {
        // M1F Open Lobby Link, Waterfall & Flush West-Wall Starfield Library
        ctx.fillStyle = '#295763';
        ctx.fillRect(mapX(-14.2), mapZ(10.2), 4.2 * 2.9, 11.6 * 3.1);
        ctx.fillStyle = '#2a6b84';
        ctx.fillRect(mapX(-22.9), mapZ(30.3), 8.0 * 2.9, 3.8 * 3.1);
        ctx.fillStyle = '#735035';
        ctx.fillRect(mapX(-49.8), mapZ(13.7), 2.1 * 2.9, 12.6 * 3.1);
      }
      // Long Direct Central Atrium Escalator Core
      ctx.fillStyle = '#244f5c';
      ctx.fillRect(mapX(-40.0), mapZ(17.2), 18.0 * 2.9, 7.4 * 3.1);
      // Independent Dual Mall Panoramic Elevators (Car A & Car B) in North-Central Atrium Promenade
      ctx.fillStyle = mcA?.floor === f ? '#d4b26f' : '#2a3e4a';
      ctx.fillRect(mapX(MALL_LIFT_X - 1.18), mapZ(MALL_LIFT_Z - 1.06), 2.36 * 2.9, 2.18 * 3.1);
      ctx.fillStyle = mcB?.floor === f ? '#d4b26f' : '#2a3e4a';
      ctx.fillRect(mapX(MALL_LIFT_2_X - 1.18), mapZ(MALL_LIFT_Z - 1.06), 2.36 * 2.9, 2.18 * 3.1);
      // Mall Crowd dots on active floor
      for (const mp of this.view?.mallScene?.mallPeople ?? []) {
        if (mp.floor === f) {
          ctx.fillStyle = '#ffbe6b';
          ctx.beginPath();
          ctx.arc(mapX(mp.x), mapZ(mp.z), 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (f === 5) {
      // 1F Grand Lobby
      ctx.fillStyle = '#142630';
      ctx.fillRect(mapX(11.6), mapZ(1.2), 23.2 * 4.6, 25 * 3.8);
      ctx.strokeRect(mapX(11.6), mapZ(1.2), 23.2 * 4.6, 25 * 3.8);
      // Reception & Grand Cafe
      ctx.fillStyle = '#2e4957';
      ctx.fillRect(mapX(-2.5), mapZ(20.8), 6.2 * 4.6, 1.2 * 3.8);
      ctx.fillStyle = '#3b5848';
      ctx.fillRect(mapX(9.2), mapZ(14.5), 4.0 * 4.6, 3.2 * 3.8);
    } else if (f === 14) {
      // 10F Rooftop Pool
      ctx.fillStyle = '#132836';
      ctx.fillRect(mapX(10.5), mapZ(1.2), 21 * 4.6, 24 * 3.8);
      ctx.fillStyle = '#1c5d78';
      ctx.fillRect(mapX(5.8), mapZ(14.2), 11.6 * 4.6, 8.2 * 3.8);
    } else if (f < 5) {
      // B5-B1 Parking
      ctx.fillStyle = '#161e24';
      ctx.fillRect(mapX(10.5), mapZ(1.2), 24 * 4.6, 26 * 3.8);
    } else {
      // Guest floor corridor
      ctx.fillStyle = '#162832';
      ctx.fillRect(mapX(2.45), mapZ(1.2), 4.9 * 4.6, 2.7 * 3.8);
      if (f === 7) {
        // Room 301
        ctx.fillStyle = '#1f3b34';
        ctx.fillRect(mapX(2.28), mapZ(4.05), 4.56 * 4.6, 9.6 * 3.8);
        ctx.strokeRect(mapX(2.28), mapZ(4.05), 4.56 * 4.6, 9.6 * 3.8);
      }
    }

    if (!inMall) {
      // 2. Elevator shaft & cabin
      ctx.fillStyle = c.floor === f ? '#d4b26f' : '#2a3e4a';
      ctx.fillRect(mapX(0.95), mapZ(-0.9), 1.9 * 4.6, 1.8 * 3.8);

      // 3. Escalator & Stairwell wings
      ctx.fillStyle = '#25424c';
      ctx.fillRect(mapX(-2.5), mapZ(0.2), 3.2 * 4.6, 2.8 * 3.8);
      ctx.fillRect(mapX(4.5), mapZ(-0.8), 2.1 * 4.6, 3.8 * 3.8);

      // 4. Floor Amenity Station marker
      const ax = f === 13 ? -1.76 : f >= 6 && f <= 12 ? 0 : -2.45;
      const az = f >= 6 && f <= 13 ? 3.55 : 1.42;
      ctx.fillStyle = '#f5d076';
      ctx.beginPath();
      ctx.arc(mapX(ax), mapZ(az), 3, 0, Math.PI * 2);
      ctx.fill();

      // 5. NPCs on this floor
      for (const npc of this.npcs?.npcs ?? []) {
        const nf = npc.zone === 'cabin' ? c.floor : npc.floor;
        if (nf === f) {
          ctx.fillStyle = '#70d6ff';
          ctx.beginPath();
          ctx.arc(mapX(npc.x), mapZ(npc.z), 2.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 6. DELI Service Robot
      if (this.robot) {
        const rf = this.robot.zone === 'cabin' ? c.floor : this.robot.floor;
        if (rf === f) {
          ctx.fillStyle = '#7ef7e1';
          ctx.beginPath();
          ctx.arc(mapX(this.robot.x), mapZ(this.robot.z), 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 6.5. Remote Multiplayer Participants on active floor & wing
    for (const rp of this.remotePlayers?.values?.() ?? []) {
      if (!rp || rp.zone === 'room') continue;
      const rf =
        rp.zone === 'cabin'
          ? c.floor
          : rp.zone === 'mallCabin'
            ? (rp.activeMallCar === 'B' ? mcB?.floor : mcA?.floor) ?? rp.floor
            : rp.floor;
      const rpInMall = rp.zone === 'mallCabin' || (rp.x ?? 0) <= -14.0;
      if (rf === f && rpInMall === inMall) {
        ctx.fillStyle = rp.connected === false ? '#ff9f7f' : '#4ee6ff';
        ctx.beginPath();
        ctx.arc(mapX(rp.x), mapZ(rp.z), 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    // 7. Player position & FOV cone
    const px = Math.max(6, Math.min(W - 6, mapX(p.x)));
    const pz = Math.max(6, Math.min(H - 6, mapZ(p.z)));
    const dirX = -Math.sin(p.yaw);
    const dirZ = -Math.cos(p.yaw);
    const screenAngle = inMall ? Math.atan2(dirZ * 3.1, dirX * 2.9) : Math.atan2(dirZ * 3.8, -dirX * 4.6);

    ctx.fillStyle = 'rgba(118, 232, 199, 0.24)';
    ctx.beginPath();
    ctx.moveTo(px, pz);
    ctx.arc(px, pz, 16, screenAngle - 0.52, screenAngle + 0.52);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#56f0c8';
    ctx.beginPath();
    ctx.arc(px, pz, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
}
