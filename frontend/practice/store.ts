/**
 * D｜跨次使用的資料：UserProfile、PracticeRecord、Note、歷次 AnalysisResult。
 *
 * 沒設定 Supabase 時存在 localStorage（重新整理、隔天再開都還在）。
 * 雲端模式（frontend/shared/supabase.ts 的 CLOUD）：登入後由 startCloudSession 讀一次帳號的資料放進快取，
 * 之後每次寫入都在背景同步到 Supabase（cloudSync.ts），不碰 localStorage。
 * 其他模組只透過這裡匯出的函式／hook 讀寫，不用管資料存在哪裡。
 */
"use client";

import { useSyncExternalStore } from "react";
import type {
  AnalysisResult,
  Note,
  PracticeAttempt,
  PracticeRecord,
  Semitones,
  UserProfile,
} from "@/contracts";
import { mockAnalysis, mockNotes, mockPractice, mockProfile } from "@/frontend/shared/mocks";
import { CLOUD } from "@/frontend/shared/supabase";
import { type CloudKind, deleteCloudData, loadCloudData, syncCloud } from "./cloudSync";
import { clearRecordings, setRecordingsUser } from "./recordings";

const K = {
  profile: "koe:profile",
  notes: "koe:notes",
  analyses: "koe:analyses",
  practice: "koe:practice",
  seeded: "koe:seeded:v1",
} as const;

export const DEFAULT_PROFILE: UserProfile = {
  onboarded: false,
  rangeLowHz: null,
  rangeHighHz: null,
  goal: null,
  settings: { defaultMode: "training", micDeviceId: null, latencyOffset: 0.1, headphones: null, keepRecordings: true },
};

// ---------------------------------------------------------------------------
// 底層：localStorage（或雲端）+ 快取 + 訂閱
// ---------------------------------------------------------------------------
const cache = new Map<string, unknown>();
const listeners = new Set<() => void>();
const hasWindow = () => typeof window !== "undefined";
const notifyAll = () => listeners.forEach((l) => l());

function read<T>(key: string, fallback: T): T {
  if (!hasWindow()) return fallback;
  if (CLOUD) return (cache.has(key) ? cache.get(key) : fallback) as T;
  ensureSeeded();
  if (!cache.has(key)) {
    const raw = localStorage.getItem(key);
    cache.set(key, raw ? (JSON.parse(raw) as T) : fallback);
  }
  return cache.get(key) as T;
}

function write<T>(key: string, value: T) {
  cache.set(key, value);
  if (CLOUD) queueSync(key);
  else localStorage.setItem(key, JSON.stringify(value));
  notifyAll();
}

// ---------------------------------------------------------------------------
// 雲端模式：登入後讀一次，寫入時背景同步
// ---------------------------------------------------------------------------
const CLOUD_KIND: Partial<Record<string, CloudKind>> = {
  [K.profile]: "profile",
  [K.notes]: "notes",
  [K.analyses]: "analyses",
  [K.practice]: "practice",
};

let cloudUser: string | null = null;
/** 每種資料最後一次確定存進雲端的版本；同步時跟它比，失敗的改動下次會一起補上 */
const remote = new Map<string, unknown>();
let queue: Promise<void> = Promise.resolve();

export interface CloudStatus {
  /** 還在上傳的改動數 */
  pending: number;
  /** 最近一次同步失敗的原因；成功後清掉 */
  error: string | null;
}
let cloudStatus: CloudStatus = { pending: 0, error: null };
const statusListeners = new Set<() => void>();
function setCloudStatus(patch: Partial<CloudStatus>) {
  cloudStatus = { ...cloudStatus, ...patch };
  statusListeners.forEach((l) => l());
}

/** 雲端同步狀態（給畫面顯示「儲存中」「儲存失敗」） */
export function useCloudStatus(): CloudStatus {
  return useSyncExternalStore(
    (l) => {
      statusListeners.add(l);
      return () => statusListeners.delete(l);
    },
    () => cloudStatus,
    () => cloudStatus,
  );
}

function queueSync(key: string) {
  const kind = CLOUD_KIND[key];
  const user = cloudUser;
  if (!kind || !user) return;
  setCloudStatus({ pending: cloudStatus.pending + 1 });
  queue = queue
    .then(async () => {
      if (cloudUser !== user) return; // 已經登出或換帳號
      const next = cache.get(key);
      const base = remote.get(key);
      if (next === base) return;
      await syncCloud(user, kind, base, next);
      remote.set(key, next);
      setCloudStatus({ error: null });
    })
    .catch((e) => {
      console.warn("[store] 雲端同步失敗", e);
      setCloudStatus({ error: e instanceof Error ? e.message : String(e) });
    })
    .finally(() => setCloudStatus({ pending: cloudStatus.pending - 1 }));
}

