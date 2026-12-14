import { describe, expect, it } from "vitest";
import { chooseGate, DEFAULT_GATE, GATE_MAX, GATE_MIN, gateToSlider, sliderToGate } from "./micSensitivity";

describe("slider ↔ gate", () => {
  it("maps the ends of the slider to the gate range", () => {
    expect(sliderToGate(0)).toBeCloseTo(GATE_MAX);
    expect(sliderToGate(100)).toBeCloseTo(GATE_MIN);
  });
  it("round-trips", () => {
    for (const g of [GATE_MIN, 0.001, DEFAULT_GATE, 0.01, GATE_MAX]) expect(sliderToGate(gateToSlider(g))).toBeCloseTo(g, 8);
  });
  it("is monotonic: more sensitive = lower gate", () => {
    expect(sliderToGate(70)).toBeLessThan(sliderToGate(30));
  });
});

describe("chooseGate", () => {
  const noisy = (base: number, n = 40) => Array.from({ length: n }, (_, i) => base * (0.8 + 0.4 * ((i * 7) % 10) / 10));

  it("puts the gate between room noise and the voice", () => {
    const r = chooseGate(noisy(0.0008), noisy(0.02));
    expect(r.problem).toBeNull();
    expect(r.gate).toBeGreaterThan(r.noise * 1.5 - 1e-9);
    expect(r.gate).toBeLessThan(r.voice);
    expect(r.snrDb).toBeGreaterThan(20);
  });

  it("ignores breaths between sung notes when measuring the voice", () => {
    const singing = [...noisy(0.02, 30), ...noisy(0.0008, 10)];
    expect(chooseGate(noisy(0.0008), singing).voice).toBeGreaterThan(0.015);
  });

  it("flags a voice that is too quiet", () => {
    expect(chooseGate(noisy(0.0002), noisy(0.0015)).problem).toBe("quiet");
  });

  it("flags a room that is too noisy but still returns a gate above the noise", () => {
    const r = chooseGate(noisy(0.01), noisy(0.02));
    expect(r.problem).toBe("noisy");
    expect(r.gate).toBeGreaterThanOrEqual(r.noise * 1.5 - 1e-9);
  });
});
