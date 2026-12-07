/**
 * C｜評分與 AI 教練：前端 API。
 */
import type {
  AnalysisResult,
  ChatReply,
  ChatRequest,
  CoachFeedback,
  KeyRecommendation,
  KeyRecommendationRequest,
  SingingSession,
  SongData,
} from "@/contracts";
import { apiFetch, jsonBody, newId, sleep } from "@/frontend/shared/api-client";
import { USE_MOCK } from "@/frontend/shared/config";
import { mockAnalysis, mockKeyRecommendation } from "@/frontend/shared/mocks";
import type { PitchSample } from "@/frontend/shared/music";
import { quickAnalysis, voicedRatio } from "./quickAnalysis";

export interface AnalyzeInput {
  session: SingingSession;
  recording: Blob | null;
  song: SongData;
  /** 畫面 5 即時收到的音高（mock 模式用來產生報告） */
  liveSamples: PitchSample[];
}

// 本次瀏覽中的錄音（對比播放用）。正式版改用 SingingSession.recordingUrl。
const recordings = new Map<string, string>();
export function recordingUrlFor(sessionId: string): string | null {
  return recordings.get(sessionId) ?? (USE_MOCK ? null : `/api/recordings/${sessionId}.wav`);
}

const real = {
  async analyze({ session, recording }: AnalyzeInput): Promise<AnalysisResult> {
    if (!recording) throw new Error("沒有錄音，無法分析（請確認麥克風）");
    const form = new FormData();
    form.append("recording", recording, `${session.id}.wav`);
    form.append("session", JSON.stringify(session));
    return apiFetch<AnalysisResult>("/analysis", { method: "POST", body: form });
  },
  keyRecommendation: (req: KeyRecommendationRequest) => apiFetch<KeyRecommendation>("/key-recommendation", jsonBody(req)),
  chat: (req: ChatRequest) => apiFetch<ChatReply>("/coach/chat", jsonBody(req)),
  feedback: (fb: CoachFeedback) => apiFetch<void>("/coach/feedback", jsonBody(fb)),
};

const mock = {
  async analyze({ session, song, liveSamples }: AnalyzeInput): Promise<AnalysisResult> {
    await sleep(800);
    // 有唱（有收到聲音）就用即時樣本做簡化分析，否則回傳固定的 mock 報告
    if (voicedRatio(liveSamples) > 0.1) return quickAnalysis(song, session, liveSamples);
    return {
      ...mockAnalysis,
      id: newId("an"),
      sessionId: session.id,
      songId: song.id,
      keyShift: session.keyShift,
      mode: session.mode,
      guideVocal: session.guideVocal,
      createdAt: new Date().toISOString(),
    };
  },
  async keyRecommendation(req: KeyRecommendationRequest): Promise<KeyRecommendation> {
    return { ...mockKeyRecommendation, songId: req.songId };
  },
  async chat({ analysis, messages }: ChatRequest): Promise<ChatReply> {
    await sleep(600);
    const q = messages.at(-1)?.content ?? "";
    const top = analysis.issues.find((i) => !i.dismissed);
    const sec = analysis.recommendedSectionId;
    if (/練|開始/.test(q) && sec) return { reply: "好，我們從最需要練的段落開始，連續 3 次達標就算過關。", action: { type: "drill", sectionId: sec } };
    if (/key|調/i.test(q))
      return { reply: `你這次用 ${analysis.keyShift} key。如果副歌高音一直上不去，可以先再降 1 key，練到連續 3 次達標再升回來。`, action: null };
    if (/長音|撐/.test(q))
      return { reply: "長音前先吸飽氣，唱的時候想像聲音往前送；最後一拍不要放鬆，撐到伴奏換和弦再收。", action: null };
    if (top) return { reply: `${top.title}。${top.detail}建議先放慢到 0.75 倍，只練這幾個字，練到連續 3 次都在範圍內，再接回整句。`, action: sec ? { type: "drill", sectionId: sec } : null };
    return { reply: "這次整體唱得很穩，可以試試看升 1 key 挑戰看看！", action: null };
  },
  async feedback(fb: CoachFeedback) {
    console.info("[mock] coach feedback", fb);
  },
};

export const coachApi = USE_MOCK ? mock : real;

export async function analyzeAndRemember(input: AnalyzeInput) {
  const result = await coachApi.analyze(input);
  if (input.recording) recordings.set(input.session.id, URL.createObjectURL(input.recording));
  return result;
}
