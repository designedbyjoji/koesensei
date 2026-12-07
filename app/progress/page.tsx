"use client";
import { useState } from "react";

// Mock data while there is no backend
type Note = { id: string; position: string; content: string; enabled: boolean };
type Key = { value: number; status: "achieved" | "current" | "locked" };

const INITIAL_NOTES: Note[] = [
  { id: "n1", position: "Verse 1, line 2", content: "Raise the breath before the high note", enabled: true },
  { id: "n2", position: "Chorus, word 'light'", content: "Reach the note without leaning on it", enabled: true },
];

const KEYS: Key[] = [
  { value: 4, status: "locked" },
  { value: 3, status: "locked" },
  { value: 2, status: "locked" },
  { value: 1, status: "locked" },
  { value: 0, status: "current" },
  { value: -1, status: "achieved" },
  { value: -2, status: "achieved" },
  { value: -3, status: "locked" },
  { value: -4, status: "locked" },
];

const SCORES = [62, 71, 78, 84];

const STATUS_LABEL: Record<Key["status"], string> = {
  achieved: "已達標",
  current: "目前",
  locked: "未解鎖",
};

export default function ProgressPage() {
  const [notes, setNotes] = useState<Note[]>(INITIAL_NOTES);
  const [editingId, setEditingId] = useState<string | null>(null);

  function updateNote(id: string, content: string) {
    setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, content } : n)));
  }

  return (
    <main style={{ padding: "2rem", maxWidth: 640 }}>
      <h1>進步紀錄</h1>

      <section>
        <h2>提醒筆記</h2>
        {notes.map((note) => (
          <div key={note.id} style={{ marginBottom: 12 }}>
            <strong>{note.position}</strong>
            {editingId === note.id ? (
              <div>
                <input
                  value={note.content}
                  onChange={(e) => updateNote(note.id, e.target.value)}
                  style={{ width: "100%" }}
                />
                <button onClick={() => setEditingId(null)}>完成</button>
              </div>
            ) : (
              <div>
                <span>{note.content}</span>{" "}
                <button onClick={() => setEditingId(note.id)}>編輯</button>
              </div>
            )}
          </div>
        ))}
      </section>

      <section>
        <h2>key 階梯</h2>
        <ul>
          {KEYS.map((k) => (
            <li key={k.value}>
              {k.value > 0 ? `+${k.value}` : k.value} — {STATUS_LABEL[k.status]}
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2>歷次分數</h2>
        <ol>
          {SCORES.map((s, i) => (
            <li key={i}>{s} 分</li>
          ))}
        </ol>
      </section>
    </main>
  );
}