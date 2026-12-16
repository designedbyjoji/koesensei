/**
 * C｜評分與 AI 教練：前端 API。
 */
import { useEffect, useState } from "react";
import type {
  AnalysisResult,
  ChatMessage,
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
import { mockAnalysis } from "@/frontend/shared/mocks";
import type { PitchSample } from "@/frontend/shared/music";
import { AI_COACH_PATH, type AiCoachErrorCode, type AiCoachStreamEvent, type AiProvider, type AiCoachRequest, coachAnalysis, coachSong, recentMessages } from "./aiCoach";
import { getAiSettings } from "./aiSettings";
import { songApi } from "@/frontend/song/api";
import { recommendKey } from "./keyRecommend";
import { getProfile } from "@/frontend/practice/store";
import { getRecording, saveRecording } from "@/frontend/practice/recordings";
import { quickAnalysis, voicedRatio } from "./quickAnalysis";

export interface AnalyzeInput {
  session: SingingSession;
  recording: Blob | null;
  song: SongData;
  /** 畫面 5 即時收到的音高（mock 模式用來產生報告） */
  liveSamples: PitchSample[];
}

// mock 模式的錄音只存在本次瀏覽（blob URL）；重新整理後就失效，所以要記得哪些還能播。
const liveBlobUrls = new Set<string>();
/** 對比播放用的錄音網址；舊紀錄沒有這個欄位、或 blob URL 已失效時回傳 null */
export function playableRecordingUrl(analysis: AnalysisResult): string | null {
  const url = analysis.recordingUrl ?? null;
  if (url?.startsWith("blob:") && !liveBlobUrls.has(url)) return null;
  return url;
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
  /** 跟後端同一套規則（keyRecommend.ts），用使用者真正的音域與這首歌的譜面計算 */
  async keyRecommendation(req: KeyRecommendationRequest): Promise<KeyRecommendation> {
    return recommendKey(await songApi.getSong(req.songId), req);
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
    // 內建建議只懂練唱的問題；其他問題（例如「我感冒了會影響嗎？」）不要硬套這次的重點
    if (!/準|音|唱|句|拍|低|高|段|歌|錯|分|練|為什麼|怎麼/.test(q))
      return { reply: "內建建議只能回答這次演唱的音準、進拍、換 key、長音這類問題。這個問題要在上方設定填 AI key，才能由 AI 回答。", action: null };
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
  if (USE_MOCK && input.recording) {
    const url = URL.createObjectURL(input.recording);
    liveBlobUrls.add(url);
    // 保存錄音（登入時壓縮後上傳到帳號，否則存瀏覽器），重新整理後還能對比播放；
    // 在背景做，存不進去也不影響這次的報告（這次用下面的 blob 網址播放）
    if (getProfile().settings.keepRecordings)
      void saveRecording(result.id, input.recording).catch((e) => console.warn("[recording] 保存失敗", e));
    return { ...result, recordingUrl: url };
  }
  return result;
}

// ---------------------------------------------------------------- 問 AI 教練（LLM）

export interface CoachAnswer extends ChatReply {
  /** ai = LLM 回答；template = 呼叫失敗，改用內建模板（mock 模式）或後端的回覆 */
  source: "ai" | "template";
  /** 改用模板（或回覆中斷）時給使用者看的原因 */
  notice: string | null;
  model?: string;
  provider?: AiProvider;
  /** 因為連不上網路才改用內建建議：畫面顯示「重送」 */
  retryable?: boolean;
  /** 沒有 key 或 key 無效：不回答，畫面提醒去填 key（reply 是空字串） */
  needsKey?: "no_key" | "bad_key";
}

/** 沒有 key 時不給任何回答（內建建議不算 AI），只提醒去填 */
const NEEDS_KEY: Record<"no_key" | "bad_key", string> = {
  no_key: "還沒有填 AI key，AI 教練沒辦法回答。按下面的「填 AI key」，填入免費的 Gemini 或 Groq API key 後再按「重送」。",
  bad_key: "AI key 無效或沒有權限，AI 教練沒辦法回答。按下面的「填 AI key」檢查 key，改好後再按「重送」。",
};
const needsKey = (code: unknown): code is "no_key" | "bad_key" => code === "no_key" || code === "bad_key";

/** 等 AI 開始回覆最多幾毫秒；超過就當作連不上，不要一直轉圈 */
export const AI_RESPONSE_TIMEOUT_MS = 20_000;

const NOTICES: Record<AiCoachErrorCode, string> = {
  no_key: NEEDS_KEY.no_key,
  bad_key: NEEDS_KEY.bad_key,
  rate_limited: "AI 呼叫太頻繁或額度用完，先用內建建議回答，請稍後再試。",
  refused: "AI 沒有回答這個問題，先用內建建議回答。",
  bad_request: "問題格式有誤，先用內建建議回答。",
  upstream: "AI 暫時連不上，先用內建建議回答。",
};

/** 讀串流回應（一行一個 AiCoachStreamEvent） */
async function* streamEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<AiCoachStreamEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    buf += decoder.decode(value, { stream: !done });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) yield JSON.parse(line) as AiCoachStreamEvent;
    }
    if (done) return;
  }
}

