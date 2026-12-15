"use client";

/**
 * 畫面 7｜段落練習（負責人：D；錄音／音高／播放用 B 的元件，打分用 C 的評分函式）
 * 指定段落循環練唱，每唱完一輪立即打分，連續 3 次達標過關。
 */
import { Pause, Play, Trophy } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { use, useCallback, useEffect, useRef, useState } from "react";
import { browser } from "react-dom";
import type { ScoringMode, SongData } from "@/contracts";
import { PASS_THRESHOLD, scoreLines } from "@/frontend/coach/scoring";
import { newId } from "@/frontend/shared/api-client";
import { USE_MOCK } from "@/frontend/shared/config";
import { formatKey, type PitchSample } from "@/frontend/shared/music";
import { useAsync } from "@/frontend/shared/useAsync";
import { Badge, Button, Card, CardTitle, ErrorNote, LinkButton, PageFallback, PageHeader, Segmented, Toggle, cx } from "@/frontend/shared/ui";
import { useStemPlayer } from "@/frontend/singing/AudioPlayer";
import { useEchoCancelEnabled } from "@/frontend/singing/audioEngine";
import { Countdown } from "@/frontend/singing/Countdown";
import { PitchRoll } from "@/frontend/singing/PitchRoll";
import { useMicrophone } from "@/frontend/singing/useMicrophone";
import { usePitch } from "@/frontend/singing/usePitch";
import { songApi, stemUrl } from "@/frontend/song/api";
import { ladderSectionId } from "./KeyLadder";
import {
  addNotes,
  latestAnalysisFor,
  passLadderStep,
  recordAttempt,
  resetStreak,
  setLadderCurrent,
  useAnalyses,
  useProfile,
} from "./store";

const GOAL_STREAK = 3;

export default function DrillPage() {
  use(browser("Drill uses the microphone."));
  const params = useSearchParams();
  const songId = params.get("song") ?? "demo";
  const { data: song, error } = useAsync(() => songApi.getSong(songId), [songId]);
  if (error) return <ErrorNote error={error} />;
  if (!song) return <PageFallback />;
  return (
    <Drill
      key={`${songId}-${params.get("section")}-${params.get("key")}`}
      song={song}
      initialSection={params.get("section")}
      initialKey={Number(params.get("key") ?? 0)}
      mode={(params.get("mode") ?? "training") as ScoringMode}
    />
  );
}

