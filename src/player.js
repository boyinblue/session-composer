import { applyMixer, applyPrograms, compileNotes, songTicks, tickSeconds } from './model.js';

const LOOKAHEAD = 0.12;

/** 실시간 재생기. synth의 시계보다 조금 앞서 음을 예약하므로 재생 중에도 편집할 수 있다. */
export class Player {
  constructor({ synth, now, silence, getProject }) {
    Object.assign(this, { synth, now, silence, getProject });
    this.playing = false; this.position = 0; this.notes = []; this.active = []; this.segments = [];
    this.silenced = Promise.resolve(); this.token = 0;
  }
  refresh() { this.notes = compileNotes(this.getProject()); }
  async play() {
    if (this.playing) return;
    const token = ++this.token;
    this.playing = true;
    await this.silenced;
    if (token !== this.token) return;
    const p = this.getProject();
    if (this.position >= songTicks(p)) this.position = 0;
    applyPrograms(this.synth, p); applyMixer(this.synth, p);
    this.refresh(); this.active = [];
    this.tick = this.position; this.time = this.now() + 0.06;
    this.segments = [{ time: this.time, tick: this.tick, rate: tickSeconds(p) }];
    this.ended = null;
    this.timer = setInterval(() => this.pump(), 25);
    this.pump();
  }
  stop() {
    if (!this.playing) return;
    this.position = this.currentTick();
    this.halt();
  }
  halt() {
    this.playing = false; this.token++;
    clearInterval(this.timer); this.timer = null;
    this.segments = []; this.active = [];
    this.silenced = this.silence(LOOKAHEAD + 0.03);
  }
  seek(tick) {
    const was = this.playing;
    if (was) this.halt();
    this.position = Math.max(0, Math.min(tick, songTicks(this.getProject())));
    if (was) this.play();
  }
  /** 지금 귀에 들리는 위치(틱) */
  currentTick() {
    if (!this.playing || !this.segments.length) return this.position;
    const t = this.now();
    while (this.segments.length > 1 && this.segments[1].time <= t) this.segments.shift();
    const s = this.segments[0];
    return Math.min(songTicks(this.getProject()), s.tick + Math.max(0, t - s.time) / s.rate);
  }
  flushActive(untilTick, rate) {
    this.active = this.active.filter((n) => {
      if (n.end > untilTick) return true;
      this.synth.noteOff(n.channel, n.pitch, { time: this.time + Math.max(0, n.end - this.tick) * rate });
      return false;
    });
  }
  pump() {
    const p = this.getProject(), rate = tickSeconds(p), now = this.now();
    if (this.ended !== null) {
      if (now >= this.ended) { this.position = 0; this.halt(); this.onEnd?.(); }
      return;
    }
    const horizon = now + LOOKAHEAD;
    const lastSeg = this.segments[this.segments.length - 1];
    if (lastSeg.rate !== rate) this.segments.push({ time: this.time, tick: this.tick, rate }); // 재생 중 빠르기 변경
    while (this.time < horizon) {
      const end = songTicks(p);
      const looping = p.loop.on && p.loop.end > p.loop.start && this.tick < p.loop.end;
      const stopAt = looping ? Math.min(p.loop.end, end) : end;
      const to = Math.max(this.tick, Math.min(stopAt, this.tick + (horizon - this.time) / rate));
      // 창 안의 끄기를 먼저 보내고, 새 음은 같은 음이 울리고 있으면 끊은 뒤 켠다
      this.flushActive(to, rate);
      for (const n of this.notes) {
        if (n.start < this.tick) continue;
        if (n.start >= to) break;
        const time = this.time + (n.start - this.tick) * rate;
        const same = this.active.findIndex((a) => a.channel === n.channel && a.pitch === n.pitch);
        if (same >= 0) { this.active.splice(same, 1); this.synth.noteOff(n.channel, n.pitch, { time }); }
        this.synth.noteOn(n.channel, n.pitch, n.vel, { time });
        if (n.end <= to) this.synth.noteOff(n.channel, n.pitch, { time: this.time + (n.end - this.tick) * rate });
        else this.active.push(n);
      }
      this.time += (to - this.tick) * rate; this.tick = to;
      if (this.tick < stopAt) break;
      for (const a of this.active) this.synth.noteOff(a.channel, a.pitch, { time: this.time });
      this.active = [];
      if (!looping) { this.ended = this.time; break; }
      this.tick = p.loop.start;
      this.segments.push({ time: this.time, tick: this.tick, rate });
    }
  }
}
