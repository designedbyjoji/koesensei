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
import { type ClickTest, ClickTestError, startClickTest } from "./clickTest";
import { buildClickTrack, estimateLatency, type LatencyEstimate } from "./latency";
import { useMicrophone } from "./useMicrophone";

type Mode = "speaker" | "clap";
type Phase = "idle" | "running" | "done";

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
    const runMode = mode;
    let test: ClickTest;
    try {
      test = await startClickTest(stream, track, { onBeat: setBeat });
    } catch (e) {
      setError(e instanceof ClickTestError ? e.message : "校正失敗，請再試一次。");
      return;
    }
    cleanup.current = test.cancel;
    setPhase("running");
    const r = await test.done;
    cleanup.current = null;
    if (!r) return;
    // 拍手模式不算預備拍
    const clicks = runMode === "speaker" ? r.clicks : r.clicks.slice(track.countIn);
    setResult({ mode: runMode, est: estimateLatency(r.onsets, clicks) });
    setPhase("done");
  }

  const running = phase === "running";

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
          {running ? "校正中…" : result ? "再測一次" : "開始校正"}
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
