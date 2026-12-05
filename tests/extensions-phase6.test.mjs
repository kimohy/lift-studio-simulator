import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { Client } from '@colyseus/sdk';
import { createMultiplayerServer } from '../server/index.mjs';
import { MultiplayerClient } from '../src/net/multiplayer-client.js';
import { AVATAR_PRESETS, getAvatarPreset, normalizeAvatarPreset } from '../src/shared/avatar-presets.js';
import { TOUR_SPOTS, getTourSpot } from '../src/shared/phrases.js';

function waitFor(predicate, timeoutMs = 6000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const timer = setInterval(() => {
      try {
        const val = predicate();
        if (val) {
          clearInterval(timer);
          resolve(val);
        } else if (Date.now() - start > timeoutMs) {
          clearInterval(timer);
          reject(new Error('waitFor timeout'));
        }
      } catch (err) {
        clearInterval(timer);
        reject(err);
      }
    }, 25);
  });
}

test('GHCR workflow, vm2-k8s overlay, and deploy script exist with expected configuration', () => {
  const files = [
    '.github/workflows/docker-ghcr.yml',
    'k8s/overlays/vm2-k8s/kustomization.yaml',
    'k8s/overlays/vm2-k8s/patch-pvc.yaml',
    'k8s/overlays/vm2-k8s/patch-ingress.yaml',
    'k8s/overlays/vm2-k8s/patch-deployment.yaml',
    'k8s/scripts/deploy-vm2.sh',
  ];
  for (const rel of files) {
    assert.ok(existsSync(path.resolve(rel)), `missing ${rel}`);
  }

  const ghcr = readFileSync(path.resolve('.github/workflows/docker-ghcr.yml'), 'utf8');
  assert.match(ghcr, /ghcr\.io/);
  assert.match(ghcr, /node-version:\s*'22'/);
  assert.match(ghcr, /docker\/build-push-action@v6/);

  const deploySh = readFileSync(path.resolve('k8s/scripts/deploy-vm2.sh'), 'utf8');
  assert.match(deploySh, /kubectl apply -k/);
  assert.match(deploySh, /rollout status/);
});

test('Avatar presets expand to 12 and TOUR_SPOTS strictly allowlists preset destinations', () => {
  assert.equal(AVATAR_PRESETS.length, 12);
  assert.equal(normalizeAvatarPreset(11), 11);
  assert.equal(normalizeAvatarPreset(12), 0);
  assert.equal(getAvatarPreset(8).id, 'rooftop-resort');

  assert.equal(TOUR_SPOTS.length, 8);
  assert.equal(getTourSpot('rooftop-pool')?.floor, 14);
  assert.equal(getTourSpot('arbitrary-custom-spot'), null);
  assert.equal(getTourSpot(''), null);
});

test('Tour Host assignment, host-only tourRally cooldown, automatic transfer, and Admin API protection work cleanly', async (t) => {
  const srv = await createMultiplayerServer({
    port: 0,
    host: '127.0.0.1',
    dbPath: ':memory:',
    adminToken: 'secret-op-token',
  });
  const baseUrl = `http://127.0.0.1:${srv.port}`;
  const wsUrl = `ws://127.0.0.1:${srv.port}`;

  const ralliesA = [];
  const ralliesB = [];
  const mpA = new MultiplayerClient({ endpoint: wsUrl, onTourRally: (r) => ralliesA.push(r) });
  const mpB = new MultiplayerClient({ endpoint: wsUrl, onTourRally: (r) => ralliesB.push(r) });

  t.after(async () => {
    await mpA.leave({ silent: true }).catch(() => {});
    await mpB.leave({ silent: true }).catch(() => {});
    await srv.close();
  });

  // Unauthorized requests rejected when ADMIN_TOKEN is set
  const unauthRes = await fetch(`${baseUrl}/api/admin/overview`);
  assert.equal(unauthRes.status, 401);
  const wrongRes = await fetch(`${baseUrl}/api/admin/reports`, { headers: { 'X-Admin-Token': 'wrong' } });
  assert.equal(wrongRes.status, 401);

  const adminHtmlRes = await fetch(`${baseUrl}/admin`);
  assert.equal(adminHtmlRes.status, 200);
  const adminHtml = await adminHtmlRes.text();
  assert.match(adminHtml, /Lift Studio/);

  await mpA.quickJoin(8);
  await waitFor(() => mpA.status === 'connected');
  assert.equal(mpA.isHost, true);

  await mpB.quickJoin(9);
  await waitFor(() => mpB.status === 'connected');
  assert.equal(mpB.isHost, false);

  // Non-host cannot trigger tour rally
  const guestRawRoom = mpB.room;
  let denied = null;
  guestRawRoom.onMessage('commResult', ({ result }) => {
    denied = result;
  });
  guestRawRoom.send('tourRally', { spotId: 'rooftop-pool', reqId: 'denied_1' });
  await waitFor(() => denied !== null);
  assert.deepEqual(denied, { ok: false, error: 'not_host' });

  // Host triggers rally -> broadcasts to both + rejects invalid spot & enforces cooldown
  const badSpot = await mpA.sendTourRally('not-a-spot');
  assert.equal(badSpot.ok, false);

  const okRally = await mpA.sendTourRally('rooftop-pool');
  assert.deepEqual(okRally, { ok: true, spotId: 'rooftop-pool' });
  await waitFor(() => ralliesA.length === 1 && ralliesB.length === 1);
  assert.equal(ralliesB[0].spotId, 'rooftop-pool');

  const rateLimited = await mpA.sendTourRally('mall-cinema');
  assert.equal(rateLimited.ok, false);
  assert.equal(rateLimited.error, 'rally_rate_limited');

  // File a report and verify admin API reflects rooms, profiles, and reports
  const repRes = await mpB.reportPlayer(mpA.sessionId, 'other');
  assert.equal(repRes.ok, true);

  const ovRes = await fetch(`${baseUrl}/api/admin/overview`, {
    headers: { Authorization: 'Bearer secret-op-token' },
  });
  assert.equal(ovRes.status, 200);
  const overview = await ovRes.json();
  assert.equal(overview.ok, true);
  assert.equal(overview.totalClients, 2);
  assert.equal(overview.rooms.length, 1);
  assert.ok(overview.profileCount >= 2);
  assert.equal(overview.reportCount, 1);

  const repApi = await fetch(`${baseUrl}/api/admin/reports`, {
    headers: { 'X-Admin-Token': 'secret-op-token' },
  }).then((r) => r.json());
  assert.equal(repApi.reports.length, 1);
  assert.equal(repApi.reports[0].reasonId, 'other');
  assert.ok(repApi.reports[0].reasonLabel);

  // Host leaves -> remaining client becomes host automatically
  await mpA.leave({ silent: true });
  await waitFor(() => mpB.isHost === true);
});