function Drill({ song, initialSection, initialKey, mode }: { song: SongData; initialSection: string | null; initialKey: number; mode: ScoringMode }) {
  const router = useRouter();
  const profile = useProfile();
  const last = latestAnalysisFor(useAnalyses(), song.id);
  const sung = song.sections.filter((s) => song.lines.some((l) => l.sectionId === s.id));

  const [sectionId, setSectionId] = useState(initialSection ?? last?.recommendedSectionId ?? sung[0]?.id);
  const [lineIndex, setLineIndex] = useState<number | "all">("all");
  const [key, setKey] = useState(initialKey);
  const [rate, setRate] = useState<"1" | "0.75">("1");
  const [guide, setGuide] = useState(true);
  const [phase, setPhase] = useState<"idle" | "countdown" | "looping" | "done">("idle");
  const [attempts, setAttempts] = useState<{ score: number; passed: boolean }[]>([]);
  const [streak, setStreak] = useState(0);

  const section = song.sections.find((s) => s.id === sectionId)!;
  const sectionLines = song.lines.filter((l) => l.sectionId === sectionId);
  const lines = lineIndex === "all" ? sectionLines : sectionLines.filter((l) => l.index === lineIndex);
  const range = { start: Math.max(0, lines[0].start - 1), end: lines.at(-1)!.end + 0.5 };
  const playbackRate = Number(rate);
  const latency = profile.settings.latencyOffset;
  const before = last?.sectionScores.find((s) => s.sectionId === sectionId)?.score ?? null;
  const countsForLadder = sectionId === ladderSectionId(song);

  // 跟畫面 5 一樣經過共用 AudioContext 播放並消除喇叭回音：用喇叭時殘留伴奏較少，延遲也和畫面 5 一致（同一個校正值兩邊都準）
  const player = useStemPlayer(stemUrl(song, key, "instrumental"), stemUrl(song, key, "vocals"), { echoReference: true });
  const mic = useMicrophone(profile.settings.micDeviceId);
  const echoCancel = useEchoCancelEnabled();
  const pitch = usePitch(mic.stream, { echoCancel });
  const samples = useRef<PitchSample[]>([]);
  const getUserTrack = useCallback(() => samples.current, []);
  const getTime = useCallback(() => player.currentTime, [player]);

  const completeRound = useCallback(
    (score: number, passed: boolean) => {
      const s = recordAttempt(song.id, sectionId, { at: new Date().toISOString(), score, keyShift: key, playbackRate, passed });
      setStreak(s);
      setAttempts((a) => [...a, { score, passed }]);
      if (s >= GOAL_STREAK) {
        player.pause();
        setPhase("done");
        if (countsForLadder && playbackRate === 1) passLadderStep(song.id, key);
        addNotes([
          {
            id: newId("note"),
            songId: song.id,
            sectionId,
            lineIndex: lines[0].index,
            wordIndex: null,
            text: `段落練習：連續 ${GOAL_STREAK} 次達標（key ${formatKey(key)}・${rate}x）`,
            source: "ai",
            enabled: true,
            createdAt: new Date().toISOString(),
          },
        ]);
      }
    },
    [song.id, sectionId, key, playbackRate, rate, countsForLadder, lines, player],
  );

  // 每一輪結束（循環回到開頭）就打分
  useEffect(() => {
    if (phase !== "looping") return;
    player.setEvents({
      onLoop: () => {
        if (samples.current.some((s) => s.hz !== null)) {
          const r = scoreLines(lines, samples.current, key, mode);
          completeRound(r.score, r.passed);
        }
        samples.current = [];
      },
    });
    let raf = 0;
    const loop = () => {
      const p = pitch.read();
      samples.current.push({ t: player.currentTime - (latency + p.lag) * playbackRate, hz: p.hz });
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, player, pitch.read, key, mode, latency, playbackRate, completeRound]);

  async function begin() {
    samples.current = [];
    player.setRange(range);
    player.setLoop(true);
    player.setRate(playbackRate);
    player.setVocalsVolume(guide ? 0.7 : 0);
    player.seek(range.start);
    await player.play();
    setPhase("looping");
  }

  function stop() {
    player.pause();
    setPhase("idle");
  }

  function resetRun() {
    player.pause();
    resetStreak(song.id, sectionId);
    setStreak(0);
    setAttempts([]);
    setPhase("idle");
  }

  const latestScore = attempts.at(-1)?.score ?? null;
  const best = attempts.length ? Math.max(...attempts.map((a) => a.score)) : null;
  const canKeyUp = song.availableKeys.includes(key + 1) && key < 0;

  return (
    <div className="max-w-6xl">
      <PageHeader
        eyebrow={`${song.title}・key ${formatKey(key)}・${mode === "training" ? "特訓模式" : "娛樂模式"}`}
        title={`段落練習：${section.label}`}
        back={{ href: last ? `/report?analysis=${last.id}` : "/", label: last ? "回分析報告" : "回首頁" }}
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_300px]">
        <div className="flex flex-col gap-5">
          <Card className="p-3">
            <PitchRoll lines={lines} keyShift={key} mode={mode} getTime={getTime} getUserTrack={getUserTrack} height={260} />
          </Card>
          <div className="text-center text-2xl font-semibold tracking-wide">
            {lines.map((l) => l.words.map((w) => w.text).join("")).join("　")}
          </div>
          <div className="flex items-center justify-center gap-3">
            {phase === "looping" ? (
              <Button onClick={stop}>
                <Pause className="h-4 w-4" />
                暫停
              </Button>
            ) : (
              <Button variant="primary" disabled={phase === "done"} onClick={() => setPhase("countdown")}>
                <Play className="h-4 w-4" />
                {attempts.length ? "繼續練" : "開始循環練唱"}
              </Button>
            )}
            {attempts.length > 0 && <Button variant="ghost" onClick={resetRun}>重新計算</Button>}
          </div>
          {USE_MOCK && (
            <div className="flex items-center justify-center gap-2 text-xs text-ink-3">
              開發用：
              <Button className="px-2 py-1 text-xs" onClick={() => completeRound(88, true)} disabled={phase === "done"}>
                模擬一次達標
              </Button>
              <Button className="px-2 py-1 text-xs" onClick={() => completeRound(55, false)} disabled={phase === "done"}>
                模擬一次未達標
              </Button>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-5">
          <Card>
            <CardTitle>連續達標</CardTitle>
            <div className="flex gap-2">
              {Array.from({ length: GOAL_STREAK }, (_, i) => (
                <div key={i} className={cx("h-2 flex-1 rounded-full", i < streak ? "bg-hit" : "bg-white/10")} />
              ))}
            </div>
            <div className="mt-2 text-xs text-ink-3">
              {streak}/{GOAL_STREAK}・每輪 {PASS_THRESHOLD[mode]} 分以上算達標
            </div>
            <div className="mt-4 flex flex-wrap gap-1.5">
              {attempts.map((a, i) => (
                <Badge key={i} tone={a.passed ? "hit" : "fail"}>
                  {a.score}
                </Badge>
              ))}
            </div>
          </Card>

          <Card>
            <CardTitle>練習前後</CardTitle>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div>
                <div className="text-xs text-ink-3">練習前</div>
                <div className="tabular text-xl font-semibold">{before ?? "—"}</div>
              </div>
              <div>
                <div className="text-xs text-ink-3">這一輪</div>
                <div className="tabular text-xl font-semibold">{latestScore ?? "—"}</div>
              </div>
              <div>
                <div className="text-xs text-ink-3">最佳</div>
                <div className="tabular text-xl font-semibold text-hit">{best ?? "—"}</div>
              </div>
            </div>
          </Card>

          <Card className="flex flex-col gap-4">
            <CardTitle>練習範圍</CardTitle>
            <select
              value={sectionId}
              disabled={phase === "looping"}
              title={phase === "looping" ? "循環中不能換，先按暫停" : undefined}
              onChange={(e) => {
                setSectionId(e.target.value);
                setLineIndex("all");
                resetRun();
              }}
              className="rounded-lg border border-line bg-bg px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-40"
            >
              {sung.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
            <select
              value={String(lineIndex)}
              disabled={phase === "looping"}
              title={phase === "looping" ? "循環中不能換，先按暫停" : undefined}
              onChange={(e) => setLineIndex(e.target.value === "all" ? "all" : Number(e.target.value))}
              className="rounded-lg border border-line bg-bg px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-40"
            >
              <option value="all">整段</option>
              {sectionLines.map((l) => (
                <option key={l.index} value={l.index}>
                  只練「{l.words.map((w) => w.text).join("")}」
                </option>
              ))}
            </select>
            {phase === "looping" && <div className="-mt-2 text-xs text-ink-3">循環中不能換段落，先按暫停。</div>}
            <Segmented
              value={rate}
              onChange={(v) => {
                setRate(v);
                player.setRate(Number(v));
              }}
              options={[
                { value: "1", label: "原速" },
                { value: "0.75", label: "0.75 倍" },
              ]}
            />
            <Toggle
              checked={guide}
              onChange={(v) => {
                setGuide(v);
                player.setVocalsVolume(v ? 0.7 : 0);
              }}
              label="導唱"
            />
          </Card>
        </div>
      </div>

      {phase === "countdown" && <Countdown onDone={() => void begin()} />}
      {phase === "done" && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-bg/85 backdrop-blur-sm">
          <Card className="flex w-96 flex-col items-center gap-4 text-center">
            <Trophy className="h-10 w-10 text-hit" />
            <div className="text-xl font-semibold">連續 {GOAL_STREAK} 次達標！</div>
            <div className="text-sm text-ink-2">
              {section.label}從 {before ?? "—"} 分練到最佳 {best} 分，已寫進提醒筆記。
            </div>
            <div className="flex gap-2">
              <LinkButton href={`/setup?song=${song.id}`}>回唱前設定再唱一次</LinkButton>
              {canKeyUp && (
                <Button
                  variant="primary"
                  onClick={() => {
                    setLadderCurrent(song.id, key + 1);
                    setKey(key + 1);
                    resetRun();
                    router.replace(`/drill?song=${song.id}&section=${sectionId}&key=${key + 1}&mode=${mode}`);
                  }}
                >
                  挑戰升 key（{formatKey(key + 1)}）
                </Button>
              )}
            </div>
            <button type="button" className="text-xs text-ink-3 hover:text-ink-2" onClick={resetRun}>
              繼續留在這裡練
            </button>
          </Card>
        </div>
      )}
    </div>
  );
}
