// 與 backend/tests/test_key_recommend.py 相同的案例：前後端規則要一致
import { describe, expect, it } from "vitest";
import { mockKeyRecommendation, mockProfile, mockSong } from "@/frontend/shared/mocks";
import { recommendKey } from "./keyRecommend";

const profile = { rangeLowHz: mockProfile.rangeLowHz, rangeHighHz: mockProfile.rangeHighHz };

describe("recommendKey", () => {
  it("gives the mock profile -2", () => {
    const rec = recommendKey(mockSong, { profile, previousSectionOffsets: [] });
    expect(rec.recommendedKey).toBe(-2);
    expect(rec.reason).toContain("降 2 key");
    expect(rec.options.map((o) => o.keyShift)).toEqual(mockSong.availableKeys);
  });

  it("produces the same hints as the mock file (and the backend)", () => {
    const rec = recommendKey(mockSong, { profile, previousSectionOffsets: [] });
    expect(rec.options).toEqual(mockKeyRecommendation.options);
  });

  it("mentions being flat last time", () => {
    const rec = recommendKey(mockSong, {
      profile: { rangeLowHz: 196.0, rangeHighHz: 329.63 },
      previousSectionOffsets: [{ sectionId: "chorus", meanCents: -30 }],
    });
    expect(rec.recommendedKey).toBeLessThanOrEqual(-2);
    expect(rec.reason).toContain("30 音分");
  });

  it("keeps the original key for a wide range", () => {
    expect(recommendKey(mockSong, { profile: { rangeLowHz: 100, rangeHighHz: 600 }, previousSectionOffsets: [] }).recommendedKey).toBe(0);
  });

  it("uses the original key before the range test", () => {
    const rec = recommendKey(mockSong, { profile: { rangeLowHz: null, rangeHighHz: null }, previousSectionOffsets: [] });
    expect(rec.recommendedKey).toBe(0);
    expect(rec.reason).toContain("音域測試");
  });

  it("suggests going up for a high voice", () => {
    const rec = recommendKey(mockSong, { profile: { rangeLowHz: 300, rangeHighHz: 900 }, previousSectionOffsets: [] });
    expect(rec.recommendedKey).toBeGreaterThan(0);
    expect(rec.reason).toContain("升");
  });
});
