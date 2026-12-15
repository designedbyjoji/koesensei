"use client";

/**
 * 畫面 4｜唱前設定（頁面由 D 組裝；key 推薦來自 C、裝置檢查與播放來自 B、音檔來自 A）
 */
import { Minus, Play, Plus, Square } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { use, useEffect, useState } from "react";
import { browser } from "react-dom";
import type { KeyRecommendation, ScoringMode, SongData } from "@/contracts";
import { coachApi } from "@/frontend/coach/api";
import { formatKey } from "@/frontend/shared/music";
import { useAsync } from "@/frontend/shared/useAsync";
import { Badge, Button, Card, CardTitle, ErrorNote, PageFallback, PageHeader, Segmented, cx } from "@/frontend/shared/ui";
import { useStemPlayer } from "@/frontend/singing/AudioPlayer";
import { DeviceCheck } from "@/frontend/singing/DeviceCheck";
import { songApi, stemUrl } from "@/frontend/song/api";
import { KeyLadder } from "./KeyLadder";
import {
  ensureKeyLadder,
  getLatestAnalysis,
  getProfile,
  latestAnalysisFor,
  recordKeyAdoption,
  setLadderCurrent,
  updateProfile,
  useAllNotes,
  useAnalyses,
  usePracticeMap,
  useProfile,
} from "./store";

const PREVIEW_SECONDS = 15;

export default function SetupPage() {
  use(browser("Setup uses audio playback and localStorage."));
  const songId = useSearchParams().get("song") ?? "demo";
  const { data, error } = useAsync(async () => {
    const song = await songApi.getSong(songId);
    const p = getProfile();
    const last = getLatestAnalysis(songId);
    const rec = await coachApi.keyRecommendation({
      songId,
      profile: { rangeLowHz: p.rangeLowHz, rangeHighHz: p.rangeHighHz },
      previousSectionOffsets: (last?.issues ?? [])
        .filter((i) => i.centsOffset !== null)
        .map((i) => ({ sectionId: i.sectionId, meanCents: i.centsOffset! })),
    });
    return { song, rec };
  }, [songId]);
  if (error) return <ErrorNote error={error} />;
  if (!data) return <PageFallback />;
  return <Setup song={data.song} rec={data.rec} />;
}

