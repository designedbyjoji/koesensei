/**
 * mock_data/*.json 的型別化入口。JSON 是否真的符合合約，由 backend/tests 用 pydantic 驗證。
 */
import type { AnalysisResult, KeyRecommendation, Note, PracticeRecord, SingingSession, SongData, UserProfile } from "@/contracts";
import analysis from "@/mock_data/analysis.demo.json";
import keyRec from "@/mock_data/key-recommendation.demo.json";
import notes from "@/mock_data/notes.demo.json";
import practice from "@/mock_data/practice-record.demo.json";
import profile from "@/mock_data/profile.demo.json";
import session from "@/mock_data/session.demo.json";
import song from "@/mock_data/song.demo.json";

export const mockSong = song as SongData;
export const mockAnalysis = analysis as AnalysisResult;
export const mockKeyRecommendation = keyRec as KeyRecommendation;
export const mockNotes = notes as Note[];
export const mockPractice = practice as PracticeRecord;
export const mockProfile = profile as UserProfile;
export const mockSession = session as SingingSession;
