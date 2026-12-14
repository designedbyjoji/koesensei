/**
 * 錄音壓縮（B）：把要交給 C 的 WAV（mono 16 kHz）壓成 WebM Opus 32 kbps，存雲端用。
 * 一首 4 分鐘約 1 MB（WAV 約 7.7 MB）。分析仍然用 WAV，這裡只影響保存與回放。
 *
 * 用瀏覽器的 WebCodecs AudioEncoder（Chrome、Edge、Firefox 130+、Safari 26+）；
 * 不支援或編碼失敗時回傳 null，呼叫的人改存原本的 WAV。
 */
import { decodeWavMono } from "./wav";

export const OPUS_BITRATE = 32_000;
export const OPUS_MIME = "audio/webm";

export async function wavToOpus(wav: Blob): Promise<Blob | null> {
  if (typeof AudioEncoder === "undefined") return null;
  try {
    // 只有要壓縮時才載入（約 100 KB），不影響其他畫面
    const { AudioSample, AudioSampleSource, BufferTarget, Output, Quality, WebMOutputFormat, canEncodeAudio } = await import("mediabunny");
    const { samples, sampleRate } = decodeWavMono(await wav.arrayBuffer());
    const quality = new Quality({ bitrate: OPUS_BITRATE });
    if (!samples.length || !(await canEncodeAudio("opus", { numberOfChannels: 1, sampleRate, quality }))) return null;

    const target = new BufferTarget();
    const output = new Output({ format: new WebMOutputFormat(), target });
    const source = new AudioSampleSource({ codec: "opus", quality });
    output.addAudioTrack(source);
    await output.start();
    // 一次送 1 秒，避免一次建出整首歌大小的 AudioData
    for (let i = 0; i < samples.length; i += sampleRate) {
      const sample = new AudioSample({
        data: samples.slice(i, i + sampleRate),
        format: "f32",
        numberOfChannels: 1,
        sampleRate,
        timestamp: i / sampleRate,
      });
      await source.add(sample);
      sample.close();
    }
    source.close();
    await output.finalize();
    return target.buffer ? new Blob([target.buffer], { type: OPUS_MIME }) : null;
  } catch (e) {
    console.warn("[opus] 壓縮失敗，改存 WAV", e);
    return null;
  }
}
