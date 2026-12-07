"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Hz } from "@/contracts";
import { detectPitch, type PitchEstimate } from "./yin";

const SILENT: PitchEstimate = { hz: null, clarity: 0, rms: 0 };

/**
 * 即時音高偵測（YIN）。
 *
 * - read()：讀「這一刻」的估計值，給 requestAnimationFrame 迴圈用（不觸發 re-render）
 * - hz / rms：約 10 Hz 更新一次的 React state，給畫面顯示用
 *
 * 用在畫面 1（音域測試）、5（完整演唱）、7（段落練習）。
 */
export function usePitch(stream: MediaStream | null, { enabled = true }: { enabled?: boolean } = {}) {
  const latest = useRef<PitchEstimate>(SILENT);
  const [display, setDisplay] = useState<{ hz: Hz | null; rms: number }>({ hz: null, rms: 0 });

  useEffect(() => {
    if (!stream || !enabled) return;
    const ctx = new AudioContext();
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    source.connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    let raf = 0;
    let lastUi = 0;
    const loop = (now: number) => {
      analyser.getFloatTimeDomainData(buf);
      latest.current = detectPitch(buf, ctx.sampleRate);
      if (now - lastUi > 100) {
        lastUi = now;
        setDisplay({ hz: latest.current.hz, rms: latest.current.rms });
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      source.disconnect();
      void ctx.close();
      latest.current = SILENT;
    };
  }, [stream, enabled]);

  const read = useCallback(() => latest.current, []);
  return { read, hz: display.hz, rms: display.rms };
}
