/**
 * D｜雲端存檔：store.ts 在雲端模式（已登入）時，用這裡把資料讀寫到 Supabase。
 *
 * 每種資料一張表，內容整包存成 jsonb（就是 contracts/ 的型別），見 docs 部署指南的 SQL：
 *   profiles(user_id, data)、analyses(user_id, id, song_id, created_at, data)、
 *   notes(user_id, id, song_id, data)、practice_records(user_id, song_id, data)
 * 權限由資料表的 Row Level Security 擋：每個人只讀寫得到自己的列。
 */
import type { AnalysisResult, Note, PracticeRecord, UserProfile } from "@/contracts";
import { supabase } from "@/frontend/shared/supabase";

export type AnalysisMap = Record<string, AnalysisResult>;
export type PracticeMap = Record<string, PracticeRecord>;

export interface CloudData {
  /** null = 新帳號，還沒有個人設定 */
  profile: UserProfile | null;
  notes: Note[];
  analyses: AnalysisMap;
  practice: PracticeMap;
}

/** store.ts 的四種資料對應到哪張表 */
export type CloudKind = "profile" | "notes" | "analyses" | "practice";

const TABLE: Record<CloudKind, string> = {
  profile: "profiles",
  notes: "notes",
  analyses: "analyses",
  practice: "practice_records",
};

/**
 * 兩版集合的差異：新出現或內容換過（store 的寫入都是產生新物件，沒變的沿用同一個物件）的要上傳，消失的要刪除。
 */
export function diffById<T>(prev: Record<string, T>, next: Record<string, T>): { upsert: T[]; remove: string[] } {
  const upsert = Object.entries(next)
    .filter(([id, v]) => prev[id] !== v)
    .map(([, v]) => v);
  const remove = Object.keys(prev).filter((id) => !(id in next));
  return { upsert, remove };
}

const byId = <T extends { id: string }>(list: T[]) => Object.fromEntries(list.map((x) => [x.id, x]));

function check<T>({ data, error }: { data: T; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return data;
}

/** 登入後讀一次這個帳號的所有資料 */
export async function loadCloudData(userId: string): Promise<CloudData> {
  const db = supabase();
  const [profile, notes, analyses, practice] = await Promise.all([
    db.from("profiles").select("data").eq("user_id", userId).maybeSingle(),
    db.from("notes").select("data").eq("user_id", userId),
    db.from("analyses").select("data").eq("user_id", userId),
    db.from("practice_records").select("data").eq("user_id", userId),
  ]);
  const rows = <T,>(r: typeof notes) => (check(r) ?? []).map((x) => x.data as T);
  return {
    profile: (check(profile)?.data as UserProfile | undefined) ?? null,
    notes: rows<Note>(notes).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    analyses: byId(rows<AnalysisResult>(analyses)),
    practice: Object.fromEntries(rows<PracticeRecord>(practice).map((r) => [r.songId, r])),
  };
}

/** 把一種資料從 prev 改成 next：只上傳有變的、刪掉不見的 */
export async function syncCloud(userId: string, kind: CloudKind, prev: unknown, next: unknown): Promise<void> {
  const table = supabase().from(TABLE[kind]);
  const now = new Date().toISOString();

  if (kind === "profile") {
    check(await table.upsert({ user_id: userId, data: next, updated_at: now }, { onConflict: "user_id" }));
    return;
  }
  if (kind === "practice") {
    const { upsert, remove } = diffById((prev ?? {}) as PracticeMap, (next ?? {}) as PracticeMap);
    if (upsert.length)
      check(await table.upsert(upsert.map((r) => ({ user_id: userId, song_id: r.songId, data: r, updated_at: now })), { onConflict: "user_id,song_id" }));
    if (remove.length) check(await supabase().from(TABLE[kind]).delete().eq("user_id", userId).in("song_id", remove));
    return;
  }
  if (kind === "notes") {
    const { upsert, remove } = diffById(byId((prev ?? []) as Note[]), byId((next ?? []) as Note[]));
    if (upsert.length)
      check(await table.upsert(upsert.map((n) => ({ user_id: userId, id: n.id, song_id: n.songId, data: n })), { onConflict: "user_id,id" }));
    if (remove.length) check(await supabase().from(TABLE[kind]).delete().eq("user_id", userId).in("id", remove));
    return;
  }
  const { upsert, remove } = diffById((prev ?? {}) as AnalysisMap, (next ?? {}) as AnalysisMap);
  if (upsert.length)
    check(
      await table.upsert(
        // recordingUrl 是這次瀏覽的 blob 網址，存了也沒用；錄音另外存在 Storage（以分析 id 找）
        upsert.map((a) => ({ user_id: userId, id: a.id, song_id: a.songId, created_at: a.createdAt, data: { ...a, recordingUrl: null } })),
        { onConflict: "user_id,id" },
      ),
    );
  if (remove.length) check(await supabase().from(TABLE[kind]).delete().eq("user_id", userId).in("id", remove));
}

/** 清除這個帳號的所有紀錄（帳號本身保留） */
export async function deleteCloudData(userId: string): Promise<void> {
  const db = supabase();
  for (const t of Object.values(TABLE)) check(await db.from(t).delete().eq("user_id", userId));
}
