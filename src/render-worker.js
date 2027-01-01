import { encodeWav, renderSong } from './export.js';
self.onmessage = async ({ data }) => {
  try {
    const pcm = await renderSong(data.project, data.soundBank, { onProgress: (value) => self.postMessage({ type: 'progress', value }) });
    const wav = encodeWav(pcm);
    self.postMessage({ type: 'done', wav }, [wav.buffer]);
  } catch (e) { self.postMessage({ type: 'error', message: String(e?.message ?? e) }); }
};
