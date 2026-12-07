/**
 * 定義者：C（評分與 AI 教練）　使用者：B、D
 * 修改前需全組同意，並同步更新 backend/contracts.py 與 mock_data/。
 */
import type { Cents, ISODateString, PitchCurve, ScoringMode, Seconds, Semitones, TimeRange } from "./common";

/** 達標狀態：已達標／接近／未達標 */
export type PassState = "pass" | "close" | "fail";
/** 進拍：稍早／準／稍晚 */
export type Timing = "early" | "onTime" | "late";
export type Confidence = "high" | "medium" | "low";
export type IssueKind = "flat" | "sharp" | "unstable" | "early" | "late";

export interface SectionScore {
  sectionId: string;
  score: number; // 0..100
  state: PassState;
}

/** AI 找到的重點 */
export interface Issue {
  id: string;
  /** 1 = 最該先處理 */
  rank: number;
  kind: IssueKind;
  sectionId: string;
  lineIndex: number;
  /** 問題落在哪個字（LyricLine.words 的 index），整句的問題為 null */
  wordIndex: number | null;
  /** 白話標題，例如「副歌第 2 句「聽」平均偏低 30 音分」 */
  title: string;
  /** 白話說明，例如「從「想」到「聽」要往上跳，你通常沒跳到位。」 */
  detail: string;
  centsOffset: Cents | null;
  confidence: Confidence;
  /** 對比播放的歌曲時間範圍 */
  compareRange: TimeRange;
  /** 使用者按了「我其實唱對了」 */
  dismissed: boolean;
}

export interface AnalysisResult {
  id: string;
  sessionId: string;
  songId: string;
  keyShift: Semitones;
  mode: ScoringMode;
  guideVocal: boolean;
  createdAt: ISODateString;
  totalScore: number; // 0..100
  /** 音準命中率 0..1（容許範圍依評分模式） */
  hitRate: number;
  timing: Timing;
  /** 平均起唱偏移（秒，負值 = 搶拍） */
  timingOffset: Seconds;
  sectionScores: SectionScore[];
  issues: Issue[];
  /** AI 推薦最該練的段落 */
  recommendedSectionId: string | null;
  /** 使用者音高曲線，已換到歌曲時間軸（已做延遲補償） */
  userPitch: PitchCurve;
  /** 這次錄音的網址（對比播放用）；後端為 /api/recordings/<sessionId>.wav，mock 模式為本次瀏覽的 blob URL，沒有錄音時為 null */
  recordingUrl: string | null;
}

/** 提醒筆記：C 定義與產生，D 儲存 */
export interface Note {
  id: string;
  songId: string;
  sectionId: string;
  lineIndex: number;
  wordIndex: number | null;
  text: string;
  source: "ai" | "user";
  enabled: boolean;
  createdAt: ISODateString;
}

export interface SectionKeyHint {
  sectionId: string;
  tendency: "high" | "low" | "ok";
  detail: string;
}

/** 某一個 key 的說明（畫面 4 數字變動時，說明框跟著換） */
export interface KeyOption {
  keyShift: Semitones;
  summary: string;
  sectionHints: SectionKeyHint[];
}

export interface KeyRecommendation {
  songId: string;
  recommendedKey: Semitones;
  /** 「為什麼是 −2？」 */
  reason: string;
  options: KeyOption[];
}

// ---- 問 AI ----

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface ChatRequest {
  analysis: AnalysisResult;
  messages: ChatMessage[];
}

export interface ChatReply {
  reply: string;
  /** 回覆附帶的動作按鈕，例如 { type: "drill", sectionId: "chorus" } */
  action: { type: "drill"; sectionId: string } | null;
}
