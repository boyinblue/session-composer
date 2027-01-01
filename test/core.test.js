import test from 'node:test';
import assert from 'node:assert/strict';
import { BasicMIDI } from 'spessasynth_core';
import * as M from '../src/model.js';
import { encodeMidi, encodeWav } from '../src/export.js';
import { Player } from '../src/player.js';
import { DRUM_NAMES, INSTRUMENTS } from '../src/gm.js';
import { SAMPLES } from '../src/samples.js';

const note = (pitch, start, len, vel = 90) => ({ id: M.newId(), pitch, start, len, vel });

test('악기 이름이 128개다', () => assert.equal(INSTRUMENTS.length, 128));

test('세션은 16개까지이고 드럼은 하나뿐이며 채널이 겹치지 않는다', () => {
  const p = M.createProject();
  assert.equal(M.createTrack(p, { drum: true }), null);
  while (M.createTrack(p));
  assert.equal(p.tracks.length, 16);
  assert.equal(new Set(p.tracks.map((t) => t.channel)).size, 16);
});

test('저장한 곡을 다시 열면 내용이 같다', () => {
  const p = SAMPLES[0].make(), q = M.parseProject(M.serializeProject(p));
  assert.equal(M.serializeProject(q), M.serializeProject(p));
});

test('샘플 곡은 모두 편집 범위 안에 있고 저장했다 열어도 그대로다', () => {
  for (const { title, make } of SAMPLES) {
    const p = make(), end = M.songTicks(p);
    assert.equal(M.serializeProject(M.parseProject(M.serializeProject(p))), M.serializeProject(p), title);
    assert.equal(M.compileNotes(p).length, p.tracks.flatMap((t) => t.notes).length, `${title}: 겹친 음`);
    for (const t of p.tracks) {
      assert.ok(t.notes.length, `${title}/${t.name}: 빈 세션`);
      for (const n of t.notes) {
        assert.ok(n.start >= 0 && n.start + n.len <= end, `${title}/${t.name}: 곡 밖의 음`);
        assert.ok(t.drum ? DRUM_NAMES[n.pitch] : n.pitch >= 21 && n.pitch <= 108, `${title}/${t.name}: 음높이 ${n.pitch}`);
      }
    }
    const last = Math.max(...p.tracks.flatMap((t) => t.notes.map((n) => n.start + n.len)));
    assert.ok(end - last < M.barTicks(p), `${title}: 끝에 빈 마디`);
  }
});

test('잘못된 파일은 거부하고 범위를 벗어난 값은 바로잡는다', () => {
  assert.throws(() => M.parseProject('{'), /손상/);
  assert.throws(() => M.parseProject('{"a":1}'), /곡 파일이 아닙니다/);
  const q = M.parseProject(JSON.stringify({ format: 'session-composer', version: 1, bpm: 9999, bars: 2, tracks: [null, { program: 500, color: 'x" onload=', notes: [note(300, 0, 1e9), { start: 'x' }, null, note(60, 1e9, 1)] }] }));
  assert.equal(q.bpm, 300); assert.equal(q.tracks.length, 1);
  assert.equal(q.tracks[0].program, 127); assert.equal(q.tracks[0].notes.length, 1);
  assert.equal(q.tracks[0].notes[0].len, 768); assert.match(q.tracks[0].color, /^#/);
});

test('같은 음이 겹치면 앞의 음을 끊는다', () => {
  const p = M.createProject();
  p.tracks[0].notes = [note(60, 0, 200), note(60, 96, 96)];
  assert.deepEqual(M.compileNotes(p).map((n) => [n.start, n.end]), [[0, 96], [96, 192]]);
});

test('음소거와 솔로', () => {
  const p = M.createProject(); p.tracks[1].solo = true; p.tracks[2].solo = true; p.tracks[2].mute = true;
  assert.deepEqual(p.tracks.map((t) => M.isAudible(p, t)), [false, true, false, false]);
});

test('MIDI 파일을 다른 해석기로 읽으면 음과 길이가 맞다', () => {
  const p = SAMPLES[0].make();
  const m = BasicMIDI.fromArrayBuffer(encodeMidi(p).buffer);
  assert.equal(m.tracks.length, 6);
  const ons = m.tracks.flatMap((t) => t.events).filter((e) => (e.statusByte & 0xf0) === 0x90).length;
  assert.equal(ons, M.compileNotes(p).length);
  assert.ok(Math.abs(m.duration - M.songTicks(p) * M.tickSeconds(p)) < 1, String(m.duration));
});

test('WAV는 음량이 넘치면 낮춘다', () => {
  const w = encodeWav({ left: new Float32Array([2, -2]), right: new Float32Array([0, 1]), sampleRate: 44100 });
  const v = new DataView(w.buffer);
  assert.equal(w.length, 52); assert.ok(v.getInt16(44, true) > 32000); assert.ok(v.getInt16(46, true) > -32769);
});

// 가짜 시계로 재생기를 돌린다
function rig(p) {
  let t = 0; const log = [];
  const synth = { noteOn: (c, n, v, o) => log.push({ on: 1, n, t: o.time }), noteOff: (c, n, o) => log.push({ on: 0, n, t: o.time }), controllerChange() {}, programChange() {} };
  const player = new Player({ synth, now: () => t, silence: async () => {}, getProject: () => p });
  return { player, log, run(sec) { for (const end = t + sec; t < end; t += 0.025) if (player.playing) player.pump(); }, get t() { return t; } };
}
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);

test('재생: 음이 제때 켜지고 꺼지며 끝나면 처음으로 돌아간다', async () => {
  const p = M.createProject(); p.bpm = 120; p.bars = 1; p.tracks[0].notes = [note(60, 0, 96), note(60, 96, 48), note(64, 300, 84)];
  const r = rig(p); let ended = false; r.player.onEnd = () => { ended = true; };
  await r.player.play(); r.run(3);
  const got = r.log.map((e) => [e.on, e.n, +(e.t - 0.06).toFixed(4)]);
  assert.deepEqual(got.sort((a, b) => a[2] - b[2] || a[0] - b[0]), [[1, 60, 0], [0, 60, .5], [1, 60, .5], [0, 60, .75], [1, 64, 1.5625], [0, 64, 2]]);
  assert.ok(ended); assert.equal(r.player.position, 0); assert.equal(r.player.playing, false);
});

test('재생: 반복 구간이 정확한 간격으로 돌아온다', async () => {
  const p = M.createProject(); p.bpm = 120; p.loop = { on: true, start: 0, end: 96 }; p.tracks[0].notes = [note(60, 0, 960)];
  const r = rig(p); await r.player.play(); r.run(2);
  const ons = r.log.filter((e) => e.on).map((e) => e.t);
  assert.ok(ons.length >= 4); ons.slice(1).forEach((t, i) => near(t - ons[i], 0.5));
  assert.ok(r.player.currentTick() < 96); r.player.stop();
  assert.equal(r.log.filter((e) => !e.on).length, ons.length - (r.log.at(-1).on ? 1 : 0));
});

test('재생: 도중에 빠르기를 바꿔도 위치가 튀지 않는다', async () => {
  const p = M.createProject(); p.bpm = 60; const r = rig(p);
  await r.player.play(); r.run(1); const a = r.player.currentTick(); p.bpm = 240; r.player.pump(); near(r.player.currentTick(), a);
  r.run(0.5); assert.ok(r.player.currentTick() > a + 100); r.player.stop();
});