/** 重新上傳還沒存進雲端的改動（網路恢復時、使用者按「重試」） */
export function retryCloudSync() {
  for (const key of Object.keys(CLOUD_KIND)) if (cache.has(key) && cache.get(key) !== remote.get(key)) queueSync(key);
}

/** 等背景同步做完（登出前呼叫，避免最後的改動沒存到） */
export const flushCloudSync = () => queue;

/** 登入後呼叫：讀這個帳號的所有資料放進快取。新帳號從空白開始（會先到音域測試）。 */
export async function startCloudSession(userId: string) {
  const data = await loadCloudData(userId);
  cache.clear();
  remote.clear();
  const entries: [string, unknown][] = [
    [K.profile, data.profile],
    [K.notes, data.notes],
    [K.analyses, data.analyses],
    [K.practice, data.practice],
  ];
  for (const [key, value] of entries) {
    remote.set(key, value);
    if (value !== null) cache.set(key, value);
  }
  cloudUser = userId;
  setRecordingsUser(userId);
  setCloudStatus({ pending: 0, error: null });
  notifyAll();
}

/** 登出：清掉記憶體裡這個帳號的資料 */
export function endCloudSession() {
  cloudUser = null;
  setRecordingsUser(null);
  cache.clear();
  remote.clear();
  setCloudStatus({ pending: 0, error: null });
  notifyAll();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key?.startsWith("koe:")) {
      cache.delete(e.key);
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function useStored<T>(key: string, fallback: T): T {
  return useSyncExternalStore(
    subscribe,
    () => read(key, fallback),
    () => fallback,
  );
}

/** 第一次開啟時載入 demo 資料，讓分析報告、筆記、key 階梯一開始就有內容 */
function ensureSeeded() {
  if (localStorage.getItem(K.seeded)) return;
  localStorage.setItem(K.seeded, "1");
  loadDemoData(false);
}

export function loadDemoData(notify = true) {
  const entries: [string, unknown][] = [
    [K.profile, mockProfile],
    [K.notes, mockNotes],
    [K.analyses, { [mockAnalysis.id]: mockAnalysis }],
    [K.practice, { [mockPractice.songId]: mockPractice }],
  ];
  if (CLOUD) {
    for (const [key, value] of entries) write(key, value);
    return;
  }
  for (const [key, value] of entries) {
    cache.set(key, value);
    localStorage.setItem(key, JSON.stringify(value));
  }
  if (notify) listeners.forEach((l) => l());
}

/** 隱私：清除所有紀錄（回到首次使用狀態） */
export function resetAll() {
  void clearRecordings().catch(() => {});
  if (CLOUD) {
    const user = cloudUser;
    cache.clear();
    for (const key of Object.keys(CLOUD_KIND)) remote.set(key, undefined);
    if (user) queue = queue.then(() => deleteCloudData(user)).catch((e) => setCloudStatus({ error: String(e) }));
    notifyAll();
    return;
  }
  for (const key of Object.values(K)) localStorage.removeItem(key);
  localStorage.setItem(K.seeded, "1");
  cache.clear();
  listeners.forEach((l) => l());
}

// ---------------------------------------------------------------------------
// UserProfile
// ---------------------------------------------------------------------------
export const getProfile = () => read<UserProfile>(K.profile, DEFAULT_PROFILE);
export const useProfile = () => useStored<UserProfile>(K.profile, DEFAULT_PROFILE);

export function updateProfile(patch: Partial<Omit<UserProfile, "settings">> & { settings?: Partial<UserProfile["settings"]> }) {
  const cur = getProfile();
  write<UserProfile>(K.profile, { ...cur, ...patch, settings: { ...cur.settings, ...patch.settings } });
}

// ---------------------------------------------------------------------------
// Notes（提醒筆記）
// ---------------------------------------------------------------------------
const EMPTY_NOTES: Note[] = [];
export const useAllNotes = () => useStored<Note[]>(K.notes, EMPTY_NOTES);
const getNotes = () => read<Note[]>(K.notes, EMPTY_NOTES);

/** 新增筆記；同一首歌同一位置（句、字）的 AI 筆記會被新的取代 */
export function addNotes(notes: Note[]) {
  const key = (n: Note) => `${n.songId}|${n.lineIndex}|${n.wordIndex}|${n.source}`;
  const incoming = new Set(notes.map(key));
  write(K.notes, [...getNotes().filter((n) => !(n.source === "ai" && incoming.has(key(n)))), ...notes]);
}

export function updateNote(id: string, patch: Partial<Note>) {
  write(K.notes, getNotes().map((n) => (n.id === id ? { ...n, ...patch } : n)));
}

export function deleteNote(id: string) {
  write(K.notes, getNotes().filter((n) => n.id !== id));
}

// ---------------------------------------------------------------------------
// AnalysisResult 歷史
// ---------------------------------------------------------------------------
type AnalysisMap = Record<string, AnalysisResult>;
const EMPTY_ANALYSES: AnalysisMap = {};
const getAnalyses = () => read<AnalysisMap>(K.analyses, EMPTY_ANALYSES);
export const useAnalyses = () => useStored<AnalysisMap>(K.analyses, EMPTY_ANALYSES);

export function saveAnalysis(a: AnalysisResult) {
  write(K.analyses, { ...getAnalyses(), [a.id]: a });
  updatePractice(a.songId, (r) => ({
    ...r,
    history: [
      ...r.history.filter((h) => h.analysisId !== a.id),
      { analysisId: a.id, at: a.createdAt, totalScore: a.totalScore, keyShift: a.keyShift, guideVocal: a.guideVocal },
    ],
  }));
}

export function updateAnalysis(id: string, patch: Partial<AnalysisResult>) {
  const all = getAnalyses();
  if (all[id]) write(K.analyses, { ...all, [id]: { ...all[id], ...patch } });
}

/** 某首歌最新一次的分析（給畫面 5 段落顏色、首頁今日練習） */
export function latestAnalysisFor(all: AnalysisMap, songId: string): AnalysisResult | null {
  return Object.values(all)
    .filter((a) => a.songId === songId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
}

export const getLatestAnalysis = (songId: string) => latestAnalysisFor(getAnalyses(), songId);

// ---------------------------------------------------------------------------
// PracticeRecord（段落練習、key 階梯、歷次分數）
// ---------------------------------------------------------------------------
type PracticeMap = Record<string, PracticeRecord>;
const EMPTY_PRACTICE: PracticeMap = {};
const getPracticeMap = () => read<PracticeMap>(K.practice, EMPTY_PRACTICE);
export const usePracticeMap = () => useStored<PracticeMap>(K.practice, EMPTY_PRACTICE);

export const emptyRecord = (songId: string): PracticeRecord => ({
  songId,
  sections: [],
  keyLadder: null,
  history: [],
  keyAdoptions: [],
});

function updatePractice(songId: string, fn: (r: PracticeRecord) => PracticeRecord) {
  const all = getPracticeMap();
  write(K.practice, { ...all, [songId]: fn(all[songId] ?? emptyRecord(songId)) });
}

/** 記錄一次段落練習，更新連續達標次數；回傳更新後的 streak */
export function recordAttempt(songId: string, sectionId: string, attempt: PracticeAttempt): number {
  let streak = 0;
  updatePractice(songId, (r) => {
    const cur = r.sections.find((s) => s.sectionId === sectionId) ?? { sectionId, attempts: [], streak: 0, bestStreak: 0 };
    streak = attempt.passed ? cur.streak + 1 : 0;
    const next = { ...cur, attempts: [...cur.attempts, attempt], streak, bestStreak: Math.max(cur.bestStreak, streak) };
    return { ...r, sections: [...r.sections.filter((s) => s.sectionId !== sectionId), next] };
  });
  return streak;
}

export function resetStreak(songId: string, sectionId: string) {
  updatePractice(songId, (r) => ({
    ...r,
    sections: r.sections.map((s) => (s.sectionId === sectionId ? { ...s, streak: 0 } : s)),
  }));
}

/** 建立 key 階梯：從建議 key 一步步到原調（例如 -2 → [-2, -1, 0]） */
export function ensureKeyLadder(songId: string, recommendedKey: Semitones) {
  const r = getPracticeMap()[songId];
  if (r?.keyLadder) return;
  const steps: Semitones[] = [];
  for (let k = Math.min(recommendedKey, 0); k <= 0; k++) steps.push(k);
  updatePractice(songId, (rec) => ({ ...rec, keyLadder: { steps, passed: [], current: recommendedKey } }));
}

export function setLadderCurrent(songId: string, key: Semitones) {
  updatePractice(songId, (r) => (r.keyLadder ? { ...r, keyLadder: { ...r.keyLadder, current: key } } : r));
}

/** 在某個 key 達標（解鎖條件待決：目前 = 在該 key 讓最難段落連續 3 次達標） */
export function passLadderStep(songId: string, key: Semitones) {
  updatePractice(songId, (r) =>
    r.keyLadder && !r.keyLadder.passed.includes(key)
      ? { ...r, keyLadder: { ...r.keyLadder, passed: [...r.keyLadder.passed, key] } }
      : r,
  );
}

/** 某一階是否已解鎖：第一階永遠解鎖，其餘要前一階 passed */
export function isStepUnlocked(ladder: PracticeRecord["keyLadder"], key: Semitones): boolean {
  if (!ladder) return true;
  const i = ladder.steps.indexOf(key);
  return i <= 0 || ladder.passed.includes(ladder.steps[i - 1]);
}

export function recordKeyAdoption(songId: string, recommendedKey: Semitones, chosenKey: Semitones) {
  updatePractice(songId, (r) => ({
    ...r,
    keyAdoptions: [...r.keyAdoptions, { at: new Date().toISOString(), recommendedKey, chosenKey }],
  }));
}
