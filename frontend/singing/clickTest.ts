/**
 * B｜「一邊播節拍、一邊錄麥克風」的共用流程（延遲校正、裝置檢查的回音偵測都用它）。
 *
 * 節拍用 <audio> 播放（和伴奏同一條路徑），麥克風用 AudioWorklet 錄（每個樣本都有時間戳），
 * 播放期間不斷記下「<audio>.currentTime ↔ AudioContext 時間」來對時，
 * 最後把起音時間和節拍時間都換到 AudioContext 時鐘上回傳。
 */
import { getAudioEngine, resumeAudioEngine } from "./audioEngine";
import { type ClickTrack, detectOnsets } from "./latency";
import { type CapturedAudio, startMicCapture } from "./micCapture";
import { encodeWavMono } from "./wav";

export interface ClickTestResult {
  recording: CapturedAudio;
  /** 麥克風收到的起音（AudioContext 時間，秒） */
  onsets: number[];
  /** 每一拍播出的時間（AudioContext 時間，秒），和 track.clickTimes 一一對應 */
  clicks: number[];
}

export interface ClickTest {
  /** 播完並分析好時 resolve；被 cancel() 時回傳 null */
  done: Promise<ClickTestResult | null>;
  cancel(): void;
}

export class ClickTestError extends Error {}

export async function startClickTest(
  stream: MediaStream,
  track: ClickTrack,
  { volume = 1, onBeat }: { volume?: number; onBeat?: (index: number) => void } = {},
): Promise<ClickTest> {
  const capture = await startMicCapture(stream).catch(() => {
    throw new ClickTestError("這個瀏覽器不支援需要的錄音功能（AudioWorklet）。");
  });
  const url = URL.createObjectURL(encodeWavMono(track.samples, track.sampleRate));
  const audio = new Audio(url);
  // 跟畫面 5 一樣經過共用 AudioContext 播放（useStemPlayer 的 echoReference）：
  // 兩條路的輸出延遲差約 20 ms，校正要量的是唱歌時實際走的那條
  const engine = getAudioEngine();
  let gain: GainNode | null = null;
  if (engine) {
    gain = engine.ctx.createGain();
    gain.gain.value = volume;
    engine.ctx.createMediaElementSource(audio).connect(gain).connect(engine.referenceBus);
  } else audio.volume = volume;

  let raf = 0;
  let finished = false;
  let resolveDone: (r: ClickTestResult | null) => void = () => {};
  const done = new Promise<ClickTestResult | null>((r) => (resolveDone = r));

  const end = () => {
    finished = true;
    cancelAnimationFrame(raf);
    audio.pause();
    gain?.disconnect();
    URL.revokeObjectURL(url);
    onBeat?.(-1);
  };

  // 對時：<audio>.currentTime 每次更新時，記下當下的 AudioContext 時間
  const clockOffsets: number[] = [];
  let lastPos = -1;
  const tick = () => {
    const pos = audio.currentTime;
    if (!audio.paused && pos > 0 && pos !== lastPos) {
      clockOffsets.push(capture.now() - pos);
      lastPos = pos;
    }
    onBeat?.(track.clickTimes.findLastIndex((t) => t <= pos));
    raf = requestAnimationFrame(tick);
  };

  audio.onended = async () => {
    if (finished) return;
    end();
    const recording = await capture.stop();
    const offset = median(clockOffsets);
    resolveDone({
      recording,
      onsets: detectOnsets(recording.samples, recording.sampleRate).map((t) => t + recording.startTime),
      clicks: track.clickTimes.map((t) => t + offset),
    });
  };

  try {
    if (engine) await resumeAudioEngine();
    await audio.play();
  } catch {
    end();
    void capture.stop();
    throw new ClickTestError("節拍聲播放失敗，請再按一次。");
  }
  raf = requestAnimationFrame(tick);

  return {
    done,
    cancel() {
      if (finished) return;
      end();
      void capture.stop();
      resolveDone(null);
    },
  };
}

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
