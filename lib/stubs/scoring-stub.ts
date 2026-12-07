// Stub for C's scoring function until C delivers the real one
export function scoreAttemptStub(attemptIndex: number, slow: boolean, firstLineOnly: boolean): number {
  const fakeScores = [62, 71, 78, 84, 86, 88, 90];
  const raw = fakeScores[Math.min(attemptIndex, fakeScores.length - 1)];
  const bonus = (slow ? 2 : 0) + (firstLineOnly ? 1 : 0);
  return Math.min(100, raw + bonus);
}