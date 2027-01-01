import { DRUM_NAMES, isBlack, pitchName } from './gm.js';
import { barTicks, newId, PPQ, songTicks } from './model.js';

const KEYS = 104, RULER = 24, VEL = 64, ROW = 17;
const FONT = '11px "Segoe UI", "Malgun Gothic", sans-serif';

/** 선택한 세션의 음을 그리고 마우스로 고치는 피아노 롤 */
export class Roll {
  constructor({ canvas, scroller, spacer, getProject, getTrack, getTick, isPlaying, preview, seek, commit, changed }) {
    Object.assign(this, { canvas, scroller, spacer, getProject, getTrack, getTick, isPlaying, preview, seek, commit, changed });
    this.g = canvas.getContext('2d');
    this.zoom = 0.75; this.grid = 24; this.lastLen = 48; this.selection = new Set(); this.drag = null;
    scroller.addEventListener('scroll', () => this.draw());
    new ResizeObserver(() => this.layout()).observe(scroller);
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    canvas.addEventListener('pointerup', (e) => this.up(e));
    canvas.addEventListener('pointercancel', (e) => this.up(e));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    scroller.addEventListener('wheel', (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      this.setZoom(this.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.offsetX);
      this.onZoom?.(this.zoom);
    }, { passive: false });
  }
  get range() { return this.getTrack()?.drum ? [35, 81] : [21, 108]; }
  get width() { return this.scroller.clientWidth; }
  get height() { return this.scroller.clientHeight; }
  get bottom() { return this.height - VEL; }
  x(tick) { return KEYS + tick * this.zoom - this.scroller.scrollLeft; }
  y(pitch) { return RULER + (this.range[1] - pitch) * ROW - this.scroller.scrollTop; }
  tickAt(x) { return (x - KEYS + this.scroller.scrollLeft) / this.zoom; }
  pitchAt(y) { return this.range[1] - Math.floor((y - RULER + this.scroller.scrollTop) / ROW); }
  snap(tick) { return Math.floor(tick / this.grid) * this.grid; }

  layout() {
    const [lo, hi] = this.range, r = devicePixelRatio;
    this.canvas.width = this.width * r; this.canvas.height = this.height * r;
    this.canvas.style.width = `${this.width}px`; this.canvas.style.height = `${this.height}px`;
    this.spacer.style.width = `${KEYS + songTicks(this.getProject()) * this.zoom + 30}px`;
    this.spacer.style.height = `${RULER + (hi - lo + 1) * ROW + VEL}px`;
    this.spacer.style.marginTop = `${-this.height}px`;
    this.draw();
  }
  setZoom(z, anchor = KEYS) {
    const tick = this.tickAt(anchor);
    this.zoom = Math.min(2.5, Math.max(0.2, z));
    this.layout();
    this.scroller.scrollLeft = tick * this.zoom - (anchor - KEYS);
    this.draw();
  }
  /** 세션을 바꾸면 그 세션의 음이 보이는 높이로 옮긴다 */
  focusTrack() {
    this.selection.clear(); this.layout();
    const t = this.getTrack(); if (!t) return;
    const ps = t.notes.map((n) => n.pitch);
    const mid = ps.length ? (Math.min(...ps) + Math.max(...ps)) / 2 : t.drum ? 42 : 64;
    this.scroller.scrollTop = (this.range[1] - mid) * ROW - (this.bottom - RULER) / 2;
    this.draw();
  }
  follow() {
    const x = this.x(this.getTick());
    if (!this.drag && (x > this.width - 20 || x < KEYS)) this.scroller.scrollLeft = Math.max(0, this.getTick() * this.zoom - 40);
  }

