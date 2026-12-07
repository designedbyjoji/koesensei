export type Strictness = "easy" | "normal" | "strict";

export interface UserProfile {
  voiceLow: number | null;   // Hz
  voiceHigh: number | null;  // Hz
  goal: string;
  strictness: Strictness;
  micId: string;
  keepRecordings: boolean;
}

export interface PracticeRecord {
  songId: string;
  sectionId: string;
  attempts: number;
  scores: number[];
  streak: number;
  unlockedKeys: number[];    // de -4 a +4
}

export interface Note {
  id: string;
  songId: string;
  sectionId: string;
  position: string;
  content: string;
  source: "ai" | "user";
  enabled: boolean;
}