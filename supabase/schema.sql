-- 싸우지말고놀러가자 (싸말놀) Supabase PostgreSQL 스키마 및 RLS 정의
-- Supabase Dashboard > SQL Editor에 전체 복사 후 Run 으로 실행하세요.

create extension if not exists pgcrypto;

-- 1. 테이블 정의

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  nickname text not null check (char_length(btrim(nickname)) between 1 and 20),
  updated_at timestamptz not null default now()
);

create table if not exists public.trips (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 40),
  destination text not null check (char_length(btrim(destination)) between 1 and 30),
  start_date date not null,
  end_date date not null,
  status text not null default 'planning' check (status in ('planning', 'locked')),
  is_public_shared boolean not null default true,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint trips_date_range_check check (
    end_date >= start_date and (end_date - start_date + 1) between 1 and 7
  )
);

-- 초대 코드를 trips와 분리해 비멤버/비로그인 열람자(FR-09)에게 절대 노출되지 않도록 격리
create table if not exists public.trip_invites (
  trip_id uuid primary key references public.trips(id) on delete cascade,
  invite_code text not null unique check (invite_code ~ '^[A-HJ-NP-Z2-9]{6}$'),
  created_at timestamptz not null default now()
);

create table if not exists public.trip_members (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('host', 'member')),
  nickname text not null check (char_length(btrim(nickname)) between 1 and 20),
  joined_at timestamptz not null default now(),
  unique (trip_id, user_id)
);

create table if not exists public.places (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  creator_nickname text not null check (char_length(btrim(creator_nickname)) between 1 and 20),
  name text not null check (char_length(btrim(name)) between 1 and 50),
  category text not null check (category in ('food', 'sightseeing', 'cafe', 'stay', 'etc')),
  memo text not null default '' check (char_length(memo) <= 200),
  estimated_cost integer not null default 0 check (estimated_cost >= 0 and estimated_cost <= 100000000),
  preferred_day integer check (preferred_day is null or preferred_day between 1 and 7),
  status text not null default 'proposed' check (status in ('proposed', 'voting', 'confirmed', 'rejected')),
  confirmed_day integer check (confirmed_day is null or confirmed_day between 1 and 7),
  confirmed_order integer check (confirmed_order is null or confirmed_order >= 0),
  created_at timestamptz not null default now()
);

create table if not exists public.votes (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  place_id uuid not null references public.places(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  value smallint not null check (value in (1, -1)),
  created_at timestamptz not null default now(),
  unique (place_id, user_id)
);

create table if not exists public.ai_recommendations (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  requested_by uuid not null references auth.users(id) on delete cascade,
  requester_nickname text not null check (char_length(btrim(requester_nickname)) between 1 and 20),
  source text not null check (source in ('gemini', 'fallback')),
  summary text not null,
  itinerary_json jsonb not null,
  conflict_tip text not null,
  weather_tip text not null,
  fallback_reason text,
  created_at timestamptz not null default now()
);

-- 인덱스
create index if not exists idx_trip_members_user on public.trip_members(user_id);
create index if not exists idx_places_trip on public.places(trip_id, created_at);
create index if not exists idx_votes_trip on public.votes(trip_id);
create index if not exists idx_votes_place on public.votes(place_id);
create index if not exists idx_ai_recommendations_trip_created on public.ai_recommendations(trip_id, created_at desc);

-- 2. RLS 무한 재귀 방지를 위한 SECURITY DEFINER 헬퍼 함수

create or replace function public.is_trip_member(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.trip_members tm
    where tm.trip_id = p_trip_id
      and tm.user_id = auth.uid()
  );
$$;

create or replace function public.is_trip_host(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.trip_members tm
    where tm.trip_id = p_trip_id
      and tm.user_id = auth.uid()
      and tm.role = 'host'
  );
$$;

create or replace function public.is_trip_readable(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.trips t
    where t.id = p_trip_id
      and (
        t.is_public_shared = true
        or public.is_trip_member(p_trip_id)
      )
  );
$$;

create or replace function public.is_trip_planning(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.trips t
    where t.id = p_trip_id
      and t.status = 'planning'
  );
$$;

-- 3. Auth 프로필 자동 동기화 및 무결성 트리거

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_nick text;
begin
  v_nick := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'nickname'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    '여행자'
  );
  v_nick := left(v_nick, 20);

  insert into public.profiles (id, nickname)
  values (new.id, v_nick)
  on conflict (id) do update
    set nickname = excluded.nickname,
        updated_at = now();

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- trips UPDATE 무결성: 방장은 status와 is_public_shared만 변경 가능(W-07)
create or replace function public.enforce_trip_update_rules()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_trip_host(old.id) then
    raise exception '방장만 여행 방 설정을 변경할 수 있습니다.';
  end if;

  if new.id <> old.id
    or new.title <> old.title
    or new.destination <> old.destination
    or new.start_date <> old.start_date
    or new.end_date <> old.end_date
    or new.created_by <> old.created_by
    or new.created_at <> old.created_at then
    raise exception '여행 방의 기본 정보는 수정할 수 없습니다.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_trip_update on public.trips;
