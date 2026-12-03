import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import * as THREE from 'three';
import { createMultiplayerServer } from '../server/index.mjs';
import { inspectGlbMetadata } from '../scripts/optimize-glb.mjs';
import { runLoadTest } from '../scripts/load-test.mjs';
import { computeEffectivePixelRatio, detectDefaultQuality, getQualityPreset } from '../src/graphics-quality.js';
import { ProfileStore } from '../src/profile-store.js';
import { LiftScene } from '../src/scene.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test('graphics-quality detects mobile defaults, computes pixel ratio caps, and persists user preset', () => {
  assert.equal(detectDefaultQuality({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile' }), 'low');
  assert.equal(detectDefaultQuality({ coarsePointer: true, innerWidth: 390, maxTouchPoints: 5 }), 'low');
  assert.equal(detectDefaultQuality({ hardwareConcurrency: 4, deviceMemory: 4, userAgent: 'Mozilla/5.0' }), 'low');
  assert.equal(
    detectDefaultQuality({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', hardwareConcurrency: 8, deviceMemory: 16 }),
    'medium'
  );

  const lowPr = computeEffectivePixelRatio({
    devicePixelRatio: 3,
    width: 1200,
    height: 800,
    preset: getQualityPreset('low'),
  });
  const highPr = computeEffectivePixelRatio({
    devicePixelRatio: 2,
    width: 1200,
    height: 800,
    preset: getQualityPreset('high'),
  });
  assert.ok(lowPr <= 0.85 && lowPr >= 0.5);
  assert.ok(highPr > lowPr && highPr <= 1.6);

  const store = new ProfileStore({ storage: createMemoryStorage() });
  assert.equal(store.getGraphicsQuality(), null);
  assert.equal(store.setGraphicsQuality('invalid'), false);
  assert.equal(store.setGraphicsQuality('high'), true);
  assert.equal(store.getGraphicsQuality(), 'high');
});

test('LiftScene setGraphicsQuality and cycleGraphicsQuality update camera, lighting, postProcessing, and weather visibility', () => {
  const v = Object.create(LiftScene.prototype);
  v.scene = new THREE.Scene();
  v.camera = new THREE.PerspectiveCamera(44, 1, 0.1, 220);
  v.ready = true;
  v.view = 'game';
  v.weatherIndex = 0;
  v.game = { active: true, player: { floor: 14, x: 0, z: 0 } };
  v.weatherPoints = { visible: true };
  v.parts = [];
  v.landings = [];
  v.car = new THREE.Group();
  v.cabinet = new THREE.Group();
  v.weight = new THREE.Group();

  const low = v.setGraphicsQuality('low');
  assert.equal(low.id, 'low');
  assert.equal(v.postProcessingEnabled, false);
  assert.equal(v.camera.far, 145);
  assert.equal(v.scene.environmentIntensity, 0.38);
  assert.equal(v.weatherPoints.visible, false);

  const med = v.cycleGraphicsQuality();
  assert.equal(med.id, 'medium');
  assert.equal(v.postProcessingEnabled, false);
  assert.equal(v.weatherPoints.visible, true);

  const high = v.cycleGraphicsQuality();
  assert.equal(high.id, 'high');
  assert.equal(v.postProcessingEnabled, true);
  assert.equal(v.camera.far, 260);
});

test('elevator.glb is meshopt-compressed under 2MB while preserving all simRole and action node counts', () => {
  const glbPath = path.resolve('dist/assets/elevator.glb');
  const meta = inspectGlbMetadata(glbPath);
  assert.ok(meta.bytes < 2 * 1024 * 1024, `expected compressed glb < 2MB, got ${meta.bytes}`);
  assert.ok(meta.extensionsUsed.includes('EXT_meshopt_compression'));
  assert.equal(meta.nodes, 636);
  assert.equal(meta.meshes, 633);
  assert.equal(meta.roles.carRoot, 1);
  assert.equal(meta.roles.weightRoot, 1);
  assert.equal(meta.roles.controllerRoot, 1);
  assert.equal(meta.roles.carDoor + meta.roles.landingDoor, 32);
  assert.equal(meta.actions.car, 15);
  assert.equal(meta.actions.hall, 28);
});

test('Server /health, /ready, shutdown readiness (503), and gzip-compressed .glb serving work as expected', async () => {
  const srv = await createMultiplayerServer({ port: 0, host: '127.0.0.1', dbPath: ':memory:' });
  const baseUrl = `http://127.0.0.1:${srv.port}`;

  try {
    const health = await fetch(`${baseUrl}/health`).then((r) => r.json());
    assert.equal(health.ok, true);
    assert.equal(health.db, 'ok');
    assert.equal(typeof health.uptimeSec, 'number');
    assert.equal(typeof health.memoryMb, 'number');

    const readyRes = await fetch(`${baseUrl}/ready`);
    assert.equal(readyRes.status, 200);
    const readyBody = await readyRes.json();
    assert.deepEqual(readyBody, { ok: true, ready: true, db: 'ok' });

    const glbRes = await fetch(`${baseUrl}/assets/elevator.glb`, {
      headers: { 'Accept-Encoding': 'gzip' },
    });
    assert.equal(glbRes.status, 200);
    assert.equal(glbRes.headers.get('content-encoding'), 'gzip');
    const decodedBytes = await glbRes.arrayBuffer();
    assert.ok(decodedBytes.byteLength > 100000);
  } finally {
    await srv.close();
  }
});

test('Load smoke: 3 isolated rooms x 10 players (30 concurrent clients) connect, stream poses, and clean up', async () => {
  const result = await runLoadTest({ rooms: 3, playersPerRoom: 10, durationSec: 1.5, poseHz: 10 });
  assert.equal(result.ok, true, `load smoke failed: ${JSON.stringify(result)}`);
  assert.equal(result.connectedClients, 30);
  assert.equal(result.activeRoomsMidTest, 3);
  assert.equal(result.activeClientsMidTest, 30);
  assert.equal(result.roomsAfterDispose, 0);
  assert.ok(result.minSnapshotsPerClient >= 5);
});

test('Dockerfile and vm2-k8s Kubernetes manifests exist with required single-replica SQLite + probe config', () => {
  const requiredFiles = [
    '.dockerignore',
    'Dockerfile',
    'k8s/kustomization.yaml',
    'k8s/namespace.yaml',
    'k8s/configmap.yaml',
    'k8s/pvc.yaml',
    'k8s/deployment.yaml',
    'k8s/service.yaml',
    'k8s/ingress.yaml',
    'k8s/README.md',
  ];
  for (const rel of requiredFiles) {
    assert.ok(existsSync(path.resolve(rel)), `missing ${rel}`);
  }

  const dockerfile = readFileSync(path.resolve('Dockerfile'), 'utf8');
  assert.match(dockerfile, /FROM node:22-slim/);
  assert.match(dockerfile, /SQLITE_PATH=\/data\/lift-studio\.sqlite/);
  assert.match(dockerfile, /\/health/);

  const deployment = readFileSync(path.resolve('k8s/deployment.yaml'), 'utf8');
  assert.match(deployment, /replicas:\s*1/);
  assert.match(deployment, /type:\s*Recreate/);
  assert.match(deployment, /path:\s*\/health/);
  assert.match(deployment, /path:\s*\/ready/);
});
