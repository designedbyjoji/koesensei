"use client";

/**
 * B｜延遲校正（畫面 9）。
 *
 * 播放節拍聲（和伴奏一樣用 <audio> 播，量到的延遲才會和畫面 5、7 的計時方式一致），同時錄麥克風：
 * - 喇叭模式：麥克風直接收到節拍聲，自動量，使用者不用做事。
 * - 耳機模式：麥克風聽不到節拍，請使用者跟著拍手。
 * 量到的值 = 麥克風收到的聲音比 <audio>.currentTime 晚多少秒，也就是 UserSettings.latencyOffset。
 * 只在使用者按「套用」時才呼叫 onApply。
 */
import { Headphones, Loader2, Speaker } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Button, Segmented, cx } from "@/frontend/shared/ui";
import { buildClickTrack, detectOnsets, estimateLatency, type LatencyEstimate } from "./latency";
import { startMicCapture, type MicCapture } from "./micCapture";
import { useMicrophone } from "./useMicrophone";
import { encodeWavMono } from "./wav";

type Mode = "speaker" | "clap";
type Phase = "idle" | "running" | "analyzing" | "done";

/** 設定頁滑桿的範圍 */
const MAX_LATENCY = 0.4;

export function LatencyCalibration({
  deviceId,
  headphones,
  current,
  onApply,
}: {
  deviceId: string | null;
  headphones: boolean | null;
  /** 目前設定的延遲（秒） */
  current: number;
  onApply: (latency: number) => void;
}) {
  const mic = useMicrophone(deviceId, false);
  const [mode, setMode] = useState<Mode>(headphones ? "clap" : "speaker");
  const [phase, setPhase] = useState<Phase>("idle");
  const [beat, setBeat] = useState(-1);
  const [result, setResult] = useState<{ mode: Mode; est: LatencyEstimate } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [track] = useState(() => buildClickTrack());
  const cleanup = useRef<(() => void) | null>(null);

  useEffect(() => () => cleanup.current?.(), []);

  async function run() {
    setError(null);
    setResult(null);
    const stream = mic.stream ?? (await mic.request());
    if (!stream) {
      setError("無法使用麥克風，請確認瀏覽器權限。");
      return;
    }

    let capture: MicCapture;
    try {
      capture = await startMicCapture(stream);
    } catch {
      setError("這個瀏覽器不支援校正需要的錄音功能（AudioWorklet）。");
      return;
    }
    const url = URL.createObjectURL(encodeWavMono(track.samples, track.sampleRate));
    const audio = new Audio(url);
    let raf = 0;
    let stopped = false;
    cleanup.current = () => {
      stopped = true;
      cancelAnimationFrame(raf);
      audio.pause();
      URL.revokeObjectURL(url);
      void capture.stop();
    };

    // 對時：<audio>.currentTime 每次更新時，記下當下的 AudioContext 時間
    const clockOffsets: number[] = [];
    let lastPos = -1;
    const tick = () => {
      const pos = audio.currentTime;
      if (!audio.paused && pos > 0 && pos !== lastPos) {
        clockOffsets.push(capture.now() - pos);
        lastPos = pos;
      }
      setBeat(track.clickTimes.findLastIndex((t) => t <= pos));
      raf = requestAnimationFrame(tick);
    };

    audio.onended = async () => {
      if (stopped) return;
      cancelAnimationFrame(raf);
      cleanup.current = null;
      URL.revokeObjectURL(url);
      setBeat(-1);
      setPhase("analyzing");
      const rec = await capture.stop();
      setResult({ mode, est: analyze(rec.samples, rec.sampleRate, rec.startTime, median(clockOffsets)) });
      setPhase("done");
    };

    setPhase("running");
    try {
      await audio.play();
      raf = requestAnimationFrame(tick);
    } catch {
      cleanup.current?.();
      cleanup.current = null;
      setPhase("idle");
      setError("節拍聲播放失敗，請再按一次。");
    }
  }

  function analyze(samples: Float32Array, sampleRate: number, startTime: number, clockOffset: number) {
    // 全部換到 AudioContext 時鐘上比較
    const onsets = detectOnsets(samples, sampleRate).map((t) => t + startTime);
    const clicks = (mode === "speaker" ? track.clickTimes : track.clickTimes.slice(track.countIn)).map((t) => t + clockOffset);
    return estimateLatency(onsets, clicks);
  }

  const running = phase === "running" || phase === "analyzing";

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-line p-4">
      <div className="text-sm font-medium">自動校正</div>
      <Segmented<Mode>
        value={mode}
        onChange={(m) => !running && setMode(m)}
        options={[
          { value: "speaker", label: <ModeLabel icon={<Speaker className="h-4 w-4" />} text="用喇叭" />, hint: "麥克風會聽到節拍聲，自動量" },
          { value: "clap", label: <ModeLabel icon={<Headphones className="h-4 w-4" />} text="戴耳機" />, hint: "聽節拍拍手" },
        ]}
      />
      <p className="text-sm text-ink-2">
        {mode === "speaker"
          ? "把喇叭音量調到正常唱歌的大小，保持安靜，約 10 秒。"
          : `前 ${track.countIn} 拍是預備拍（音比較高），之後跟著每一拍拍手 ${track.clickTimes.length - track.countIn} 次。`}
      </p>

      <div className="flex items-center gap-1.5" aria-hidden>
        {track.clickTimes.map((_, k) => (
          <span
            key={k}
            className={cx(
              "h-2.5 w-2.5 rounded-full transition-colors",
              k === beat ? "bg-user" : k < track.countIn ? "bg-white/10" : "bg-white/25",
            )}
          />
        ))}
      </div>

      <div className="flex items-center gap-3">
        <Button variant="primary" onClick={run} disabled={running}>
          {running && <Loader2 className="h-4 w-4 animate-spin" />}
          {phase === "running" ? "校正中…" : phase === "analyzing" ? "計算中…" : result ? "再測一次" : "開始校正"}
        </Button>
        {error && <span className="text-sm text-fail">{error}</span>}
      </div>

      {result && phase === "done" && <ResultView result={result} current={current} onApply={onApply} />}
    </div>
  );
}

