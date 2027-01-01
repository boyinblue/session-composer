import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { INSTRUMENTS, DRUM_KITS } from '../src/gm.js';
import * as M from '../src/model.js';
import { renderSong } from '../src/export.js';
import { SAMPLES } from '../src/samples.js';

const file = readFileSync(new URL('../public/soundfont/MuseScore_General.sf3', import.meta.url));
const bank = () => file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
const rms = (a, from = 0, to = a.length) => { let s = 0; for (let i = from; i < to; i++) s += a[i] * a[i]; return Math.sqrt(s / (to - from)); };

test('악기 128종이 모두 소리를 낸다', async () => {
  // 15개씩 묶어 한 악기가 한 마디씩 차례로 연주하게 하고, 마디마다 소리를 잰다
  const silent = [];
  for (let base = 0; base < 128; base += 15) {
    const p = M.createProject(); p.tracks = []; p.bpm = 240; p.bars = 15;
    for (let i = 0; i < 15 && base + i < 128; i++) {
      const t = M.createTrack(p, { program: base + i }); t.reverb = 0;
      t.notes.push({ id: 1, pitch: 60, start: i * 384, len: 300, vel: 110 });
    }
    const { left, sampleRate } = await renderSong(p, bank(), { sampleRate: 22050 });
    p.tracks.forEach((t, i) => { if (rms(left, i * sampleRate, (i + 1) * sampleRate) < 1e-4) silent.push(INSTRUMENTS[t.program]); });
  }
  assert.deepEqual(silent, []);
});

test('드럼 세트가 모두 소리를 낸다', async () => {
  for (const kit of Object.keys(DRUM_KITS)) {
    const p = M.createProject(); p.tracks = []; p.bars = 1; p.bpm = 240;
    const t = M.createTrack(p, { drum: true, program: +kit });
    t.notes.push({ id: 1, pitch: 38, start: 0, len: 24, vel: 110 });
    assert.ok(rms((await renderSong(p, bank(), { sampleRate: 22050 })).left) > 1e-4, DRUM_KITS[kit]);
  }
});

test('샘플 곡의 모든 세션이 실제로 들리고 소리가 깨지지 않는다', async () => {
  for (const { title, make } of SAMPLES) {
    const p = make(), full = await renderSong(p, bank(), { sampleRate: 22050 });
    let peak = 0; for (const a of [full.left, full.right]) for (const v of a) peak = Math.max(peak, Math.abs(v));
    const levels = [];
    for (const t of p.tracks) {
      const one = make(); one.tracks.find((x) => x.channel === t.channel).solo = true;
      const r = await renderSong(one, bank(), { sampleRate: 22050 }); levels.push([t.name, rms(r.left) + rms(r.right)]);
    }
    console.log(title, 'peak', peak.toFixed(2), levels.map(([n, v]) => `${n} ${(v * 1000).toFixed(0)}`).join(', '));
    assert.ok(peak < 1, `${title}: peak ${peak}`);
    for (const [n, v] of levels) assert.ok(v > 1e-3, `${title}/${n}: ${v}`);
  }
});

test('예제 곡 내보내기: 길이가 맞고 음소거한 세션은 빠진다', async () => {
  const p = SAMPLES[0].make(), full = await renderSong(p, bank());
  const sec = full.left.length / full.sampleRate;
  assert.ok(Math.abs(sec - (M.songTicks(p) * M.tickSeconds(p) + 2.5)) < .01);
  assert.ok(rms(full.left) > .005, `rms ${rms(full.left)}`);
  p.tracks.forEach((t) => { t.mute = true; });
  assert.ok(rms((await renderSong(p, bank())).left) < 1e-5);
});
