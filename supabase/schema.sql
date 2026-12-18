-- 싸우지말고놀러가자 (싸말놀) Supabase PostgreSQL 스키마 및 RLS 정의 (v1.1)
-- Supabase Dashboard > SQL Editor에 전체 복사 후 Run 으로 실행하세요.

create extension if not exists pgcrypto;
create schema if not exists private;

-- PostgREST(/rest/v1/rpc)에는 노출되지 않지만 RLS 정책 평가에는 사용 가능하도록 권한 부여
grant usage on schema private to anon, authenticated;

-- 0. 문자열 정제 유틸리티 (제어문자·제로폭 공백 제거 및 trim)
create or replace function private.clean_text(p_input text)
returns text
language sql
immutable
as $$
  select btrim(
    regexp_replace(
      coalesce(p_input, ''),
      E'[\\x00-\\x1F\\x7F\\u200B-\\u200D\\uFEFF\\u3164]',
      '',
      'g'
    )
  );
$$;

-- 1. 테이블 정의

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  nickname text not null check (char_length(nickname) between 1 and 20 and nickname = btrim(nickname)),
  updated_at timestamptz not null default now()
);

create table if not exists public.trips (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 40 and title = btrim(title)),
  destination text not null check (char_length(destination) between 1 and 30 and destination = btrim(destination)),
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
  nickname text not null check (char_length(nickname) between 1 and 20 and nickname = btrim(nickname)),
  joined_at timestamptz not null default now(),
  unique (trip_id, user_id)
);

