/**
 * 後端 HTTP API 一覽（FastAPI，見 backend/）。前端透過 Next.js rewrites 以 /api/* 呼叫。
 * JSON 欄位一律 camelCase，型別見本資料夾其他檔案。
 *
 * A｜原曲解構（backend/songs）
 *   POST   /api/songs                         multipart: file, lyrics?, copyrightConfirmed → SongJob
 *   GET    /api/songs                         → SongSummary[]
 *   GET    /api/songs/{songId}                → SongData（解構完成後才有）
 *   GET    /api/songs/{songId}/job            → SongJob
 *   DELETE /api/songs/{songId}                → 204（取消解構並刪除上傳）
 *   PUT    /api/songs/{songId}/sections       body: Section[] → SongData
 *   GET    /api/songs/{songId}/audio/{stem}?key=-2   stem = instrumental | vocals → audio file
 *
 * C｜評分與 AI 教練（backend/coach）
 *   POST   /api/analysis                      multipart: recording (WAV mono), session (SingingSession JSON) → AnalysisResult
 *   POST   /api/key-recommendation            body: KeyRecommendationRequest → KeyRecommendation
 *   POST   /api/coach/chat                    body: ChatRequest → ChatReply
 *   POST   /api/coach/feedback                body: CoachFeedback → 204
 */
import type { Cents } from "./common";
import type { UserProfile } from "./profile";

export interface KeyRecommendationRequest {
  songId: string;
  profile: Pick<UserProfile, "rangeLowHz" | "rangeHighHz">;
  /** 上次各段的平均偏差（音分），沒有就給空陣列 */
  previousSectionOffsets: { sectionId: string; meanCents: Cents }[];
}

/** 使用者回饋，作為日後調整判定的依據 */
export type CoachFeedback =
  | { type: "issueDismissed"; analysisId: string; issueId: string }
  | { type: "keyAdoption"; songId: string; recommendedKey: number; chosenKey: number };

export const API_BASE = "/api";

