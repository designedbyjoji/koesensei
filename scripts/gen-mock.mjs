#!/usr/bin/env node
/**
 * 產生 mock 資料與 demo 音檔。
 *
 *   node scripts/gen-mock.mjs           # 只在音檔不存在時產生 public/mock_audio/（npm run dev 會自動跑）
 *   node scripts/gen-mock.mjs --audio   # 強制重新產生音檔
 *   node scripts/gen-mock.mjs --json    # 重新產生 mock_data/*.json（會覆蓋手動修改！）
 *
 * Demo 歌是原創的簡單旋律（合成音色），只用來開發與測試，不是真實歌曲。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MOCK_DIR = path.join(ROOT, "mock_data");
const AUDIO_DIR = path.join(ROOT, "public", "mock_audio", "demo");
const args = new Set(process.argv.slice(2));

// ---------------------------------------------------------------------------
// 歌曲定義（原調）
// ---------------------------------------------------------------------------
const SONG_ID = "demo";
const DURATION = 33;
const BEAT = 0.5;
const HOP = 0.02;
const KEYS = [-4, -3, -2, -1, 0, 1, 2, 3, 4];

const SECTIONS = [
  { id: "intro", label: "前奏", kind: "intro", start: 0, end: 4 },
  { id: "verseA", label: "主歌 A", kind: "verse", start: 4, end: 12 },
  { id: "verseB", label: "主歌 B", kind: "verse", start: 12, end: 20 },
  { id: "chorus", label: "副歌", kind: "chorus", start: 20, end: 30 },
  { id: "outro", label: "尾奏", kind: "outro", start: 30, end: 33 },
];

// 每句：文字、MIDI 音高、起始時間；最後一個字是長音
const LINES = [
  { sectionId: "verseA", start: 4, text: "窗外的風輕輕吹", midi: [55, 57, 59, 60, 59, 57, 55], last: 1.0 },
  { sectionId: "verseA", start: 8, text: "街燈一盞一盞亮", midi: [57, 59, 60, 62, 60, 59, 57], last: 1.0 },
  { sectionId: "verseB", start: 12, text: "我把心事寫成歌", midi: [60, 60, 62, 64, 62, 60, 59], last: 1.0 },
  { sectionId: "verseB", start: 16, text: "慢慢唱給自己聽", midi: [59, 60, 62, 60, 59, 57, 60], last: 1.0 },
  { sectionId: "chorus", start: 20, text: "我想聽見你的回答", midi: [60, 60, 65, 64, 62, 64, 65, 62], last: 1.5 },
  { sectionId: "chorus", start: 25, text: "在每個安靜的晚上", midi: [62, 64, 65, 64, 62, 60, 62, 60], last: 1.5 },
];

const midiToHz = (m) => 440 * 2 ** ((m - 69) / 12);
const round = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d;
const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const midiName = (m) => `${NOTE_NAMES[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`;

/** 展開成逐字，含 MIDI（給合成用） */
function buildWords() {
  const out = [];
  LINES.forEach((line, index) => {
    const chars = [...line.text];
    let t = line.start;
    const words = chars.map((text, i) => {
      const isLast = i === chars.length - 1;
      const slot = isLast ? line.last : BEAT;
      const w = { text, start: round(t, 3), end: round(t + slot - (isLast ? 0.2 : 0.06), 3), midi: line.midi[i] };
      t += slot;
      return w;
    });
    out.push({ index, sectionId: line.sectionId, start: words[0].start, end: words.at(-1).end, words });
  });
  return out;
}

const LINE_DATA = buildWords();
const ALL_WORDS = LINE_DATA.flatMap((l) => l.words);

/** 參考人聲在時間 t 的 MIDI（含長音顫音），沒有聲音回傳 null */
function referenceMidiAt(t) {
  const w = ALL_WORDS.find((w) => t >= w.start && t < w.end);
  if (!w) return null;
  const into = t - w.start;
  const vibrato = into > 0.35 ? 0.12 * Math.sin(2 * Math.PI * 5.5 * into) : 0;
  return w.midi + vibrato;
}

