"use client";

import { useEffect, useRef, useState } from "react";

/** 開始演唱前的 3 秒倒數（蓋在畫面上） */
export function Countdown({ seconds = 3, onDone }: { seconds?: number; onDone: () => void }) {
  const [n, setN] = useState(seconds);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });

  useEffect(() => {
    if (n === 0) {
      done.current();
      return;
    }
    const t = setTimeout(() => setN(n - 1), 1000);
    return () => clearTimeout(t);
  }, [n]);

  if (n === 0) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-bg/80 backdrop-blur-sm">
      <div key={n} className="tabular text-8xl font-semibold text-ink">
        {n}
      </div>
    </div>
  );
}
