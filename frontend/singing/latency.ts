/**
 * B｜延遲校正的計算部分（純函式，沒有 UI、不碰 Web Audio，方便測試）。
 *
 * 流程：播放固定間隔的節拍聲 → 使用者跟著拍手（或唱「嗒」）→ 錄下麥克風
 * → detectOnsets() 找出每次拍手的時間 → estimateLatency() 和節拍時間配對，取中位數。
 *
 * 量到的值 =「伴奏輸出延遲 + 麥克風輸入延遲」（再加上使用者本身拍早拍晚的習慣），
 * 也就是 SingingSession.latencyOffset 的意義：麥克風收到的聲音比伴奏晚多少秒。
 * 所有時間單位都是秒，以錄音開始為 0（節拍時間也要用同一個時間軸）。
 */

export interface OnsetOptions {
  /** 包絡線的 hop（樣本數） */
  hop?: number;
  /** 起音門檻 = 噪音底 × 這個倍數 */
  floorRatio?: number;
  /** 最低絕對門檻（RMS），避免安靜環境裡把雜訊當成拍手 */
  minLevel?: number;
  /** 兩次起音之間至少隔多久（秒） */
  minGap?: number;
}

/** 找出錄音裡每個「突然變大聲」的時間點（秒）。 */
export function detectOnsets(buf: Float32Array, sampleRate: number, opts: OnsetOptions = {}): number[] {
  const hop = opts.hop ?? 128;
  const floorRatio = opts.floorRatio ?? 6;
  const minLevel = opts.minLevel ?? 0.02;
  const minGap = opts.minGap ?? 0.15;

  const frames = Math.floor(buf.length / hop);
  if (frames < 2) return [];
  const env = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) sum += buf[i] * buf[i];
    env[f] = Math.sqrt(sum / hop);
  }

  const floor = median(Array.from(env));
  const threshold = Math.max(floor * floorRatio, minLevel);
  const onsets: number[] = [];
  let lastOnset = -Infinity;
  for (let f = 1; f < frames; f++) {
    if (env[f] < threshold || env[f - 1] >= threshold) continue;
    // 在這個 frame（和前一個）裡找第一個超過門檻的樣本，精度到 1 個樣本
    let at = f * hop;
    for (let i = (f - 1) * hop; i < (f + 1) * hop; i++) {
      if (Math.abs(buf[i]) >= threshold) {
        at = i;
        break;
      }
    }
    const t = at / sampleRate;
    if (t - lastOnset < minGap) continue;
    onsets.push(t);
    lastOnset = t;
  }
  return onsets;
}

export interface LatencyOptions {
  /** 拍手比節拍早多少以內還算同一拍（秒） */
  maxEarly?: number;
  /** 最大可接受延遲（秒）；要小於節拍間隔，不然會配到下一拍 */
  maxLatency?: number;
  /** 至少要配到幾拍 */
  minMatches?: number;
  /** 配對結果的離散程度（四分位距）上限（秒），超過代表拍子不穩、結果不可信 */
  maxSpread?: number;
}

export type LatencyEstimate =
  | { ok: true; latency: number; matched: number; spread: number }
  | { ok: false; reason: "tooFewClaps" | "unsteady"; matched: number; spread: number | null };

/** 把拍手時間和節拍時間配對，回傳延遲（中位數）。 */
export function estimateLatency(onsets: number[], clickTimes: number[], opts: LatencyOptions = {}): LatencyEstimate {
  const maxEarly = opts.maxEarly ?? 0.1;
  const maxLatency = opts.maxLatency ?? 0.4;
  const minMatches = opts.minMatches ?? 4;
  const maxSpread = opts.maxSpread ?? 0.04;

  const deltas: number[] = [];
  let i = 0;
  for (const click of clickTimes) {
    while (i < onsets.length && onsets[i] < click - maxEarly) i++;
    if (i < onsets.length && onsets[i] <= click + maxLatency) {
      deltas.push(onsets[i] - click);
      i++;
    }
  }
  if (deltas.length < minMatches) return { ok: false, reason: "tooFewClaps", matched: deltas.length, spread: null };

  const sorted = [...deltas].sort((a, b) => a - b);
  const spread = quantile(sorted, 0.75) - quantile(sorted, 0.25);
  if (spread > maxSpread) return { ok: false, reason: "unsteady", matched: deltas.length, spread };
  return { ok: true, latency: quantile(sorted, 0.5), matched: deltas.length, spread };
}

/** 節拍時間表：從 start 秒開始，每拍間隔 60/bpm 秒。 */
export function clickSchedule(start: number, bpm: number, count: number): number[] {
  return Array.from({ length: count }, (_, k) => start + (k * 60) / bpm);
}

export interface ClickTrackOptions {
  sampleRate?: number;
  bpm?: number;
  /** 預備拍數（音比較高，拍手模式不用拍） */
  countIn?: number;
  /** 要量的拍數 */
  count?: number;
  /** 第一拍前的空白（秒） */
  lead?: number;
  /** 最後一拍後的空白（秒），讓最後一拍的延遲也錄得到 */
  tail?: number;
}

export interface ClickTrack {
  samples: Float32Array;
  sampleRate: number;
  /** 每一拍在音檔裡的時間（秒），前 countIn 個是預備拍 */
  clickTimes: number[];
  countIn: number;
}

/** 產生校正用的節拍音檔：起音很陡的短促「嗶」，方便偵測。 */
export function buildClickTrack(opts: ClickTrackOptions = {}): ClickTrack {
  const sampleRate = opts.sampleRate ?? 44100;
  const bpm = opts.bpm ?? 80;
  const countIn = opts.countIn ?? 4;
  const count = opts.count ?? 8;
  const lead = opts.lead ?? 0.6;
  const tail = opts.tail ?? 1;

  const clickTimes = clickSchedule(lead, bpm, countIn + count);
  const samples = new Float32Array(Math.ceil((clickTimes.at(-1)! + tail) * sampleRate));
  const clickLen = Math.round(0.03 * sampleRate);
  clickTimes.forEach((t, k) => {
    const hz = k < countIn ? 1760 : 1320;
    const start = Math.round(t * sampleRate);
    for (let i = 0; i < clickLen; i++) {
      samples[start + i] = 0.8 * Math.sin((2 * Math.PI * hz * i) / sampleRate) * Math.exp(-i / (0.006 * sampleRate));
    }
  });
  return { samples, sampleRate, clickTimes, countIn };
}

function median(xs: number[]): number {
  return quantile([...xs].sort((a, b) => a - b), 0.5);
}

function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * 伴奏回音判定：播放節拍時，麥克風是不是「每一拍都在固定延遲後收到聲音」。
 * 使用者自己說話或唱歌不會造成這種規律，所以試錄時一邊說話也能判斷。
 */
export function detectEcho(onsets: number[], clickTimes: number[]): boolean {
  const est = estimateLatency(onsets, clickTimes, {
    minMatches: Math.max(3, Math.ceil(clickTimes.length * 0.6)),
    maxSpread: 0.02,
  });
  return est.ok;
}
