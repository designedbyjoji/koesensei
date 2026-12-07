import { describe, expect, it } from "vitest";
import { centsBetween, curveAt, foldCents, formatKey, hzToMidi, midiToHz, noteName, shiftHz } from "./music";

describe("music utils", () => {
  it("converts between Hz and MIDI", () => {
    expect(hzToMidi(440)).toBeCloseTo(69);
    expect(midiToHz(60)).toBeCloseTo(261.63, 1);
  });

  it("shifts by keyShift semitones", () => {
    expect(shiftHz(440, 12)).toBeCloseTo(880);
    expect(shiftHz(440, -2)).toBeCloseTo(392, 0);
  });

  it("folds octave errors", () => {
    expect(foldCents(centsBetween(220, 440))).toBeCloseTo(0);
    expect(foldCents(-1230)).toBeCloseTo(-30);
    expect(foldCents(650)).toBeCloseTo(-550);
  });

  it("names notes and keys", () => {
    expect(noteName(261.63)).toBe("C4");
    expect(noteName(null)).toBe("—");
    expect(formatKey(-2)).toBe("-2");
    expect(formatKey(0)).toBe("原調");
  });

  it("reads curve values by time", () => {
    const curve = { hopSeconds: 0.5, startTime: 1, hz: [100, null, 300] };
    expect(curveAt(curve, 1)).toBe(100);
    expect(curveAt(curve, 1.5)).toBeNull();
    expect(curveAt(curve, 2.1)).toBe(300);
    expect(curveAt(curve, 9)).toBeNull();
  });
});