create trigger trg_enforce_trip_update
  before update on public.trips
  for each row execute function public.enforce_trip_update_rules();

-- places INSERT 일차 검증
create or replace function public.enforce_place_insert_rules()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_days integer;
begin
  select (t.end_date - t.start_date + 1)
    into v_days
  from public.trips t
  where t.id = new.trip_id;

  if v_days is null then
    raise exception '존재하지 않는 여행 방입니다.';
  end if;

  if new.preferred_day is not null and (new.preferred_day < 1 or new.preferred_day > v_days) then
    raise exception '희망 일차는 여행 기간(1~%일차) 내여야 합니다.', v_days;
  end if;

  new.status := 'proposed';
  new.confirmed_day := null;
  new.confirmed_order := null;

  return new;
end;
$$;

drop trigger if exists trg_enforce_place_insert on public.places;
create trigger trg_enforce_place_insert
  before insert on public.places
  for each row execute function public.enforce_place_insert_rules();

-- places UPDATE 상태 전이·잠금·권한 이중 차단
create or replace function public.enforce_place_update_rules()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_trip_status text;
  v_days integer;
begin
  select t.status, (t.end_date - t.start_date + 1)
    into v_trip_status, v_days
  from public.trips t
  where t.id = old.trip_id;

  if v_trip_status <> 'planning' then
    raise exception '방이 잠금(locked) 상태이므로 장소 상태를 변경할 수 없습니다.';
  end if;

  if auth.uid() is not null and not public.is_trip_host(old.trip_id) then
    raise exception '방장만 장소 상태 및 일정을 변경할 수 있습니다.';
  end if;

  if new.id <> old.id
    or new.trip_id <> old.trip_id
    or new.created_by <> old.created_by
    or new.created_at <> old.created_at then
    raise exception '장소의 식별 및 작성자 정보는 변경할 수 없습니다.';
  end if;

  if new.status = old.status then
    if new.status <> 'confirmed' then
      raise exception '유효하지 않은 상태 유지 업데이트입니다.';
    end if;
  elsif (old.status = 'proposed' and new.status in ('voting', 'rejected')) then
    null;
  elsif (old.status = 'voting' and new.status in ('proposed', 'confirmed', 'rejected')) then
    null;
  elsif (old.status = 'confirmed' and new.status = 'voting') then
    null;
  elsif (old.status = 'rejected' and new.status = 'proposed') then
    null;
  else
    raise exception '허용되지 않은 장소 상태 전이입니다: % -> %', old.status, new.status;
  end if;

  if new.status = 'confirmed' then
    if new.confirmed_day is null or new.confirmed_day < 1 or new.confirmed_day > v_days then
      raise exception '확정 일차는 1~%일차 범위여야 합니다.', v_days;
    end if;
    if new.confirmed_order is null or new.confirmed_order < 0 then
      new.confirmed_order := 0;
    end if;
  else
    new.confirmed_day := null;
    new.confirmed_order := null;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_place_update on public.places;
create trigger trg_enforce_place_update
  before update on public.places
  for each row execute function public.enforce_place_update_rules();

-- 4. RPC 함수 (원자적 방 생성 및 초대 코드 참여)

create or replace function public.generate_safe_invite_code()
returns text
language plpgsql
as $$
declare
  v_chars constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code text := '';
  v_i integer;
  v_idx integer;
begin
  for v_i in 1..6 loop
    v_idx := 1 + floor(random() * length(v_chars))::integer;
    v_code := v_code || substr(v_chars, v_idx, 1);
  end loop;
  return v_code;
end;
$$;

