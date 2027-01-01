// 샘플 곡. 창작곡이거나 저작권이 만료된 곡, 전래 민요만 넣는다.
import { PPQ, createProject, createTrack, newId, songTicks } from './model.js';

const STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** 'F#4' → 66 */
function pitchOf(name) {
  const [, s, acc, oct] = /^([A-G])([#b]?)(\d)$/.exec(name);
  return STEP[s] + (acc === '#' ? 1 : acc === 'b' ? -1 : 0) + (Number(oct) + 1) * 12;
}
const pitches = (text) => text.split(' ').map(pitchOf);

function song(title, { bpm, bars, beats = 4, loop = false }) {
  const p = createProject();
  Object.assign(p, { title, bpm, bars, beatsPerBar: beats, tracks: [] });
  p.loop = { on: loop, start: 0, end: songTicks(p) };
  return p;
}
function part(p, name, program, { drum = false, feel = (b) => b, ...mix } = {}) {
  const t = Object.assign(createTrack(p, { name, program, drum }), mix);
  /** 박 단위로 음 하나(또는 화음)를 넣는다 */
  const add = (beat, len, pitch, vel = 90) => {
    const start = Math.round(feel(beat) * PPQ), end = Math.round(feel(beat + len) * PPQ);
    for (const n of [pitch].flat()) t.notes.push({ id: newId(), pitch: n, start, len: Math.max(1, end - start), vel });
  };
  /** 'C4:1 r:.5 E4:.5' 꼴의 선율을 넣고 끝나는 박을 돌려준다. 세로줄은 읽기용이다 */
  const line = (beat, text, vel = 92, shift = 0) => {
    for (const token of text.split(/[\s|]+/).filter(Boolean)) {
      const [n, len] = token.split(':');
      if (n !== 'r') add(beat, +len, pitchOf(n) + shift, vel);
      beat += +len;
    }
    return beat;
  };
  return { add, line, track: t };
}
const KICK = 36, SNARE = 38, STICK = 37, HAT = 42, PEDAL_HAT = 44, OPEN_HAT = 46, CRASH = 49, RIDE = 51, CLAP = 39;

function sunnyAfternoon() {
  const p = song('맑은 오후', { bpm: 104, bars: 8, loop: true });
  const piano = part(p, '피아노', 0, { pan: 78 }), guitar = part(p, '기타', 25, { volume: 78, pan: 40 });
  const bass = part(p, '베이스', 33), drum = part(p, '드럼', 0, { drum: true }), strings = part(p, '현악', 48, { volume: 62, reverb: 80 });
  const chords = [[48, [60, 64, 67]], [43, [59, 62, 67]], [45, [60, 64, 69]], [41, [60, 65, 69]]];
  const melody = [[[0, 1, 76], [1, .5, 74], [1.5, 1, 72], [3, 1, 79]], [[0, 1.5, 74], [2, 1, 71], [3, 1, 74]], [[0, 1, 72], [1, .5, 74], [1.5, 1, 76], [3, 1, 81]], [[0, 1.5, 77], [2, 2, 76]]];
  for (let bar = 0; bar < 8; bar++) {
    const b = bar * 4, [root, tones] = chords[bar % 4];
    strings.add(b, 4, tones, 70);
    for (const [at, len, n] of melody[bar % 4]) piano.add(b + at, len, n, 96);
    [0, 1, 2, 1, 2, 1, 2, 1].forEach((i, k) => guitar.add(b + k / 2, .5, tones[i] - (k ? 0 : 12), k % 4 ? 72 : 86));
    for (const [at, len, d] of [[0, 1.5, 0], [1.5, .5, 0], [2, 1, 7], [3, 1, 12]]) bass.add(b + at, len, root - 12 + d, 98);
    for (let k = 0; k < 8; k++) drum.add(b + k / 2, .25, HAT, k % 2 ? 58 : 80);
    for (const at of [0, 2, 2.5]) drum.add(b + at, .25, KICK, 108);
    for (const at of [1, 3]) drum.add(b + at, .25, SNARE, 100);
    if (bar % 4 === 0) drum.add(b, 1, CRASH, 88);
  }
  return p;
}

function cityAtDawn() {
  const p = song('새벽 도시', { bpm: 118, bars: 16, loop: true });
  const pad = part(p, '패드', 89, { volume: 72, reverb: 90 }), arp = part(p, '아르페지오', 81, { volume: 52, pan: 88, reverb: 70 });
  const bass = part(p, '신스 베이스', 38, { volume: 96, reverb: 10 }), lead = part(p, '리드', 80, { volume: 66, pan: 54, reverb: 75 });
  const drum = part(p, '드럼', 25, { drum: true, reverb: 20 });
  const chords = [['A3 C4 E4', 'A1'], ['A3 C4 F4', 'F1'], ['G3 C4 E4', 'C2'], ['G3 B3 D4', 'G1']];
  for (let bar = 0; bar < 16; bar++) {
    const b = bar * 4, tones = pitches(chords[bar % 4][0]), root = pitchOf(chords[bar % 4][1]);
    pad.add(b, 4, tones, 72);
    const wave = [...tones, tones[0] + 12, tones[1] + 12, tones[0] + 12, tones[2], tones[1]];
    for (let k = 0; k < 16; k++) arp.add(b + k / 4, .22, wave[k % 8] + 12, k % 4 ? 62 : 84);
    if (bar < 4) continue;
    for (let k = 0; k < 8; k++) bass.add(b + k / 2, .42, root + (k === 7 ? 12 : 0), k % 2 ? 104 : 88);
    for (let k = 0; k < 4; k++) { drum.add(b + k, .25, KICK, 110); drum.add(b + k + .5, .25, k === 3 ? OPEN_HAT : HAT, 78); }
    for (const at of [1, 3]) drum.add(b + at, .25, CLAP, 92);
    if (bar % 4 === 3) for (const at of [3.5, 3.75]) drum.add(b + at, .2, SNARE, 84);
    if (bar % 8 === 0 || bar === 4) drum.add(b, 1, CRASH, 84);
  }
  lead.line(32, `E5:1.5 D5:.5 C5:1 E5:1 | A5:1.5 G5:.5 F5:1 C5:1 | E5:1.5 G5:.5 E5:1 C5:1 | D5:3 B4:1
    | C5:.5 D5:.5 E5:1 A5:2 | G5:.5 F5:.5 C5:1 F5:2 | E5:1 G5:1 C6:2 | B5:1.5 A5:.5 G5:2`);
  return p;
}

function nightCafe() {
  const bars = 24, p = song('밤의 카페', { bpm: 132, bars });
  const feel = (b) => { const f = b % 1; return Math.floor(b) + (f < .5 ? (f * 4) / 3 : 2 / 3 + ((f - .5) * 2) / 3); }; // 8분음표를 2:1로 흔든다
  const sax = part(p, '테너 색소폰', 66, { feel, volume: 92, pan: 56 }), vibes = part(p, '비브라폰', 11, { feel, volume: 92, pan: 80, reverb: 60 });
  const piano = part(p, '피아노', 0, { feel, volume: 74, pan: 42 }), bass = part(p, '콘트라베이스', 32, { feel, volume: 108, reverb: 20 });
  const drum = part(p, '드럼', 32, { feel, drum: true, volume: 88 });
  const chords = { F: ['F2', 'A3 Eb4 G4', 4], Bb: ['Bb1', 'Ab3 D4 G4', 4], D: ['D2', 'F#3 C4 E4', 4], Gm: ['G2', 'F3 Bb3 D4', 3], C: ['C2', 'E3 Bb3 D4', 4] };
  const form = 'F Bb F F Bb Bb F D Gm C F C'.split(' ');
  for (let bar = 0; bar < bars - 1; bar++) {
    const b = bar * 4, [root, voicing, third] = chords[form[bar % 12]], low = pitchOf(root);
    const next = pitchOf(chords[bar === bars - 2 ? 'F' : form[(bar + 1) % 12]][0]);
    [low, low + third, low + 7, next + (low + 7 > next ? 1 : -1)].forEach((n, k) => bass.add(b + k, .92, n, k % 2 ? 92 : 100));
    piano.add(b + (bar % 2 ? .5 : 0), .5, pitches(voicing), 74); piano.add(b + (bar % 2 ? 2.5 : 1.5), .5, pitches(voicing), 68);
    for (const at of [0, 1, 1.5, 2, 3, 3.5]) drum.add(b + at, .25, RIDE, at % 2 === 1 ? 92 : 74);
    for (const at of [1, 3]) drum.add(b + at, .25, PEDAL_HAT, 72);
    if (bar % 4 === 3) { drum.add(b + 2.5, .25, SNARE, 64); drum.add(b + 3.5, .25, KICK, 78); }
  }
  sax.line(0, `r:.5 C4:.5 D4:.5 F4:.5 A4:1 F4:1 | Ab4:1.5 F4:.5 D4:1 r:1 | r:.5 C4:.5 D4:.5 F4:.5 A4:.5 C5:1 A4:.5 | Eb5:1.5 C5:.5 A4:1 r:1
    | r:.5 D5:1 Bb4:.5 Ab4:.5 F4:1.5 | Ab4:.5 G4:.5 F4:1 D4:1 r:1 | C4:.5 D4:.5 F4:.5 A4:1 C5:1.5 | C5:.5 A4:.5 F#4:1 D4:2
    | r:.5 G4:.5 Bb4:.5 D5:.5 F5:1 D5:1 | E5:1 D5:.5 Bb4:.5 G4:1 E4:1 | F4:1.5 A4:.5 C5:1 Eb5:1 | D5:.5 Bb4:.5 G4:1 E4:1 r:1`, 96);
  vibes.line(48, `F5:.5 C5:.5 A4:.5 C5:.5 Eb5:1 r:1 | D5:.5 F5:.5 Ab5:1.5 F5:.5 D5:1 | C5:1 A4:.5 C5:.5 F5:2 | r:1 Eb5:.5 C5:.5 A4:.5 F4:1.5
    | F4:.5 Ab4:.5 Bb4:.5 D5:.5 F5:2 | G5:.5 F5:.5 D5:1 Bb4:2 | A4:.5 C5:.5 D5:.5 F5:.5 C5:2 | D5:.5 C5:.5 A4:.5 F#4:.5 A4:2
    | Bb4:.5 D5:.5 F5:1 D5:1 Bb4:1 | G4:.5 Bb4:.5 E5:1 D5:1 C5:1 | A4:1 C5:1 F5:2`, 92);
  const end = (bars - 1) * 4; // 마지막 마디는 F6 화음을 함께 끈다
  bass.add(end, 4, pitchOf('F2'), 96); piano.add(end, 4, pitches('A3 D4 G4'), 74); vibes.add(end, 4, pitches('C5 F5'), 84); sax.add(end, 4, pitchOf('A4'), 84);
  drum.add(end, 3, RIDE, 90); drum.add(end, .25, KICK, 86);
  return p;
}

function arirang() {
  const p = song('아리랑', { bpm: 88, bars: 36, beats: 3 });
  const flute = part(p, '플루트', 73, { volume: 104, pan: 58, reverb: 70 }), violin = part(p, '바이올린', 40, { volume: 88, pan: 74, reverb: 75 });
  const koto = part(p, '고토', 107, { volume: 84, pan: 42, reverb: 55 }), strings = part(p, '현악', 48, { volume: 60, reverb: 85 });
  const cello = part(p, '첼로', 42, { volume: 84, reverb: 60 }), taiko = part(p, '북', 116, { volume: 66, reverb: 50 });
  const tune = `D4:1.5 E4:.5 D4:.5 E4:.5 | G4:1.5 A4:.5 G4:.5 A4:.5 | B4:1 A4:.5 B4:.5 G4:.5 E4:.5 | D4:1.5 E4:.5 D4:.5 E4:.5
    | G4:1.5 A4:.5 G4:.5 A4:.5 | B4:.5 A4:.5 G4:.5 E4:.5 D4:.5 E4:.5 | G4:1.5 A4:.5 G4:1 | G4:3
    | D5:2 D5:1 | D5:1 B4:1 A4:1 | B4:1 A4:.5 B4:.5 G4:.5 E4:.5 | D4:1.5 E4:.5 D4:.5 E4:.5
    | G4:1.5 A4:.5 G4:.5 A4:.5 | B4:.5 A4:.5 G4:.5 E4:.5 D4:.5 E4:.5 | G4:1.5 A4:.5 G4:1 | G4:3`;
  const chords = { G: ['G2', 'G3 B3 D4'], Em: ['E2', 'G3 B3 E4'], C: ['C2', 'G3 C4 E4'], D: ['D2', 'F#3 A3 D4'] };
  const form = ['G Em C G', 'G G Em D', 'G Em C G', 'G D Em D', 'G Em C G', 'G G Em D', 'G Em C G', 'G D Em D', 'G Em C G'].join(' ').split(' ');
  form.forEach((name, bar) => {
    const b = bar * 3, root = pitchOf(chords[name][0]), [x, y, z] = pitches(chords[name][1]), last = bar === form.length - 1;
    if (last) koto.add(b, 3, [x, y, z], 84); else [root + 12, x, y, z, y, x].forEach((n, k) => koto.add(b + k / 2, Math.min(.9, 3 - k / 2), n, k ? 70 : 84));
    if (bar < 4) return;
    cello.add(b, 3, root + (root < 40 ? 12 : 0), 80);
    if (last || bar >= 12) strings.add(b, 3, [x, y, z], bar >= 20 ? 78 : 62);
    if (bar >= 20 && !last) for (const [at, n, v] of [[0, 45, 92], [1, 45, 72], [1.5, 57, 60], [2, 45, 80], [2.5, 57, 62]]) taiko.add(b + at, .5, n, v);
  });
  taiko.add(35 * 3, 2, 45, 84);
  flute.line(12, tune, 88, 12); violin.line(60, tune, 92); flute.line(60, tune, 82, 12);
  return p;
}

function odeToJoy() {
  const p = song('환희의 송가 (베토벤)', { bpm: 116, bars: 32 });
  const violin = part(p, '바이올린', 48, { volume: 92, pan: 46, reverb: 65 }), flute = part(p, '플루트', 73, { volume: 80, pan: 58, reverb: 65 });
  const horn = part(p, '호른', 60, { volume: 76, pan: 36, reverb: 70 }), trumpet = part(p, '트럼펫', 56, { volume: 76, pan: 70, reverb: 60 });
  const cello = part(p, '첼로', 42, { volume: 104, pan: 80, reverb: 55 }), bass = part(p, '콘트라베이스', 43, { volume: 92, pan: 84, reverb: 45 });
  const timpani = part(p, '팀파니', 47, { volume: 88, reverb: 60 });
  const a = 'F#4:1 F#4:1 G4:1 A4:1 | A4:1 G4:1 F#4:1 E4:1 | D4:1 D4:1 E4:1 F#4:1 |';
  const open = `${a} F#4:1.5 E4:.5 E4:2 |`, close = `${a} E4:1.5 D4:.5 D4:2 |`;
  const middle = 'E4:1 E4:1 F#4:1 D4:1 | E4:1 F#4:.5 G4:.5 F#4:1 D4:1 | E4:1 F#4:.5 G4:.5 F#4:1 E4:1 | D4:1 E4:1 A3:2 |';
  const first = open + close, rest = middle + close;
  // 두 박마다 바뀌는 화음
  const A = 'D D D A D D', hOpen = `${A} D A`, hClose = `${A} A D`, hMiddle = 'A D A D A D Bm A';
  const tones = { D: ['D3', 'F#3 A3 D4'], A: ['A2', 'E3 A3 C#4'], Bm: ['B2', 'F#3 B3 D4'] };
  const harmony = [hOpen, hClose, hOpen, hClose, hMiddle, hClose, hMiddle, hClose].join(' ').split(' ');
  cello.line(0, first, 84, -12); // 처음에는 첼로 혼자 낮게 부른다
  violin.line(32, first + rest, 86); flute.line(64, rest, 82, 12);
  violin.line(96, rest, 104, 12); trumpet.line(96, rest, 96); flute.line(96, rest, 92, 24);
  harmony.forEach((name, i) => {
    const b = i * 2, root = pitchOf(tones[name][0]), chord = pitches(tones[name][1]);
    if (b < 16) return;
    bass.add(b, 1.9, root - 12, b < 96 ? 78 : 100);
    if (b >= 32) cello.add(b, 1.9, root, b < 96 ? 78 : 100);
    if (b >= 32) horn.add(b, 1.9, chord, b < 96 ? 66 : 92);
    if (b >= 96 && name !== 'Bm') { const n = pitchOf(name === 'D' ? 'D3' : 'A2'); timpani.add(b, .9, n, 100); timpani.add(b + 1, .9, n, 78); }
  });
  return p;
}

function canon() {
  const p = song('캐논 (파헬벨)', { bpm: 66, bars: 19 });
  const names = ['바이올린 1', '바이올린 2', '바이올린 3'];
  const violins = names.map((n, i) => part(p, n, 40, { volume: 84, pan: [34, 64, 94][i], reverb: 75 }));
  const cello = part(p, '첼로', 42, { volume: 96, reverb: 55 }), harpsichord = part(p, '하프시코드', 6, { volume: 62, pan: 70, reverb: 50 });
  const ground = 'D3 A2 B2 F#2 G2 D2 G2 A2'.split(' ').map(pitchOf);
  const chords = ['F#3 A3 D4', 'E3 A3 C#4', 'F#3 B3 D4', 'F#3 A3 C#4', 'G3 B3 D4', 'F#3 A3 D4', 'G3 B3 D4', 'E3 A3 C#4'].map(pitches);
  const even = (len, text) => text.split(' ').map((n) => `${n}:${len}`).join(' ');
  const variations = [
    even(1, 'F#5 E5 D5 C#5 B4 A4 B4 C#5'),
    even(1, 'D5 C#5 B4 A4 G4 F#4 G4 E4'),
    even(.5, 'D4 F#4 A4 G4 F#4 D4 F#4 E4 D4 B3 D4 A4 G4 B4 A4 G4'),
    `${even(.5, 'F#4 D4 E4 C#5 D5 F#5 A5 A4 B4 G4 A4 F#4')} D4:.5 D5:1 C#5:.5`,
    even(.25, 'D5 C#5 D5 D4 C#4 A4 E4 F#4 D4 D5 C#5 B4 C#5 F#5 A5 B5 G5 F#5 E5 G5 F#5 E5 D5 C#5 B4 A4 G4 F#4 E4 G4 F#4 E4'),
    `A5:.25 F#5:.125 G5:.125 A5:.25 F#5:.125 G5:.125 ${even(.125, 'A5 A4 B4 C#5 D5 E5 F#5 G5')}
     F#5:.25 D5:.125 E5:.125 F#5:.25 F#4:.125 G4:.125 ${even(.125, 'A4 B4 A4 G4 A4 F#4 G4 A4')}
     G4:.25 B4:.125 A4:.125 G4:.25 F#4:.125 E4:.125 ${even(.125, 'F#4 E4 D4 E4 F#4 G4 A4 B4')}
     G4:.25 B4:.125 A4:.125 B4:.25 C#5:.125 D5:.125 ${even(.125, 'A4 B4 C#5 D5 E5 F#5 G5 A5')}`,
  ];
  const rounds = 9;
  for (let r = 0; r < rounds; r++) ground.forEach((n, k) => {
    const b = r * 8 + k;
    cello.add(b, 1, n, 82);
    const c = chords[k]; [c[0], c[1], c[2], c[1]].forEach((x, i) => harpsichord.add(b + i / 4, .25, x, i ? 58 : 72));
  });
  violins.forEach((v, i) => {
    let b = (i + 1) * 8;
    for (const text of variations) { if (b < rounds * 8) b = v.line(b, text, 88); }
    for (const text of variations) { if (b < rounds * 8) b = v.line(b, text, 78); }
  });
  const end = rounds * 8;
  cello.add(end, 4, pitchOf('D2'), 84); harpsichord.add(end, 4, pitches('D3 F#3 A3 D4'), 72);
  ['F#5', 'D5', 'A4'].forEach((n, i) => violins[i].add(end, 4, pitchOf(n), 84));
  return p;
}

export const SAMPLES = [
  { title: '맑은 오후', about: '팝 · 피아노, 기타, 드럼 · 창작곡', make: sunnyAfternoon },
  { title: '새벽 도시', about: '일렉트로닉 · 신시사이저, 드럼 머신 · 창작곡', make: cityAtDawn },
  { title: '밤의 카페', about: '재즈 블루스 · 색소폰, 비브라폰, 콘트라베이스 · 창작곡', make: nightCafe },
  { title: '아리랑', about: '민요 편곡 · 플루트, 바이올린, 고토 · 전래 민요', make: arirang },
  { title: '환희의 송가', about: '관현악 편곡 · 현악, 금관, 팀파니 · 베토벤', make: odeToJoy },
  { title: '캐논', about: '실내악 편곡 · 바이올린 3, 첼로, 하프시코드 · 파헬벨', make: canon },
];
