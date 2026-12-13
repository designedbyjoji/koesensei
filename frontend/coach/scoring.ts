/**
 * C｜即時評分函式（簡化版）。給 B 的逐句回饋、D 的段落練習使用。
 * 唱完後的精確版在 backend/coach/scoring.py，兩者用同一套規則（容許範圍、達標門檻）。
 *
 * 數值都是暫定，C 之後依 T 的試唱結果調整。
 */
import type { Cents, LyricLine, PassState, ScoringMode, Seconds, Semitones, Timing } from "@/contracts";
import { centsBetween, foldCents, type PitchSample, shiftHz } from "@/frontend/shared/music";

/** 音準容許範圍（音分）：特訓 ±50、娛樂 ±100 */
export const TOLERANCE_CENTS: Record<ScoringMode, Cents> = { casual: 100, training: 50 };
/** 段落練習一次「達標」的分數門檻 */
export const PASS_THRESHOLD: Record<ScoringMode, number> = { casual: 70, training: 80 };
/** 進拍判定：起唱偏移超過這個秒數算稍早／稍晚 */
export const TIMING_TOLERANCE: Seconds = 0.08;
/** 音準問題提示門檻（音分） */
export const PITCH_ISSUE_CENTS: Cents = 50;

export function passState(score: number, mode: ScoringMode): PassState {
  const pass = mode === "training" ? 85 : 75;
  if (score >= pass) return "pass";
  if (score >= pass - 15) return "close";
  return "fail";
}

/** 這個音是否算「唱準」（八度誤差不扣分） */
export function isHit(hz: number | null, targetHzOriginalKey: number | null, keyShift: Semitones, mode: ScoringMode) {
  if (hz === null || targetHzOriginalKey === null) return false;
  return Math.abs(foldCents(centsBetween(hz, shiftHz(targetHzOriginalKey, keyShift)))) <= TOLERANCE_CENTS[mode];
}

export interface WordScore {
  wordIndex: number;
  frames: number;
  voiced: number;
  hits: number;
  meanCents: Cents | null;
}

export interface LineScore {
  lineIndex: number;
  score: number;
  hitRate: number;
  meanCents: Cents | null;
  timing: Timing;
  timingOffset: Seconds | null;
  voicedRatio: number;
  words: WordScore[];
  /** 「上一句：音準 ✓ 進拍稍早」 */
  feedback: string;
}

/** samples 需已換到歌曲時間軸（已扣延遲補償） */
export function scoreLine(line: LyricLine, samples: PitchSample[], keyShift: Semitones, mode: ScoringMode): LineScore {
  const words: WordScore[] = line.words.map((w, wordIndex) => {
    // 去掉每個字開頭 15% 的滑音
    const from = w.start + (w.end - w.start) * 0.15;
    const inWord = samples.filter((s) => s.t >= from && s.t < w.end);
    const voicedCents = inWord
      .filter((s) => s.hz !== null && w.targetHz !== null)
      .map((s) => foldCents(centsBetween(s.hz!, shiftHz(w.targetHz!, keyShift))));
    const hits = voicedCents.filter((c) => Math.abs(c) <= TOLERANCE_CENTS[mode]).length;
    return {
      wordIndex,
      frames: inWord.length,
      voiced: voicedCents.length,
      hits,
      meanCents: voicedCents.length ? voicedCents.reduce((a, b) => a + b, 0) / voicedCents.length : null,
    };
  });

  const frames = words.reduce((s, w) => s + w.frames, 0);
  const hits = words.reduce((s, w) => s + w.hits, 0);
  const voiced = words.reduce((s, w) => s + w.voiced, 0);
  const hitRate = frames ? hits / frames : 0;
  const allCents = words.filter((w) => w.meanCents !== null);
  const meanCents = allCents.length
    ? allCents.reduce((s, w) => s + w.meanCents! * w.voiced, 0) / Math.max(1, voiced)
    : null;

  // 進拍：尋找句首附近「無音高 → 有音高」的轉換點。
  // 避免把上一句仍在延續的尾音誤認為本句起唱點。
  const first = line.words[0];
    
  const onsetIndex = samples.findIndex((s, i) => {
    const inWindow =
      s.t >= first.start - 0.35 &&
      s.t <= first.start + 0.35;
  
    const previousIsUnvoiced =
      i > 0 &&
      samples[i - 1].hz === null &&
      samples[i - 1].t >= first.start - 0.35;
  
    if (!inWindow || s.hz === null || !previousIsUnvoiced) {
      return false;
    }
  
    // 起唱後 0.10 秒內確認音高持續，允許短暫掉幀
    let voicedCount = 0;
    let consecutiveVoiced = 0;
    let maxConsecutiveVoiced = 0;
  
    for (let j = i; j < samples.length; j++) {
      if (samples[j].t - s.t > 0.10) break;
  
      if (samples[j].hz !== null) {
        voicedCount += 1;
        consecutiveVoiced += 1;
        maxConsecutiveVoiced = Math.max(
          maxConsecutiveVoiced,
          consecutiveVoiced,
        );
      } else {
        consecutiveVoiced = 0;
      }
    }
  
    return voicedCount >= 3 && maxConsecutiveVoiced >= 2;
});

const onset = onsetIndex >= 0 ? samples[onsetIndex] : null;
const timingOffset = onset ? onset.t - first.start : null;

  
  const timing: Timing =
    timingOffset === null ? "onTime" : timingOffset < -TIMING_TOLERANCE ? "early" : timingOffset > TIMING_TOLERANCE ? "late" : "onTime";

  // 分數：命中率開根號，比較寬容（暫定）
  const score = Math.round(100 * Math.sqrt(hitRate));
  const pitchText =
    voiced < frames * 0.3
      ? "沒聽到聲音"
      : hitRate >= 0.6
        ? "音準 ✓"
        : meanCents !== null && meanCents < -PITCH_ISSUE_CENTS
          ? "偏低"
          : meanCents !== null && meanCents > PITCH_ISSUE_CENTS
            ? "偏高"
            : "不太穩";
  const timingText = { early: "進拍稍早", late: "進拍稍晚", onTime: "進拍 ✓" }[timing];

  return {
    lineIndex: line.index,
    score,
    hitRate,
    meanCents,
    timing,
    timingOffset,
    voicedRatio: frames ? voiced / frames : 0,
    words,
    feedback: `上一句：${pitchText}　${timingText}`,
  };
}

/** 多句合併打分（段落練習一輪） */
export function scoreLines(lines: LyricLine[], samples: PitchSample[], keyShift: Semitones, mode: ScoringMode) {
  const scored = lines.map((l) => scoreLine(l, samples, keyShift, mode));
  const frames = scored.reduce((s, l) => s + l.words.reduce((a, w) => a + w.frames, 0), 0);
  const hits = scored.reduce((s, l) => s + l.words.reduce((a, w) => a + w.hits, 0), 0);
  const hitRate = frames ? hits / frames : 0;
  const score = Math.round(100 * Math.sqrt(hitRate));
  return { score, hitRate, lines: scored, passed: score >= PASS_THRESHOLD[mode] };
}