create or replace function public.create_trip_with_host(
  p_title text,
  p_destination text,
  p_start_date date,
  p_end_date date,
  p_nickname text default null
)
returns table (trip_id uuid, invite_code text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_title text := btrim(coalesce(p_title, ''));
  v_dest text := btrim(coalesce(p_destination, ''));
  v_nick text;
  v_trip_id uuid;
  v_code text;
  v_attempt integer := 0;
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.';
  end if;

  if char_length(v_title) < 1 or char_length(v_title) > 40 then
    raise exception '여행 제목은 1~40자여야 합니다.';
  end if;

  if char_length(v_dest) < 1 or char_length(v_dest) > 30 then
    raise exception '목적지는 1~30자여야 합니다.';
  end if;

  if p_start_date is null or p_end_date is null or p_end_date < p_start_date then
    raise exception '종료일은 시작일과 같거나 이후여야 합니다.';
  end if;

  if (p_end_date - p_start_date + 1) > 7 then
    raise exception '여행 기간은 당일 포함 최대 7일까지만 지원합니다.';
  end if;

  select coalesce(
    nullif(btrim(p_nickname), ''),
    (select pr.nickname from public.profiles pr where pr.id = v_uid),
    '방장'
  ) into v_nick;
  v_nick := left(v_nick, 20);

  insert into public.profiles (id, nickname)
  values (v_uid, v_nick)
  on conflict (id) do nothing;

  insert into public.trips (title, destination, start_date, end_date, created_by)
  values (v_title, v_dest, p_start_date, p_end_date, v_uid)
  returning id into v_trip_id;

  loop
    v_attempt := v_attempt + 1;
    v_code := public.generate_safe_invite_code();
    begin
      insert into public.trip_invites (trip_id, invite_code)
      values (v_trip_id, v_code);
      exit;
    exception when unique_violation then
      if v_attempt >= 10 then
        raise exception '초대 코드 생성에 실패했습니다. 다시 시도해 주세요.';
      end if;
    end;
  end loop;

  insert into public.trip_members (trip_id, user_id, role, nickname)
  values (v_trip_id, v_uid, 'host', v_nick);

  return query select v_trip_id, v_code;
end;
$$;

create or replace function public.join_trip_by_code(
  p_invite_code text,
  p_nickname text default null
)
returns table (trip_id uuid, role text, already_member boolean)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_code text := upper(btrim(coalesce(p_invite_code, '')));
  v_trip_id uuid;
  v_trip_status text;
  v_existing_role text;
  v_nick text;
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.';
  end if;

  if v_code !~ '^[A-HJ-NP-Z2-9]{6}$' then
    raise exception '초대 코드는 6자리 영문/숫자여야 합니다.';
  end if;

  select ti.trip_id, t.status
    into v_trip_id, v_trip_status
  from public.trip_invites ti
  join public.trips t on t.id = ti.trip_id
  where ti.invite_code = v_code;

  if v_trip_id is null then
    raise exception '해당 초대 코드의 여행 방을 찾을 수 없습니다.';
  end if;

  select tm.role
    into v_existing_role
  from public.trip_members tm
  where tm.trip_id = v_trip_id
    and tm.user_id = v_uid;

  if v_existing_role is not null then
    return query select v_trip_id, v_existing_role, true;
    return;
  end if;

  if v_trip_status <> 'planning' then
    raise exception '방장이 일정을 잠금 처리해 새 일행이 참여할 수 없습니다.';
  end if;

  select coalesce(
    nullif(btrim(p_nickname), ''),
    (select pr.nickname from public.profiles pr where pr.id = v_uid),
    '일행'
  ) into v_nick;
  v_nick := left(v_nick, 20);

  insert into public.profiles (id, nickname)
  values (v_uid, v_nick)
  on conflict (id) do nothing;

  insert into public.trip_members (trip_id, user_id, role, nickname)
  values (v_trip_id, v_uid, 'member', v_nick);

  return query select v_trip_id, 'member'::text, false;
end;
$$;

-- 5. Row Level Security (RLS) 정책

alter table public.profiles enable row level security;
alter table public.trips enable row level security;
alter table public.trip_invites enable row level security;
alter table public.trip_members enable row level security;
alter table public.places enable row level security;
alter table public.votes enable row level security;
alter table public.ai_recommendations enable row level security;

-- profiles: 본인만 조회/수정
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select using (auth.uid() = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);

-- trips: 멤버 또는 공개 공유 방만 조회, 방장만 설정(status/is_public_shared) 수정
drop policy if exists "trips_select_readable" on public.trips;
create policy "trips_select_readable" on public.trips
  for select using (public.is_trip_readable(id));

drop policy if exists "trips_update_host" on public.trips;
create policy "trips_update_host" on public.trips
  for update using (public.is_trip_host(id)) with check (public.is_trip_host(id));

-- trip_invites: 방 멤버만 초대 코드 열람 가능 (비로그인·비멤버 열람 차단!)
drop policy if exists "trip_invites_select_member" on public.trip_invites;
create policy "trip_invites_select_member" on public.trip_invites
  for select using (public.is_trip_member(trip_id));

-- trip_members: 열람 가능한 방의 멤버 목록 조회 (생성은 RPC로만)
drop policy if exists "trip_members_select_readable" on public.trip_members;
create policy "trip_members_select_readable" on public.trip_members
  for select using (public.is_trip_readable(trip_id));

-- places: 열람자 조회, 멤버 추가(planning일 때), 방장 상태수정, 방장 또는 본인(proposed) 삭제
drop policy if exists "places_select_readable" on public.places;
create policy "places_select_readable" on public.places
  for select using (public.is_trip_readable(trip_id));

drop policy if exists "places_insert_member_planning" on public.places;
create policy "places_insert_member_planning" on public.places
  for insert with check (
    public.is_trip_member(trip_id)
    and public.is_trip_planning(trip_id)
    and created_by = auth.uid()
  );

drop policy if exists "places_update_host_planning" on public.places;
create policy "places_update_host_planning" on public.places
  for update using (
    public.is_trip_host(trip_id)
    and public.is_trip_planning(trip_id)
  )
  with check (
    public.is_trip_host(trip_id)
    and public.is_trip_planning(trip_id)
  );

drop policy if exists "places_delete_policy" on public.places;
create policy "places_delete_policy" on public.places
  for delete using (
    public.is_trip_planning(trip_id)
    and (
      public.is_trip_host(trip_id)
      or (created_by = auth.uid() and status = 'proposed')
    )
  );

-- votes: 열람자 조회, 멤버 + planning + proposed/voting 상태 장소만 본인 표 생성/수정/삭제
drop policy if exists "votes_select_readable" on public.votes;
create policy "votes_select_readable" on public.votes
  for select using (public.is_trip_readable(trip_id));

drop policy if exists "votes_insert_member_planning" on public.votes;
create policy "votes_insert_member_planning" on public.votes
  for insert with check (
    public.is_trip_member(trip_id)
    and public.is_trip_planning(trip_id)
    and user_id = auth.uid()
    and exists (
      select 1 from public.places p
      where p.id = place_id
        and p.trip_id = votes.trip_id
        and p.status in ('proposed', 'voting')
    )
  );

drop policy if exists "votes_update_own_planning" on public.votes;
create policy "votes_update_own_planning" on public.votes
  for update using (
    public.is_trip_member(trip_id)
    and public.is_trip_planning(trip_id)
    and user_id = auth.uid()
    and exists (
      select 1 from public.places p
      where p.id = place_id
        and p.trip_id = votes.trip_id
        and p.status in ('proposed', 'voting')
    )
  )
  with check (
    public.is_trip_member(trip_id)
    and public.is_trip_planning(trip_id)
    and user_id = auth.uid()
    and exists (
      select 1 from public.places p
      where p.id = place_id
        and p.trip_id = votes.trip_id
        and p.status in ('proposed', 'voting')
    )
  );

drop policy if exists "votes_delete_own_planning" on public.votes;
create policy "votes_delete_own_planning" on public.votes
  for delete using (
    public.is_trip_member(trip_id)
    and public.is_trip_planning(trip_id)
    and user_id = auth.uid()
    and exists (
      select 1 from public.places p
      where p.id = place_id
        and p.trip_id = votes.trip_id
        and p.status in ('proposed', 'voting')
    )
  );

-- ai_recommendations: 열람자 조회, 멤버 + planning만 저장 가능
drop policy if exists "ai_select_readable" on public.ai_recommendations;
create policy "ai_select_readable" on public.ai_recommendations
  for select using (public.is_trip_readable(trip_id));

drop policy if exists "ai_insert_member_planning" on public.ai_recommendations;
create policy "ai_insert_member_planning" on public.ai_recommendations
  for insert with check (
    public.is_trip_member(trip_id)
    and public.is_trip_planning(trip_id)
    and requested_by = auth.uid()
  );

-- 6. Supabase Realtime 활성화 (trip_invites는 실시간 브로드캐스트에서 제외)

alter table public.trips replica identity full;
alter table public.trip_members replica identity full;
alter table public.places replica identity full;
alter table public.votes replica identity full;
alter table public.ai_recommendations replica identity full;

do $$
declare
  v_table text;
  v_tables text[] := array['trips', 'trip_members', 'places', 'votes', 'ai_recommendations'];
begin
  foreach v_table in array v_tables loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', v_table);
    exception when duplicate_object then
      null;
    end;
  end loop;
end $$;