function buildSongData() {
  const frames = Math.round(DURATION / HOP);
  const hz = [];
  for (let i = 0; i < frames; i++) {
    const m = referenceMidiAt(i * HOP);
    hz.push(m === null ? null : round(midiToHz(m)));
  }
  const midis = ALL_WORDS.map((w) => w.midi);
  return {
    id: SONG_ID,
    title: "範例歌曲 1",
    artist: "KoeSensei Demo",
    duration: DURATION,
    createdAt: "2026-12-01T12:00:00.000Z",
    availableKeys: KEYS,
    stems: KEYS.map((k) => ({
      keyShift: k,
      instrumental: `/mock_audio/demo/k${k}/instrumental.wav`,
      vocals: `/mock_audio/demo/k${k}/vocals.wav`,
    })),
    referencePitch: { hopSeconds: HOP, startTime: 0, hz },
    lines: LINE_DATA.map((l) => ({
      index: l.index,
      sectionId: l.sectionId,
      start: l.start,
      end: l.end,
      words: l.words.map(({ text, start, end, midi }) => ({ text, start, end, targetHz: round(midiToHz(midi)) })),
    })),
    sections: SECTIONS,
    vocalRange: { lowHz: round(midiToHz(Math.min(...midis))), highHz: round(midiToHz(Math.max(...midis))) },
  };
}

// ---------------------------------------------------------------------------
// 其他 mock：分析結果、筆記、key 推薦、使用者、練習紀錄、演唱 session
// ---------------------------------------------------------------------------

/** 可重現的亂數 */
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

function buildUserPitch(keyShift) {
  const rand = rng(42);
  const frames = Math.round(DURATION / HOP);
  const hz = [];
  for (let i = 0; i < frames; i++) {
    const t = i * HOP;
    const inChorus = t >= 20 && t < 30;
    const lookup = inChorus ? t + 0.12 : t; // 副歌搶拍 0.12 秒
    const w = ALL_WORDS.find((w) => lookup >= w.start && lookup < w.end);
    const m = referenceMidiAt(lookup);
    if (!w || m === null) {
      hz.push(null);
      continue;
    }
    let cents = (rand() - 0.5) * 16;
    const lineIdx = LINE_DATA.findIndex((l) => l.words.includes(w));
    const isLong = w === LINE_DATA[lineIdx].words.at(-1);
    if (t >= 12 && t < 20) {
      cents -= 12;
      if (isLong) {
        const p = (lookup - w.start) / (w.end - w.start);
        if (p > 0.5) cents -= (p - 0.5) * 2 * 80; // 長音結尾往下掉
      }
    }
    if (inChorus) {
      cents -= 18 + (rand() - 0.5) * 30;
      if (w.text === "聽" && lineIdx === 4) cents -= 12;
      if (rand() < 0.08) {
        hz.push(null);
        continue;
      }
    }
    hz.push(round(midiToHz(m + keyShift + cents / 100)));
  }
  return { hopSeconds: HOP, startTime: 0, hz };
}

function buildAnalysis() {
  return {
    id: "an_demo",
    sessionId: "ses_demo",
    songId: SONG_ID,
    keyShift: -2,
    mode: "training",
    guideVocal: false,
    createdAt: "2026-12-06T13:00:00.000Z",
    totalScore: 78,
    hitRate: 0.81,
    timing: "early",
    timingOffset: -0.08,
    sectionScores: [
      { sectionId: "verseA", score: 92, state: "pass" },
      { sectionId: "verseB", score: 81, state: "close" },
      { sectionId: "chorus", score: 64, state: "fail" },
    ],
    issues: [
      {
        id: "iss_1",
        rank: 1,
        kind: "flat",
        sectionId: "chorus",
        lineIndex: 4,
        wordIndex: 2,
        title: "副歌第 1 句「聽」平均偏低 30 音分",
        detail: "從「想」到「聽」要往上跳，你通常沒跳到位。",
        centsOffset: -30,
        confidence: "high",
        compareRange: { start: 20, end: 25 },
        dismissed: false,
      },
      {
        id: "iss_2",
        rank: 2,
        kind: "unstable",
        sectionId: "verseB",
        lineIndex: 2,
        wordIndex: 6,
        title: "主歌 B 長音結尾往下掉（2 處）",
        detail: "氣不夠時音會掉，試著撐到最後一拍。",
        centsOffset: -45,
        confidence: "medium",
        compareRange: { start: 12, end: 20 },
        dismissed: false,
      },
      {
        id: "iss_3",
        rank: 3,
        kind: "early",
        sectionId: "chorus",
        lineIndex: 4,
        wordIndex: null,
        title: "副歌進拍稍早",
        detail: "每句開頭比原曲早一點進來，可以聽完伴奏的鼓點再唱。",
        centsOffset: null,
        confidence: "medium",
        compareRange: { start: 20, end: 30 },
        dismissed: false,
      },
    ],
    recommendedSectionId: "chorus",
    userPitch: buildUserPitch(-2),
    recordingUrl: null,
  };
}

