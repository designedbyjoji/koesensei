/**
 * 共用單位與基本型別 — 修改前需全組同意。
 *
 * 單位約定（見 AGENTS.md）：
 * - 時間一律用秒（浮點數），頻率一律用 Hz，沒有有效音高時用 null。
 * - 音準偏差用音分（cents），key 偏移用半音（整數）。
 * - 目標音高一律存「原調」的 Hz，使用者依 keyShift 自行換算：hz * 2 ** (keyShift / 12)。
 */

/** 秒（浮點數） */
export type Seconds = number;
/** 赫茲 */
export type Hz = number;
/** 音分，100 cents = 1 半音 */
export type Cents = number;
/** 半音（整數），key 偏移量 */
export type Semitones = number;
/** ISO 8601 時間字串，例如 "2026-12-07T10:00:00.000Z" */
export type ISODateString = string;

/** 評分模式：casual = 娛樂模式（判定較寬），training = 特訓模式（±50 音分） */
export type ScoringMode = "casual" | "training";

/** 時間範圍（秒，含 start 不含 end） */
export interface TimeRange {
  start: Seconds;
  end: Seconds;
}

/**
 * 等間距的音高曲線（緊湊格式）。
 * 第 i 個 frame 的時間 = startTime + i * hopSeconds。
 */
export interface PitchCurve {
  hopSeconds: Seconds;
  startTime: Seconds;
  hz: (Hz | null)[];
}
