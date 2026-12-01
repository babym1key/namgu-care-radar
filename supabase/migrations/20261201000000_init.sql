-- =====================================================================
-- 남구 돌봄 레이더: 데이터베이스 구조 + 접근 권한(Row Level Security)
-- ---------------------------------------------------------------------
-- Supabase 대시보드 > SQL Editor 에 이 파일 전체를 붙여넣고 Run 하면 됩니다.
-- 접근 통제는 모두 아래 RLS 정책이 담당합니다. 브라우저에 있는 anon 키로는
-- 이 정책이 허락한 행만 읽고 쓸 수 있습니다.
--
-- 역할(profiles.role)
--   officer  : 동 행정복지센터 공무원 — 모든 가구 정보 조회·관리
--   observer : 관찰자(통장·상인·배달원) — 담당 동 가구에 관찰 메모만 입력
--   pending  : 가입했지만 아직 공무원이 승인하지 않은 계정 — 아무 권한 없음
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. 테이블
-- ---------------------------------------------------------------------
create table public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  email        text,
  display_name text not null default '',
  affiliation  text not null default '',          -- 예: '대명3동 통장', '우유 배달'
  role         text not null default 'pending' check (role in ('officer','observer','pending')),
  dongs        text[] not null default '{}',       -- 관찰자 담당 동
  created_at   timestamptz not null default now()
);

create table public.households (
  id               uuid primary key default gen_random_uuid(),
  code             text not null unique,            -- 가명 코드 (예: NG-1001), AI 에는 이것만 보냄
  name             text not null,
  birth_year       int,
  gender           text,
  dong             text not null,
  address          text,
  phone            text,
  notes            text not null default '',
  status           text not null default 'none' check (status in ('none','visit_planned','visited','linked')),
  risk_score       int not null default 0,
  risk_level       text not null default 'stable' check (risk_level in ('high','caution','watch','stable')),
  risk_breakdown   jsonb not null default '[]',
  risk_updated_at  timestamptz,
  needs_rescore    boolean not null default true,   -- 새 관찰·데이터가 들어오면 true → 재계산 대상
  ai_recommendation jsonb,                          -- 최근 AI 추천 결과 캐시
  created_at       timestamptz not null default now()
);
create index on public.households (dong);
create index on public.households (risk_level);

-- 월별 전기·수도 사용량 (월은 그 달 1일로 저장)
create table public.usage_readings (
  household_id    uuid not null references public.households(id) on delete cascade,
  month           date not null,
  electricity_kwh numeric,
  water_m3        numeric,
  primary key (household_id, month)
);

-- 공과금 체납 현황 (항목별 최신 상태, 0개월 = 해소)
create table public.arrears (
  household_id uuid not null references public.households(id) on delete cascade,
  item         text not null,                       -- 전기/수도/가스/건강보험/통신
  months       int not null default 0,
  amount       int not null default 0,
  as_of        date not null default current_date,
  primary key (household_id, item)
);

-- 관찰 메모
create table public.observations (
  id             uuid primary key default gen_random_uuid(),
  household_id   uuid not null references public.households(id) on delete cascade,
  observer_id    uuid references auth.users(id) on delete set null default auth.uid(),
  observer_label text not null default '',
  checks         text[] not null default '{}',
  memo           text not null default '',
  signals        jsonb not null default '[]',
  severity       int not null default 0 check (severity between 0 and 3),
  summary        text not null default '',
  ai_source      text not null default 'rules',     -- 'gemini' 또는 'rules'
  created_at     timestamptz not null default now()
);
create index on public.observations (household_id, created_at desc);

-- 처리 이력 (방문 예정/완료, 서비스 연결, 위험 단계 변화 등)
create table public.household_events (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  type         text not null,  -- visit_planned, visit_done, service_linked, risk_up, risk_down, memo, edit
  note         text not null default '',
  payload      jsonb not null default '{}',
  actor_id     uuid references auth.users(id) on delete set null default auth.uid(),
  actor_name   text not null default '',
  created_at   timestamptz not null default now()
);
create index on public.household_events (created_at desc);
create index on public.household_events (household_id, created_at desc);

-- 복지 서비스 목록
create table public.welfare_services (
  id          text primary key,
  name        text not null,
  provider    text not null default '',
  category    text not null default '',
  target      text not null default '',
  eligibility text not null default '',
  support     text not null default '',
  contact     text not null default '',
  tags        text[] not null default '{}',
  min_age     int,
  active      boolean not null default true,
  updated_at  timestamptz not null default now()
);

-- CSV 업로드 기록
create table public.uploads (
  id            uuid primary key default gen_random_uuid(),
  kind          text not null,
  filename      text not null default '',
  total_rows    int not null default 0,
  ok_rows       int not null default 0,
  error_rows    int not null default 0,
  uploaded_by   uuid references auth.users(id) on delete set null default auth.uid(),
  uploader_name text not null default '',
  created_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 2. 권한 확인 함수 (security definer: RLS 를 거치지 않고 프로필만 확인)
-- ---------------------------------------------------------------------
create or replace function public.is_officer() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'officer');
$$;