  draw() {
    const { g, width: W, height: H, bottom } = this, p = this.getProject(), t = this.getTrack();
    g.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    g.fillStyle = '#17191f'; g.fillRect(0, 0, W, H);
    g.font = FONT; g.textBaseline = 'middle';
    if (!t) { g.fillStyle = '#a0a7b6'; g.textAlign = 'center'; g.fillText('세션을 추가하면 여기에 음을 그릴 수 있습니다.', W / 2, H / 2); g.textAlign = 'left'; return; }
    const [lo, hi] = this.range, end = songTicks(p), bar = barTicks(p), xEnd = Math.min(W, this.x(end));
    g.save(); g.beginPath(); g.rect(KEYS, RULER, W - KEYS, bottom - RULER); g.clip();
    for (let pitch = lo; pitch <= hi; pitch++) {
      const y = this.y(pitch); if (y > bottom || y < RULER - ROW) continue;
      g.fillStyle = (t.drum ? pitch % 2 : isBlack(pitch)) ? '#1b1e25' : '#242832'; g.fillRect(KEYS, y, xEnd - KEYS, ROW - 1);
    }
    g.restore();
    const from = Math.max(0, this.tickAt(KEYS)), to = Math.min(end, this.tickAt(W));
    const step = this.grid * this.zoom >= 7 ? this.grid : PPQ;
    for (let k = Math.ceil(from / step) * step; k <= to; k += step) {
      g.fillStyle = k % bar === 0 ? '#5b6272' : k % PPQ === 0 ? '#3b4150' : '#2b303b';
      g.fillRect(Math.round(this.x(k)), RULER, 1, H - RULER);
    }
    // 음
    for (const n of t.notes) {
      const x = this.x(n.start), w = Math.max(3, n.len * this.zoom - 1), y = this.y(n.pitch), sel = this.selection.has(n.id);
      if (x > W || x + w < KEYS) continue;
      g.save(); g.beginPath(); g.rect(KEYS, RULER, W - KEYS, bottom - RULER); g.clip();
      g.globalAlpha = 0.45 + 0.55 * (n.vel / 127); g.fillStyle = t.color;
      g.beginPath(); g.roundRect(x, y + 1, w, ROW - 3, 3); g.fill(); g.globalAlpha = 1;
      if (sel) { g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke(); }
      g.restore();
    }
    // 세기
    g.fillStyle = '#1b1e25'; g.fillRect(KEYS, bottom, W - KEYS, VEL);
    g.fillStyle = '#4a5160'; g.fillRect(0, bottom, W, 1);
    for (const n of t.notes) {
      const x = this.x(n.start); if (x < KEYS || x > W) continue;
      const h = (n.vel / 127) * (VEL - 8);
      g.fillStyle = this.selection.has(n.id) ? '#fff' : t.color; g.fillRect(x, H - h, 4, h);
    }
    // 눈금자와 반복 구간
    g.fillStyle = '#20232b'; g.fillRect(0, 0, W, RULER);
    const lx = Math.max(KEYS, this.x(p.loop.start)), lw = this.x(p.loop.end) - lx;
    if (lw > 0) { g.fillStyle = p.loop.on ? '#e5b93c66' : '#ffffff1c'; g.fillRect(lx, 0, lw, RULER - 1); }
    const every = Math.max(1, Math.ceil(34 / (bar * this.zoom)));
    for (let b = Math.floor(from / bar); b * bar < to; b++) {
      const x = this.x(b * bar); if (b % every || x < KEYS - 1) continue;
      g.fillStyle = '#5b6272'; g.fillRect(Math.round(x), 0, 1, RULER); g.fillStyle = '#d5d9e3'; g.fillText(String(b + 1), x + 5, RULER / 2);
    }
    if (this.drag?.kind === 'box') {
      const { x0, y0, x1, y1 } = this.drag;
      g.fillStyle = '#5b9dff33'; g.strokeStyle = '#5b9dff'; g.lineWidth = 1;
      g.fillRect(x0, y0, x1 - x0, y1 - y0); g.strokeRect(x0, y0, x1 - x0, y1 - y0);
    }
    const px = this.x(this.getTick());
    if (px >= KEYS) { g.fillStyle = '#ff5566'; g.fillRect(px - 1, 0, 2, H); }
    // 건반
    g.save(); g.beginPath(); g.rect(0, RULER, KEYS, bottom - RULER); g.clip();
    for (let pitch = lo; pitch <= hi; pitch++) {
      const y = this.y(pitch); if (y > bottom || y < RULER - ROW) continue;
      const dark = !t.drum && isBlack(pitch);
      g.fillStyle = t.drum ? '#2b2f39' : dark ? '#111318' : '#e6e8ee'; g.fillRect(0, y, KEYS - 1, ROW - 1);
      g.fillStyle = t.drum ? '#d5d9e3' : dark ? '#9aa1b0' : '#2a2e38';
      if (t.drum || pitch % 12 === 0 || this.hover === pitch) g.fillText(t.drum ? DRUM_NAMES[pitch] : pitchName(pitch), 7, y + ROW / 2);
    }
    g.restore();
    g.fillStyle = '#20232b'; g.fillRect(0, bottom, KEYS - 1, VEL); g.fillStyle = '#a0a7b6'; g.fillText('세기', 7, bottom + VEL / 2);
  }