function ResultView({ result, current, onApply }: { result: { mode: Mode; est: LatencyEstimate }; current: number; onApply: (v: number) => void }) {
  const { est, mode } = result;
  if (!est.ok) {
    const msg =
      est.reason === "tooFewClaps"
        ? mode === "speaker"
          ? "沒有清楚收到節拍聲：把喇叭音量調大一點再試，或改用「戴耳機」模式。"
          : `只收到 ${est.matched} 次拍手：拍大聲一點、每一拍都要拍。`
        : `每拍量到的延遲差太多（±${Math.round((est.spread ?? 0) * 500)} ms），環境安靜一點、拍穩一點再試一次。`;
    return <p className="text-sm text-warn">{msg}</p>;
  }
  const value = Math.min(MAX_LATENCY, Math.max(0, Math.round(est.latency * 1000) / 1000));
  const clamped = value !== Math.round(est.latency * 1000) / 1000;
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <span>
        量到 <span className="tabular text-lg font-semibold text-hit">{Math.round(est.latency * 1000)} ms</span>
        <span className="ml-2 text-ink-3">
          （{est.matched} 拍，誤差 ±{Math.round(est.spread * 500)} ms；目前設定 {Math.round(current * 1000)} ms）
        </span>
      </span>
      {clamped && <span className="text-warn">超出可設定範圍，會套用 {Math.round(value * 1000)} ms</span>}
      <Button onClick={() => onApply(value)}>套用</Button>
    </div>
  );
}

function ModeLabel({ icon, text }: { icon: ReactNode; text: string }) {
  return (
    <span className="flex items-center gap-1.5">
      {icon}
      {text}
    </span>
  );
}

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
