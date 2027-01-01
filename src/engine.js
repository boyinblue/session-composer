import { WorkletSynthesizer } from 'spessasynth_lib';
import processorUrl from '../node_modules/spessasynth_lib/dist/spessasynth_processor.min.js?url';

export const loadSoundBank = async () => {
  const r = await fetch('./soundfont/MuseScore_General.sf3');
  if (!r.ok) throw new Error('음원 파일을 찾을 수 없습니다.');
  return r.arrayBuffer();
};

export async function createEngine() {
  const ctx = new AudioContext({ latencyHint: 'interactive' });
  await ctx.audioWorklet.addModule(processorUrl);
  const synth = new WorkletSynthesizer(ctx);
  const out = ctx.createGain();
  synth.connect(out); out.connect(ctx.destination);
  await synth.soundBankManager.addSoundBank(await loadSoundBank(), 'main');
  await synth.isReady;
  return {
    synth,
    now: () => ctx.currentTime,
    resume: () => ctx.resume(),
    /** 이미 예약된 음이 지나갈 때까지 소리를 막고 모두 끈다 */
    async silence(seconds) {
      const g = out.gain;
      g.cancelScheduledValues(ctx.currentTime);
      g.setTargetAtTime(0, ctx.currentTime, 0.008);
      await new Promise((r) => setTimeout(r, seconds * 1000));
      synth.stopAll(true);
      g.cancelScheduledValues(ctx.currentTime);
      g.setValueAtTime(1, ctx.currentTime + 0.02);
    },
    preview(channel, pitch, vel = 96) {
      const t = ctx.currentTime;
      synth.noteOn(channel, pitch, vel, { time: t });
      synth.noteOff(channel, pitch, { time: t + 0.3 });
    },
  };
}
