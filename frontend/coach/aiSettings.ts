/**
 * 問 AI 教練的設定（模型、使用者自己的 API key），存在這台電腦的 localStorage。
 * 之後 D 可以把設定 UI 搬到設定頁，直接用這裡的 useAiSettings／setAiSettings。
 */
import { useSyncExternalStore } from "react";
import { type AiModelChoice, type AiProvider, DEFAULT_AI_MODEL, PROVIDER_IDS, isAiModel } from "./aiCoach";

export interface AiSettings {
  model: AiModelChoice;
  /** 使用者自己的 key，依供應商。部署的網站不提供 key，沒填就不能用 AI（本機開發時會用 .env.local 的 key） */
  apiKeys: Partial<Record<AiProvider, string>>;
}

const KEY = "koe:ai";
const DEFAULTS: AiSettings = { model: DEFAULT_AI_MODEL, apiKeys: {} };
const listeners = new Set<() => void>();
let cache: { raw: string | null; value: AiSettings } | null = null;

export function getAiSettings(): AiSettings {
  if (typeof window === "undefined") return DEFAULTS;
  const raw = localStorage.getItem(KEY);
  if (cache?.raw === raw) return cache.value;
  let value = DEFAULTS;
  try {
    const parsed = raw ? (JSON.parse(raw) as Partial<AiSettings>) : {};
    const apiKeys: AiSettings["apiKeys"] = {};
    for (const p of PROVIDER_IDS) {
      const k = parsed.apiKeys?.[p];
      if (typeof k === "string" && k.trim()) apiKeys[p] = k.trim();
    }
    value = { model: isAiModel(parsed.model) ? parsed.model : DEFAULT_AI_MODEL, apiKeys };
  } catch {
    // 壞掉的設定就當作預設值
  }
  cache = { raw, value };
  return value;
}

export function setAiSettings(patch: Partial<AiSettings>) {
  localStorage.setItem(KEY, JSON.stringify({ ...getAiSettings(), ...patch }));
  listeners.forEach((l) => l());
}

/** 設定或清除（空字串）某個供應商的 key */
export function setAiKey(provider: AiProvider, key: string) {
  const apiKeys = { ...getAiSettings().apiKeys };
  if (key.trim()) apiKeys[provider] = key.trim();
  else delete apiKeys[provider];
  setAiSettings({ apiKeys });
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => e.key === KEY && cb();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}

export function useAiSettings(): AiSettings {
  return useSyncExternalStore(subscribe, getAiSettings, () => DEFAULTS);
}
