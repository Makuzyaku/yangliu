-- ============================================================
-- 洋流航圖 · Supabase 資料庫結構
-- 在 Supabase Dashboard → SQL Editor 貼上整份執行一次即可。
-- 之後再執行 seed.sql 匯入初始店家。
-- ============================================================

-- ---------- 工具函式 ----------

-- 店名比對用的「正規化鍵」：全形轉半形、轉小寫、去掉空白與標點
create or replace function public.name_key(t text)
returns text language sql immutable parallel safe as $$
  select lower(regexp_replace(normalize(coalesce(t, ''), NFKC), '[[:space:][:punct:]]+', '', 'g'))
$$;

-- 縣市統一用「台」
create or replace function public.norm_city(t text)
returns text language sql immutable parallel safe as $$
  select replace(trim(coalesce(t, '')), '臺', '台')
$$;

-- 縣市代碼（店家 id 前綴）
create or replace function public.city_code(p_city text)
returns text language sql immutable as $$
  select case public.norm_city(p_city)
    when '台北市' then 'tpe' when '新北市' then 'ntpc' when '基隆市' then 'kel'
    when '桃園市' then 'tyn' when '新竹市' then 'hsz' when '新竹縣' then 'hsq'
    when '苗栗縣' then 'mia' when '台中市' then 'txg' when '彰化縣' then 'cha'
    when '南投縣' then 'nan' when '雲林縣' then 'yun' when '嘉義市' then 'cyi'
    when '嘉義縣' then 'cyq' when '台南市' then 'tnn' when '高雄市' then 'khh'
    when '屏東縣' then 'pif' when '宜蘭縣' then 'ila' when '花蓮縣' then 'hua'
    when '台東縣' then 'ttt' when '澎湖縣' then 'phe' when '金門縣' then 'kin'
    when '連江縣' then 'lie' else 'tw' end
$$;

-- 安全地把 jsonb 轉成 text[]（不是陣列就回傳空陣列）
create or replace function public.jsonb_text_array(j jsonb)
returns text[] language sql immutable as $$
  select case when jsonb_typeof(j) = 'array'
    then coalesce((select array_agg(trim(x)) from jsonb_array_elements_text(j) x where trim(x) <> ''), '{}')
    else '{}'::text[] end
$$;

-- ---------- 資料表 ----------

create sequence if not exists public.shop_seq;