const NOTES = [
  {
    id: "note_1",
    songId: SONG_ID,
    sectionId: "chorus",
    lineIndex: 4,
    wordIndex: 2,
    text: "「聽」往上跳時要抬高一點",
    source: "ai",
    enabled: true,
    createdAt: "2026-12-06T13:00:00.000Z",
  },
  {
    id: "note_2",
    songId: SONG_ID,
    sectionId: "verseB",
    lineIndex: 2,
    wordIndex: 6,
    text: "長音結尾會往下掉，撐到最後",
    source: "ai",
    enabled: true,
    createdAt: "2026-12-06T13:00:00.000Z",
  },
];

/** 和 backend/coach/key_recommend.py 同一套簡單規則，只用來產生 mock */
function buildKeyRecommendation(profile) {
  const userLow = 69 + 12 * Math.log2(profile.rangeLowHz / 440);
  const userHigh = 69 + 12 * Math.log2(profile.rangeHighHz / 440);
  const sectionRange = (id) => {
    const ms = LINE_DATA.filter((l) => l.sectionId === id).flatMap((l) => l.words.map((w) => w.midi));
    return [Math.min(...ms), Math.max(...ms)];
  };
  const sung = SECTIONS.filter((s) => LINE_DATA.some((l) => l.sectionId === s.id));
  const options = KEYS.map((k) => {
    const sectionHints = sung.map((s) => {
      const [lo, hi] = sectionRange(s.id).map((m) => m + k);
      if (hi > userHigh - 1)
        return { sectionId: s.id, tendency: "high", detail: `最高音 ${midiName(hi)} 接近或超過你的最高音，容易唱不上去` };
      if (lo < userLow - 1)
        return { sectionId: s.id, tendency: "low", detail: `最低音 ${midiName(lo)} 低於你的最低音，聲音可能會虛` };
      return { sectionId: s.id, tendency: "ok", detail: `落在 ${midiName(lo)}–${midiName(hi)}，在你的音域內` };
    });
    const highs = sectionHints.filter((h) => h.tendency === "high").length;
    const lows = sectionHints.filter((h) => h.tendency === "low").length;
    const summary =
      highs === 0 && lows === 0
        ? "每一段都在你的音域內。"
        : [highs && `${highs} 段可能偏高`, lows && `${lows} 段可能偏低`].filter(Boolean).join("、") + "。";
    return { keyShift: k, summary, sectionHints };
  });
  return {
    songId: SONG_ID,
    recommendedKey: -2,
    reason:
      "原調副歌多停在 D4–F4，貼近你的最高音 E4，上次在這段平均偏低 30 音分。降 2 key 後落在 C4–D#4，比較不容易唱不上去。",
    options,
  };
}

const PROFILE = {
  onboarded: true,
  rangeLowHz: 196.0,
  rangeHighHz: 329.63,
  goal: "把一首喜歡的歌唱好",
  settings: { defaultMode: "training", micDeviceId: null, latencyOffset: 0.12, headphones: null, keepRecordings: true },
};

const PRACTICE_RECORD = {
  songId: SONG_ID,
  sections: [
    {
      sectionId: "chorus",
      attempts: [
        { at: "2026-12-05T12:10:00.000Z", score: 70, keyShift: -3, playbackRate: 1, passed: false },
        { at: "2026-12-05T12:11:00.000Z", score: 82, keyShift: -3, playbackRate: 1, passed: true },
        { at: "2026-12-05T12:12:00.000Z", score: 84, keyShift: -3, playbackRate: 1, passed: true },
        { at: "2026-12-05T12:13:00.000Z", score: 85, keyShift: -3, playbackRate: 1, passed: true },
      ],
      streak: 0,
      bestStreak: 3,
    },
  ],
  keyLadder: { steps: [-3, -2, -1, 0], passed: [-3], current: -2 },
  history: [
    { analysisId: "an_prev", at: "2026-12-05T12:00:00.000Z", totalScore: 72, keyShift: -3, guideVocal: false },
    { analysisId: "an_demo", at: "2026-12-06T13:00:00.000Z", totalScore: 78, keyShift: -2, guideVocal: false },
  ],
  keyAdoptions: [],
};

