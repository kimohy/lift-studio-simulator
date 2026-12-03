import assert from 'node:assert/strict';
import test from 'node:test';
import { Client } from '@colyseus/sdk';
import { createMultiplayerServer } from '../server/index.mjs';
import { ReportStore } from '../server/report-store.mjs';
import { MultiplayerClient } from '../src/net/multiplayer-client.js';
import {
  EMOTES,
  PHRASES,
  PHRASE_CATEGORIES,
  REPORT_REASONS,
  getEmote,
  getPhrase,
  getReportReason,
} from '../src/shared/phrases.js';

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

test('Phrase, emote, and report catalogs have unique IDs and reject arbitrary strings', () => {
  assert.equal(PHRASE_CATEGORIES.length, 4);
  assert.equal(PHRASES.length, 20);
  assert.equal(EMOTES.length, 8);
  assert.equal(REPORT_REASONS.length, 4);

  assert.equal(new Set(PHRASES.map((p) => p.id)).size, PHRASES.length);
  assert.equal(new Set(EMOTES.map((e) => e.id)).size, EMOTES.length);
  assert.equal(new Set(REPORT_REASONS.map((r) => r.id)).size, REPORT_REASONS.length);

  assert.equal(getPhrase('greet.hello')?.ko, '안녕하세요! 반가워요.');
  assert.equal(getEmote('wave')?.icon, '👋');
  assert.equal(getReportReason('door_block')?.id, 'door_block');

  assert.equal(getPhrase('임의 채팅 텍스트'), null);
  assert.equal(getPhrase(''), null);
  assert.equal(getEmote('hack_emote'), null);
  assert.equal(getReportReason('custom_reason'), null);
});