create table if not exists public.shops (
  id           text primary key,                 -- 一經產生永不更改（收藏與登陸紀錄靠它對應）
  city         text not null,
  district     text not null,
  name         text not null check (char_length(name) between 1 and 60),
  category     text not null check (category in ('meal','snack','cafe','dessert','culture','lifestyle','beauty')),
  tags         text[] not null default '{}',
  mrt          text[] not null default '{}',
  note         text not null default '',
  map_url      text not null default '',
  status       text not null default 'approved' check (status in ('approved','closed','hidden')),
  boost_count  integer not null default 0 check (boost_count >= 0),
  review_note  text,                              -- 管理員待確認事項（不會出現在前台）
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- 最後一道防重複：同縣市同區，正規化後店名相同就不能重複
create unique index if not exists shops_unique_name
  on public.shops (city, district, public.name_key(name));

create table if not exists public.submissions (
  id           bigint generated always as identity primary key,
  user_id      uuid references auth.users(id) on delete set null,
  user_email   text,
  city         text not null,
  district     text not null,
  name         text not null,
  category     text not null,
  tags         text[] not null default '{}',
  map_url      text not null,
  reason       text not null,
  source_url   text not null default '',
  status       text not null default 'pending' check (status in ('pending','approved','rejected')),
  admin_note   text not null default '',
  shop_id      text references public.shops(id) on delete set null,
  created_at   timestamptz not null default now(),
  reviewed_at  timestamptz
);
create index if not exists submissions_user_time on public.submissions (user_id, created_at desc);
create index if not exists submissions_status on public.submissions (status, created_at);

create table if not exists public.reports (
  id          bigint generated always as identity primary key,
  shop_id     text not null references public.shops(id) on delete cascade,
  kind        text not null check (kind in ('closed','wrong','other')),
  detail      text not null default '',
  user_id     uuid references auth.users(id) on delete set null,
  status      text not null default 'open' check (status in ('open','resolved','dismissed')),
  created_at  timestamptz not null default now()
);
create index if not exists reports_user_time on public.reports (user_id, created_at desc);

create table if not exists public.boosts (
  user_id     uuid not null references auth.users(id) on delete cascade,
  shop_id     text not null references public.shops(id) on delete cascade,
  day         date not null,
  created_at  timestamptz not null default now(),
  primary key (user_id, shop_id, day)
);
create index if not exists boosts_user_day on public.boosts (user_id, day);

create table if not exists public.admins (
  user_id  uuid primary key references auth.users(id) on delete cascade,
  email    text
);

create table if not exists public.banned_users (
  user_id     uuid primary key,
  reason      text not null default '',
  created_at  timestamptz not null default now()
);

-- ---------- 觸發器 ----------

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

drop trigger if exists shops_touch on public.shops;
create trigger shops_touch before update on public.shops
  for each row execute function public.touch_updated_at();

-- 投稿：每人 24 小時最多 3 筆（Edge Function 也會先擋，這裡是備援）
create or replace function public.limit_submissions()
returns trigger language plpgsql as $$
begin
  if new.user_id is not null and (
    select count(*) from public.submissions
    where user_id = new.user_id and created_at > now() - interval '24 hours') >= 3 then
    raise exception 'DAILY_LIMIT';
  end if;
  return new;
end $$;
drop trigger if exists submissions_limit on public.submissions;
create trigger submissions_limit before insert on public.submissions
  for each row execute function public.limit_submissions();

-- 回報：每人 24 小時最多 10 筆
create or replace function public.limit_reports()
returns trigger language plpgsql as $$
begin
  if new.user_id is not null and (
    select count(*) from public.reports
    where user_id = new.user_id and created_at > now() - interval '24 hours') >= 10 then
    raise exception 'DAILY_LIMIT';
  end if;
  return new;
end $$;
drop trigger if exists reports_limit on public.reports;
create trigger reports_limit before insert on public.reports
  for each row execute function public.limit_reports();

-- ---------- 權限判斷 ----------

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid())
$$;

-- ---------- 列層級安全（RLS） ----------

alter table public.shops        enable row level security;
alter table public.submissions  enable row level security;
alter table public.reports      enable row level security;
alter table public.boosts       enable row level security;
alter table public.admins       enable row level security;
alter table public.banned_users enable row level security;

drop policy if exists shops_read on public.shops;
create policy shops_read on public.shops for select to anon, authenticated
  using (status = 'approved' or public.is_admin());

drop policy if exists shops_admin_insert on public.shops;
create policy shops_admin_insert on public.shops for insert to authenticated
  with check (public.is_admin());
drop policy if exists shops_admin_update on public.shops;
create policy shops_admin_update on public.shops for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists shops_admin_delete on public.shops;
create policy shops_admin_delete on public.shops for delete to authenticated
  using (public.is_admin());

-- 投稿：前端「不能」直接新增（只能經過 Edge Function），只能看自己的投稿
drop policy if exists submissions_read on public.submissions;
create policy submissions_read on public.submissions for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
drop policy if exists submissions_admin_update on public.submissions;
create policy submissions_admin_update on public.submissions for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- 回報：只有管理員看得到、改得了
drop policy if exists reports_admin_read on public.reports;
create policy reports_admin_read on public.reports for select to authenticated
  using (public.is_admin());
drop policy if exists reports_admin_update on public.reports;
create policy reports_admin_update on public.reports for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- 封鎖名單：只有管理員
drop policy if exists banned_admin_all on public.banned_users;
create policy banned_admin_all on public.banned_users for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- boosts、admins：不開任何政策 → 前端完全無法直接讀寫

-- ---------- 公開檢視表（前台與每日快照都讀這個） ----------

create or replace view public.shops_public with (security_invoker = true) as
  select id, city, district, name, category, tags, mrt, note,
         map_url as "mapUrl", status, boost_count
  from public.shops
  where status = 'approved';

grant select on public.shops_public to anon, authenticated;

-- ---------- 函式（RPC） ----------

-- 產生新店家 id，例如 tpe-0129
create or replace function public.new_shop_id(p_city text)
returns text language plpgsql security definer set search_path = public as $$
declare v text;
begin
  loop
    v := public.city_code(p_city) || '-' || lpad(nextval('public.shop_seq')::text, 4, '0');
    exit when not exists (select 1 from public.shops where id = v);
  end loop;
  return v;
