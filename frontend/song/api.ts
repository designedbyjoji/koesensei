/**
 * A｜原曲解構：前端 API。USE_MOCK 時用本地模擬（解構進度依「開始時間」推算，所以離開頁面也會繼續）。
 * mock 模式也會列出 public/songs/ 裡事先解構好的 Demo 歌（見 catalog.ts）。
 */
import type { JobStep, JobStepName, KeyedStems, Section, Semitones, SongData, SongJob, SongSummary } from "@/contracts";
import { apiFetch, newId } from "@/frontend/shared/api-client";
import { USE_MOCK } from "@/frontend/shared/config";
import { mockSong } from "@/frontend/shared/mocks";
import { getCatalogSong, isCatalogSong, listCatalog } from "./catalog";

export const ACCEPTED_EXTENSIONS = [".mp3", ".wav", ".m4a"];

export function validateAudioFile(file: File): string | null {
  const ext = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
  if (!ACCEPTED_EXTENSIONS.includes(ext)) return `不支援的格式「${ext}」，請上傳 MP3、WAV 或 M4A。`;
  if (file.size > 50 * 1024 * 1024) return "檔案太大（上限 50 MB）。";
  return null;
}

export const STEP_LABEL: Record<JobStepName, string> = {
  separate: "分離人聲與伴奏",
  pitch: "抓出原曲每個音的音高",
  align: "對齊歌詞與時間",
  segment: "切分段落（主歌／副歌）",
};

/** 取得指定 key 的音檔網址（沒有該 key 時用最接近的） */
export function stemUrl(song: SongData, keyShift: Semitones, stem: "instrumental" | "vocals"): string {
  const pick = song.stems.reduce<KeyedStems | null>(
    (best, s) => (!best || Math.abs(s.keyShift - keyShift) < Math.abs(best.keyShift - keyShift) ? s : best),
    null,
  );
  return pick ? pick[stem] : "";
}

// ---------------------------------------------------------------------------
// 真實後端
// ---------------------------------------------------------------------------
const real = {
  listSongs: () => apiFetch<SongSummary[]>("/songs"),
  getSong: (id: string) => apiFetch<SongData>(`/songs/${id}`),
  getJob: (id: string) => apiFetch<SongJob>(`/songs/${id}/job`),
  cancelSong: (id: string) => apiFetch<void>(`/songs/${id}`, { method: "DELETE" }),
  updateSections: (id: string, sections: Section[]) =>
    apiFetch<SongData>(`/songs/${id}/sections`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(sections),
    }),
  uploadSong: (input: UploadInput) => {
    const form = new FormData();
    form.append("file", input.file);
    form.append("lyrics", input.lyrics);
    form.append("copyrightConfirmed", String(input.copyrightConfirmed));
    return apiFetch<SongJob>("/songs", { method: "POST", body: form });
  },
};

// ---------------------------------------------------------------------------
// Mock
// ---------------------------------------------------------------------------
interface MockUpload {
  id: string;
  title: string;
  startedAt: number;
}
const MOCK_KEY = "koe:mock:uploads";
const SECTIONS_KEY = "koe:mock:sections";
const STEP_SECONDS: Record<JobStepName, number> = { separate: 3, pitch: 3, align: 5, segment: 2 };
const STEP_ORDER: JobStepName[] = ["separate", "pitch", "align", "segment"];

/** mock 上傳的歌沒有真的解構，內容是範例歌：在歌手欄標出來，免得以為是自己的歌 */
export const MOCK_UPLOAD_ARTIST = "模擬解構（內容是範例歌）";

const loadUploads = (): MockUpload[] => JSON.parse(localStorage.getItem(MOCK_KEY) ?? "[]");
const saveUploads = (u: MockUpload[]) => localStorage.setItem(MOCK_KEY, JSON.stringify(u));
const loadSectionOverrides = (): Record<string, Section[]> => JSON.parse(localStorage.getItem(SECTIONS_KEY) ?? "{}");

function mockJob(u: MockUpload): SongJob {
  let elapsed = (Date.now() - u.startedAt) / 1000;
  const steps: JobStep[] = STEP_ORDER.map((name) => {
    const d = STEP_SECONDS[name];
    const p = Math.max(0, Math.min(1, elapsed / d));
    elapsed -= d;
    return { name, state: p >= 1 ? "done" : p > 0 ? "running" : "pending", progress: p };
  });
  const done = steps.every((s) => s.state === "done");
  return {
    songId: u.id,
    state: done ? "done" : "processing",
    steps,
    error: null,
    updatedAt: new Date().toISOString(),
  };
}

function mockSongData(id: string, title: string, createdAt: string): SongData {
  const sections = loadSectionOverrides()[id] ?? mockSong.sections;
  const artist = id === mockSong.id ? mockSong.artist : MOCK_UPLOAD_ARTIST;
  return { ...mockSong, id, title, artist, createdAt, sections };
}

const mock = {
  async listSongs(): Promise<SongSummary[]> {
    const demo: SongSummary = {
      id: mockSong.id,
      title: mockSong.title,
      artist: mockSong.artist,
      duration: mockSong.duration,
      jobState: "done",
      createdAt: mockSong.createdAt,
    };
    const uploads = loadUploads().map<SongSummary>((u) => ({
      id: u.id,
      title: u.title,
      artist: MOCK_UPLOAD_ARTIST,
      duration: mockJob(u).state === "done" ? mockSong.duration : null,
      jobState: mockJob(u).state,
      createdAt: new Date(u.startedAt).toISOString(),
    }));
    const catalog = await listCatalog();
    return [...uploads.reverse(), ...catalog, demo];
  },
  async getSong(id: string): Promise<SongData> {
    if (id === mockSong.id) return mockSongData(id, mockSong.title, mockSong.createdAt);
    if (await isCatalogSong(id)) {
      const song = await getCatalogSong(id);
      return { ...song, sections: loadSectionOverrides()[id] ?? song.sections };
    }
    const u = loadUploads().find((x) => x.id === id);
    if (!u) throw new Error(`找不到歌曲 ${id}`);
    if (mockJob(u).state !== "done") throw new Error("歌曲還在解構中");
    return mockSongData(u.id, u.title, new Date(u.startedAt).toISOString());
  },
  async getJob(id: string): Promise<SongJob> {
    const u = loadUploads().find((x) => x.id === id);
    if (!u) {
      if (id === mockSong.id || (await isCatalogSong(id))) return mockJob({ id, title: "", startedAt: 0 });
      throw new Error(`找不到解構工作 ${id}`);
    }
    return mockJob(u);
  },
  async cancelSong(id: string) {
    saveUploads(loadUploads().filter((u) => u.id !== id));
  },
  async updateSections(id: string, sections: Section[]): Promise<SongData> {
    localStorage.setItem(SECTIONS_KEY, JSON.stringify({ ...loadSectionOverrides(), [id]: sections }));
    return mock.getSong(id);
  },
  async uploadSong(input: UploadInput): Promise<SongJob> {
    const u: MockUpload = {
      id: newId("song"),
      title: input.file.name.replace(/\.[^.]+$/, ""),
      startedAt: Date.now(),
    };
    saveUploads([...loadUploads(), u]);
    return mockJob(u);
  },
};

export interface UploadInput {
  file: File;
  lyrics: string;
  copyrightConfirmed: boolean;
}

export const songApi = USE_MOCK ? mock : real;
