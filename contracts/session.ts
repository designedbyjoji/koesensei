/**
 * 定義者：B（演唱引擎）　使用者：C、D
 * 修改前需全組同意，並同步更新 backend/contracts.py 與 mock_data/。
 */
import type { ISODateString, ScoringMode, Seconds, Semitones } from "./common";

export interface SingingRange {
  start: Seconds;
  end: Seconds;
  /** 練單一段落時填段落 id，整首為 null */
  sectionId: string | null;
}

/**
 * 一次演唱（畫面 5 整首，或畫面 7 的一輪段落練習）。
 *
 * 時間對齊：錄音檔中的時間 recTime 對應到歌曲時間
 *   songTime = range.start + (recTime - latencyOffset) * playbackRate
 * C 分析前要先用這條公式把使用者音高曲線換到歌曲時間軸。
 */
export interface SingingSession {
  id: string;
  songId: string;
  keyShift: Semitones;
  mode: ScoringMode;
  range: SingingRange;
  /** 1 = 原速，0.75 = 放慢（音高不變） */
  playbackRate: number;
  /** 這次是否有開過導唱（開過就要在分數上標記） */
  guideVocal: boolean;
  /** 錄音檔網址（WAV mono），上傳後由後端回填；本地尚未上傳時為 null */
  recordingUrl: string | null;
  /** 錄音相對於伴奏的延遲（秒，正值 = 錄音較晚） */
  latencyOffset: Seconds;
  startedAt: ISODateString;
}