function keyMissing(code: "no_key" | "bad_key"): CoachAnswer {
  return { reply: "", action: null, source: "template", notice: NEEDS_KEY[code], needsKey: code, retryable: true };
}

/**
 * 先問 LLM（/api/ai/coach）；沒有 key 或 key 無效時不回答，提醒去填 key；
 * 其他失敗（沒網路、額度用完）改用 coachApi.chat 的回覆，並附上原因。
 * 有 onDelta 時用串流：每收到一段就回傳目前為止的全文，畫面可以一個字一個字長出來。
 */
export async function askCoach(
  { analysis, song, messages }: ChatRequest & { song: SongData | null },
  onDelta?: (textSoFar: string) => void,
): Promise<CoachAnswer> {
  const { model, apiKeys } = getAiSettings();
  const body: AiCoachRequest = {
    analysis: coachAnalysis(analysis),
    song: song ? coachSong(song) : null,
    messages: recentMessages(messages),
    model,
    ...(onDelta ? { stream: true } : {}),
    ...(Object.keys(apiKeys).length ? { apiKeys } : {}),
  };
  let notice: string;
  let retryable = false;
  let partial = "";
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), AI_RESPONSE_TIMEOUT_MS);
  try {
    if (typeof navigator !== "undefined" && navigator.onLine === false) throw new TypeError("offline");
    const res = await fetch(AI_COACH_PATH, { ...jsonBody(body), signal: abort.signal });
    clearTimeout(timer);
    if (res.ok && onDelta && res.body && res.headers.get("content-type")?.includes("ndjson")) {
      for await (const ev of streamEvents(res.body)) {
        if (ev.type === "delta") onDelta((partial += ev.text));
        else if (ev.type === "done")
          return { reply: partial.trim(), action: ev.action, source: "ai", notice: null, model: ev.model, provider: ev.provider };
        else throw Object.assign(new Error(ev.message), { code: ev.error });
      }
      throw new Error("回覆中斷");
    }
    const data = await res.json().catch(() => null);
    if (res.ok && typeof data?.reply === "string") {
      return { reply: data.reply, action: data.action ?? null, source: "ai", notice: null, model: data.model, provider: data.provider };
    }
    if (needsKey(data?.error)) return keyMissing(data.error);
    notice = NOTICES[data?.error as AiCoachErrorCode] ?? `AI 暫時無法回答（${res.status}），先用內建建議回答。`;
  } catch (e) {
    // 回到一半才中斷：保留已經收到的部分
    if (partial.trim()) return { reply: partial.trim(), action: null, source: "ai", notice: "AI 回覆到一半中斷了。", retryable: true };
    const code = (e as { code?: AiCoachErrorCode }).code;
    if (needsKey(code)) return keyMissing(code);
    // fetch 本身失敗（沒網路）或等太久：可以重送
    const network = e instanceof TypeError || (e as Error).name === "AbortError";
    notice = network
      ? "連不上網路（或等太久），先用內建建議回答。連上網路後可以按「重送」。"
      : (NOTICES[(e as { code?: AiCoachErrorCode }).code ?? "upstream"] ?? NOTICES.upstream);
    retryable = network;
  } finally {
    clearTimeout(timer);
  }
  const fallback = await coachApi.chat({ analysis, messages });
  return { ...fallback, source: "template", notice, retryable };
}

/**
 * 對比播放用的錄音網址。blob URL 失效（重新整理過）時，改從瀏覽器保存的錄音（IndexedDB）重新載入。
 * loading = 正在找保存的錄音。
 */
export function useRecordingUrl(analysis: AnalysisResult): { url: string | null; loading: boolean } {
  const live = playableRecordingUrl(analysis);
  const needsStored = USE_MOCK && !live;
  const [stored, setStored] = useState<{ id: string; url: string | null } | null>(null);

  useEffect(() => {
    if (!needsStored) return;
    let url: string | null = null;
    let cancelled = false;
    getRecording(analysis.id)
      .catch(() => null)
      .then((blob) => {
        if (cancelled) return;
        url = blob ? URL.createObjectURL(blob) : null;
        setStored({ id: analysis.id, url });
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [analysis.id, needsStored]);

  if (!needsStored) return { url: live, loading: false };
  if (stored?.id !== analysis.id) return { url: null, loading: true };
  return { url: stored.url, loading: false };
}

/**
 * 要送給 AI 的對話紀錄：拿掉沒有真的回答的那一輪（「請先填 key」的提醒、空白回覆）連同它前面的問題，
 * 不然會變成兩個問題連在一起，伺服器要求「一問一答交替」會回 bad_request。
 */
export function historyForAi(messages: (ChatMessage & { needsKey?: unknown })[]): ChatMessage[] {
  const unanswered = (m: ChatMessage & { needsKey?: unknown } | undefined) => m?.role === "assistant" && (!!m.needsKey || !m.content.trim());
  return messages
    .filter((m, i) => !unanswered(m) && !(m.role === "user" && unanswered(messages[i + 1])))
    .map(({ role, content }) => ({ role, content }));
}