end $$;

-- 推一把 🌊：同一身分、同一間店、同一天只算一次；每身分每天最多 30 次
create or replace function public.boost_shop(p_shop_id text)
returns integer language plpgsql security definer set search_path = public as $$
declare
  uid   uuid := auth.uid();
  today date := (now() at time zone 'Asia/Taipei')::date;
  n     integer;
begin
  if uid is null then raise exception 'NOT_SIGNED_IN'; end if;
  if not exists (select 1 from public.shops where id = p_shop_id and status = 'approved') then
    raise exception 'NO_SHOP';
  end if;
  select count(*) into n from public.boosts where user_id = uid and day = today;
  if n >= 30 then raise exception 'DAILY_LIMIT'; end if;

  insert into public.boosts (user_id, shop_id, day) values (uid, p_shop_id, today)
  on conflict do nothing;
  if not found then raise exception 'ALREADY_BOOSTED'; end if;

  update public.shops set boost_count = boost_count + 1
  where id = p_shop_id returning boost_count into n;
  return n;
end $$;

-- 找重複（已上架店家或審核中的投稿）
create or replace function public.find_duplicate(p_city text, p_district text, p_name text)
returns table (source text, ref text, name text, status text)
language sql stable security definer set search_path = public as $$
  select 'shop', s.id, s.name, s.status from public.shops s
   where s.city = public.norm_city(p_city) and s.district = trim(p_district)
     and public.name_key(s.name) = public.name_key(p_name)
  union all
  select 'pending', sb.id::text, sb.name, sb.status from public.submissions sb
   where sb.status = 'pending' and sb.city = public.norm_city(p_city) and sb.district = trim(p_district)
     and public.name_key(sb.name) = public.name_key(p_name)
$$;

-- 核准投稿 → 上架（管理員可在核准前修改欄位）
create or replace function public.approve_submission(
  p_id bigint, p_name text, p_district text, p_category text,
  p_tags text[], p_note text, p_map_url text)
returns text language plpgsql security definer set search_path = public as $$
declare s public.submissions; new_id text;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  select * into s from public.submissions where id = p_id and status = 'pending' for update;
  if not found then raise exception 'NOT_PENDING'; end if;

  new_id := public.new_shop_id(s.city);
  begin
    insert into public.shops (id, city, district, name, category, tags, note, map_url, status)
    values (new_id, s.city, coalesce(nullif(trim(p_district), ''), s.district),
            coalesce(nullif(trim(p_name), ''), s.name), coalesce(nullif(p_category, ''), s.category),
            coalesce(p_tags, s.tags), coalesce(p_note, ''), coalesce(nullif(trim(p_map_url), ''), s.map_url),
            'approved');
  exception when unique_violation then
    raise exception 'DUPLICATE';
  end;

  update public.submissions set status = 'approved', shop_id = new_id, reviewed_at = now()
  where id = p_id;
  return new_id;
end $$;

