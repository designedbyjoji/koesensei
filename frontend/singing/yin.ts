/**
 * YIN 即時音高偵測（低延遲，給 usePitch 用；唱完後的精確分析由後端 pYIN 負責）。
 * de Cheveigné & Kawahara (2002)。
 */
import type { Hz } from "@/contracts";

export interface YinOptions {
  threshold?: number;
  fmin?: Hz;
  fmax?: Hz;
  /** 音量低於此 RMS 視為無聲 */
  minRms?: number;
}

export interface PitchEstimate {
  hz: Hz | null;
  /** 0..1，越高越可信 */
  clarity: number;
  rms: number;
}

export function detectPitch(buf: Float32Array, sampleRate: number, opts: YinOptions = {}): PitchEstimate {
  const { threshold = 0.15, fmin = 70, fmax = 1000, minRms = 0.01 } = opts;
  const n = buf.length;
  let sumSq = 0;
  for (let i = 0; i < n; i++) sumSq += buf[i] * buf[i];
  const rms = Math.sqrt(sumSq / n);
  if (rms < minRms) return { hz: null, clarity: 0, rms };

  const tauMin = Math.max(2, Math.floor(sampleRate / fmax));
  const tauMax = Math.min(Math.floor(sampleRate / fmin), Math.floor(n / 2));
  const w = n - tauMax;
  const d = new Float32Array(tauMax + 1);

  // 差分函數
  for (let tau = 1; tau <= tauMax; tau++) {
    let s = 0;
    for (let i = 0; i < w; i++) {
      const diff = buf[i] - buf[i + tau];
      s += diff * diff;
    }
    d[tau] = s;
  }
  // 累積平均正規化
  d[0] = 1;
  let running = 0;
  for (let tau = 1; tau <= tauMax; tau++) {
    running += d[tau];
    d[tau] = running === 0 ? 1 : (d[tau] * tau) / running;
  }
  // 第一個低於門檻的谷底
  let tau = -1;
  for (let t = tauMin; t < tauMax; t++) {
    if (d[t] < threshold) {
      while (t + 1 < tauMax && d[t + 1] < d[t]) t++;
      tau = t;
      break;
    }
  }
  if (tau === -1) return { hz: null, clarity: 0, rms };

  // 拋物線內插
  const a = d[tau - 1];
  const b = d[tau];
  const c = d[tau + 1] ?? b;
  const denom = a - 2 * b + c;
  const shift = denom !== 0 ? (0.5 * (a - c)) / denom : 0;
  return { hz: sampleRate / (tau + shift), clarity: 1 - b, rms };
}
