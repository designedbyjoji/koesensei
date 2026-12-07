/**
 * 定義者：D（練習流程與整合）　使用者：B、C
 * 修改前需全組同意，並同步更新 backend/contracts.py 與 mock_data/。
 */
import type { Hz, ISODateString, ScoringMode, Seconds, Semitones } from "./common";

export interface UserSettings {
  /** 預設評分模式（待決：與畫面 4 的評分模式是否為同一設定） */
  defaultMode: ScoringMode;
  micDeviceId: string | null;
  /** 延遲補償（秒），由延遲校正流程寫入 */
  latencyOffset: Seconds;
  /** 使用者自己勾選是否戴耳機（瀏覽器偵測不可靠時的後備） */
  headphones: boolean | null;
  /** 隱私：是否保留錄音（待決） */
  keepRecordings: boolean;
}

export interface UserProfile {
  onboarded: boolean;
  /** 音域下限／上限（Hz），尚未測試為 null */
  rangeLowHz: Hz | null;
  rangeHighHz: Hz | null;
  /** 目標（待決，目前是自由字串） */
  goal: string | null;
  settings: UserSettings;
}

export interface PracticeAttempt {
  at: ISODateString;
  score: number;
  keyShift: Semitones;
  playbackRate: number;
  passed: boolean;
}

export interface SectionPractice {
  sectionId: string;
  attempts: PracticeAttempt[];
  /** 目前連續達標次數 */
  streak: number;
  bestStreak: number;
}

/**
 * key 階梯：從 AI 建議的 key 一步步回到原調。
 * steps 例如 [-3, -2, -1, 0]；passed 是已達標的階；current 是目前使用的 key。
 * 解鎖規則（待決）：上一階 passed 後，下一階才解鎖。
 */
export interface KeyLadder {
  steps: Semitones[];
  passed: Semitones[];
  current: Semitones;
}

export interface ScoreHistoryEntry {
  analysisId: string;
  at: ISODateString;
  totalScore: number;
  keyShift: Semitones;
  guideVocal: boolean;
}

export interface PracticeRecord {
  songId: string;
  sections: SectionPractice[];
  keyLadder: KeyLadder | null;
  history: ScoreHistoryEntry[];
  /** 使用者是否採用 AI 建議 key 的紀錄（回報給 C） */
  keyAdoptions: { at: ISODateString; recommendedKey: Semitones; chosenKey: Semitones }[];
}
