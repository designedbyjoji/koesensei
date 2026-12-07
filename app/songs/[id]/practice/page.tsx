"use client";
import { Suspense, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { load, save } from "@/lib/storage";
import type { Note, PracticeRecord } from "@/lib/types";
import { scoreAttemptStub } from "@/lib/stubs/scoring-stub";

// Mock sections until A delivers SongData
const SECTIONS = [
  { id: "verse-1", name: "主歌 1" },
  { id: "chorus", name: "副歌" },
];

const PASS_SCORE = 80;
const REQUIRED_STREAK = 3;

function emptyRecord(songId: string, sectionId: string): PracticeRecord {
  return { songId, sectionId, attempts: 0, scores: [], streak: 0, unlockedKeys: [] };
}

function PracticeContent() {
  const { id } = useParams<{ id: string }>();
  const [sectionId, setSectionId] = useState("chorus");
  const [record, setRecord] = useState<PracticeRecord>(emptyRecord(id, "chorus"));
  const [slow, setSlow] = useState(false);
  const [firstLineOnly, setFirstLineOnly] = useState(false);
  const [message, setMessage] = useState("");

  const sectionName = SECTIONS.find((s) => s.id === sectionId)?.name ?? "";
  const recordKey = `practice:${id}:${sectionId}`;

  // Load the record for the selected section after mounting (localStorage is browser-only)
  useEffect(() => {
    setRecord(load<PracticeRecord>(recordKey, emptyRecord(id, sectionId)));
    setMessage("");
  }, [id, sectionId, recordKey]);

  const lastScore = record.scores.at(-1);
  const previousScore = record.scores.at(-2);
  const diff =
    lastScore !== undefined && previousScore !== undefined ? lastScore - previousScore : null;

  function attempt() {
    const score = scoreAttemptStub(record.attempts, slow, firstLineOnly);
    const passed = score >= PASS_SCORE;
    const next: PracticeRecord = {
      ...record,
      attempts: record.attempts + 1,
      scores: [...record.scores, score],
      streak: passed ? record.streak + 1 : 0,
    };
    setRecord(next);
    save(recordKey, next);

    if (next.streak >= REQUIRED_STREAK) {
      setMessage(`達標！連續 ${REQUIRED_STREAK} 次過關`);
    } else {
      setMessage(passed ? `過關（連續 ${next.streak} 次）` : "未達標，再試一次");
    }
  }

  function writeNote() {
    const notesKey = `notes:${id}`;
    const notes = load<Note[]>(notesKey, []);
    const note: Note = {
      id: Date.now().toString(),
      songId: id,
      sectionId,
      position: sectionName,
      content: `練習分數 ${record.scores[0] ?? "—"} → ${lastScore ?? "—"}`,
      source: "user",
      enabled: true,
    };
    save(notesKey, [...notes, note]);
    setMessage("已寫入提醒筆記");
  }

  return (
    <main style={{ padding: "2rem", maxWidth: 640 }}>
      <h1>段落練習</h1>
      <p>Song: {id}</p>

      <section>
        <h2>段落</h2>
        <select value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
          {SECTIONS.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
      </section>

      <section>
        <h2>練習選項</h2>
        <label>
          <input type="checkbox" checked={slow} onChange={(e) => setSlow(e.target.checked)} />
          放慢 0.75 倍
        </label>{" "}
        <label>
          <input
            type="checkbox"
            checked={firstLineOnly}
            onChange={(e) => setFirstLineOnly(e.target.checked)}
          />
          只練第一句
        </label>
      </section>

      <section>
        <h2>練唱</h2>
        <button onClick={attempt}>開始練唱</button>{" "}
        <span>
          連續達標：{record.streak} / {REQUIRED_STREAK}
        </span>
        <p>{message}</p>
        <p>
          上次分數：{lastScore ?? "—"}
          {diff !== null && ` （${diff >= 0 ? "+" : ""}${diff}，比上次）`}
        </p>
      </section>

      <section>
        <h2>歷次分數（{sectionName}）</h2>
        <ol>
          {record.scores.map((s, i) => (
            <li key={i}>{s} 分</li>
          ))}
        </ol>
      </section>

      <section>
        <h2>後續</h2>
        <button onClick={writeNote} disabled={record.scores.length === 0}>
          寫入提醒筆記
        </button>{" "}
        <Link href={`/songs/${id}/setup`}>回唱前設定</Link>
      </section>
    </main>
  );
}

export default function PracticePage() {
  return (
    <Suspense fallback={<p>Cargando...</p>}>
      <PracticeContent />
    </Suspense>
  );
}