test('Structured communication: server phrase/emote validation, 2s cooldown, report store, and client mute', async (t) => {
  const reportStore = new ReportStore();
  const srv = await createMultiplayerServer({ port: 0, host: '127.0.0.1', greet: false, reportStore, dbPath: ':memory:' });
  const wsBase = `ws://127.0.0.1:${srv.port}`;

  const rawRooms = [];
  const mpClients = [];

  t.after(async () => {
    for (const c of mpClients) {
      await c.leave({ silent: true }).catch(() => {});
    }
    for (const r of rawRooms) {
      await r.leave(true).catch(() => {});
    }
    await srv.close();
  });

  // 1. Raw SDK clients for direct protocol verification
  const sdkA = new Client(wsBase);
  const sdkB = new Client(wsBase);
  const roomA = await sdkA.joinOrCreate('lift', { private: false, avatarPreset: 0 });
  const roomB = await sdkB.joinById(roomA.roomId, { avatarPreset: 1 });
  rawRooms.push(roomA, roomB);

  const eventsA = { phrases: [], emotes: [], results: new Map() };
  const eventsB = { phrases: [], emotes: [] };

  roomA.onMessage('phrase', (m) => eventsA.phrases.push(m));
  roomA.onMessage('emote', (m) => eventsA.emotes.push(m));
  roomA.onMessage('commResult', ({ reqId, result }) => eventsA.results.set(reqId, result));
  roomB.onMessage('phrase', (m) => eventsB.phrases.push(m));
  roomB.onMessage('emote', (m) => eventsB.emotes.push(m));

  // Arbitrary phraseId + free text rejected
  roomA.send('phrase', { phraseId: '임의_문장', text: '자유 채팅 우회 시도', reqId: 'bad_p' });
  const badPhraseRes = await waitFor(() => eventsA.results.get('bad_p'));
  assert.equal(badPhraseRes.ok, false);
  assert.equal(badPhraseRes.error, 'invalid_phrase');
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(eventsB.phrases.length, 0);

  // Valid phrase broadcast (no free text field included)
  roomA.send('phrase', { phraseId: 'greet.hello', text: '무시되어야 함', reqId: 'ok_p' });
  const okPhraseRes = await waitFor(() => eventsA.results.get('ok_p'));
  assert.equal(okPhraseRes.ok, true);
  await waitFor(() => eventsA.phrases.length === 1 && eventsB.phrases.length === 1);
  assert.equal(eventsB.phrases[0].phraseId, 'greet.hello');
  assert.equal(eventsB.phrases[0].text, undefined);

  // 2s cooldown blocks immediate second phrase or emote from A
  roomA.send('phrase', { phraseId: 'thanks.ty', reqId: 'cd_p' });
  const cdRes = await waitFor(() => eventsA.results.get('cd_p'));
  assert.equal(cdRes.ok, false);
  assert.equal(cdRes.error, 'rate_limited');
  assert.equal(eventsB.phrases.length, 1);

  // B sends invalid emote -> rejected; valid emote -> broadcast to A & B
  const resultsB = new Map();
  roomB.onMessage('commResult', ({ reqId, result }) => resultsB.set(reqId, result));
  roomB.send('emote', { emoteId: 'not_an_emote', reqId: 'bad_e' });
  const badEmoteRes = await waitFor(() => resultsB.get('bad_e'));
  assert.equal(badEmoteRes.ok, false);
  assert.equal(badEmoteRes.error, 'invalid_emote');

  roomB.send('emote', { emoteId: 'wave', reqId: 'ok_e' });
  const okEmoteRes = await waitFor(() => resultsB.get('ok_e'));
  assert.equal(okEmoteRes.ok, true);
  await waitFor(() => eventsA.emotes.length === 1 && eventsB.emotes.length === 1);
  assert.equal(eventsA.emotes[0].emoteId, 'wave');

  // Reports: self-report rejected, invalid reason rejected, valid report recorded & cooldown enforced
  roomA.send('report', { targetSessionId: roomA.sessionId, reasonId: 'spam', reqId: 'rep_self' });
  assert.equal((await waitFor(() => eventsA.results.get('rep_self'))).error, 'invalid_target');

  roomA.send('report', { targetSessionId: roomB.sessionId, reasonId: 'free_reason', reqId: 'rep_bad' });
  assert.equal((await waitFor(() => eventsA.results.get('rep_bad'))).error, 'invalid_reason');

  roomA.send('report', { targetSessionId: roomB.sessionId, reasonId: 'door_block', reqId: 'rep_ok' });
  const repOk = await waitFor(() => eventsA.results.get('rep_ok'));
  assert.equal(repOk.ok, true);
  const storedReports = reportStore.list();
  assert.equal(storedReports.length, 1);
  assert.equal(storedReports[0].targetId, roomB.sessionId);
  assert.equal(storedReports[0].reasonId, 'door_block');

  roomA.send('report', { targetSessionId: roomB.sessionId, reasonId: 'spam', reqId: 'rep_cd' });
  assert.equal((await waitFor(() => eventsA.results.get('rep_cd'))).error, 'report_rate_limited');

  await roomA.leave(true);
  await roomB.leave(true);
  rawRooms.length = 0;

  // 2. MultiplayerClient mute filtering end-to-end
  const commLog1 = [];
  const commLog2 = [];
  const mp1 = new MultiplayerClient({
    endpoint: wsBase,
    onCommEvent: (item) => commLog1.push(item),
  });
  const mp2 = new MultiplayerClient({
    endpoint: wsBase,
    onCommEvent: (item) => commLog2.push(item),
  });
  mpClients.push(mp1, mp2);

  await mp1.quickJoin(0);
  await waitFor(() => mp1.status === 'connected');
  await mp2.quickJoin(3);
  await waitFor(() => mp2.status === 'connected' && mp2.players.size === 2);

  // mp2 mutes mp1 -> mp1 sends phrase -> mp2 blocks it
  assert.equal(mp2.toggleMute(mp1.sessionId), true);
  assert.equal(mp1.sendPhrase('lift.going_up').ok, true);
  await waitFor(() => commLog1.length === 1);
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(commLog2.length, 0);
  assert.equal(mp2.getVisibleFeed().length, 0);

  // Unmute mp1 -> after cooldown, mp1 sends emote -> mp2 receives it
  assert.equal(mp2.toggleMute(mp1.sessionId), false);
  await new Promise((r) => setTimeout(r, 2050));
  assert.equal(mp1.sendEmote('clap').ok, true);
  await waitFor(() => commLog2.length === 1);
  assert.equal(commLog2[0].emoteId, 'clap');
  assert.equal(mp2.getVisibleFeed().length, 1);
});
