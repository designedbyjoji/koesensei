/**
 * B｜音高線的顯示平滑（只影響畫面，不影響評分；評分用的原始樣本不變）。
 *
 * 即時 YIN 每一幀都獨立估計，偶爾會有單幀的跳點（氣音、子音、八度誤判），直接連線就是一根根尖刺。
 * 做法分兩步，都以「時間」為半徑，螢幕更新率 60／120 Hz 都一樣：
 * 1. 去尖刺：和前後 ±42 ms 的中位數差超過 0.9 個半音的點，換成中位數（真的換音會持續好幾幀，不會被換掉）
 * 2. 平滑：±58 ms 內的點加權平均（越近權重越大），但最多只修正 0.42 個半音，換音的轉折不會被抹平
 * 連線時，沒聲音的空檔在 145 ms 內就接起來（短暫掉幀不斷線），相鄰兩點跳超過 maxJump 個半音則斷開。
 */

export const TRACK_SMOOTHING = {
  medianRadius: 0.042,
  maxMedianSamples: 9,
  spikeSemitones: 0.9,
  smoothRadius: 0.058,
  maxCorrection: 0.42,
  bridgeGap: 0.145,
  maxJump: 5,
};

export type TrackSmoothing = typeof TRACK_SMOOTHING;

/**
 * times：遞增的時間（秒）；midis：音高（MIDI，可帶小數），NaN = 沒有音高。
 * 回傳平滑後的音高（NaN 的位置仍是 NaN）。
 */
export function smoothTrack(times: ArrayLike<number>, midis: ArrayLike<number>, o: TrackSmoothing = TRACK_SMOOTHING): Float64Array {
  const n = midis.length;
  const despiked = new Float64Array(n);
  const window: { d: number; m: number }[] = [];
  for (let i = 0; i < n; i++) {
    const m = midis[i];
    if (Number.isNaN(m)) {
      despiked[i] = Number.NaN;
      continue;
    }
    window.length = 0;
    for (let j = i; j >= 0 && times[i] - times[j] <= o.medianRadius; j--) {
      if (!Number.isNaN(midis[j])) window.push({ d: times[i] - times[j], m: midis[j] });
    }
    for (let j = i + 1; j < n && times[j] - times[i] <= o.medianRadius; j++) {
      if (!Number.isNaN(midis[j])) window.push({ d: times[j] - times[i], m: midis[j] });
    }
    if (window.length < 3) {
      despiked[i] = m;
      continue;
    }
    if (window.length > o.maxMedianSamples) {
      window.sort((a, b) => a.d - b.d);
      window.length = o.maxMedianSamples;
    }
    const sorted = window.map((w) => w.m).sort((a, b) => a - b);
    const med = sorted[sorted.length >> 1];
    despiked[i] = Math.abs(m - med) >= o.spikeSemitones ? med : m;
  }

  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const base = despiked[i];
    if (Number.isNaN(base)) {
      out[i] = Number.NaN;
      continue;
    }
    let sum = 0;
    let weight = 0;
    const add = (j: number) => {
      const w = (1 - Math.abs(times[j] - times[i]) / (o.smoothRadius + 1e-3)) ** 2;
      sum += despiked[j] * w;
      weight += w;
    };
    for (let j = i; j >= 0 && times[i] - times[j] <= o.smoothRadius; j--) if (!Number.isNaN(despiked[j])) add(j);
    for (let j = i + 1; j < n && times[j] - times[i] <= o.smoothRadius; j++) if (!Number.isNaN(despiked[j])) add(j);
    const avg = weight > 0 ? sum / weight : base;
    out[i] = base + Math.max(-o.maxCorrection, Math.min(o.maxCorrection, avg - base));
  }
  return out;
}

/** 兩個有音高的相鄰點要不要連線：dt 秒、dm 半音 */
export const shouldConnect = (dt: number, dm: number, o: TrackSmoothing = TRACK_SMOOTHING) =>
  dt <= o.bridgeGap && Math.abs(dm) <= o.maxJump;
