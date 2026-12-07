"use client";

/**
 * 畫面 2｜首頁（負責人：D）：我的歌曲（含「解構中」與完成通知）、今日練習。
 */
import { Bell, ChevronRight, Loader2, Music2, Upload } from "lucide-react";
import Link from "next/link";
import { use, useEffect, useRef, useState } from "react";
import { browser } from "react-dom";
import type { JobState, SongSummary } from "@/contracts";
import { formatTime } from "@/frontend/shared/music";
import { Badge, Card, CardTitle, LinkButton, PageHeader, Placeholder, type Tone } from "@/frontend/shared/ui";
import { songApi } from "@/frontend/song/api";
import { latestAnalysisFor, useAnalyses, useProfile } from "./store";

const JOB_BADGE: Record<JobState, { tone: Tone; label: string }> = {
  queued: { tone: "neutral", label: "排隊中" },
  processing: { tone: "user", label: "解構中" },
  done: { tone: "hit", label: "可以練習" },
  failed: { tone: "fail", label: "解構失敗" },
  cancelled: { tone: "neutral", label: "已取消" },
};

export default function HomePage() {
  use(browser("Home reads local practice data."));
  const profile = useProfile();
  const analyses = useAnalyses();
  const [songs, setSongs] = useState<SongSummary[] | null>(null);
  const [justDone, setJustDone] = useState<SongSummary[]>([]);
  const prevStates = useRef(new Map<string, JobState>());

  // 輪詢歌曲列表；有歌從「解構中」變「完成」時跳出通知
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      const list = await songApi.listSongs().catch(() => []);
      if (!alive) return;
      const finished = list.filter((s) => s.jobState === "done" && prevStates.current.get(s.id) === "processing");
      if (finished.length) setJustDone((d) => [...d, ...finished]);
      prevStates.current = new Map(list.map((s) => [s.id, s.jobState]));
      setSongs(list);
      if (list.some((s) => s.jobState === "processing" || s.jobState === "queued")) timer = setTimeout(tick, 1000);
    };
    tick();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, []);

  // 今日練習（選法待定）：先用「最近一次分析的推薦段落」
  const latest = Object.values(analyses).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const todaySong = latest ? songs?.find((s) => s.id === latest.songId) : undefined;
  const todayAnalysis = latest ? latestAnalysisFor(analyses, latest.songId) : null;
  const todaySection = todayAnalysis?.sectionScores.find((s) => s.sectionId === todayAnalysis.recommendedSectionId);

  return (
    <div className="max-w-5xl">
      <PageHeader
        eyebrow="KoeSensei"
        title="今天想唱什麼？"
        actions={
          <LinkButton variant="primary" href="/upload">
            <Upload className="h-4 w-4" />
            上傳新歌
          </LinkButton>
        }
      />

      {justDone.map((s) => (
        <div key={s.id} className="mb-4 flex items-center gap-3 rounded-xl border border-hit/30 bg-hit/10 px-4 py-3 text-sm">
          <Bell className="h-4 w-4 text-hit" />
          「{s.title}」解構完成！
          <Link href={`/setup?song=${s.id}`} className="ml-auto text-hit hover:underline">
            前往唱前設定
          </Link>
        </div>
      ))}

      {!profile.onboarded && (
        <Card className="mb-5 flex items-center gap-4 border-user/30">
          <div className="flex-1">
            <div className="font-medium">第一次使用？先做 1 分鐘的音域測試</div>
            <div className="mt-1 text-sm text-ink-3">AI 會依照你的音域推薦每首歌適合的 key。</div>
          </div>
          <LinkButton variant="primary" href="/onboarding">
            開始音域測試
          </LinkButton>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_320px]">
        <Card>
          <CardTitle>我的歌曲</CardTitle>
          {!songs && <Loader2 className="h-4 w-4 animate-spin text-ink-3" />}
          <ul className="flex flex-col">
            {songs?.map((s) => {
              const badge = JOB_BADGE[s.jobState];
              const href = s.jobState === "done" ? `/setup?song=${s.id}` : `/upload?song=${s.id}`;
              return (
                <li key={s.id}>
                  <Link href={href} className="flex items-center gap-4 rounded-lg px-2 py-3 hover:bg-white/5">
                    <Music2 className="h-4 w-4 text-ink-3" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm">{s.title}</div>
                      <div className="text-xs text-ink-3">
                        {s.artist ?? "—"}
                        {s.duration ? `・${formatTime(s.duration)}` : ""}
                      </div>
                    </div>
                    <Badge tone={badge.tone}>
                      {s.jobState === "processing" && <Loader2 className="h-3 w-3 animate-spin" />}
                      {badge.label}
                    </Badge>
                    <ChevronRight className="h-4 w-4 text-ink-3" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </Card>

        <Card>
          <CardTitle>今日練習</CardTitle>
          {todaySong && todayAnalysis && todaySection ? (
            <div className="flex flex-col gap-3">
              <div className="text-sm">
                {todaySong.title}・{todaySection.sectionId === "chorus" ? "副歌" : todaySection.sectionId}
              </div>
              <div className="text-xs text-ink-3">上次 {todaySection.score} 分，練到連續 3 次達標吧！</div>
              <LinkButton
                variant="primary"
                href={`/drill?song=${todaySong.id}&section=${todaySection.sectionId}&key=${todayAnalysis.keyShift}&mode=${todayAnalysis.mode}`}
              >
                開始練習
              </LinkButton>
            </div>
          ) : (
            <div className="text-sm text-ink-3">唱完一首歌後，這裡會推薦今天要練的段落。</div>
          )}
          <div className="mt-4">
            <Placeholder owner="D/T">今日練習的選法待決（目前 = 最近一次分析的推薦段落）</Placeholder>
          </div>
        </Card>
      </div>
    </div>
  );
}