  pos(e) { const r = this.canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  hit(x, y) {
    const t = this.getTrack(), tick = this.tickAt(x), pitch = this.pitchAt(y);
    for (let i = t.notes.length - 1; i >= 0; i--) {
      const n = t.notes[i];
      if (n.pitch === pitch && tick >= n.start && tick < Math.max(n.start + n.len, n.start + 4 / this.zoom)) return n;
    }
    return null;
  }
  selected() { return this.getTrack()?.notes.filter((n) => this.selection.has(n.id)) ?? []; }

  down(e) {
    const t = this.getTrack(); if (!t || this.drag) return;
    this.scroller.focus({ preventScroll: true });
    const [x, y] = this.pos(e), p = this.getProject(), end = songTicks(p);
    this.canvas.setPointerCapture(e.pointerId);
    if (y < RULER) { if (x >= KEYS && e.button === 0) this.drag = { kind: 'ruler', x0: x, moved: false }; return; }
    if (x < KEYS) { if (y < this.bottom) { this.drag = { kind: 'key', pitch: this.pitchAt(y) }; this.preview(this.drag.pitch); } return; }
    if (y >= this.bottom) { this.drag = { kind: 'vel' }; this.setVelocity(x, y); return; }
    const n = this.hit(x, y);
    if (e.button === 2) { this.drag = { kind: 'erase' }; if (n) this.remove([n]); return; }
    if (e.button !== 0) return;
    if (!n && e.shiftKey) { this.drag = { kind: 'box', x0: x, y0: y, x1: x, y1: y, base: new Set(e.ctrlKey ? this.selection : []) }; return; }
    if (!n) {
      const start = this.snap(this.tickAt(x)), pitch = this.pitchAt(y);
      if (start < 0 || start >= end || pitch < this.range[0] || pitch > this.range[1]) return;
      const note = { id: newId(), pitch, start, len: Math.min(t.drum ? this.grid : this.lastLen, end - start), vel: 96 };
      t.notes.push(note); this.selection = new Set([note.id]);
      this.preview(pitch, note.vel);
      this.drag = { kind: 'size', orig: [{ n: note, len: note.len }], grabbed: note, x0: x, fresh: true };
      this.changed(); return;
    }
    if (e.ctrlKey) { this.selection.has(n.id) ? this.selection.delete(n.id) : this.selection.add(n.id); this.draw(); return; }
    if (!this.selection.has(n.id)) this.selection = new Set([n.id]);
    this.preview(n.pitch, n.vel);
    const edge = this.x(n.start + n.len) - x, orig = this.selected().map((q) => ({ n: q, start: q.start, pitch: q.pitch, len: q.len }));
    this.drag = { kind: edge < Math.min(8, (n.len * this.zoom) / 3) ? 'size' : 'move', orig, grabbed: n, x0: x, y0: y, pitch: n.pitch };
    this.draw();
  }
  move(e) {
    const [x, y] = this.pos(e), d = this.drag;
    if (!d) {
      const t = this.getTrack(); if (!t) return;
      const inGrid = x > KEYS && y > RULER && y < this.bottom, n = inGrid && this.hit(x, y);
      this.canvas.style.cursor = y < RULER || x < KEYS ? 'pointer' : !inGrid ? 'ns-resize' : n ? (this.x(n.start + n.len) - x < Math.min(8, (n.len * this.zoom) / 3) ? 'ew-resize' : 'grab') : 'crosshair';
      const hover = y > RULER && y < this.bottom ? this.pitchAt(y) : null;
      if (hover !== this.hover) { this.hover = hover; this.draw(); }
      return;
    }
    const end = songTicks(this.getProject()), [lo, hi] = this.range;
    if (d.kind === 'ruler' && (d.moved || Math.abs(x - d.x0) > 5)) {
      d.moved = true;
      const q = (v) => Math.max(0, Math.min(end, Math.round(this.tickAt(v) / PPQ) * PPQ)), a = q(Math.min(d.x0, x)), b = q(Math.max(d.x0, x));
      if (b > a) { Object.assign(this.getProject().loop, { on: true, start: a, end: b }); this.changed(); }
    } else if (d.kind === 'key') {
      const k = this.pitchAt(y); if (k !== d.pitch && k >= lo && k <= hi) { d.pitch = k; this.preview(k); }
    } else if (d.kind === 'vel') this.setVelocity(x, y);
    else if (d.kind === 'erase') { const n = this.hit(x, y); if (n) this.remove([n]); }
    else if (d.kind === 'box') {
      d.x1 = Math.max(KEYS, x); d.y1 = Math.max(RULER, Math.min(this.bottom, y));
      const [a, b] = [Math.min(d.x0, d.x1), Math.max(d.x0, d.x1)], [c, f] = [Math.min(d.y0, d.y1), Math.max(d.y0, d.y1)];
      this.selection = new Set(d.base);
      for (const n of this.getTrack().notes) if (this.x(n.start + n.len) > a && this.x(n.start) < b && this.y(n.pitch) + ROW > c && this.y(n.pitch) < f) this.selection.add(n.id);
      this.draw();
    } else if (d.kind === 'size') {
      if (d.fresh && Math.abs(x - d.x0) < 5) return;
      d.fresh = false;
      const g = d.grabbed, o = d.orig.find((q) => q.n === g), edge = Math.max(g.start + this.grid, Math.ceil(this.tickAt(x) / this.grid) * this.grid), delta = edge - (g.start + o.len);
      for (const q of d.orig) q.n.len = Math.max(Math.min(this.grid, q.len), Math.min(end - q.n.start, q.len + delta));
      this.lastLen = g.len; this.changed();
    } else if (d.kind === 'move') {
      if (!d.moved && Math.hypot(x - d.x0, y - d.y0) < 4) return;
      d.moved = true;
      const o = d.orig.find((q) => q.n === d.grabbed);
      let dt = Math.round((x - d.x0) / this.zoom / this.grid) * this.grid, dp = this.pitchAt(y) - o.pitch;
      dt = Math.max(-Math.min(...d.orig.map((q) => q.start)), Math.min(dt, Math.min(...d.orig.map((q) => end - q.start - q.len))));
      dp = Math.max(lo - Math.min(...d.orig.map((q) => q.pitch)), Math.min(dp, hi - Math.max(...d.orig.map((q) => q.pitch))));
      for (const q of d.orig) { q.n.start = q.start + dt; q.n.pitch = q.pitch + dp; }
      if (d.grabbed.pitch !== d.pitch) { d.pitch = d.grabbed.pitch; this.preview(d.pitch, d.grabbed.vel); }
      this.changed();
    }
  }
  up(e) {
    const d = this.drag; this.drag = null;
    if (!d) return;
    if (d.kind === 'ruler' && !d.moved) this.seek(Math.max(0, Math.round(this.tickAt(this.pos(e)[0]) / this.grid) * this.grid));
    if (d.kind === 'move' && !d.moved) this.lastLen = d.grabbed.len;
    this.commit(); this.draw();
  }
  setVelocity(x, y) {
    const vel = Math.round(Math.max(1, Math.min(127, ((this.height - y) / (VEL - 8)) * 127)));
    const near = this.getTrack().notes.filter((n) => Math.abs(this.x(n.start) + 2 - x) < 6);
    const chosen = near.filter((n) => this.selection.has(n.id));
    for (const n of chosen.length ? chosen : near) n.vel = vel;
    if (near.length) this.changed();
  }
  remove(notes) {
    const ids = new Set(notes.map((n) => n.id)), t = this.getTrack();
    t.notes = t.notes.filter((n) => !ids.has(n.id));
    for (const id of ids) this.selection.delete(id);
    this.changed();
  }
  /** 방향키: 음높이나 위치를 옮긴다 */
  nudge(dt, dp) {
    const s = this.selected(), [lo, hi] = this.range, end = songTicks(this.getProject());
    if (!s.length || s.some((n) => n.start + dt < 0 || n.start + n.len + dt > end || n.pitch + dp < lo || n.pitch + dp > hi)) return;
    for (const n of s) { n.start += dt; n.pitch += dp; }
    if (dp) this.preview(s[0].pitch, s[0].vel);
    this.changed(); this.commit();
  }
}
