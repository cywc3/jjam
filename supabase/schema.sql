-- 짬 나면: Supabase SQL Editor에 통째로 붙여넣고 Run 하세요.

-- 1) 목록 아이템 (항목 하나 = 행 하나, 내용은 JSON)
create table if not exists public.items (
  id          text primary key,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  data        jsonb not null,
  updated_at  timestamptz not null default now()
);
create index if not exists items_user_idx on public.items(user_id);

alter table public.items enable row level security;
drop policy if exists "items: own rows" on public.items;
create policy "items: own rows" on public.items
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 2) 개인 설정 (TMDB/RAWG 키 등 — 레포에 넣지 않기 위해 여기 저장)
create table if not exists public.settings (
  user_id     uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  tmdb_token  text,
  rawg_key    text,
  auto_fill   boolean not null default true,
  prefs       jsonb not null default '{}'::jsonb   -- 구독 중인 OTT 등
);
alter table public.settings add column if not exists prefs jsonb not null default '{}'::jsonb;
alter table public.settings enable row level security;
drop policy if exists "settings: own row" on public.settings;
create policy "settings: own row" on public.settings
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 2-1) 로그인한 사용자에게 테이블 접근 권한 (RLS가 본인 행만 허용)
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.items    to authenticated;
grant select, insert, update, delete on public.settings to authenticated;

-- 3) 실시간 동기화 (폰에서 바꾸면 PC에 바로 반영)
do $$ begin
  alter publication supabase_realtime add table public.items;
exception when duplicate_object then null; end $$;

-- 4) 직접 올린 표지 이미지 저장소 (공개 읽기, 쓰기는 본인 폴더만)
insert into storage.buckets (id, name, public)
values ('covers', 'covers', true)
on conflict (id) do nothing;

drop policy if exists "covers: upload own" on storage.objects;
create policy "covers: upload own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'covers' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "covers: read own" on storage.objects;
create policy "covers: read own" on storage.objects
  for select to authenticated
  using (bucket_id = 'covers' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "covers: update own" on storage.objects;
create policy "covers: update own" on storage.objects
  for update to authenticated
  using (bucket_id = 'covers' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "covers: delete own" on storage.objects;
create policy "covers: delete own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'covers' and (storage.foldername(name))[1] = auth.uid()::text);


-- 5) 같이 시간 나면: 같이 갈 곳·저장한 코스 (항목 하나 = 행 하나, 내용은 JSON)
--    group_id는 나중에 둘이 같이 쓰게 될 때를 위한 칸 (지금은 비워 둠, 본인 행만 접근)
create table if not exists public.places (
  id          text primary key,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  group_id    uuid,
  data        jsonb not null,
  updated_at  timestamptz not null default now()
);
create index if not exists places_user_idx on public.places(user_id);
alter table public.places enable row level security;
drop policy if exists "places: own rows" on public.places;
create policy "places: own rows" on public.places
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update, delete on public.places to authenticated;
do $$ begin
  alter publication supabase_realtime add table public.places;
exception when duplicate_object then null; end $$;

-- 6) 폰으로 짬 나면: 바로가기·물어볼 것·사용 기록(하루 = 행 하나)
create table if not exists public.phone (
  id          text primary key,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  data        jsonb not null,
  updated_at  timestamptz not null default now()
);
create index if not exists phone_user_idx on public.phone(user_id);
alter table public.phone enable row level security;
drop policy if exists "phone: own rows" on public.phone;
create policy "phone: own rows" on public.phone
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update, delete on public.phone to authenticated;

-- 새 테이블을 API가 바로 인식하도록
notify pgrst, 'reload schema';
