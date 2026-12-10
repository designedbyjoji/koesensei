"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createFakeMicStream, getFakeMicSettings, useFakeMicSettings } from "./fakeMic";

export type MicStatus = "idle" | "requesting" | "ready" | "denied" | "unavailable";

/**
 * 取得麥克風 MediaStream（關閉回音消除與自動增益，音高偵測才準）。
 * autoRequest = true 時掛載就請求權限。卸載時會停止所有 track。
 */
export function useMicrophone(deviceId: string | null, autoRequest = true) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [status, setStatus] = useState<MicStatus>(autoRequest ? "requesting" : "idle");
  const streamRef = useRef<MediaStream | null>(null);
  const fake = useFakeMicSettings().enabled; // 切換模擬麥克風時重新開啟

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
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fake 改變時也要換成新的 stream
  }, [deviceId, adopt, fake]);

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
  }, [autoRequest, deviceId, adopt, fake]);

  // 卸載或被 <Activity> 藏起來時關掉麥克風，並丟掉已停止的 stream：
  // 藏起來時 state 會保留，不清掉的話回來時會先拿到已停止的 stream，之後又被 stop() 一次
  useEffect(
    () => () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      setStream(null);
      setStatus(autoRequest ? "requesting" : "idle");
    },
    [autoRequest],
  );

  return { stream, status, request };
}

function openMicrophone(deviceId: string | null): Promise<MediaStream> {
  if (getFakeMicSettings().enabled) return Promise.resolve(createFakeMicStream()); // 開發用，見 /dev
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
