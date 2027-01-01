import { SoundBankLoader, SpessaSynthProcessor } from 'spessasynth_core';
import { applyMixer, applyPrograms, compileEvents, isAudible, PPQ, songTicks, tickSeconds } from './model.js';

const TAIL = 2.5; // 마지막 잔향을 위한 여유(초)

/** 곡 전체를 스테레오 PCM으로 계산한다. */
export async function renderSong(project, soundBank, { sampleRate = 44100, onProgress = () => {} } = {}) {
  const synth = new SpessaSynthProcessor(sampleRate, { eventsEnabled: false });
  await synth.ready;
  synth.soundBankManager.addSoundBank(SoundBankLoader.fromArrayBuffer(soundBank), 'main');
  applyPrograms(synth, project); applyMixer(synth, project);
  const rate = tickSeconds(project) * sampleRate;
  const events = compileEvents(project, { audibleOnly: true });
  const total = Math.ceil(songTicks(project) * rate + TAIL * sampleRate);
  const left = new Float32Array(total), right = new Float32Array(total);
  let next = 0, reported = -1;
  for (let pos = 0; pos < total;) {
    while (next < events.length && Math.round(events[next].tick * rate) <= pos) {
      const e = events[next++];
      if (e.on) synth.noteOn(e.channel, e.pitch, e.vel); else synth.noteOff(e.channel, e.pitch);
    }
    const until = next < events.length ? Math.round(events[next].tick * rate) : total;
    const count = Math.min(128, total - pos, until - pos);
    synth.process(left, right, pos, count);
    pos += count;
    const pct = Math.floor((pos / total) * 100);
    if (pct !== reported) onProgress((reported = pct));
  }
  const fade = Math.floor(sampleRate * 0.5);
  for (let i = 0; i < fade; i++) { const g = i / fade; left[total - 1 - i] *= g; right[total - 1 - i] *= g; }
  return { left, right, sampleRate };
}

/** 16비트 WAV. 최대 음량을 넘으면 찌그러지지 않게 전체를 낮춘다. */
export function encodeWav({ left, right, sampleRate }) {
  let peak = 0;
  for (let i = 0; i < left.length; i++) peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  const gain = peak > 0.99 ? 0.99 / peak : 1;
  const bytes = left.length * 4, v = new DataView(new ArrayBuffer(44 + bytes));
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + bytes, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 4, true);
  v.setUint16(32, 4, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, bytes, true);
  for (let i = 0, o = 44; i < left.length; i++, o += 4) {
    v.setInt16(o, Math.round(left[i] * gain * 32767), true); v.setInt16(o + 2, Math.round(right[i] * gain * 32767), true);
  }
  return new Uint8Array(v.buffer);
}

const varLen = (n) => { const out = [n & 127]; while ((n >>= 7)) out.unshift((n & 127) | 128); return out; };
const u32 = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

/** 다른 작곡 프로그램에서 열 수 있는 표준 MIDI 파일(형식 1) */
export function encodeMidi(project) {
  const meta = (type, data) => [255, type, ...varLen(data.length), ...data];
  const text = (s) => [...new TextEncoder().encode(s)];
  const chunk = (id, data) => [...text(id), ...u32(data.length), ...data];
  const us = Math.round(60e6 / project.bpm);
  const chunks = [[0, ...meta(3, text(project.title)), 0, ...meta(0x51, u32(us).slice(1)), 0, ...meta(0x58, [project.beatsPerBar, 2, 24, 8]), 0, ...meta(0x2f, [])]];
  for (const t of project.tracks) {
    const c = t.channel;
    const data = [0, ...meta(3, text(t.name)), 0, 0xc0 | c, t.program, 0, 0xb0 | c, 7, isAudible(project, t) ? t.volume : 0, 0, 0xb0 | c, 10, t.pan, 0, 0xb0 | c, 91, t.reverb];
    let at = 0;
    for (const e of compileEvents({ ...project, tracks: [t] })) {
      for (const b of varLen(e.tick - at)) data.push(b);
      data.push((e.on ? 0x90 : 0x80) | c, e.pitch, e.on ? e.vel : 0); at = e.tick;
    }
    data.push(...varLen(Math.max(0, songTicks(project) - at)), ...meta(0x2f, []));
    chunks.push(data);
  }
  const out = [chunk('MThd', [0, 1, chunks.length >> 8, chunks.length & 255, PPQ >> 8, PPQ & 255])];
  for (const c of chunks) { out.push([...text('MTrk'), ...u32(c.length)]); out.push(c); }
  const bytes = new Uint8Array(out.reduce((a, b) => a + b.length, 0));
  let o = 0; for (const part of out) { bytes.set(part, o); o += part.length; }
  return bytes;
}