-- 退回投稿（可選擇同時封鎖投稿者）
create or replace function public.reject_submission(p_id bigint, p_note text, p_ban boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  update public.submissions set status = 'rejected', admin_note = coalesce(p_note, ''), reviewed_at = now()
  where id = p_id and status = 'pending' returning user_id into uid;
  if not found then raise exception 'NOT_PENDING'; end if;
  if p_ban and uid is not null then
    insert into public.banned_users (user_id, reason) values (uid, coalesce(p_note, ''))
    on conflict (user_id) do update set reason = excluded.reason;
  end if;
end $$;

-- JSON 批次匯入：自動略過重複，回傳 {inserted, skipped:[{name, reason}]}
create or replace function public.import_shops(p_items jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  it jsonb; v_id text; v_city text; v_district text; v_name text; v_cat text;
  ins integer := 0; skipped jsonb := '[]'::jsonb;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if jsonb_typeof(p_items) <> 'array' then raise exception 'BAD_INPUT'; end if;

  for it in select * from jsonb_array_elements(p_items) loop
    v_city     := public.norm_city(it->>'city');
    v_district := trim(coalesce(it->>'district', ''));
    v_name     := trim(coalesce(it->>'name', ''));
    v_cat      := trim(coalesce(it->>'category', ''));
    v_cat := case v_cat
      when '正餐' then 'meal' when '小吃' then 'snack' when '咖啡廳' then 'cafe'
      when '甜點飲品' then 'dessert' when '書店文創' then 'culture'
      when '生活選物' then 'lifestyle' when '美髮養生' then 'beauty' else v_cat end;

    if v_city = '' or v_district = '' or v_name = '' or char_length(v_name) > 60
       or v_cat not in ('meal','snack','cafe','dessert','culture','lifestyle','beauty') then
      skipped := skipped || jsonb_build_object('name', v_name, 'reason', '欄位不完整或類型錯誤');
      continue;
    end if;
    if exists (select 1 from public.shops where city = v_city and district = v_district
               and public.name_key(name) = public.name_key(v_name)) then
      skipped := skipped || jsonb_build_object('name', v_name, 'reason', '已存在');
      continue;
    end if;

    v_id := nullif(trim(coalesce(it->>'id', '')), '');
    if v_id is null or exists (select 1 from public.shops where id = v_id) then
      v_id := public.new_shop_id(v_city);
    end if;

    insert into public.shops (id, city, district, name, category, tags, mrt, note, map_url, status)
    values (v_id, v_city, v_district, v_name, v_cat,
            public.jsonb_text_array(it->'tags'), public.jsonb_text_array(it->'mrt'),
            coalesce(it->>'note', ''), coalesce(it->>'mapUrl', it->>'map_url', ''), 'approved');
    ins := ins + 1;
  end loop;

  return jsonb_build_object('inserted', ins, 'skipped', skipped);
end $$;

-- ---------- 函式執行權限 ----------

revoke execute on function public.new_shop_id(text) from public, anon, authenticated;
revoke execute on function public.find_duplicate(text, text, text) from public, anon, authenticated;
grant  execute on function public.find_duplicate(text, text, text) to service_role;

revoke execute on function public.boost_shop(text) from public, anon;
grant  execute on function public.boost_shop(text) to authenticated;

revoke execute on function public.approve_submission(bigint, text, text, text, text[], text, text) from public, anon;
grant  execute on function public.approve_submission(bigint, text, text, text, text[], text, text) to authenticated;
revoke execute on function public.reject_submission(bigint, text, boolean) from public, anon;
grant  execute on function public.reject_submission(bigint, text, boolean) to authenticated;
revoke execute on function public.import_shops(jsonb) from public, anon;
grant  execute on function public.import_shops(jsonb) to authenticated;

grant execute on function public.is_admin() to anon, authenticated;

-- ============================================================
-- 第一批功能升級（與 migrations/002_upgrade.sql 相同）
-- ============================================================

-- ---------- 1. 佐證連結分級 ----------
alter table public.submissions
  add column if not exists source_level text not null default ''
  check (source_level in ('', 'trusted', 'unknown'));

-- ---------- 2. 意見箱 ----------
create table if not exists public.feedback (
  id           bigint generated always as identity primary key,
  category     text not null check (category in ('feature', 'data', 'collab')),
  message      text not null check (char_length(message) between 10 and 500),
  contact      text not null default '' check (char_length(contact) <= 100),
  status       text not null default 'new' check (status in ('new', 'read', 'spam')),
  flagged      text not null default '',       -- 自動標記原因（例如用語不當）
  source_hash  text not null default '',       -- IP 的雜湊值（不保存原始 IP）
  device_id    text not null default '',       -- 前端產生的隨機裝置代碼
  user_agent   text not null default '',
  created_at   timestamptz not null default now()
);
create index if not exists feedback_source_time on public.feedback (source_hash, created_at desc);
create index if not exists feedback_device_time on public.feedback (device_id, created_at desc);
create index if not exists feedback_status_time on public.feedback (status, created_at desc);

-- 冷卻備援：同一 IP 或同一裝置 10 分鐘內只能 1 則（Edge Function 也會先擋）
create or replace function public.limit_feedback()
returns trigger language plpgsql as $$
begin
  if (new.source_hash <> '' and exists (
        select 1 from public.feedback
        where source_hash = new.source_hash and created_at > now() - interval '10 minutes'))
     or (new.device_id <> '' and exists (
        select 1 from public.feedback
        where device_id = new.device_id and created_at > now() - interval '10 minutes')) then
    raise exception 'COOLDOWN';
  end if;
  return new;
end $$;
drop trigger if exists feedback_limit on public.feedback;
create trigger feedback_limit before insert on public.feedback
  for each row execute function public.limit_feedback();

alter table public.feedback enable row level security;

-- 訪客「沒有」任何新增政策 → 只能經過 Edge Function（service_role）寫入
drop policy if exists feedback_admin_read on public.feedback;
create policy feedback_admin_read on public.feedback for select to authenticated
  using (public.is_admin());
drop policy if exists feedback_admin_update on public.feedback;
create policy feedback_admin_update on public.feedback for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists feedback_admin_delete on public.feedback;
create policy feedback_admin_delete on public.feedback for delete to authenticated
  using (public.is_admin());

-- ---------- 3. 完整 GRANT 權限 ----------
-- 原則：表格層級只開「需要的動作」，實際能碰哪些資料列由 RLS 決定。
-- anon＝未登入訪客；authenticated＝已登入（含匿名身分與管理員）；service_role＝Edge Function。

grant usage on schema public to anon, authenticated, service_role;

-- shops：所有人可讀（RLS 只給 approved）；寫入權限給 authenticated，但 RLS 只允許管理員
revoke all on table public.shops from anon, authenticated;
grant select on table public.shops to anon, authenticated;
grant insert, update, delete on table public.shops to authenticated;
grant all on table public.shops to service_role;

-- shops_public：前台與每日快照讀取的公開檢視表
revoke all on table public.shops_public from anon, authenticated;
grant select on table public.shops_public to anon, authenticated, service_role;

-- submissions：前端不能新增；登入者可讀自己的、管理員可讀寫全部
revoke all on table public.submissions from anon, authenticated;
grant select, update on table public.submissions to authenticated;
grant all on table public.submissions to service_role;

-- reports：前端不能新增；只有管理員可讀寫
revoke all on table public.reports from anon, authenticated;
grant select, update on table public.reports to authenticated;
grant all on table public.reports to service_role;

-- feedback：前端不能新增；只有管理員可讀、改、刪
revoke all on table public.feedback from anon, authenticated;
grant select, update, delete on table public.feedback to authenticated;
grant all on table public.feedback to service_role;

-- banned_users：只有管理員（由 RLS 判斷）
revoke all on table public.banned_users from anon, authenticated;
grant select, insert, update, delete on table public.banned_users to authenticated;
grant all on table public.banned_users to service_role;

-- boosts、admins：前端完全不能碰（推一把只能透過 boost_shop 函式）
revoke all on table public.boosts from anon, authenticated;
grant all on table public.boosts to service_role;
revoke all on table public.admins from anon, authenticated;
grant all on table public.admins to service_role;

-- 序列：只給 service_role（新增店家的編號由 security definer 函式產生）
revoke all on all sequences in schema public from anon, authenticated;
grant usage, select on all sequences in schema public to service_role;

-- 函式
grant execute on function public.is_admin() to anon, authenticated, service_role;

revoke execute on function public.new_shop_id(text) from public, anon, authenticated;
grant  execute on function public.new_shop_id(text) to service_role;

revoke execute on function public.find_duplicate(text, text, text) from public, anon, authenticated;
grant  execute on function public.find_duplicate(text, text, text) to service_role;

revoke execute on function public.boost_shop(text) from public, anon;
grant  execute on function public.boost_shop(text) to authenticated, service_role;

revoke execute on function public.approve_submission(bigint, text, text, text, text[], text, text) from public, anon;
grant  execute on function public.approve_submission(bigint, text, text, text, text[], text, text) to authenticated, service_role;

revoke execute on function public.reject_submission(bigint, text, boolean) from public, anon;
grant  execute on function public.reject_submission(bigint, text, boolean) to authenticated, service_role;

revoke execute on function public.import_shops(jsonb) from public, anon;
grant  execute on function public.import_shops(jsonb) to authenticated, service_role;

-- 觸發器函式不需要給任何角色直接呼叫
revoke execute on function public.limit_submissions() from public, anon, authenticated;
revoke execute on function public.limit_reports() from public, anon, authenticated;
revoke execute on function public.limit_feedback() from public, anon, authenticated;
revoke execute on function public.touch_updated_at() from public, anon, authenticated;

-- 讓 API 立即讀到新的資料表與欄位
notify pgrst, 'reload schema';
