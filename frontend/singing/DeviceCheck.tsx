"use client";

/**
 * DeviceCheck：麥克風是否連線、耳機偵測、試錄 3 秒並回放（畫面 4、9 共用）。
 * 瀏覽器不一定能偵測耳機，偵測不到時改由使用者自己勾選（onHeadphonesChange）。
 */
import { Check, Loader2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button, Card, CardTitle } from "@/frontend/shared/ui";
import { useMicrophone } from "./useMicrophone";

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
  const [result, setResult] = useState<string | null>(null);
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
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    ctx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    let peak = 0;
    const meter = setInterval(() => {
      analyser.getFloatTimeDomainData(buf);
      peak = Math.max(peak, Math.sqrt(buf.reduce((s, v) => s + v * v, 0) / buf.length));
    }, 50);
    const rec = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => chunks.push(e.data);
    rec.start();
    await new Promise((r) => setTimeout(r, 3000));
    await new Promise<void>((r) => {
      rec.onstop = () => r();
      rec.stop();
    });
    clearInterval(meter);
    void ctx.close();
    if (audioUrl.current) URL.revokeObjectURL(audioUrl.current);
    audioUrl.current = URL.createObjectURL(new Blob(chunks, { type: rec.mimeType }));
    void new Audio(audioUrl.current).play();
    setTesting(false);
    // TODO(B)：偵測伴奏回音（未戴耳機時伴奏被錄進去）
    setResult(peak < 0.02 ? "聲音太小，靠近麥克風一點或調高輸入音量。" : "收音正常，正在回放。");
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
      {result && <div className="mt-3 text-xs text-ink-2">{result}</div>}
    </Card>
  );
}
