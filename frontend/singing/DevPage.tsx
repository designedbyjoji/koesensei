"use client";

/**
 * /dev｜開發與 UI 測試工具（負責人：B）。不在左側選單，直接輸入網址進入。
 * - 模擬麥克風：不用真的唱，也能看到音高線、逐句回饋、分析報告。
 * - 快速前往：用 demo 歌直接進入各個畫面。
 * - 元件測試台：單獨試 AudioPlayer、usePitch、PitchRoll、Countdown。
 * - 麥克風診斷錄音：下載麥克風原始聲音＋每幀偵測結果，離線查音高為什麼抓不到（MicDiagnostic.tsx）。
 */
import { Pause, Play, RotateCcw, Timer } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { use, useCallback, useEffect, useRef, useState } from "react";
import { browser } from "react-dom";
import type { ScoringMode, SongData } from "@/contracts";
import { scoreLine } from "@/frontend/coach/scoring";
import { useProfile } from "@/frontend/practice/store";
import { USE_MOCK } from "@/frontend/shared/config";
import { formatKey, formatTime, noteName, type PitchSample } from "@/frontend/shared/music";
import { useAsync } from "@/frontend/shared/useAsync";
import { Badge, Button, Card, CardTitle, ErrorNote, LinkButton, PageFallback, PageHeader, Segmented, Toggle, cx } from "@/frontend/shared/ui";
import { songApi, stemUrl } from "@/frontend/song/api";
import { useStemPlayer } from "./AudioPlayer";
import { setEchoCancelEnabled, useEchoCancelEnabled } from "./audioEngine";
import { Countdown } from "./Countdown";
import { FAKE_SINGERS, setFakeMicSettings, useFakeMicSettings } from "./fakeMic";
import { MicDiagnostic } from "./MicDiagnostic";
import { PitchRoll } from "./PitchRoll";
import { useMicrophone } from "./useMicrophone";
import { usePitch } from "./usePitch";

const DEMO = "demo";

export default function DevPage() {
  use(browser("Dev tools use the microphone and Web Audio."));
  const fake = useFakeMicSettings();
  // /dev?song=<id>：用別首歌測（例如本機放在 backend/data 的真實歌曲，要用 npm run dev:all）
  const songId = useSearchParams().get("song") ?? DEMO;
  const { data: song, error } = useAsync(() => songApi.getSong(songId), [songId]);
  const chorus = song?.sections.find((s) => s.kind === "chorus")?.id ?? "chorus";

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="開發用" title="UI 測試工具" />

      <Card className="flex flex-col gap-4">
        <CardTitle action={<Badge tone={USE_MOCK ? "hit" : "user"}>{USE_MOCK ? "mock 模式" : "真實後端"}</Badge>}>模擬麥克風</CardTitle>
        <Toggle checked={fake.enabled} onChange={(v) => setFakeMicSettings({ enabled: v })} label="用模擬歌手代替麥克風" />
        <div className={cx("grid grid-cols-3 gap-2", !fake.enabled && "pointer-events-none opacity-40")}>
          {FAKE_SINGERS.map((s) => (
            <button
              key={s.value}
              type="button"
              onClick={() => setFakeMicSettings({ singer: s.value })}
              className={cx(
                "rounded-lg border px-3 py-2.5 text-left transition-colors",
                fake.singer === s.value ? "border-white/30 bg-surface-2" : "border-line hover:border-white/15",
              )}
            >
              <div className="text-sm font-medium">{s.label}</div>
              <div className="mt-0.5 text-xs text-ink-3">{s.hint}</div>
            </button>
          ))}
        </div>
        <p className="text-xs text-ink-3">
          開關要重新進入畫面才會換麥克風；歌手種類立即生效。模擬歌手會跟著畫面上的音高捲軸唱（畫面 5、7），沒有捲軸時（畫面 1、裝置檢查）每 4 秒在 G3／E4 之間換音。設定只存在這個瀏覽器。
        </p>
      </Card>

      <Card className="flex flex-col gap-3">
        <CardTitle>快速前往（{song?.title ?? songId}）</CardTitle>
        <div className="flex flex-wrap gap-2">
          <LinkButton href="/onboarding">1 音域測試</LinkButton>
          <LinkButton href={`/setup?song=${songId}`}>4 唱前設定</LinkButton>
          <LinkButton href={`/sing?song=${songId}&key=-2&mode=training`}>5 完整演唱（−2，特訓）</LinkButton>
          <LinkButton href={`/sing?song=${songId}&key=0&mode=casual`}>5 完整演唱（原調，娛樂）</LinkButton>
          <LinkButton href={`/drill?song=${songId}&section=${chorus}&key=-2&mode=training`}>7 段落練習（副歌）</LinkButton>
          <LinkButton href="/settings">9 設定（延遲校正、裝置檢查）</LinkButton>
        </div>
      </Card>

      {error ? <ErrorNote error={error} /> : song ? <Playground key={song.id} song={song} /> : <PageFallback />}
    </div>
  );
}

