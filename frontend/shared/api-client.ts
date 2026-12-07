import { API_BASE } from "@/contracts";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** 呼叫後端 /api/*（經 Next.js rewrites 轉到 FastAPI） */
export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, init);
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new ApiError(res.status, text || res.statusText);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const jsonBody = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
