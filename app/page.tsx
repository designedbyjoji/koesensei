import Link from "next/link";

// Mock data while there is no backend
type SongStatus = "processing" | "done";
type Song = { id: string; title: string; status: SongStatus };

const SONGS: Song[] = [
  { id: "demo-1", title: "Demo Song 1", status: "done" },
  { id: "demo-2", title: "Demo Song 2", status: "processing" },
];

const TODAY_PRACTICE = "Practice the chorus of 'Demo Song 1' in key 0";

const STATUS_LABEL: Record<SongStatus, string> = {
  processing: "解構中",
  done: "完成",
};

export default function HomePage() {
  return (
    <main style={{ padding: "2rem", maxWidth: 640 }}>
      <h1>我的歌曲</h1>

      <section>
        <h2>今日練習</h2>
        <p>{TODAY_PRACTICE}</p>
      </section>

      <section>
        <h2>歌曲列表</h2>
        <ul>
          {SONGS.map((song) => (
            <li key={song.id} style={{ marginBottom: 8 }}>
              <strong>{song.title}</strong> — {STATUS_LABEL[song.status]}{" "}
              {song.status === "done" && (
                <Link href={`/songs/${song.id}/setup`}>唱前設定</Link>
              )}
            </li>
          ))}
        </ul>
        <Link href="/upload">上傳新歌</Link>
      </section>
    </main>
  );
}