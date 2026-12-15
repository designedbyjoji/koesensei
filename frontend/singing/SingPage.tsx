"use client";

/**
 * 畫面 5｜完整演唱（負責人：B）
 * 日 K 式採點畫面：灰框是原曲的音、藍色是你唱的音、唱準的音條變綠。唱歌時隱藏左側選單（見 app/(focus)）。
 */
import { AlertTriangle, Loader2, MessageSquareText, MicOff, Pause, Play, RotateCcw, StickyNote } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { use, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { browser } from "react-dom";
import type { Note, ScoringMode, SingingSession, SongData } from "@/contracts";
import { analyzeAndRemember } from "@/frontend/coach/api";
import { notesFromAnalysis } from "@/frontend/coach/notes";
import { type LineScore, scoreLine } from "@/frontend/coach/scoring";
import { addNotes, latestAnalysisFor, saveAnalysis, useAllNotes, useAnalyses, useProfile } from "@/frontend/practice/store";
import { newId } from "@/frontend/shared/api-client";
import { formatKey, formatTime, type PitchSample } from "@/frontend/shared/music";
import { useAsync } from "@/frontend/shared/useAsync";
import { Badge, Button, ErrorNote, PageFallback, PASS_BG_SOFT, Toggle, cx } from "@/frontend/shared/ui";
import { songApi, stemUrl } from "@/frontend/song/api";
import { useStemPlayer, useStemPlayerError } from "./AudioPlayer";
import { useEchoCancelEnabled } from "./audioEngine";
import { Countdown } from "./Countdown";
import { FAKE_SINGERS, useFakeMicSettings } from "./fakeMic";
import { PitchRoll } from "./PitchRoll";
import { useRecorder } from "./Recorder";
import { useMicrophone } from "./useMicrophone";
import { usePitch } from "./usePitch";

/** failed = 分析失敗（錄音還留著，可以重試）；offline = 分析好了但沒網路，連上後自動前往報告 */
type Phase = "ready" | "countdown" | "singing" | "paused" | "analyzing" | "failed" | "offline";

export default function SingPage() {
  use(browser("Singing needs the microphone and Web Audio."));
  const params = useSearchParams();
  const songId = params.get("song") ?? "demo";
  const keyShift = Number(params.get("key") ?? 0);
  const mode = (params.get("mode") ?? "training") as ScoringMode;
  const { data: song, error } = useAsync(() => songApi.getSong(songId), [songId]);
  if (error) return <div className="p-8"><ErrorNote error={error} /></div>;
  if (!song) return <PageFallback />;
  return <SingStage song={song} keyShift={keyShift} mode={mode} />;
}

function SingStage({ song, keyShift, mode }: { song: SongData; keyShift: number; mode: ScoringMode }) {
  const router = useRouter();
  const profile = useProfile();
  const latency = profile.settings.latencyOffset;
  const lastAnalysis = latestAnalysisFor(useAnalyses(), song.id);
  const notes = useAllNotes().filter((n) => n.songId === song.id && n.enabled);
  const range = { start: 0, end: song.duration, sectionId: null };

  // 伴奏經過共用 AudioContext 播放，usePitch 才能把麥克風收到的伴奏減掉（audioEngine.ts）
  const player = useStemPlayer(stemUrl(song, keyShift, "instrumental"), stemUrl(song, keyShift, "vocals"), { echoReference: true });
  const audioError = useStemPlayerError(player);
  const mic = useMicrophone(profile.settings.micDeviceId);
  const echoCancel = useEchoCancelEnabled();
  const pitch = usePitch(mic.stream, { echoCancel });
  const recorder = useRecorder(mic.stream);

  const [phase, setPhase] = useState<Phase>("ready");
  const [time, setTime] = useState(0);
  const [guide, setGuide] = useState(false);
  const [volume, setVolume] = useState(0.8);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [liveScore, setLiveScore] = useState<number | null>(null);
  const [openSection, setOpenSection] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [usedGuide, setUsedGuide] = useState(false);
  const fakeMic = useFakeMicSettings();

  const samples = useRef<PitchSample[]>([]); // 每幀 push，PitchRoll 透過 getUserTrack 讀取
  const lineScores = useRef(new Map<number, LineScore>());
  const guideUsed = useRef(false);
  const session = useRef<{ id: string; startedAt: string } | null>(null);
  /** 唱完還沒成功分析的這一次：分析失敗時保留，讓使用者重試，錄音不會不見 */
  const pendingFinish = useRef<{ session: SingingSession; recording: Blob | null; live: PitchSample[] } | null>(null);
  const [finishError, setFinishError] = useState<string | null>(null);
  const [reportId, setReportId] = useState<string | null>(null);
  const getTime = useCallback(() => player.currentTime, [player]);
  const getUserTrack = useCallback(() => samples.current, []);

  // cacheComponents 開啟時，離開的頁面會被 <Activity> 藏起來而不是卸載，state 會留著
  // （例如 phase 停在 "analyzing"，回來就卡在「AI 正在分析」）。離開時把這次演唱整個清掉。
  const resetRecorder = recorder.reset;
  useLayoutEffect(
    () => () => {
      player.pause();
      resetRecorder();
      session.current = null;
      pendingFinish.current = null;
      samples.current = [];
      lineScores.current.clear();
      setPhase("ready");
      setFinishError(null);
      setReportId(null);
      setTime(0);
      setFeedback(null);
      setLiveScore(null);
      setUsedGuide(false);
      setOpenSection(null);
      setCollapsed(new Set());
    },
    [player, resetRecorder],
  );

  const finish = useCallback(async () => {
    if (!session.current) return;
    setPhase("analyzing");
    player.pause();
    const recording = await recorder.stop();
    const s: SingingSession = {
      id: session.current.id,
      songId: song.id,
      keyShift,
      mode,
      range,
      playbackRate: 1,
      guideVocal: guideUsed.current,
      recordingUrl: null,
      latencyOffset: latency,
      startedAt: session.current.startedAt,
    };
    session.current = null;
    pendingFinish.current = { session: s, recording, live: [...samples.current] };
    await submit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player, recorder, song, keyShift, mode, latency, router]);

  /** 分析 pendingFinish 並前往報告；失敗時停在「重試」畫面，沒網路時等連上再前往 */
  async function submit() {
    const p = pendingFinish.current;
    if (!p) return;
    setPhase("analyzing");
    setFinishError(null);
    try {
      const result = await analyzeAndRemember({ session: p.session, recording: p.recording, song, liveSamples: p.live });
      saveAnalysis(result);
      addNotes(notesFromAnalysis(result, song));
      pendingFinish.current = null;
      setReportId(result.id);
      // 沒網路時換頁會變成瀏覽器的錯誤頁：先留在這裡，連上網路再前往
      if (navigator.onLine === false) setPhase("offline");
      else router.push(`/report?analysis=${result.id}`);
    } catch (e) {
      setFinishError((e as Error).message);
      setPhase("failed");
    }
  }

  function discardFinish() {
    pendingFinish.current = null;
    setFinishError(null);
    setPhase("ready");
  }

  useEffect(() => {
    if (phase !== "offline" || !reportId) return;
    const go = () => router.push(`/report?analysis=${reportId}`);
    window.addEventListener("online", go);
    return () => window.removeEventListener("online", go);
  }, [phase, reportId, router]);

  // 演唱主迴圈：每幀記錄音高、逐句判定
  useEffect(() => {
    if (phase !== "singing") return;
    player.setEvents({ onEnded: () => void finish() });
    let raf = 0;
    let lastUi = 0;
    const loop = (now: number) => {
      const p = pitch.read();
      const t = player.currentTime - latency - p.lag; // 麥克風比伴奏晚 latency 秒，音高偵測再晚 lag 秒
      samples.current.push({ t, hz: p.hz });
      for (const line of song.lines) {
        if (!lineScores.current.has(line.index) && t > line.end + 0.15 && line.start >= range.start) {
          const s = scoreLine(line, samples.current, keyShift, mode);
          lineScores.current.set(line.index, s);
          setFeedback(s.feedback);
          const all = [...lineScores.current.values()];
          setLiveScore(Math.round(all.reduce((a, b) => a + b.score, 0) / all.length));
        }
      }
      if (now - lastUi > 66) {
        lastUi = now;
        setTime(player.currentTime);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, player, pitch.read, song, keyShift, mode, latency, finish]);

  async function begin() {
    session.current = { id: newId("ses"), startedAt: new Date().toISOString() };
    samples.current = [];
    lineScores.current.clear();
    guideUsed.current = guide;
    setUsedGuide(guide);
    setFeedback(null);
    setLiveScore(null);
    player.setRange(range);
    player.seek(range.start);
    player.setInstrumentalVolume(volume);
    player.setVocalsVolume(guide ? 1 : 0);
    // 先開始錄音再播放，錄音才會涵蓋第一拍；錄音會自動對齊到歌曲時間（見 Recorder.ts）
    await recorder.start({ getSongTime: () => player.currentTime, songStart: range.start, rate: 1 });
    try {
      await player.play();
    } catch {
      // 音檔放不出來（例如 404）：撤銷這次錄音，回到準備畫面顯示 audioError
      recorder.reset();
      session.current = null;
      setPhase("ready");
      return;
    }
    setPhase("singing");
  }

  function togglePause() {
    if (phase === "singing") {
      player.pause();
      recorder.pause();
      setPhase("paused");
    } else if (phase === "paused") {
      void player.play();
      recorder.resume();
      setPhase("singing");
    }
  }

  function restart() {
    if (!confirm("確定要清除這次錄音，從頭再唱嗎？")) return;
    player.pause();
    recorder.reset();
    session.current = null;
    setPhase("countdown");
  }

  // 目前句與下一句
  const lineIdx = Math.max(0, song.lines.findIndex((l) => l.end + 0.3 > time));
  const current = song.lines[lineIdx];
  const next = song.lines[lineIdx + 1];

  // 提醒筆記卡：該句開始前 3 秒浮出，唱完該句消失
  const activeNote: Note | undefined = notes.find((n) => {
    const l = song.lines[n.lineIndex];
    return l && time >= l.start - 3 && time < l.end;
  });

  const sectionState = (id: string) => lastAnalysis?.sectionScores.find((s) => s.sectionId === id)?.state;

  return (
    <div className="mx-auto flex min-h-screen max-w-6xl flex-col px-8 py-6">
      {/* 標題列 */}
      <header className="mb-4 flex items-center gap-3">
        <h1 className="text-lg font-semibold">{song.title}</h1>
        <span className="text-xs text-ink-3">
          key {formatKey(keyShift)}・{mode === "training" ? "特訓模式" : "娛樂模式"}
        </span>
        {usedGuide && <Badge tone="warn">有導唱</Badge>}
        <div className="ml-auto flex items-baseline gap-4">
          <span className="text-xs text-ink-3">即時分數</span>
          <span className="tabular text-2xl font-semibold">{liveScore ?? "—"}</span>
          <span className="tabular text-xs text-ink-3">
            {formatTime(time)} / {formatTime(song.duration)}
          </span>
        </div>
      </header>

      {/* 1. 段落進度列（顏色 = 上次結果） */}
      <div className="relative">
        <div className="flex h-8 overflow-hidden rounded-lg border border-line text-xs">
          {song.sections.map((s) => {
            const st = sectionState(s.id);
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setOpenSection(openSection === s.id ? null : s.id)}
                style={{ width: `${((s.end - s.start) / song.duration) * 100}%` }}
                className={cx("relative border-r border-bg/60 text-ink-2 hover:text-ink", st ? PASS_BG_SOFT[st] : "bg-white/5")}
              >
                {s.label}
                {st === "pass" && " ✓"}
              </button>
            );
          })}
        </div>
        <div className="pointer-events-none absolute top-0 h-8 w-0.5 bg-ink" style={{ left: `${(time / song.duration) * 100}%` }} />
        {openSection && (
          <div className="absolute left-0 top-10 z-20 w-72 rounded-lg border border-line bg-surface-2 p-3 text-sm shadow-xl">
            <div className="mb-1 text-xs text-ink-3">{song.sections.find((s) => s.id === openSection)?.label} 的筆記</div>
            {notes.filter((n) => n.sectionId === openSection).map((n) => <div key={n.id}>・{n.text}</div>)}
            {!notes.some((n) => n.sectionId === openSection) && <div className="text-ink-3">這段沒有筆記</div>}
          </div>
        )}
      </div>
      <div className="mb-3 mt-1 text-[11px] text-ink-3">段落顏色是上次的結果，白線是目前位置。</div>

      {/* 音高捲軸 */}
      <div className="relative rounded-xl border border-line bg-surface p-3">
        {/* 2. 提醒筆記卡 */}
        {activeNote && !collapsed.has(activeNote.id) && (
          <button
            type="button"
            onClick={() => setCollapsed(new Set([...collapsed, activeNote.id]))}
            className="absolute left-1/2 top-3 z-10 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-warn/40 bg-warn/10 px-3 py-1.5 text-sm text-warn"
          >
            <StickyNote className="h-4 w-4" />
            上次筆記：{activeNote.text}
          </button>
        )}
        {activeNote && collapsed.has(activeNote.id) && (
          <StickyNote className="absolute left-1/2 top-3 z-10 h-4 w-4 -translate-x-1/2 text-warn" />
        )}
        <PitchRoll lines={song.lines} keyShift={keyShift} mode={mode} getTime={getTime} getUserTrack={getUserTrack} height={300} />
        {feedback && (
          <div className="absolute bottom-3 left-3 rounded-md bg-bg/70 px-3 py-1 text-xs text-ink-2">
            <MessageSquareText className="mr-1 inline h-3.5 w-3.5" />
            {feedback}
          </div>
        )}
      </div>

      {/* 逐字歌詞 */}
      <div className="my-8 text-center">
        <div className="text-3xl font-semibold tracking-wide">
          {current?.words.map((w, i) => (
            <span key={i} className={time >= w.start ? "text-ink" : "text-ink-3"}>
              {w.text}
            </span>
          ))}
        </div>
        <div className="mt-3 text-base text-ink-3">{next?.words.map((w) => w.text).join("")}</div>
      </div>

      {fakeMic.enabled && (
        <div className="mb-4 self-center">
          <Badge tone="user">模擬麥克風：{FAKE_SINGERS.find((s) => s.value === fakeMic.singer)?.label}</Badge>
        </div>
      )}

      {audioError && (
        <div className="mb-4 flex items-center gap-2 self-center rounded-lg border border-fail/30 bg-fail/10 px-3 py-2 text-xs text-fail">
          <AlertTriangle className="h-4 w-4" />
          {audioError}
        </div>
      )}

      {mic.status !== "ready" && mic.status !== "requesting" && (
        <div className="mb-4 flex items-center gap-2 self-center rounded-lg border border-warn/30 bg-warn/10 px-3 py-2 text-xs text-warn">
          <MicOff className="h-4 w-4" />
          沒有偵測到麥克風：仍可播放，但不會評分（mock 模式會顯示範例報告）。
        </div>
      )}

      {/* 控制列 */}
      <footer className="mt-auto flex items-center gap-3 border-t border-line pt-4">
        <Button onClick={togglePause} disabled={phase !== "singing" && phase !== "paused"}>
          {phase === "paused" ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
          {phase === "paused" ? "繼續" : "暫停"}
        </Button>
        <Button onClick={restart} disabled={phase !== "singing" && phase !== "paused" && phase !== "countdown"}>
          <RotateCcw className="h-4 w-4" />
          從頭再唱
        </Button>
        <Toggle
          checked={guide}
          onChange={(v) => {
            setGuide(v);
            player.setVocalsVolume(v ? 1 : 0);
            if (v && phase !== "ready") {
              guideUsed.current = true;
              setUsedGuide(true);
            }
          }}
          label="導唱"
        />
        <label className="flex items-center gap-2 text-sm text-ink-2">
          伴奏音量
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={volume}
            onChange={(e) => {
              setVolume(Number(e.target.value));
              player.setInstrumentalVolume(Number(e.target.value));
            }}
            className="accent-user"
          />
        </label>
        <Button variant="primary" className="ml-auto" onClick={() => void finish()} disabled={phase !== "singing" && phase !== "paused"}>
          結束並分析
        </Button>
      </footer>

      {phase === "ready" && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-bg/85 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-4 text-center">
            <div className="text-xl font-semibold">準備好了嗎？</div>
            {audioError ? (
              <div className="flex max-w-sm items-center gap-2 text-sm text-fail">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {audioError}
              </div>
            ) : (
              <div className="text-sm text-ink-3">按下開始後倒數 3 秒，伴奏會一起播放。</div>
            )}
            <div className="flex gap-2">
              <Button onClick={() => router.back()}>返回</Button>
              <Button variant="primary" disabled={!!audioError} onClick={() => setPhase("countdown")}>
                開始演唱
              </Button>
            </div>
          </div>
        </div>
      )}
      {phase === "countdown" && <Countdown onDone={() => void begin()} />}
      {phase === "analyzing" && (
        <div className="fixed inset-0 z-40 flex items-center justify-center gap-3 bg-bg/85 text-sm backdrop-blur-sm">
          <Loader2 className="h-5 w-5 animate-spin" />
          AI 正在分析你的演唱…
        </div>
      )}
      {(phase === "failed" || phase === "offline") && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-bg/85 backdrop-blur-sm">
          <div className="flex max-w-sm flex-col items-center gap-4 text-center">
            <AlertTriangle className="h-6 w-6 text-warn" />
            {phase === "failed" ? (
              <>
                <div className="text-lg font-semibold">分析失敗</div>
                <div className="text-sm text-ink-2">
                  {finishError}
                  <br />
                  這次的錄音還在，確認網路連線後按「重試」。
                </div>
                <div className="flex gap-2">
                  <Button onClick={() => confirm("確定放棄這次的演唱嗎？錄音會被刪掉。") && discardFinish()}>放棄這次</Button>
                  <Button variant="primary" onClick={() => void submit()}>
                    <RotateCcw className="h-4 w-4" />
                    重試
                  </Button>
                </div>
              </>
            ) : (
              <>
                <div className="text-lg font-semibold">分析好了，但現在沒有網路</div>
                <div className="text-sm text-ink-2">結果已經存好，連上網路後會自動打開報告。</div>
                <Button variant="primary" onClick={() => reportId && router.push(`/report?analysis=${reportId}`)}>
                  前往報告
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
