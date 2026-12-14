-- KoeSensei 的 Supabase 資料表與權限。到 Supabase 後台 → SQL Editor 貼上整份、執行一次。
-- 對應程式：frontend/practice/cloudSync.ts（資料）、frontend/practice/recordings.ts（錄音）。
-- 內容整包存成 jsonb，就是 contracts/ 的型別，合約加欄位不用改資料庫。
-- 每張表都開 Row Level Security：每個人只讀寫得到自己的資料。

-- 1. 資料表 -----------------------------------------------------------------
create table if not exists public.profiles (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  data jsonb not null,                       -- UserProfile
  updated_at timestamptz not null default now()
);

create table if not exists public.analyses (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null,
  song_id text not null,
  created_at timestamptz not null default now(),
  data jsonb not null,                       -- AnalysisResult（recordingUrl 不存，錄音在 Storage）
  primary key (user_id, id)                  -- demo 資料每個帳號的 id 一樣，所以要連 user_id 一起
);
create index if not exists analyses_user_created on public.analyses (user_id, created_at desc);

create table if not exists public.notes (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null,
  song_id text not null,
  data jsonb not null,                       -- Note
  primary key (user_id, id)
);

create table if not exists public.practice_records (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  song_id text not null,
  data jsonb not null,                       -- PracticeRecord（段落練習、key 階梯、歷次分數）
  updated_at timestamptz not null default now(),
  primary key (user_id, song_id)
);

-- 2. 權限：每個人只能讀寫自己的列 --------------------------------------------
alter table public.profiles enable row level security;
alter table public.analyses enable row level security;
alter table public.notes enable row level security;
alter table public.practice_records enable row level security;

drop policy if exists own_profile on public.profiles;
create policy own_profile on public.profiles for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists own_analyses on public.analyses;
create policy own_analyses on public.analyses for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists own_notes on public.notes;
create policy own_notes on public.notes for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists own_practice on public.practice_records;
create policy own_practice on public.practice_records for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- 新專案要明確授權，前端才存取得到；沒登入（anon）什麼都拿不到
revoke all on public.profiles, public.analyses, public.notes, public.practice_records from anon;
grant select, insert, update, delete on public.profiles, public.analyses, public.notes, public.practice_records to authenticated;

-- 3. 錄音：私有的 recordings bucket，每個人只能存取 <自己的 user_id>/ 底下 -------
-- 單檔上限 20 MB（壓縮後一首約 1 MB；瀏覽器不能壓縮時上傳 WAV，4 分鐘約 7.7 MB）
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('recordings', 'recordings', false, 20971520, array['audio/webm', 'audio/wav'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists own_recordings on storage.objects;
create policy own_recordings on storage.objects for all to authenticated
  using (bucket_id = 'recordings' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'recordings' and (storage.foldername(name))[1] = (select auth.uid())::text);
