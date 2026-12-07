// Stub: fake pitch detector until B delivers the real usePitch
import { useState } from "react";

export function usePitch() {
  const [hz, setHz] = useState<number | null>(null);

  function start() {
    // Fake reading: returns a fixed pitch so the screen can be tested
    setHz(220);
  }

  function stop() {
    setHz(null);
  }

  return { hz, start, stop };
}
