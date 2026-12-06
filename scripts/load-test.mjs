import { Client } from '@colyseus/sdk';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { createMultiplayerServer } from '../server/index.mjs';

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p));
  return Number(sorted[idx].toFixed(2));
}

function toWsUrl(httpUrl) {
  return httpUrl.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
}

function parseCliArgs(argv) {
  const opts = {
    rooms: 5,
    playersPerRoom: 10,
    durationSec: 6,
    poseHz: 10,
    url: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--rooms' && next) {
      opts.rooms = Math.max(1, Number(next) || 5);
      i++;
    } else if (arg === '--players-per-room' && next) {
      opts.playersPerRoom = Math.min(10, Math.max(1, Number(next) || 10));
      i++;
    } else if (arg === '--duration-sec' && next) {
      opts.durationSec = Math.max(1, Number(next) || 6);
      i++;
    } else if (arg === '--pose-hz' && next) {
      opts.poseHz = Math.min(30, Math.max(1, Number(next) || 10));
      i++;
    } else if (arg === '--url' && next) {
      opts.url = next.replace(/\/$/, '');
      i++;
    }
  }
  return opts;
}

/**
 * Run concurrent multi-room Colyseus load verification against either a target URL
 * or an ephemeral in-memory server instance.
 */
export async function runLoadTest({
  rooms = 5,
  playersPerRoom = 10,
  durationSec = 6,
  poseHz = 10,
  url = null,
} = {}) {
  const safeRooms = Math.max(1, Number(rooms) || 5);
  const safePerRoom = Math.min(10, Math.max(1, Number(playersPerRoom) || 10));
  const safeDurationMs = Math.max(500, (Number(durationSec) || 6) * 1000);
  const safePoseIntervalMs = Math.round(1000 / Math.min(30, Math.max(1, Number(poseHz) || 10)));
  const targetClients = safeRooms * safePerRoom;

  const ownedServer = url ? null : await createMultiplayerServer({ port: 0, host: '127.0.0.1', dbPath: ':memory:' });
  const httpBase = url || `http://127.0.0.1:${ownedServer.port}`;
  const wsBase = toWsUrl(httpBase);

  const histogram = monitorEventLoopDelay({ resolution: 20 });
  histogram.enable();

  const connections = [];
  const joinLatencies = [];
  const errors = [];
  let cmdSeq = 0;

  try {
    for (let r = 0; r < safeRooms; r++) {
      const hostStart = performance.now();
      const hostClient = new Client(wsBase);
      const hostRoom = await hostClient.create('lift', {
        private: true,
        avatarPreset: r % 8,
      });
      joinLatencies.push(performance.now() - hostStart);

      const attachRecord = (room, roomSlot, seatIndex) => {
        const rec = {
          room,
          roomSlot,
          seatIndex,
          snapshots: 0,
          welcome: false,
          phase: seatIndex * 0.6 + roomSlot,
        };
        room.onMessage('welcome', () => {
          rec.welcome = true;
          rec.snapshots++;
        });
        room.onMessage('state', () => {
          rec.snapshots++;
        });
        for (const type of ['poses', 'playerJoined', 'playerUpdated', 'playerRemoved', 'commEvent', 'cmdResult', 'notice', 'tourRally', 'hostChanged']) {
          room.onMessage(type, () => {});
        }
        room.onError((code, message) => {
          errors.push(`room=${roomSlot} seat=${seatIndex} code=${code} ${message || ''}`.trim());
        });
        connections.push(rec);
      };

      attachRecord(hostRoom, r, 0);

      const joinPromises = [];
      for (let s = 1; s < safePerRoom; s++) {
        joinPromises.push(
          (async () => {
            const t0 = performance.now();
            const client = new Client(wsBase);
            const joined = await client.joinById(hostRoom.roomId, {
              avatarPreset: (r + s) % 8,
            });
            joinLatencies.push(performance.now() - t0);
            attachRecord(joined, r, s);
          })().catch((err) => {
            errors.push(`join room=${r} seat=${s}: ${err?.message || err}`);
          })
        );
      }
      await Promise.all(joinPromises);
    }

    const startTime = Date.now();
    let tick = 0;
    const poseTimer = setInterval(() => {
      tick++;
      for (const rec of connections) {
        const t = rec.phase + tick * 0.12;
        try {
          rec.room.send('pose', {
            floor: 5,
            zone: 'lobby',
            x: Number((Math.cos(t) * 6).toFixed(2)),
            y: 0,
            z: Number((4 + Math.sin(t) * 5).toFixed(2)),
            yaw: Number((t % Math.PI).toFixed(2)),
            pitch: 0,
            moving: true,
          });
          if (tick % 20 === 0 && rec.seatIndex === 0) {
            rec.room.send('cmd', {
              reqId: `lt_${++cmdSeq}`,
              cmd: { type: 'callHall', lift: 'hotel', floor: 5 + (tick % 5), direction: 1 },
            });
            rec.room.send(tick % 40 === 0 ? 'emote' : 'phrase', { id: tick % 40 === 0 ? 'wave' : 'greet_hello' });
          }
        } catch (err) {
          errors.push(`send room=${rec.roomSlot} seat=${rec.seatIndex}: ${err?.message || err}`);
        }
      }
    }, safePoseIntervalMs);

    await new Promise((resolve) => setTimeout(resolve, safeDurationMs));
    clearInterval(poseTimer);

    const healthMid = await fetch(`${httpBase}/health`).then((r) => r.json());
    const readyMid = await fetch(`${httpBase}/ready`).then((r) => r.json());

    await Promise.all(
      connections.map((c) =>
        Promise.resolve(c.room.leave()).catch((err) => {
          errors.push(`leave room=${c.roomSlot} seat=${c.seatIndex}: ${err?.message || err}`);
        })
      )
    );

    let roomsAfterDispose = -1;
    const disposeDeadline = Date.now() + 3000;
    while (Date.now() < disposeDeadline) {
      const h = await fetch(`${httpBase}/health`).then((r) => r.json());
      roomsAfterDispose = h.rooms;
      if (roomsAfterDispose === 0) break;
      await new Promise((resolve) => setTimeout(resolve, 60));
    }

    joinLatencies.sort((a, b) => a - b);
    const snapshotCounts = connections.map((c) => c.snapshots);
    const totalSnapshots = snapshotCounts.reduce((a, b) => a + b, 0);
    const minSnapshotsPerClient = snapshotCounts.length ? Math.min(...snapshotCounts) : 0;
    const mem = process.memoryUsage();
    const avgLatency =
      joinLatencies.length > 0
        ? Number((joinLatencies.reduce((a, b) => a + b, 0) / joinLatencies.length).toFixed(2))
        : 0;

    return {
      ok:
        connections.length === targetClients &&
        minSnapshotsPerClient > 0 &&
        errors.length === 0 &&
        Boolean(healthMid.ok) &&
        Boolean(readyMid.ready),
      rooms: safeRooms,
      playersPerRoom: safePerRoom,
      targetClients,
      connectedClients: connections.length,
      durationMs: Date.now() - startTime,
      poseHz: Math.round(1000 / safePoseIntervalMs),
      activeRoomsMidTest: healthMid.rooms,
      activeClientsMidTest: healthMid.clients,
      roomsAfterDispose,
      totalSnapshots,
      minSnapshotsPerClient,
      joinLatencyMs: {
        avg: avgLatency,
        p95: percentile(joinLatencies, 0.95),
        max: joinLatencies.length ? Number(joinLatencies[joinLatencies.length - 1].toFixed(2)) : 0,
      },
      eventLoopDelayP95Ms: Number((histogram.percentile(95) / 1e6).toFixed(2)),
      rssMb: Math.round(mem.rss / (1024 * 1024)),
      heapUsedMb: Math.round(mem.heapUsed / (1024 * 1024)),
      errors,
    };
  } finally {
    histogram.disable();
    if (ownedServer) {
      await ownedServer.close();
    }
  }
}

if (import.meta.main || process.argv[1] === import.meta.filename) {
  const opts = parseCliArgs(process.argv.slice(2));
  const summary = await runLoadTest(opts);
  console.log(JSON.stringify(summary, null, 2));
  if (!summary.ok) {
    process.exitCode = 1;
  }
}
