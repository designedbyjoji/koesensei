/**
 * B｜即時音高「去尖刺＋重新判斷」：把一兩幀突然跳很遠的音高（殘留伴奏的低音、雜訊）換掉或丟掉。
 *
 * 每一幀：
 * 1. 跟最近 windowSec 秒內已接受的音高（中位數）比，忽略八度後差超過 maxJump 半音 → 可疑
 * 2. 可疑時重新判斷：同一段聲音只在「最近音高 ± rejudgeRange 半音」裡找；找到清楚的音高就用它
 * 3. 找不到就丟掉這一幀（hz = null）；但如果新音高連續 confirmFrames 幀都差不多 → 是真的跳音，接受
 *
 * 八度誤差不在這裡處理：畫面會摺到最近的八度、評分也先 foldCents，不影響。
 * 只改 usePitch 輸出的 hz，所以畫面和評分（C 的 scoreLine）都會用到清理後的結果。
 */
import type { PitchEstimate } from "./yin";

export interface TrackerOptions {
  /** 忽略八度後，離最近音高超過幾個半音算可疑 */
  maxJump?: number;
  /** 重新判斷時，在最近音高上下幾個半音內找 */
  rejudgeRange?: number;
  /** 參考最近多久的音高（秒） */
  windowSec?: number;
  /** 新音高連續幾幀一致就當成真的跳音 */
  confirmFrames?: number;
}

export type Rejudge = (fmin: number, fmax: number) => PitchEstimate | null;

export interface TrackedPitch extends PitchEstimate {
  /** 這一幀是重新判斷後的結果 */
  rejudged?: boolean;
  /** 這一幀被當成尖刺丟掉（原本的 hz 放在這裡，給診斷用） */
  droppedHz?: number;
}

const midiOf = (hz: number) => 69 + 12 * Math.log2(hz / 440);
const hzOf = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
/** 忽略八度的距離（半音，0～6） */
const foldedDistance = (a: number, b: number) => Math.abs((((a - b) % 12) + 18) % 12 - 6);

function median(v: number[]) {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function createPitchTracker({ maxJump = 4, rejudgeRange = 3, windowSec = 0.15, confirmFrames = 3 }: TrackerOptions = {}) {
  let history: { t: number; midi: number }[] = [];
  let pending: { midi: number; n: number } | null = null;

  /** 記錄時搬到參考音高的同一個八度，避免八度誤差把中位數拉歪 */
  const accept = (t: number, midi: number, ref: number | null) => {
    history.push({ t, midi: ref === null ? midi : ref + ((((midi - ref) % 12) + 18) % 12) - 6 });
  };

  return {
    /** t：這一幀的時間（秒，任何單調時鐘）；rejudge：在 [fmin, fmax] Hz 內重新偵測同一段聲音 */
    next(t: number, est: PitchEstimate, rejudge: Rejudge): TrackedPitch {
      history = history.filter((h) => t - h.t <= windowSec);
      if (est.hz === null) {
        pending = null;
        return est;
      }
      const m = midiOf(est.hz);
      if (history.length < 3) {
        accept(t, m, history.length ? history[history.length - 1].midi : null);
        pending = null;
        return est;
      }
      const ref = median(history.map((h) => h.midi));
      if (foldedDistance(m, ref) <= maxJump) {
        accept(t, m, ref);
        pending = null;
        return est;
      }

      // 可疑：記下來看是不是真的跳音
      pending = pending && Math.abs(m - pending.midi) <= 1 ? { midi: m, n: pending.n + 1 } : { midi: m, n: 1 };
      if (pending.n >= confirmFrames) {
        history = [{ t, midi: m }];
        pending = null;
        return est;
      }
      const r = rejudge(hzOf(ref - rejudgeRange), hzOf(ref + rejudgeRange));
      if (r && r.hz !== null) {
        accept(t, midiOf(r.hz), ref);
        return { ...r, rejudged: true };
      }
      return { ...est, hz: null, droppedHz: est.hz };
    },
    reset() {
      history = [];
      pending = null;
    },
  };
}
