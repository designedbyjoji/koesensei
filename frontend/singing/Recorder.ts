"use client";

import { useCallback, useRef, useState } from "react";
import { toMonoWav } from "./wav";

export type RecorderState = "inactive" | "recording" | "paused";

/**
 * 錄下麥克風聲音。stop() 回傳統一格式的 WAV mono 16 kHz Blob（沒有麥克風時回傳 null）。
 * 延遲補償值不在這裡套用，而是寫進 SingingSession.latencyOffset 交給 C。
 */
export function useRecorder(stream: MediaStream | null) {
  const recRef = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const [state, setState] = useState<RecorderState>("inactive");

  const start = useCallback(() => {
    if (!stream) return;
    chunks.current = [];
    const rec = new MediaRecorder(stream);
    rec.ondataavailable = (e) => e.data.size > 0 && chunks.current.push(e.data);
    rec.start(1000);
    recRef.current = rec;
    setState("recording");
  }, [stream]);

  const pause = useCallback(() => {
    if (recRef.current?.state === "recording") recRef.current.pause();
    setState("paused");
  }, []);

  const resume = useCallback(() => {
    if (recRef.current?.state === "paused") recRef.current.resume();
    setState("recording");
  }, []);

  const stop = useCallback(async (): Promise<Blob | null> => {
    const rec = recRef.current;
    recRef.current = null;
    setState("inactive");
    if (!rec || rec.state === "inactive") return null;
    await new Promise<void>((resolve) => {
      rec.onstop = () => resolve();
      rec.stop();
    });
    if (chunks.current.length === 0) return null;
    return toMonoWav(new Blob(chunks.current, { type: rec.mimeType }));
  }, []);

  /** 丟掉這次錄音 */
  const reset = useCallback(() => {
    const rec = recRef.current;
    recRef.current = null;
    if (rec && rec.state !== "inactive") rec.stop();
    chunks.current = [];
    setState("inactive");
  }, []);

  return { state, start, pause, resume, stop, reset };
}