const SESSION = {
  id: "ses_demo",
  songId: SONG_ID,
  keyShift: -2,
  mode: "training",
  range: { start: 0, end: DURATION, sectionId: null },
  playbackRate: 1,
  guideVocal: false,
  recordingUrl: null,
  latencyOffset: 0.12,
  startedAt: "2026-12-06T12:59:00.000Z",
};

function writeJson() {
  fs.mkdirSync(MOCK_DIR, { recursive: true });
  const files = {
    "song.demo.json": buildSongData(),
    "analysis.demo.json": buildAnalysis(),
    "notes.demo.json": NOTES,
    "key-recommendation.demo.json": buildKeyRecommendation(PROFILE),
    "profile.demo.json": PROFILE,
    "practice-record.demo.json": PRACTICE_RECORD,
    "session.demo.json": SESSION,
  };
  for (const [name, data] of Object.entries(files)) {
    // 長陣列（音高曲線）壓成一行，其餘縮排
    const text = JSON.stringify(data, null, 2).replace(/\[\n\s+([-\d.,\snul]+?)\n\s+\]/g, (_, inner) =>
      `[${inner.replace(/\s+/g, "")}]`,
    );
    fs.writeFileSync(path.join(MOCK_DIR, name), text + "\n");
    console.log(`wrote mock_data/${name}`);
  }
}

// ---------------------------------------------------------------------------
// 音檔合成（WAV, 22.05 kHz, 16-bit mono）
// ---------------------------------------------------------------------------
const SR = 22050;

function writeWav(file, samples) {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + samples.length * 2, 4);
  buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) {
    buf.writeInt16LE(Math.max(-1, Math.min(1, samples[i])) * 32767, 44 + i * 2);
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, buf);
}

function synthVocals(keyShift) {
  const out = new Float32Array(DURATION * SR);
  const ratio = 2 ** (keyShift / 12);
  for (const w of ALL_WORDS) {
    let phase = 0;
    const s0 = Math.floor(w.start * SR);
    const s1 = Math.floor(w.end * SR);
    for (let s = s0; s < s1; s++) {
      const t = s / SR;
      const f = midiToHz(referenceMidiAt(t) ?? w.midi) * ratio;
      phase += (2 * Math.PI * f) / SR;
      const env = Math.min(1, (t - w.start) / 0.02, (w.end - t) / 0.06);
      out[s] += 0.25 * env * (Math.sin(phase) + 0.5 * Math.sin(2 * phase) + 0.25 * Math.sin(3 * phase) + 0.1 * Math.sin(4 * phase)) / 1.85;
    }
  }
  return out;
}

function synthInstrumental(keyShift) {
  const out = new Float32Array(DURATION * SR);
  const ratio = 2 ** (keyShift / 12);
  const chords = [
    [48, 52, 55],
    [45, 48, 52],
    [41, 45, 48],
    [43, 47, 50],
  ];
  const rand = rng(7);
  for (let s = 0; s < out.length; s++) {
    const t = s / SR;
    const bar = Math.floor(t / (BEAT * 4));
    const chord = chords[bar % 4];
    const inBar = t - bar * BEAT * 4;
    const barEnv = Math.min(1, inBar / 0.05, (BEAT * 4 - inBar) / 0.05);
    let v = 0;
    for (const m of chord) v += 0.05 * Math.sin(2 * Math.PI * midiToHz(m) * ratio * t);
    const beatT = t % BEAT;
    v += 0.1 * Math.exp(-beatT * 12) * Math.sin(2 * Math.PI * midiToHz(chord[0] - 12) * ratio * t); // bass
    v += 0.12 * Math.exp(-beatT * 90) * (rand() * 2 - 1); // 拍點 click（方便拍手校正）
    out[s] = v * barEnv;
  }
  return out;
}

function writeAudio() {
  for (const k of KEYS) {
    writeWav(path.join(AUDIO_DIR, `k${k}`, "vocals.wav"), synthVocals(k));
    writeWav(path.join(AUDIO_DIR, `k${k}`, "instrumental.wav"), synthInstrumental(k));
  }
  console.log(`wrote demo audio for keys ${KEYS.join(", ")} → public/mock_audio/demo/`);
}

if (args.has("--json")) writeJson();
const audioMissing = !fs.existsSync(path.join(AUDIO_DIR, "k0", "instrumental.wav"));
if (args.has("--audio") || audioMissing) writeAudio();