/** 元件測試台：播放 + 即時音高 + PitchRoll + 逐句回饋，不存任何紀錄 */
function Playground({ song }: { song: SongData }) {
  const profile = useProfile();
  const latency = profile.settings.latencyOffset;
  const [keyShift, setKeyShift] = useState(0);
  const [mode, setMode] = useState<ScoringMode>("training");
  const [rate, setRate] = useState<"1" | "0.75">("1");
  const [guide, setGuide] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [feedback, setFeedback] = useState<string[]>([]);
  const [countdown, setCountdown] = useState(false);

  const player = useStemPlayer(stemUrl(song, keyShift, "instrumental"), stemUrl(song, keyShift, "vocals"), { echoReference: true });
  const mic = useMicrophone(profile.settings.micDeviceId);
  const echoCancel = useEchoCancelEnabled();
  const pitch = usePitch(mic.stream, { echoCancel });
  const readPitch = pitch.read;
  const samples = useRef<PitchSample[]>([]);
  const scored = useRef(new Set<number>());
  const getTime = useCallback(() => player.currentTime, [player]);
  const getUserTrack = useCallback(() => samples.current, []);

  useEffect(() => {
    player.setRate(Number(rate));
    player.setVocalsVolume(guide ? 0.8 : 0);
  }, [player, rate, guide]);

  useEffect(() => {
    if (!playing) return;
    player.setEvents({ onEnded: () => setPlaying(false) });
    let raf = 0;
    const loop = () => {
      const p = readPitch();
      const t = player.currentTime - (latency + p.lag) * Number(rate);
      samples.current.push({ t, hz: p.hz });
      for (const line of song.lines) {
        if (!scored.current.has(line.index) && t > line.end + 0.15) {
          scored.current.add(line.index);
          const s = scoreLine(line, samples.current, keyShift, mode);
          setFeedback((f) => [`第 ${line.index + 1} 句 ${s.score} 分｜${s.feedback}`, ...f].slice(0, 6));
        }
      }
      setTime(player.currentTime);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing, player, readPitch, song, keyShift, mode, latency, rate]);

  function restart() {
    player.pause();
    player.seek(0);
    samples.current = [];
    scored.current.clear();
    setFeedback([]);
    setTime(0);
    setPlaying(false);
  }

  function toggle() {
    if (playing) {
      player.pause();
      setPlaying(false);
    } else {
      void player.play();
      setPlaying(true);
    }
  }

  return (
    <Card className="flex flex-col gap-4">
      <CardTitle
        action={
          <span className="tabular text-sm text-ink-2">
            {formatTime(time)} / {formatTime(song.duration)}
          </span>
        }
      >
        元件測試台
      </CardTitle>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={toggle}>
          {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          {playing ? "暫停" : "播放"}
        </Button>
        <Button onClick={restart}>
          <RotateCcw className="h-4 w-4" />
          從頭
        </Button>
        <Button onClick={() => setCountdown(true)}>
          <Timer className="h-4 w-4" />
          試倒數
        </Button>
        <Toggle checked={guide} onChange={setGuide} label="導唱" />
        <Toggle checked={echoCancel} onChange={setEchoCancelEnabled} label="消除喇叭聲" />
        <span className="ml-auto flex items-center gap-2 text-sm text-ink-2">
          Key
          <select
            value={keyShift}
            onChange={(e) => {
              restart();
              setKeyShift(Number(e.target.value));
            }}
            className="rounded-lg border border-line bg-bg px-2 py-1"
          >
            {song.availableKeys.map((k) => (
              <option key={k} value={k}>
                {formatKey(k)}
              </option>
            ))}
          </select>
        </span>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Segmented<ScoringMode>
          value={mode}
          onChange={setMode}
          options={[
            { value: "casual", label: "娛樂", hint: "±100 音分" },
            { value: "training", label: "特訓", hint: "±50 音分" },
          ]}
        />
        <Segmented<"1" | "0.75">
          value={rate}
          onChange={setRate}
          options={[
            { value: "1", label: "原速" },
            { value: "0.75", label: "0.75 倍", hint: "音高不變" },
          ]}
        />
      </div>

      <PitchRoll lines={song.lines} keyShift={keyShift} mode={mode} getTime={getTime} getUserTrack={getUserTrack} height={260} />

      <div className="grid grid-cols-[200px_1fr] gap-4 text-sm">
        <div className="flex flex-col gap-1">
          <div className="text-ink-3">麥克風：{mic.status}</div>
          <div className="tabular text-2xl font-semibold text-user">{noteName(pitch.hz)}</div>
          <div className="tabular text-ink-2">{pitch.hz ? `${pitch.hz.toFixed(1)} Hz` : "—"}</div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
            <div className="h-full bg-user" style={{ width: `${Math.min(100, pitch.rms * 400)}%` }} />
          </div>
          <div className="text-xs text-ink-3">延遲補償 {Math.round(latency * 1000)} ms</div>
        </div>
        <ul className="flex flex-col gap-1 text-ink-2">
          {feedback.length ? feedback.map((f, i) => <li key={i} className={i ? "text-ink-3" : "text-ink"}>{f}</li>) : <li className="text-ink-3">每句唱完會在這裡顯示 C 的即時評分結果</li>}
        </ul>
      </div>

      <MicDiagnostic stream={mic.stream} readPitch={readPitch} getSongTime={getTime} />

      {countdown && <Countdown onDone={() => setCountdown(false)} />}
    </Card>
  );
}
