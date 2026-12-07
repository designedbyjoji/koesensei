"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type MicStatus = "idle" | "requesting" | "ready" | "denied" | "unavailable";

/**
 * 取得麥克風 MediaStream（關閉回音消除與自動增益，音高偵測才準）。
 * autoRequest = true 時掛載就請求權限。卸載時會停止所有 track。
 */
export function useMicrophone(deviceId: string | null, autoRequest = true) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [status, setStatus] = useState<MicStatus>(autoRequest ? "requesting" : "idle");
  const streamRef = useRef<MediaStream | null>(null);

  const adopt = useCallback((s: MediaStream) => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = s;
    setStream(s);
    setStatus("ready");
  }, []);

  /** 手動請求（例如按鈕）；成功回傳 stream，失敗回傳 null */
  const request = useCallback(async () => {
    setStatus("requesting");
    try {
      const s = await openMicrophone(deviceId);
      adopt(s);
      return s;
    } catch (e) {
      setStatus(errorStatus(e));
      return null;
    }
  }, [deviceId, adopt]);

  useEffect(() => {
    if (!autoRequest) return;
    let alive = true;
    openMicrophone(deviceId).then(
      (s) => (alive ? adopt(s) : s.getTracks().forEach((t) => t.stop())),
      (e) => alive && setStatus(errorStatus(e)),
    );
    return () => {
      alive = false;
    };
  }, [autoRequest, deviceId, adopt]);

  useEffect(() => () => streamRef.current?.getTracks().forEach((t) => t.stop()), []);

  return { stream, status, request };
}

function openMicrophone(deviceId: string | null): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) return Promise.reject(new Error("unavailable"));
  return navigator.mediaDevices.getUserMedia({
    audio: {
      deviceId: deviceId ? { exact: deviceId } : undefined,
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
  });
}

const errorStatus = (e: unknown): MicStatus =>
  e instanceof DOMException && e.name === "NotAllowedError" ? "denied" : "unavailable";

/** 列出可用的麥克風（給設定頁選擇） */
export async function listMicrophones(): Promise<MediaDeviceInfo[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const all = await navigator.mediaDevices.enumerateDevices();
  return all.filter((d) => d.kind === "audioinput");
}
