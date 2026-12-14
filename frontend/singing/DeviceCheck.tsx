"use client";

/**
 * DeviceCheck：麥克風是否連線、耳機偵測、試錄 3 秒並回放、伴奏回音偵測（畫面 4、9 共用）。
 * 試錄時播放幾聲嗶，麥克風如果每一聲都在固定延遲後收到，就代表喇叭的聲音會被錄進去。
 * 瀏覽器不一定能偵測耳機，偵測不到時改由使用者自己勾選（onHeadphonesChange）。
 */
import { Check, Loader2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button, Card, CardTitle, cx } from "@/frontend/shared/ui";
import { type ClickTestResult, ClickTestError, startClickTest } from "./clickTest";
import { buildClickTrack, detectEcho } from "./latency";
import { MicSensitivityControl } from "./MicSensitivityControl";
import { useMicrophone } from "./useMicrophone";
import { encodeWavMono } from "./wav";

const HEADPHONE_RE = /headphone|headset|earphone|airpods|buds|耳機/i;

export function DeviceCheck({
  deviceId,
  headphones,
  onHeadphonesChange,
}: {
  deviceId: string | null;
  headphones: boolean | null;
  onHeadphonesChange: (v: boolean) => void;
}) {
  const mic = useMicrophone(deviceId, false);
  const [detectedHeadphones, setDetectedHeadphones] = useState<boolean | null>(null);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);
  const [probe] = useState(() => buildClickTrack({ bpm: 120, countIn: 0, count: 5, lead: 0.3, tail: 0.5 }));
  const cancelTest = useRef<(() => void) | null>(null);
  useEffect(() => () => cancelTest.current?.(), []);
  const audioUrl = useRef<string | null>(null);

  useEffect(() => {
    navigator.mediaDevices
      ?.enumerateDevices()
      .then((ds) => setDetectedHeadphones(ds.some((d) => d.kind === "audiooutput" && HEADPHONE_RE.test(d.label))))
      .catch(() => setDetectedHeadphones(false));
  }, [mic.status]);

  async function testRecord() {
    const stream = mic.stream ?? (await mic.request());
    if (!stream) return;
    setTesting(true);
    setResult(null);
    let r: ClickTestResult | null = null;
    try {
      const test = await startClickTest(stream, probe, { volume: 0.7 });
      cancelTest.current = test.cancel;
      r = await test.done;
    } catch (e) {
      setResult({ tone: "warn", text: e instanceof ClickTestError ? e.message : "試錄失敗，請再試一次。" });
    }
    cancelTest.current = null;
    setTesting(false);
    if (!r) return;

    const { samples, sampleRate } = r.recording;
    if (audioUrl.current) URL.revokeObjectURL(audioUrl.current);
    audioUrl.current = URL.createObjectURL(encodeWavMono(samples, sampleRate));
    void new Audio(audioUrl.current).play();

    const loud = peakRms(samples) >= 0.02;
    const echo = detectEcho(r.onsets, r.clicks);
    if (!loud) setResult({ tone: "warn", text: "聲音太小，靠近麥克風一點或調高輸入音量。" });
    else if (echo)
      setResult({
        tone: "warn",
        text: headphones
          ? "你勾了「我有戴耳機」，但麥克風還是收得到嗶聲：耳機音量可能太大，或耳機沒戴好。"
          : "麥克風收得到喇叭的聲音，唱歌時伴奏會被錄進去、影響評分，建議戴耳機。",
      });
    else setResult({ tone: "ok", text: "收音正常，沒有收到喇叭的聲音，正在回放。" });
  }

  const micOk = mic.status === "ready";
  const hp = detectedHeadphones || headphones;

  return (
    <Card>
      <CardTitle
        action={
          <Button onClick={testRecord} disabled={testing}>
            {testing && <Loader2 className="h-4 w-4 animate-spin" />}
            試錄 3 秒
          </Button>
        }
      >
        裝置檢查
      </CardTitle>
      <ul className="flex flex-col gap-2 text-sm">
        <li className="flex items-center gap-2">
          麥克風
          {micOk ? (
            <span className="flex items-center gap-1 text-hit">
              <Check className="h-4 w-4" />
              已連線
            </span>
          ) : mic.status === "denied" ? (
            <span className="flex items-center gap-1 text-fail">
              <X className="h-4 w-4" />
              沒有權限（請在瀏覽器網址列允許麥克風）
            </span>
          ) : (
            <span className="text-ink-3">按「試錄 3 秒」檢查</span>
          )}
        </li>
        <li className="flex items-center gap-2">
          耳機
          {detectedHeadphones ? (
            <span className="flex items-center gap-1 text-hit">
              <Check className="h-4 w-4" />
              已偵測
            </span>
          ) : (
            <label className="flex items-center gap-1.5 text-ink-2">
              <input type="checkbox" checked={!!headphones} onChange={(e) => onHeadphonesChange(e.target.checked)} />
              我有戴耳機
            </label>
          )}
          <span className="text-xs text-ink-3">{hp ? "戴耳機可避免伴奏被錄進去" : "建議戴耳機，避免伴奏被錄進去"}</span>
        </li>
      </ul>
      <p className="mt-3 text-xs text-ink-3">試錄時會聽到幾聲「嗶」，請同時說幾句話；用來檢查音量，以及喇叭的聲音會不會被錄進去。</p>
      {result && <div className={cx("mt-2 text-sm", result.tone === "ok" ? "text-hit" : "text-warn")}>{result.text}</div>}
      <MicSensitivityControl stream={mic.stream} requestStream={mic.request} />
    </Card>
  );
}

/** 錄音裡最大聲的一段（約 40 ms 視窗）的 RMS */
function peakRms(samples: Float32Array, win = 2048): number {
  let peak = 0;
  for (let i = 0; i + win <= samples.length; i += win) {
    let sum = 0;
    for (let j = i; j < i + win; j++) sum += samples[j] * samples[j];
    peak = Math.max(peak, Math.sqrt(sum / win));
  }
  return peak;
}
