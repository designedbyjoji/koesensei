"use client";

/**
 * 畫面 8｜進步紀錄（負責人：D）：提醒筆記（可編輯）、key 階梯進度、歷次分數。
 */
import { Trash2 } from "lucide-react";
import { use, useState } from "react";
import { browser } from "react-dom";
import type { ScoreHistoryEntry, SongData } from "@/contracts";
import { formatKey } from "@/frontend/shared/music";
import { useAsync } from "@/frontend/shared/useAsync";
import { Badge, Card, CardTitle, PageHeader, Toggle } from "@/frontend/shared/ui";
import { songApi } from "@/frontend/song/api";
import { KeyLadder } from "./KeyLadder";
import { deleteNote, updateNote, useAllNotes, usePracticeMap } from "./store";

export default function ProgressPage() {
  use(browser("Progress reads local practice data."));
  const notes = useAllNotes();
  const practice = usePracticeMap();
  const songIds = [...new Set([...notes.map((n) => n.songId), ...Object.keys(practice)])];
  const { data: songs } = useAsync(
    async () => Object.fromEntries((await Promise.all(songIds.map((id) => songApi.getSong(id).catch(() => null)))).filter(Boolean).map((s) => [s!.id, s!])),
    [songIds.join(",")],
  );
  const songMap: Record<string, SongData> = songs ?? {};
  const label = (songId: string, sectionId: string) => songMap[songId]?.sections.find((s) => s.id === sectionId)?.label ?? sectionId;

  return (
    <div className="max-w-5xl">
      <PageHeader title="進步紀錄" />
      <div className="flex flex-col gap-5">
        <Card>
          <CardTitle>提醒筆記</CardTitle>
          {notes.length === 0 && <div className="text-sm text-ink-3">還沒有筆記，唱完一首歌後 AI 會自動幫你記下重點。</div>}
          <ul className="flex flex-col divide-y divide-line">
            {notes.map((n) => (
              <li key={n.id} className="flex items-center gap-3 py-2.5">
                <span className="w-28 shrink-0 truncate text-xs text-ink-3">
                  {songMap[n.songId]?.title ?? n.songId}・{label(n.songId, n.sectionId)}
                </span>
                <input
                  defaultValue={n.text}
                  onBlur={(e) => e.target.value !== n.text && updateNote(n.id, { text: e.target.value, source: "user" })}
                  className="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 py-1 text-sm hover:border-line focus:border-white/25 focus:outline-none"
                />
                <Badge tone={n.source === "ai" ? "user" : "neutral"}>{n.source === "ai" ? "AI" : "我"}</Badge>
                <Toggle checked={n.enabled} onChange={(v) => updateNote(n.id, { enabled: v })} label="" />
                <button type="button" aria-label="刪除筆記" onClick={() => confirm("確定刪除這則筆記嗎？") && deleteNote(n.id)} className="text-ink-3 hover:text-fail">
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        </Card>

        {Object.values(practice).map((r) => (
          <Card key={r.songId}>
            <CardTitle>{songMap[r.songId]?.title ?? r.songId}</CardTitle>
            <div className="mb-5">
              <div className="mb-2 text-xs text-ink-3">key 階梯</div>
              <KeyLadder ladder={r.keyLadder} current={r.keyLadder?.current ?? 0} />
            </div>
            <div className="text-xs text-ink-3">歷次分數</div>
            <ScoreHistory history={r.history} />
          </Card>
        ))}
      </div>
    </div>
  );
}

/** 歷次總分長條圖（單一系列，不需圖例；滑過顯示細節） */
function ScoreHistory({ history }: { history: ScoreHistoryEntry[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const items = [...history].sort((a, b) => a.at.localeCompare(b.at));
  if (!items.length) return <div className="mt-2 text-sm text-ink-3">還沒有完整演唱紀錄。</div>;
  const H = 120;
  return (
    <div className="relative mt-3">
      <div className="flex h-[140px] items-end gap-3 border-b border-line">
        {items.map((h, i) => (
          <div
            key={h.analysisId}
            className="flex h-full w-10 flex-col items-center justify-end"
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
          >
            <span className="tabular mb-1 text-[11px] text-ink-2">{h.totalScore}</span>
            <div className={`w-4 rounded-t ${hover === i ? "bg-user" : "bg-user/70"}`} style={{ height: (h.totalScore / 100) * H }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-3">
        {items.map((h) => (
          <span key={h.analysisId} className="tabular w-10 text-center text-[10px] text-ink-3">
            {new Date(h.at).toLocaleDateString("zh-TW", { month: "numeric", day: "numeric" })}
          </span>
        ))}
      </div>
      {hover !== null && (
        <div className="absolute -top-2 rounded-md border border-line bg-surface-2 px-2 py-1 text-xs" style={{ left: hover * 52 + 48 }}>
          {new Date(items[hover].at).toLocaleString("zh-TW")}・{items[hover].totalScore} 分・key {formatKey(items[hover].keyShift)}
          {items[hover].guideVocal && "・有導唱"}
        </div>
      )}
    </div>
  );
}