-- 이 사용자가 해당 가구에 관찰 메모를 남길 수 있는가? (공무원 또는 담당 동 관찰자)
create or replace function public.can_observe(hid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from profiles p join households h on h.id = hid
    where p.id = auth.uid()
      and (p.role = 'officer' or (p.role = 'observer' and h.dong = any (p.dongs)))
  );
$$;

-- 관찰자용 가구 목록: 개인정보를 가린 최소 정보만 돌려줌
--   이름 → '김*온', 주소 → 길 이름까지만 ('대명로36길 일대')
create or replace function public.area_households()
returns table (id uuid, code text, masked_name text, dong text, area_hint text, last_observed_at timestamptz)
language sql stable security definer set search_path = public as $$
  select h.id, h.code,
         left(h.name, 1) || '*' || substr(regexp_replace(h.name, '\(.*\)', ''), 3, 1),
         h.dong,
         coalesce(substring(h.address from '([가-힣0-9]+(로|길)[0-9]*길?)'), h.dong) || ' 일대',
         (select max(o.created_at) from observations o where o.household_id = h.id)
  from households h join profiles p on p.id = auth.uid()
  where p.role = 'officer' or (p.role = 'observer' and h.dong = any (p.dongs))
  order by h.dong, h.code;
$$;

-- ---------------------------------------------------------------------
-- 3. 트리거
-- ---------------------------------------------------------------------
-- 회원가입하면 profiles 행 자동 생성 (처음엔 pending)
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, email, display_name, affiliation)
  values (new.id, new.email,
          coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1)),
          coalesce(new.raw_user_meta_data->>'affiliation', ''));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- 관찰 메모 입력 시: 작성자 표시를 프로필에서 채우고, 가구를 '재계산 필요'로 표시
create or replace function public.before_observation_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare p profiles;
begin
  if auth.uid() is not null then
    select * into p from profiles where id = auth.uid();
    new.observer_id := auth.uid();
    new.observer_label := coalesce(nullif(trim(p.display_name || ' ' || p.affiliation), ''), '관찰자');
  end if;
  update households set needs_rescore = true where id = new.household_id;
  return new;
end $$;
create trigger observation_before_insert before insert on public.observations
  for each row execute function public.before_observation_insert();

-- 이력 입력 시 작성자 이름 자동 채움
create or replace function public.fill_actor_name() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and coalesce(new.actor_name, '') = '' then
    select coalesce(nullif(trim(display_name || ' ' || affiliation), ''), email)
      into new.actor_name from profiles where id = auth.uid();
  end if;
  return new;
end $$;
create trigger events_fill_actor before insert on public.household_events
  for each row execute function public.fill_actor_name();

-- ---------------------------------------------------------------------
-- 4. Row Level Security 정책
-- ---------------------------------------------------------------------
alter table public.profiles         enable row level security;
alter table public.households       enable row level security;
alter table public.usage_readings   enable row level security;
alter table public.arrears          enable row level security;
alter table public.observations     enable row level security;
alter table public.household_events enable row level security;
alter table public.welfare_services enable row level security;
alter table public.uploads          enable row level security;

-- profiles: 본인 것은 읽기 가능, 공무원은 전체 읽기·수정 (역할 변경은 공무원만)
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_officer());
create policy profiles_update on public.profiles for update to authenticated
  using (public.is_officer()) with check (public.is_officer());

-- 공무원 전용 테이블: 공무원만 모든 작업 가능 (관찰자·미승인 계정은 0행)
create policy households_officer on public.households for all to authenticated
  using (public.is_officer()) with check (public.is_officer());
create policy readings_officer on public.usage_readings for all to authenticated
  using (public.is_officer()) with check (public.is_officer());
create policy arrears_officer on public.arrears for all to authenticated
  using (public.is_officer()) with check (public.is_officer());
create policy events_officer on public.household_events for all to authenticated
  using (public.is_officer()) with check (public.is_officer());
create policy services_officer on public.welfare_services for all to authenticated
  using (public.is_officer()) with check (public.is_officer());
create policy uploads_officer on public.uploads for all to authenticated
  using (public.is_officer()) with check (public.is_officer());

-- observations: 공무원은 전체, 관찰자는 담당 동 가구에 '입력'과 '본인 메모 읽기'만
create policy obs_officer on public.observations for all to authenticated
  using (public.is_officer()) with check (public.is_officer());
create policy obs_observer_insert on public.observations for insert to authenticated
  with check (public.can_observe(household_id));
create policy obs_observer_select_own on public.observations for select to authenticated
  using (observer_id = auth.uid());

-- 함수 실행 권한
revoke all on function public.area_households() from public, anon;
grant execute on function public.area_households() to authenticated;
grant execute on function public.is_officer() to authenticated;
grant execute on function public.can_observe(uuid) to authenticated;
