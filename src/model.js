// 곡 데이터. 시간 단위는 틱이며 4분음표 하나가 96틱이다.
export const PPQ = 96;
export const MAX_TRACKS = 16;
export const DRUM_CHANNEL = 9;
const COLORS = ['#5b9dff', '#ff8a5b', '#4fc98a', '#e06cc0', '#e5b93c', '#8f7bff', '#3fc1c9', '#ff6b7a'];

let nextId = 1;
export const newId = () => nextId++;
const clamp = (v, lo, hi, dflt) => (Number.isFinite(Number(v)) && v !== null ? Math.min(hi, Math.max(lo, Number(v))) : dflt);
const int = (v, lo, hi, dflt) => Math.round(clamp(v, lo, hi, dflt));

export const barTicks = (p) => p.beatsPerBar * PPQ;
export const songTicks = (p) => p.bars * barTicks(p);

export function createTrack(project, { program = 0, drum = false, name = '' } = {}) {
  const used = new Set(project.tracks.map((t) => t.channel));
  let channel = DRUM_CHANNEL;
  if (drum) {
    if (used.has(DRUM_CHANNEL)) return null; // 드럼 채널은 하나뿐이다
  } else {
    channel = [...Array(16).keys()].find((c) => c !== DRUM_CHANNEL && !used.has(c));
    if (channel === undefined) return null;
  }
  const color = COLORS.find((c) => !project.tracks.some((t) => t.color === c)) ?? COLORS[project.tracks.length % COLORS.length];
  const track = { id: newId(), name, channel, program, drum, volume: 100, pan: 64, reverb: 40, mute: false, solo: false, color, notes: [] };
  project.tracks.push(track);
  return track;
}

export function createProject() {
  const p = { format: 'session-composer', version: 1, title: '제목 없음', bpm: 110, beatsPerBar: 4, bars: 16, loop: { on: false, start: 0, end: 4 * 4 * PPQ }, tracks: [] };
  createTrack(p, { program: 0, name: '피아노' });
  createTrack(p, { program: 25, name: '기타' });
  createTrack(p, { program: 33, name: '베이스' });
  createTrack(p, { drum: true, name: '드럼' });
  return p;
}

/** 파일에서 읽은 값을 검사해 안전한 곡 데이터로 만든다. */
export function parseProject(text) {
  let raw;
  try { raw = JSON.parse(text); } catch { throw new Error('곡 파일을 읽을 수 없습니다. 파일이 손상되었습니다.'); }
  if (raw?.format !== 'session-composer' || !Array.isArray(raw.tracks)) throw new Error('이 프로그램의 곡 파일이 아닙니다.');
  if (raw.version > 1) throw new Error('더 새로운 버전에서 만든 곡 파일입니다.');
  const p = {
    format: 'session-composer', version: 1, title: String(raw.title ?? '제목 없음').slice(0, 100),
    bpm: int(raw.bpm, 30, 300, 110), beatsPerBar: int(raw.beatsPerBar, 2, 7, 4), bars: int(raw.bars, 1, 400, 16), loop: null, tracks: [],
  };
  const end = songTicks(p);
  const ls = int(raw.loop?.start, 0, end, 0), le = int(raw.loop?.end, 0, end, end);
  p.loop = { on: !!raw.loop?.on, start: le > ls ? ls : 0, end: le > ls ? le : end };
  for (const r of raw.tracks.slice(0, MAX_TRACKS)) {
    const t = r && createTrack(p, { program: int(r.program, 0, 127, 0), drum: !!r.drum, name: String(r.name ?? '').slice(0, 60) });
    if (!t) continue;
    t.volume = int(r.volume, 0, 127, 100); t.pan = int(r.pan, 0, 127, 64); t.reverb = int(r.reverb, 0, 127, 40);
    t.mute = !!r.mute; t.solo = !!r.solo;
    if (/^#[0-9a-f]{6}$/i.test(r.color)) t.color = r.color;
    for (const n of Array.isArray(r.notes) ? r.notes : []) {
      if (!Number.isFinite(n?.start) || !Number.isFinite(n?.pitch) || n.start < 0 || n.start >= end) continue;
      const start = Math.round(n.start);
      t.notes.push({ id: newId(), pitch: int(n.pitch, 0, 127, 60), start, len: int(n.len, 1, Math.max(1, end - start), PPQ), vel: int(n.vel, 1, 127, 96) });
    }
  }
  return p;
}

export const serializeProject = (p) => JSON.stringify(p, (k, v) => (k === 'id' || k === 'channel' ? undefined : v));

export const isAudible = (p, t) => !t.mute && (t.solo || !p.tracks.some((x) => x.solo));

/** 시작 순으로 정렬한 연주 목록. 같은 음이 겹치면 앞의 음을 다음 음 직전에 끊는다. */
export function compileNotes(p, { audibleOnly = false } = {}) {
  const limit = songTicks(p), out = [];
  for (const t of p.tracks) {
    if (audibleOnly && !isAudible(p, t)) continue;
    const last = new Map();
    for (const n of [...t.notes].sort((a, b) => a.start - b.start || b.len - a.len)) {
      if (n.start >= limit) continue;
      const prev = last.get(n.pitch);
      if (prev && prev.start === n.start) continue;
      if (prev && prev.end > n.start) prev.end = n.start;
      const ev = { channel: t.channel, pitch: n.pitch, vel: n.vel, start: n.start, end: Math.min(limit, n.start + n.len) };
      last.set(n.pitch, ev); out.push(ev);
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** 켜기/끄기 사건 목록. 같은 시각이면 끄기가 먼저다. */
export function compileEvents(p, opts) {
  return compileNotes(p, opts)
    .flatMap((n) => [{ tick: n.start, on: true, ...n }, { tick: n.end, on: false, ...n }])
    .sort((a, b) => a.tick - b.tick || a.on - b.on);
}

export const tickSeconds = (p) => 60 / p.bpm / PPQ;

/** 채널 설정을 synth에 적용한다. 실시간 재생과 파일 내보내기가 함께 쓴다. */
export function applyMixer(synth, p) {
  for (const t of p.tracks) {
    synth.controllerChange(t.channel, 7, isAudible(p, t) ? t.volume : 0);
    synth.controllerChange(t.channel, 10, t.pan);
    synth.controllerChange(t.channel, 91, t.reverb);
  }
}
export function applyPrograms(synth, p) {
  for (const t of p.tracks) synth.programChange(t.channel, t.program);
}
