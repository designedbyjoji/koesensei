// Stubs for components B (audio) and C (scoring) until they deliver the real ones
export function runDeviceCheckStub(): Promise<boolean> {
  return Promise.resolve(true); // pretend the mic works
}

export function playChorusStub(key: number): void {
  console.log(`[stub] playing chorus in key ${key} for 15 seconds`);
}

export function recommendKeyStub(): { key: number; reason: string } {
  return { key: -2, reason: "Mock recommendation: your range fits better a bit lower." };
}