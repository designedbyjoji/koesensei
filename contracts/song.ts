/**
 * 定義者：A（原曲解構）　使用者：B、C、D
 * 修改前需全組同意，並同步更新 backend/contracts.py 與 mock_data/。
 */
import type { Hz, ISODateString, PitchCurve, Seconds, Semitones } from "./common";

export type SectionKind = "intro" | "verse" | "prechorus" | "chorus" | "bridge" | "outro" | "other";

/** 段落（前奏、主歌 A、副歌…），可由使用者在畫面 3 拖動邊界、改名 */
export interface Section {
  id: string;
  /** 顯示名稱，例如「主歌 A」 */
  label: string;
  kind: SectionKind;
  start: Seconds;
  end: Seconds;
}

/** 逐字歌詞（中文一個字一個 word） */
export interface LyricWord {
  text: string;
  start: Seconds;
  end: Seconds;
  /** 這個字在「原調」的目標音高（參考人聲的中位數），沒有時為 null */
  targetHz: Hz | null;
}

/** 一句歌詞。Note 的「第幾句」就是 LyricLine.index（全曲從 0 開始） */
export interface LyricLine {
  index: number;
  sectionId: string;
  start: Seconds;
  end: Seconds;
  words: LyricWord[];
}

/** 某個 key 的伴奏與人聲音檔網址 */
export interface KeyedStems {
  keyShift: Semitones;
  instrumental: string;
  vocals: string;
}

/** 系統共用的「譜面」 */
export interface SongData {
  id: string;
  title: string;
  artist: string | null;
  duration: Seconds;
  createdAt: ISODateString;
  /** 有預先產生音檔的 key，例如 [-4..4] */
  availableKeys: Semitones[];
  stems: KeyedStems[];
  /** 原曲人聲的音高曲線（原調） */
  referencePitch: PitchCurve;
  lines: LyricLine[];
  sections: Section[];
  /** 原曲人聲音域（原調），給 key 推薦用 */
  vocalRange: { lowHz: Hz; highHz: Hz };
}

// ---- 解構工作狀態 ----

export type JobState = "queued" | "processing" | "done" | "failed" | "cancelled";
export type JobStepName = "separate" | "pitch" | "align" | "segment";
export type JobStepState = "pending" | "running" | "done" | "failed";

export interface JobStep {
  name: JobStepName;
  state: JobStepState;
  /** 0..1，目前只有 align 會顯示百分比，其他步驟可只用 0 / 1 */
  progress: number;
}

export interface SongJob {
  songId: string;
  state: JobState;
  steps: JobStep[];
  error: string | null;
  updatedAt: ISODateString;
}

/** 首頁「我的歌曲」列表用 */
export interface SongSummary {
  id: string;
  title: string;
  artist: string | null;
  duration: Seconds | null;
  jobState: JobState;
  createdAt: ISODateString;
}
