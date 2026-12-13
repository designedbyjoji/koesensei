import { describe, expect, it } from "vitest";
import type { LyricLine } from "@/contracts";
import type { PitchSample } from "@/frontend/shared/music";
import { isHit, passState, scoreLine, scoreLines } from "./scoring";

const line: LyricLine = {
  index: 0,
  sectionId: "verseA",
  start: 1,
  end: 2,
  words: [
    { text: "我", start: 1, end: 1.5, targetHz: 220 },
    { text: "想", start: 1.5, end: 2, targetHz: 246.94 },
  ],
};

/** 依每個字的目標音高 × 2^(cents/1200) 產生 100 fps 的取樣 */
function sing(l: LyricLine, { cents = 0, keyShift = 0, offset = 0, octave = 0 } = {}): PitchSample[] {
  const out: PitchSample[] = [];
  for (let t = l.start - 0.5; t < l.end + 0.5; t += 0.01) {
    const w = l.words.find((w) => t - offset >= w.start && t - offset < w.end);
    out.push({ t, hz: w ? w.targetHz! * 2 ** ((keyShift + cents / 100 + octave * 12) / 12) : null });
  }
  return out;
}

describe("scoreLine", () => {
  it("gives 100 for singing exactly on pitch", () => {
    const s = scoreLine(line, sing(line), 0, "training");
    expect(s.score).toBe(100);
    expect(s.timing).toBe("onTime");
    expect(s.feedback).toContain("音準 ✓");
  });

  it("applies keyShift to targets", () => {
    expect(scoreLine(line, sing(line, { keyShift: -2 }), -2, "training").score).toBe(100);
    expect(scoreLine(line, sing(line, { keyShift: -2 }), 0, "training").score).toBe(0);
  });

  it("is stricter in training mode than casual", () => {
    const flat = sing(line, { cents: -70 });
    const training = scoreLine(line, flat, 0, "training");
    expect(training.score).toBe(0);
    expect(training.feedback).toContain("偏低");
    expect(scoreLine(line, flat, 0, "casual").score).toBe(100);
  });

  it("does not penalise octave errors", () => {
    expect(scoreLine(line, sing(line, { octave: -1 }), 0, "training").score).toBe(100);
  });

  it("detects early entrances", () => {
    const s = scoreLine(line, sing(line, { offset: -0.2 }), 0, "training");
    expect(s.timing).toBe("early");
    expect(s.feedback).toContain("稍早");
  });

  it("reports silence", () => {
    const silent = sing(line).map((s) => ({ ...s, hz: null }));
    expect(scoreLine(line, silent, 0, "training").feedback).toContain("沒聽到聲音");
  });

  it("does not mistake the previous line's tail for the next line's onset", () => {
  const nextLine: LyricLine = {
    index: 1,
    sectionId: "verseA",
    start: 2.2,
    end: 2.7,
    words: [
      { text: "你", start: 2.2, end: 2.7, targetHz: 220 },
    ],
  };

  const samples: PitchSample[] = [
    { t: 1.9, hz: 220 },
    { t: 1.91, hz: 220 },
    { t: 2.0, hz: null },
    { t: 2.1, hz: null },
    { t: 2.2, hz: 220 },
    { t: 2.3, hz: 220 },
    { t: 2.4, hz: 220 },
    { t: 2.5, hz: 220 },
    { t: 2.6, hz: 220 },
  ];

  const result = scoreLine(nextLine, samples, 0, "training");
    
  expect(result.timing).toBe("onTime");
  expect(result.timingOffset).toBeCloseTo(0);
});

  it("detects an on-time entrance after a short silence", () => {
  const nextLine: LyricLine = {
    index: 1,
    sectionId: "verseA",
    start: 2.2,
    end: 2.7,
    words: [
      { text: "你", start: 2.2, end: 2.7, targetHz: 220 },
    ],
  };

  const samples: PitchSample[] = [
    { t: 2.0, hz: null },
    { t: 2.1, hz: null },
    { t: 2.2, hz: 220 },
    { t: 2.3, hz: 220 },
    { t: 2.4, hz: 220 },
  ];

  const result = scoreLine(nextLine, samples, 0, "training");

  expect(result.timing).toBe("onTime");
  expect(result.timingOffset).toBeCloseTo(0);
});

  it("still detects a genuinely early entrance", () => {
  const nextLine: LyricLine = {
    index: 1,
    sectionId: "verseA",
    start: 2.2,
    end: 2.7,
    words: [
      { text: "你", start: 2.2, end: 2.7, targetHz: 220 },
    ],
  };

  const samples: PitchSample[] = [
  { t: 1.9, hz: null },
  { t: 2.0, hz: 220 },
  { t: 2.04, hz: 220 },
  { t: 2.08, hz: 220 },
  { t: 2.1, hz: 220 },
  { t: 2.2, hz: 220 },
  { t: 2.3, hz: 220 },
];

  const result = scoreLine(nextLine, samples, 0, "training");

  expect(result.timing).toBe("early");
  expect(result.timingOffset).toBeCloseTo(-0.2);
});

  it("does not mistake a brief pitch dropout for a new onset", () => {
  const nextLine: LyricLine = {
    index: 1,
    sectionId: "verseA",
    start: 2.2,
    end: 2.7,
    words: [
      { text: "你", start: 2.2, end: 2.7, targetHz: 220 },
    ],
  };

  const samples: PitchSample[] = [
    { t: 1.9, hz: null },
    { t: 2.0, hz: 220 },
    { t: 2.02, hz: 220 },
    { t: 2.04, hz: null },
    { t: 2.06, hz: 220 },
    { t: 2.08, hz: 220 },
    { t: 2.10, hz: 220 },
    { t: 2.12, hz: 220 },
    { t: 2.14, hz: 220 },
  ];
    
  const result = scoreLine(nextLine, samples, 0, "training");

  expect(result.timing).toBe("early");
  expect(result.timingOffset).toBeCloseTo(-0.2);
});

  it("detects a genuine onset with sustained voicing", () => {
  const nextLine: LyricLine = {
    index: 1,
    sectionId: "verseA",
    start: 2.2,
    end: 2.7,
    words: [
      { text: "你", start: 2.2, end: 2.7, targetHz: 220 },
    ],
  };

  const samples: PitchSample[] = [
    { t: 1.9, hz: null },
    { t: 2.0, hz: null },
    { t: 2.1, hz: null },
    { t: 2.2, hz: 220 },
    { t: 2.22, hz: 220 },
    { t: 2.24, hz: 220 },
    { t: 2.26, hz: 220 },
    { t: 2.28, hz: 220 },
  ];

  const result = scoreLine(nextLine, samples, 0, "training");

  expect(result.timing).toBe("onTime");
  expect(result.timingOffset).toBeCloseTo(0);
});
  
});

describe("helpers", () => {
  it("scores multiple lines and passes at the threshold", () => {
    expect(scoreLines([line], sing(line), 0, "training").passed).toBe(true);
  });
  it("maps scores to pass states", () => {
    expect(passState(90, "training")).toBe("pass");
    expect(passState(75, "training")).toBe("close");
    expect(passState(60, "training")).toBe("fail");
    expect(passState(76, "casual")).toBe("pass");
  });
  it("isHit folds octaves", () => {
    expect(isHit(110, 220, 0, "training")).toBe(true);
    expect(isHit(230, 220, 0, "training")).toBe(false);
  });
});
