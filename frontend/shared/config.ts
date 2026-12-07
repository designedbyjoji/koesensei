/** 預設用 mock；設定 NEXT_PUBLIC_USE_MOCK=0 才會呼叫 FastAPI 後端。 */
export const USE_MOCK = process.env.NEXT_PUBLIC_USE_MOCK !== "0";

/** 預先產生的 key 範圍（待決：全組確認） */
export const KEY_RANGE = { min: -4, max: 4 } as const;
