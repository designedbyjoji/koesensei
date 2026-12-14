/**
 * 錄音格式統一：交給 C 之前一律轉成 WAV mono 16 kHz（見 AGENTS.md 單位約定）。
 */
export const TARGET_SAMPLE_RATE = 16000;

export function encodeWavMono(samples: Float32Array, sampleRate: number): Blob {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + samples.length * 2, true);
  str(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, s * 0x7fff, true);
  }
  return new Blob([buf], { type: "audio/wav" });
}

/** 多聲道 16-bit WAV（診斷用：麥克風／參考訊號／消除後 三軌對齊放在一個檔案） */
export function encodeWavChannels(channels: Float32Array[], sampleRate: number): Blob {
  const ch = channels.length;
  const n = Math.min(...channels.map((c) => c.length));
  const buf = new ArrayBuffer(44 + n * ch * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + n * ch * 2, true);
  str(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, ch, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * ch * 2, true);
  v.setUint16(32, ch * 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, n * ch * 2, true);
  for (let i = 0, o = 44; i < n; i++) {
    for (let c = 0; c < ch; c++, o += 2) v.setInt16(o, Math.max(-1, Math.min(1, channels[c][i])) * 0x7fff, true);
  }
  return new Blob([buf], { type: "audio/wav" });
}

/** 重新取樣（單聲道），用瀏覽器內建的重取樣器（有抗混疊） */
export async function resampleMono(samples: Float32Array, fromRate: number, toRate: number): Promise<Float32Array> {
  if (fromRate === toRate || samples.length === 0) return samples;
  const frames = Math.max(1, Math.ceil((samples.length * toRate) / fromRate));
  const offline = new OfflineAudioContext(1, frames, toRate);
  const buffer = offline.createBuffer(1, samples.length, fromRate);
  buffer.copyToChannel(Float32Array.from(samples), 0);
  const src = offline.createBufferSource();
  src.buffer = buffer;
  src.connect(offline.destination);
  src.start();
  return (await offline.startRendering()).getChannelData(0);
}

/** 讀回 encodeWavMono 產生的 WAV（16-bit PCM；多聲道只取第一軌）。格式不對時丟錯。 */
export function decodeWavMono(buf: ArrayBuffer): { samples: Float32Array; sampleRate: number } {
  const v = new DataView(buf);
  const tag = (o: number) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  if (buf.byteLength < 12 || tag(0) !== "RIFF" || tag(8) !== "WAVE") throw new Error("不是 WAV 檔");
  let channels = 1;
  let sampleRate = 0;
  for (let o = 12; o + 8 <= buf.byteLength; ) {
    const id = tag(o);
    const size = v.getUint32(o + 4, true);
    if (id === "fmt ") {
      if (v.getUint16(o + 8, true) !== 1 || v.getUint16(o + 22, true) !== 16) throw new Error("只支援 16-bit PCM WAV");
      channels = v.getUint16(o + 10, true);
      sampleRate = v.getUint32(o + 12, true);
    } else if (id === "data") {
      if (!sampleRate) throw new Error("WAV 缺少 fmt 區塊");
      const n = Math.floor(Math.min(size, buf.byteLength - o - 8) / (2 * channels));
      const samples = new Float32Array(n);
      for (let i = 0; i < n; i++) samples[i] = v.getInt16(o + 8 + i * 2 * channels, true) / 0x8000;
      return { samples, sampleRate };
    }
    o += 8 + size + (size % 2);
  }
  throw new Error("WAV 缺少 data 區塊");
}