function Setup({ song, rec }: { song: SongData; rec: KeyRecommendation }) {
  const router = useRouter();
  const profile = useProfile();
  const record = usePracticeMap()[song.id];
  const ladder = record?.keyLadder ?? null;
  const analyses = useAnalyses();
  const notes = useAllNotes().filter((n) => n.songId === song.id && n.enabled);
  const [key, setKey] = useState(ladder?.current ?? rec.recommendedKey);
  const [mode, setMode] = useState<ScoringMode>(profile.settings.defaultMode);
  const [previewing, setPreviewing] = useState(false);

  useEffect(() => ensureKeyLadder(song.id, rec.recommendedKey), [song.id, rec.recommendedKey]);

  // 試聽「最難的段落」：上次分析推薦的段落，沒有就用第一個副歌
  const last = latestAnalysisFor(analyses, song.id);
  const hardest =
    song.sections.find((s) => s.id === last?.recommendedSectionId) ?? song.sections.find((s) => s.kind === "chorus") ?? song.sections[0];
  const player = useStemPlayer(stemUrl(song, key, "instrumental"), stemUrl(song, key, "vocals"));

  async function togglePreview() {
    if (previewing) {
      player.pause();
      setPreviewing(false);
      return;
    }
    player.setRange({ start: hardest.start, end: Math.min(hardest.end, hardest.start + PREVIEW_SECONDS) });
    player.setVocalsVolume(1);
    player.setEvents({ onEnded: () => setPreviewing(false) });
    player.seek(hardest.start);
    setPreviewing(true);
    await player.play();
  }

  const minKey = Math.min(...song.availableKeys);
  const maxKey = Math.max(...song.availableKeys);
  const option = rec.options.find((o) => o.keyShift === key);
  const label = (id: string) => song.sections.find((s) => s.id === id)?.label ?? id;

  function changeKey(k: number) {
    player.pause();
    setPreviewing(false);
    setKey(Math.max(minKey, Math.min(maxKey, k)));
  }

  function start() {
    player.pause();
    recordKeyAdoption(song.id, rec.recommendedKey, key);
    void coachApi.feedback({ type: "keyAdoption", songId: song.id, recommendedKey: rec.recommendedKey, chosenKey: key });
    if (ladder?.steps.includes(key)) setLadderCurrent(song.id, key);
    router.push(`/sing?song=${song.id}&key=${key}&mode=${mode}`);
  }

  return (
    <div className="max-w-6xl">
      <PageHeader eyebrow="唱前設定" title={song.title} back={{ href: "/", label: "回首頁" }} />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card className="flex flex-col gap-5">
          <CardTitle>AI 建議的 key</CardTitle>
          <div className="flex items-center gap-4">
            <Button aria-label="降 key" onClick={() => changeKey(key - 1)} disabled={key <= minKey} className="h-10 w-10 p-0">
              <Minus className="h-4 w-4" />
            </Button>
            <span className="tabular w-16 text-center text-4xl font-semibold">{formatKey(key)}</span>
            <Button aria-label="升 key" onClick={() => changeKey(key + 1)} disabled={key >= maxKey} className="h-10 w-10 p-0">
              <Plus className="h-4 w-4" />
            </Button>
            {key === rec.recommendedKey && <Badge tone="user">AI 建議值</Badge>}
          </div>

          <div className="rounded-lg bg-bg/50 p-4 text-sm leading-relaxed">
            {key === rec.recommendedKey ? (
              <>
                <div className="mb-1 font-medium">為什麼是 {formatKey(key)}？</div>
                <div className="text-ink-2">{rec.reason}</div>
              </>
            ) : (
              <>
                <div className="mb-2 font-medium">key {formatKey(key)}：{option?.summary}</div>
                <ul className="flex flex-col gap-1 text-ink-2">
                  {option?.sectionHints.map((h) => (
                    <li key={h.sectionId}>
                      <span className={cx("mr-2", h.tendency === "high" ? "text-fail" : h.tendency === "low" ? "text-warn" : "text-hit")}>
                        {label(h.sectionId)}
                      </span>
                      {h.detail}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>

          <div>
            <div className="mb-2 text-sm">key 階梯：一步步回到原調</div>
            <KeyLadder ladder={ladder} current={key} onPick={changeKey} />
            <div className="mt-2 text-xs text-ink-3">副歌在目前的 key 連續達標後，AI 會建議挑戰下一階。</div>
          </div>

          <Button className="mt-auto self-start" disabled={key === rec.recommendedKey} onClick={() => changeKey(rec.recommendedKey)}>
            採用 AI 建議
          </Button>
        </Card>

        <div className="flex flex-col gap-5">
          <Card>
            <CardTitle action={<Link href="/progress" className="text-xs text-user hover:underline">查看全部</Link>}>上次的提醒筆記</CardTitle>
            {notes.length === 0 && <div className="text-sm text-ink-3">還沒有筆記。</div>}
            <ul className="flex flex-col gap-2 text-sm">
              {notes.slice(0, 3).map((n) => (
                <li key={n.id}>
                  <span className="mr-2 text-warn">{label(n.sectionId)}</span>
                  {n.text}
                </li>
              ))}
            </ul>
          </Card>

          <Card>
            <CardTitle>評分模式</CardTitle>
            <Segmented
              value={mode}
              onChange={setMode}
              options={[
                { value: "casual", label: "娛樂模式", hint: "±100 音分內算準，多鼓勵" },
                { value: "training", label: "特訓模式", hint: "±50 音分內才算準" },
              ]}
            />
          </Card>

          <DeviceCheck
            deviceId={profile.settings.micDeviceId}
            headphones={profile.settings.headphones}
            onHeadphonesChange={(v) => updateProfile({ settings: { headphones: v } })}
          />
        </div>
      </div>

      <div className="mt-6 flex justify-end gap-3">
        <Button onClick={togglePreview}>
          {previewing ? <Square className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          {previewing ? "停止試聽" : `試聽原曲${hardest.label}`}
        </Button>
        <Button variant="primary" onClick={start}>
          開始演唱
        </Button>
      </div>
    </div>
  );
}