create table if not exists public.places (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  creator_nickname text not null check (char_length(creator_nickname) between 1 and 20),
  name text not null check (char_length(name) between 1 and 50 and name = btrim(name)),
  category text not null check (category in ('food', 'sightseeing', 'cafe', 'stay', 'etc')),
  memo text not null default '' check (char_length(memo) <= 200),
  estimated_cost integer not null default 0 check (estimated_cost >= 0 and estimated_cost <= 100000000),
  preferred_day integer check (preferred_day is null or preferred_day between 1 and 7),
  status text not null default 'proposed' check (status in ('proposed', 'voting', 'confirmed', 'rejected')),
  confirmed_day integer check (confirmed_day is null or confirmed_day between 1 and 7),
  confirmed_order integer check (confirmed_order is null or confirmed_order >= 0),
  created_at timestamptz not null default now(),
  constraint places_confirmed_order_unique
    unique (trip_id, confirmed_day, confirmed_order) deferrable initially immediate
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
  requester_nickname text not null check (char_length(requester_nickname) between 1 and 20),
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

-- 2. RLS 무한 재귀 및 RPC Oracle 방지를 위한 private 스키마 헬퍼 함수
-- 주의: FORCE ROW LEVEL SECURITY를 사용하지 않음으로써 SECURITY DEFINER가 RLS를 우회해 재귀를 방지함.

create or replace function private.is_trip_member(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, private
as $$
  select exists (
    select 1
    from public.trip_members tm
    where tm.trip_id = p_trip_id
      and tm.user_id = auth.uid()
  );
$$;

create or replace function private.is_trip_host(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, private
as $$
  select exists (
    select 1
    from public.trip_members tm
    where tm.trip_id = p_trip_id
      and tm.user_id = auth.uid()
      and tm.role = 'host'
  );
$$;

create or replace function private.is_trip_readable(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, private
as $$
  select exists (
    select 1
    from public.trips t
    where t.id = p_trip_id
      and (
        t.is_public_shared = true
        or private.is_trip_member(p_trip_id)
      )
  );
$$;

create or replace function private.is_trip_planning(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, private
as $$
  select exists (
    select 1
    from public.trips t
    where t.id = p_trip_id
      and t.status = 'planning'
  );
$$;

grant execute on function private.is_trip_member(uuid) to anon, authenticated;
grant execute on function private.is_trip_host(uuid) to anon, authenticated;
grant execute on function private.is_trip_readable(uuid) to anon, authenticated;
grant execute on function private.is_trip_planning(uuid) to anon, authenticated;
grant execute on function private.clean_text(text) to anon, authenticated;

-- 3. Auth 프로필 동기화 및 DB 무결성 트리거

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_nick text;
begin
  v_nick := private.clean_text(new.raw_user_meta_data ->> 'nickname');
  if char_length(v_nick) = 0 then
    v_nick := private.clean_text(split_part(coalesce(new.email, ''), '@', 1));
  end if;
  if char_length(v_nick) = 0 then
    v_nick := '여행자';
  end if;
  v_nick := private.clean_text(left(v_nick, 20));
  if char_length(v_nick) = 0 then
    v_nick := '여행자';
  end if;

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
set search_path = public, private
as $$
begin
  if auth.uid() is not null and not private.is_trip_host(old.id) then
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

-- places INSERT 무결성: FOR SHARE 잠금, 닉네임 서버 강제 덮어쓰기, 문자열 정제
create or replace function public.enforce_place_insert_rules()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_days integer;
  v_trip_status text;
  v_member_nick text;
begin
  select t.status, (t.end_date - t.start_date + 1)
    into v_trip_status, v_days
  from public.trips t
  where t.id = new.trip_id
  for share;

  if v_days is null then
    raise exception '존재하지 않는 여행 방입니다.';
  end if;

  if v_trip_status <> 'planning' then
    raise exception '잠금(locked) 상태의 방에는 장소를 추가할 수 없습니다.';
  end if;

  if auth.uid() is not null then
    select tm.nickname
      into v_member_nick
    from public.trip_members tm
    where tm.trip_id = new.trip_id
      and tm.user_id = auth.uid();

    if v_member_nick is null then
      raise exception '방 멤버만 장소를 제안할 수 있습니다.';
    end if;
    new.creator_nickname := v_member_nick;
  else
    new.creator_nickname := private.clean_text(new.creator_nickname);
  end if;

  new.name := private.clean_text(new.name);
  new.memo := private.clean_text(new.memo);

  if char_length(new.name) < 1 or char_length(new.name) > 50 then
    raise exception '장소명은 1~50자여야 합니다.';
  end if;

  if char_length(new.memo) > 200 then
    raise exception '메모는 최대 200자까지 입력할 수 있습니다.';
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

-- places UPDATE 무결성: W-05(내용 수정 금지) 강제, 상태 전이·잠금·권한 검증
create or replace function public.enforce_place_update_rules()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_trip_status text;
  v_days integer;
begin
  select t.status, (t.end_date - t.start_date + 1)
    into v_trip_status, v_days
  from public.trips t
  where t.id = old.trip_id
  for share;

  if v_trip_status <> 'planning' then
    raise exception '방이 잠금(locked) 상태이므로 장소 상태를 변경할 수 없습니다.';
  end if;

  if auth.uid() is not null and not private.is_trip_host(old.trip_id) then
    raise exception '방장만 장소 상태 및 일정을 변경할 수 있습니다.';
  end if;

  if new.id <> old.id
    or new.trip_id <> old.trip_id
    or new.created_by <> old.created_by
    or new.creator_nickname <> old.creator_nickname
    or new.name <> old.name
    or new.category <> old.category
    or new.memo <> old.memo
    or new.estimated_cost <> old.estimated_cost
    or new.preferred_day is distinct from old.preferred_day
    or new.created_at <> old.created_at then
    raise exception '제안된 장소의 기본 내용이나 작성자 정보는 수정할 수 없습니다.';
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
      select coalesce(max(p.confirmed_order), -1) + 1
        into new.confirmed_order
      from public.places p
      where p.trip_id = old.trip_id
        and p.status = 'confirmed'
        and p.confirmed_day = new.confirmed_day
        and p.id <> old.id;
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

-- places DELETE 무결성: 동시성 FOR SHARE 락
create or replace function public.enforce_place_delete_rules()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_trip_status text;
  v_has_votes boolean;
begin
  select t.status into v_trip_status
  from public.trips t
  where t.id = old.trip_id
  for share;

  if v_trip_status <> 'planning' then
    raise exception '잠금(locked) 상태의 방에서는 장소를 삭제할 수 없습니다.';
  end if;

  if auth.uid() is not null and not private.is_trip_host(old.trip_id) then
    if old.created_by <> auth.uid() or old.status <> 'proposed' then
      raise exception '본인이 제안한 제안 대기(proposed) 상태의 장소만 삭제할 수 있습니다.';
    end if;
    select exists(select 1 from public.votes v where v.place_id = old.id)
      into v_has_votes;
    if v_has_votes then
      raise exception '이미 투표가 진행된 장소는 방장만 삭제할 수 있습니다.';
    end if;
  end if;

  return old;
end;
$$;

drop trigger if exists trg_enforce_place_delete on public.places;
create trigger trg_enforce_place_delete
  before delete on public.places
  for each row execute function public.enforce_place_delete_rules();

-- votes 쓰기 무결성: FOR SHARE 잠금 + UPDATE 컬럼 변조 차단
create or replace function public.enforce_vote_write_rules()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_trip_id uuid;
  v_place_id uuid;
  v_trip_status text;
  v_place_status text;
  v_place_trip_id uuid;
begin
  if tg_op = 'DELETE' then
    v_trip_id := old.trip_id;
    v_place_id := old.place_id;

    select t.status into v_trip_status
    from public.trips t
    where t.id = v_trip_id
    for share;

    if v_trip_status is null or v_trip_status <> 'planning' then
      raise exception '방이 잠금(locked) 상태이므로 투표를 취소할 수 없습니다.';
    end if;

    -- places 삭제(ON DELETE CASCADE) 연쇄 실행 시 부모 행이 이미 제거되어 NULL일 수 있으므로 허용
    select p.status, p.trip_id into v_place_status, v_place_trip_id
    from public.places p
    where p.id = v_place_id
    for share;

    if v_place_status is not null and v_place_status not in ('proposed', 'voting') then
      raise exception '확정되거나 보류된 장소의 투표는 변경할 수 없습니다.';
    end if;

    return old;
  end if;

  v_trip_id := new.trip_id;
  v_place_id := new.place_id;

  if tg_op = 'UPDATE' then
    if new.id <> old.id
      or new.trip_id <> old.trip_id
      or new.place_id <> old.place_id
      or new.user_id <> old.user_id
      or new.created_at <> old.created_at then
      raise exception '투표 대상 장소나 사용자 정보는 변경할 수 없습니다.';
    end if;
  end if;

  select t.status into v_trip_status
  from public.trips t
  where t.id = v_trip_id
  for share;

  if v_trip_status is null or v_trip_status <> 'planning' then
    raise exception '방이 잠금(locked) 상태이므로 투표할 수 없습니다.';
  end if;

  select p.status, p.trip_id into v_place_status, v_place_trip_id
  from public.places p
  where p.id = v_place_id
  for share;

  if v_place_status is null or v_place_trip_id <> v_trip_id then
    raise exception '유효하지 않은 장소입니다.';
  end if;

  if v_place_status not in ('proposed', 'voting') then
    raise exception '확정되거나 보류된 장소에는 투표할 수 없습니다.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_vote_write on public.votes;
create trigger trg_enforce_vote_write
  before insert or update or delete on public.votes
  for each row execute function public.enforce_vote_write_rules();

-- 4. 보안 RPC 함수 (원자적 생성, 참여, 상태전이, 순서변경, AI저장)

create or replace function private.generate_safe_invite_code()
returns text
language plpgsql
set search_path = public, extensions, private
as $$
declare
  v_chars constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea := gen_random_bytes(6);
  v_code text := '';
  v_i integer;
  v_idx integer;
begin
  for v_i in 0..5 loop
    v_idx := 1 + (get_byte(v_bytes, v_i) % length(v_chars));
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
set search_path = public, extensions, private
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_title text := private.clean_text(p_title);
  v_dest text := private.clean_text(p_destination);
  v_raw_nick text := private.clean_text(p_nickname);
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

  if char_length(v_raw_nick) > 20 then
    raise exception '닉네임은 최대 20자까지 입력할 수 있습니다.';
  end if;

  select coalesce(
    (select pr.nickname from public.profiles pr where pr.id = v_uid),
    nullif(v_raw_nick, ''),
    '방장'
  ) into v_nick;
  v_nick := coalesce(nullif(private.clean_text(left(v_nick, 20)), ''), '방장');

  insert into public.profiles (id, nickname)
  values (v_uid, v_nick)
  on conflict (id) do nothing;

  insert into public.trips (title, destination, start_date, end_date, created_by)
  values (v_title, v_dest, p_start_date, p_end_date, v_uid)
  returning id into v_trip_id;

  loop
    v_attempt := v_attempt + 1;
    v_code := private.generate_safe_invite_code();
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
set search_path = public, private
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_code text := upper(private.clean_text(p_invite_code));
  v_raw_nick text := private.clean_text(p_nickname);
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

  if char_length(v_raw_nick) > 20 then
    raise exception '닉네임은 최대 20자까지 입력할 수 있습니다.';
  end if;

  select ti.trip_id, t.status
    into v_trip_id, v_trip_status
  from public.trip_invites ti
  join public.trips t on t.id = ti.trip_id
  where ti.invite_code = v_code
  for share of t;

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
    (select pr.nickname from public.profiles pr where pr.id = v_uid),
    nullif(v_raw_nick, ''),
    '일행'
  ) into v_nick;
  v_nick := coalesce(nullif(private.clean_text(left(v_nick, 20)), ''), '일행');

  insert into public.profiles (id, nickname)
  values (v_uid, v_nick)
  on conflict (id) do nothing;

  insert into public.trip_members (trip_id, user_id, role, nickname)
  values (v_trip_id, v_uid, 'member', v_nick)
  on conflict (trip_id, user_id) do nothing;

  select tm.role
    into v_existing_role
  from public.trip_members tm
  where tm.trip_id = v_trip_id
    and tm.user_id = v_uid;

  return query select v_trip_id, v_existing_role, false;
end;
$$;

-- 방 설정 변경 RPC (잠금/공유 토글 시 무음 0행 실패 방지)
create or replace function public.update_trip_settings(
  p_trip_id uuid,
  p_status text default null,
  p_is_public_shared boolean default null
)
returns public.trips
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_uid uuid := auth.uid();
  v_trip public.trips;
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.';
  end if;

  if not private.is_trip_host(p_trip_id) then
    raise exception '방장만 여행 방 설정을 변경할 수 있습니다.';
  end if;

  select * into v_trip
  from public.trips t
  where t.id = p_trip_id
  for update;

  if v_trip.id is null then
    raise exception '여행 방을 찾을 수 없습니다.';
  end if;

  update public.trips
  set
    status = coalesce(p_status, v_trip.status),
    is_public_shared = coalesce(p_is_public_shared, v_trip.is_public_shared)
  where id = p_trip_id
  returning * into v_trip;

  return v_trip;
end;
$$;

-- 장소 상태 전이 원자적 RPC (행 잠금 + 확정 순번 자동 할당)
create or replace function public.transition_place_status(
  p_place_id uuid,
  p_next_status text,
  p_confirmed_day integer default null
)
returns public.places
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_uid uuid := auth.uid();
  v_place public.places;
  v_next_order integer := null;
  v_target_day integer := null;
  v_trip_id uuid;
  v_days integer;
  v_trip_status text;
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.';
  end if;

  -- 교착 상태 방지를 위해 항상 부모(trips) -> 자식(places) 순서로 잠금 획득
  select p.trip_id into v_trip_id
  from public.places p
  where p.id = p_place_id;

  if v_trip_id is null then
    raise exception '장소를 찾을 수 없습니다.';
  end if;

  select t.status, (t.end_date - t.start_date + 1)
    into v_trip_status, v_days
  from public.trips t
  where t.id = v_trip_id
  for share;

  if v_trip_status <> 'planning' then
    raise exception '방이 잠금(locked) 상태이므로 장소 상태를 변경할 수 없습니다.';
  end if;

  if not private.is_trip_host(v_trip_id) then
    raise exception '방장만 장소 상태를 변경할 수 있습니다.';
  end if;

  select * into v_place
  from public.places p
  where p.id = p_place_id
  for update;

  if p_next_status = 'confirmed' then
    v_target_day := coalesce(p_confirmed_day, v_place.preferred_day, 1);
    if v_target_day < 1 or v_target_day > v_days then
      raise exception '확정 일차는 1~%일차 범위여야 합니다.', v_days;
    end if;
    perform 1 from public.places p
      where p.trip_id = v_place.trip_id and p.status = 'confirmed' and p.confirmed_day = v_target_day
      for update;

    select coalesce(max(p.confirmed_order), -1) + 1
      into v_next_order
    from public.places p
    where p.trip_id = v_place.trip_id
      and p.status = 'confirmed'
      and p.confirmed_day = v_target_day;
  end if;

  update public.places
  set
    status = p_next_status,
    confirmed_day = v_target_day,
    confirmed_order = v_next_order
  where id = p_place_id
  returning * into v_place;

  return v_place;
end;
$$;

-- 확정 일정 순서/일차 이동 원자적 RPC (동시성 충돌·순서 중복 원천 차단)
create or replace function public.move_confirmed_place(
  p_place_id uuid,
  p_target_day integer default null,
  p_direction text default null
)
returns void
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_uid uuid := auth.uid();
  v_place public.places;
  v_neighbor public.places;
  v_trip_id uuid;
  v_days integer;
  v_trip_status text;
  v_new_order integer;
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.';
  end if;

  set constraints public.places_confirmed_order_unique deferred;

  -- 교착 상태 방지를 위해 항상 trips(FOR SHARE) -> places(FOR UPDATE) 순서로 잠금 획득
  select p.trip_id into v_trip_id
  from public.places p
  where p.id = p_place_id;

  if v_trip_id is null then
    raise exception '장소를 찾을 수 없습니다.';
  end if;

  select t.status, (t.end_date - t.start_date + 1)
    into v_trip_status, v_days
  from public.trips t
  where t.id = v_trip_id
  for share;

  if v_trip_status <> 'planning' then
    raise exception '방이 잠금(locked) 상태여서 일정을 이동할 수 없습니다.';
  end if;

  if not private.is_trip_host(v_trip_id) then
    raise exception '방장만 확정 일정을 조정할 수 있습니다.';
  end if;

  select * into v_place
  from public.places p
  where p.id = p_place_id
  for update;

  if v_place.id is null or v_place.status <> 'confirmed' then
    raise exception '확정된 장소만 일정을 조정할 수 있습니다.';
  end if;

  if p_target_day is not null and p_target_day <> v_place.confirmed_day then
    if p_target_day < 1 or p_target_day > v_days then
      raise exception '이동할 일차는 1~%일차 범위여야 합니다.', v_days;
    end if;

    perform 1 from public.places p
      where p.trip_id = v_place.trip_id and p.status = 'confirmed'
      for update;

    select coalesce(max(p.confirmed_order), -1) + 1
      into v_new_order
    from public.places p
    where p.trip_id = v_place.trip_id
      and p.status = 'confirmed'
      and p.confirmed_day = p_target_day;

    update public.places
    set confirmed_day = p_target_day,
        confirmed_order = v_new_order
    where id = v_place.id;

  elsif p_direction in ('up', 'down') then
    perform 1 from public.places p
      where p.trip_id = v_place.trip_id and p.status = 'confirmed' and p.confirmed_day = v_place.confirmed_day
      for update;

    if p_direction = 'up' then
      select * into v_neighbor
      from public.places p
      where p.trip_id = v_place.trip_id
        and p.status = 'confirmed'
        and p.confirmed_day = v_place.confirmed_day
        and p.confirmed_order < v_place.confirmed_order
      order by p.confirmed_order desc
      limit 1;
    else
      select * into v_neighbor
      from public.places p
      where p.trip_id = v_place.trip_id
        and p.status = 'confirmed'
        and p.confirmed_day = v_place.confirmed_day
        and p.confirmed_order > v_place.confirmed_order
      order by p.confirmed_order asc
      limit 1;
    end if;

    if v_neighbor.id is not null then
      update public.places set confirmed_order = v_neighbor.confirmed_order where id = v_place.id;
      update public.places set confirmed_order = v_place.confirmed_order where id = v_neighbor.id;
    end if;
  end if;
end;
$$;

-- AI 추천 저장 RPC (직접 INSERT 우회 방지 + advisory lock 기반 10초 쿨다운 + 활성 후보 검증)
create or replace function public.save_ai_recommendation(
  p_trip_id uuid,
  p_source text,
  p_summary text,
  p_itinerary_json jsonb,
  p_conflict_tip text,
  p_weather_tip text,
  p_fallback_reason text default null
)
returns public.ai_recommendations
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_uid uuid := auth.uid();
  v_trip_status text;
  v_nick text;
  v_active_count integer;
  v_last_created timestamptz;
  v_row public.ai_recommendations;
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.';
  end if;

  if p_source not in ('gemini', 'fallback') then
    raise exception '잘못된 추천 출처입니다.';
  end if;

  -- 동일 방에 대한 동시 AI 저장 레이스 직렬화
  perform pg_advisory_xact_lock(hashtext(p_trip_id::text));

  select t.status into v_trip_status
  from public.trips t
  where t.id = p_trip_id
  for share;

  if v_trip_status is null then
    raise exception '여행 방을 찾을 수 없습니다.';
  end if;

  if v_trip_status <> 'planning' then
    raise exception '방이 잠금(locked) 상태이므로 AI 추천을 새로 요청할 수 없습니다.';
  end if;

  select tm.nickname into v_nick
  from public.trip_members tm
  where tm.trip_id = p_trip_id
    and tm.user_id = v_uid;

  if v_nick is null then
    raise exception '방 멤버만 AI 추천을 요청할 수 있습니다.';
  end if;

  select count(*) into v_active_count
  from public.places p
  where p.trip_id = p_trip_id
    and p.status <> 'rejected';

  if v_active_count < 1 then
    raise exception '활성 장소 후보가 최소 1개 이상 필요합니다.';
  end if;

  select max(a.created_at) into v_last_created
  from public.ai_recommendations a
  where a.trip_id = p_trip_id;

  if v_last_created is not null and (now() - v_last_created) < interval '10 seconds' then
    raise exception 'AI 동선 추천은 10초 간격으로 요청할 수 있습니다.';
  end if;

  if p_itinerary_json is null
    or jsonb_typeof(p_itinerary_json) <> 'array'
    or jsonb_array_length(p_itinerary_json) = 0
    or jsonb_array_length(p_itinerary_json) > 7
    or pg_column_size(p_itinerary_json) > 32768 then
    raise exception 'AI 일정 JSON 형식이 올바르지 않습니다.';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_itinerary_json) as d
    where jsonb_typeof(d) <> 'object'
      or jsonb_typeof(d -> 'day') <> 'number'
      or jsonb_typeof(d -> 'theme') <> 'string'
      or jsonb_typeof(d -> 'stops') <> 'array'
  ) then
    raise exception 'AI 일정 요소 구조가 올바르지 않습니다.';
  end if;

  insert into public.ai_recommendations (
    trip_id, requested_by, requester_nickname,
    source, summary, itinerary_json, conflict_tip, weather_tip, fallback_reason
  ) values (
    p_trip_id, v_uid, v_nick,
    p_source, left(private.clean_text(p_summary), 1000),
    p_itinerary_json,
    left(private.clean_text(p_conflict_tip), 1000),
    left(private.clean_text(p_weather_tip), 1000),
    nullif(left(private.clean_text(p_fallback_reason), 500), '')
  )
  returning * into v_row;

  return v_row;
end;
$$;

-- RPC 실행 권한 최소화 (authenticated 전용)
revoke all on function public.create_trip_with_host(text, text, date, date, text) from public, anon;
grant execute on function public.create_trip_with_host(text, text, date, date, text) to authenticated;

revoke all on function public.join_trip_by_code(text, text) from public, anon;
grant execute on function public.join_trip_by_code(text, text) to authenticated;

revoke all on function public.update_trip_settings(uuid, text, boolean) from public, anon;
grant execute on function public.update_trip_settings(uuid, text, boolean) to authenticated;

revoke all on function public.transition_place_status(uuid, text, integer) from public, anon;
grant execute on function public.transition_place_status(uuid, text, integer) to authenticated;

revoke all on function public.move_confirmed_place(uuid, integer, text) from public, anon;
grant execute on function public.move_confirmed_place(uuid, integer, text) to authenticated;

revoke all on function public.save_ai_recommendation(uuid, text, text, jsonb, text, text, text) from public, anon;
grant execute on function public.save_ai_recommendation(uuid, text, text, jsonb, text, text, text) to authenticated;

-- 5. Row Level Security (RLS) 정책

alter table public.profiles enable row level security;
alter table public.trips enable row level security;
alter table public.trip_invites enable row level security;
alter table public.trip_members enable row level security;
alter table public.places enable row level security;
alter table public.votes enable row level security;
alter table public.ai_recommendations enable row level security;

-- profiles: 본인만 조회/생성 (사후 닉네임 변경은 비정규화 불일치 방지를 위해 차단)
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select using (auth.uid() = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;

-- trips: 멤버 또는 공개 공유 방만 조회, 방장만 설정 수정
drop policy if exists "trips_select_readable" on public.trips;
create policy "trips_select_readable" on public.trips
  for select using (private.is_trip_readable(id));

drop policy if exists "trips_update_host" on public.trips;
create policy "trips_update_host" on public.trips
  for update using (private.is_trip_host(id)) with check (private.is_trip_host(id));

-- trip_invites: 방 멤버만 초대 코드 열람 가능 (비로그인·비멤버 열람 차단)
drop policy if exists "trip_invites_select_member" on public.trip_invites;
create policy "trip_invites_select_member" on public.trip_invites
  for select using (private.is_trip_member(trip_id));

-- trip_members: 열람 가능한 방의 멤버 목록 조회
drop policy if exists "trip_members_select_readable" on public.trip_members;
create policy "trip_members_select_readable" on public.trip_members
  for select using (private.is_trip_readable(trip_id));

-- places: 열람자 조회, 멤버 추가, 방장 수정, 방장 또는 본인(무투표 proposed) 삭제
drop policy if exists "places_select_readable" on public.places;
create policy "places_select_readable" on public.places
  for select using (private.is_trip_readable(trip_id));

drop policy if exists "places_insert_member_planning" on public.places;
create policy "places_insert_member_planning" on public.places
  for insert with check (
    private.is_trip_member(trip_id)
    and private.is_trip_planning(trip_id)
    and created_by = auth.uid()
  );

drop policy if exists "places_update_host_planning" on public.places;
create policy "places_update_host_planning" on public.places
  for update using (
    private.is_trip_host(trip_id)
    and private.is_trip_planning(trip_id)
  )
  with check (
    private.is_trip_host(trip_id)
    and private.is_trip_planning(trip_id)
  );

drop policy if exists "places_delete_policy" on public.places;
create policy "places_delete_policy" on public.places
  for delete using (
    private.is_trip_planning(trip_id)
    and (
      private.is_trip_host(trip_id)
      or (
        created_by = auth.uid()
        and status = 'proposed'
        and not exists (select 1 from public.votes v where v.place_id = places.id)
      )
    )
  );

-- votes: 열람자 조회, 멤버 + planning + proposed/voting 상태 장소만 본인 표 생성/수정/삭제
drop policy if exists "votes_select_readable" on public.votes;
create policy "votes_select_readable" on public.votes
  for select using (private.is_trip_readable(trip_id));

drop policy if exists "votes_insert_member_planning" on public.votes;
create policy "votes_insert_member_planning" on public.votes
  for insert with check (
    private.is_trip_member(trip_id)
    and private.is_trip_planning(trip_id)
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
    private.is_trip_member(trip_id)
    and private.is_trip_planning(trip_id)
    and user_id = auth.uid()
    and exists (
      select 1 from public.places p
      where p.id = place_id
        and p.trip_id = votes.trip_id
        and p.status in ('proposed', 'voting')
    )
  )
  with check (
    private.is_trip_member(trip_id)
    and private.is_trip_planning(trip_id)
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
    private.is_trip_member(trip_id)
    and private.is_trip_planning(trip_id)
    and user_id = auth.uid()
    and exists (
      select 1 from public.places p
      where p.id = place_id
        and p.trip_id = votes.trip_id
        and p.status in ('proposed', 'voting')
    )
  );

-- ai_recommendations: 열람자 조회만 허용, 쓰기는 save_ai_recommendation RPC로만 수행
drop policy if exists "ai_select_readable" on public.ai_recommendations;
create policy "ai_select_readable" on public.ai_recommendations
  for select using (private.is_trip_readable(trip_id));

drop policy if exists "ai_insert_member_planning" on public.ai_recommendations;

-- 5.1 최소 권한 테이블 GRANT (최신 Supabase 환경에서 anon/authenticated 테이블 권한 명시)
-- 비로그인(anon)은 공개 열람 테이블 SELECT만 가능하며 trip_invites/profiles 접근 자체를 차단한다.
grant usage on schema public to anon, authenticated;
grant select on public.trips, public.trip_members, public.places, public.votes, public.ai_recommendations to anon, authenticated;
grant select, insert on public.profiles to authenticated;
grant select on public.trip_invites to authenticated;
grant insert, delete on public.places to authenticated;
grant insert, update, delete on public.votes to authenticated;

-- 6. Supabase Realtime 활성화 (trip_invites 제외, 변경빈도 높은 3개 테이블만 FULL)

alter table public.trips replica identity full;
alter table public.places replica identity full;
alter table public.votes replica identity full;
alter table public.trip_members replica identity default;
alter table public.ai_recommendations replica identity default;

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
