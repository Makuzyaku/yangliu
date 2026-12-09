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

-- 全新安裝時先刪除再建立（重複執行也不會因為後面新增的欄位而出錯；權限在檔案後段會重新授予）
drop view if exists public.shops_public;
create view public.shops_public with (security_invoker = true) as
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

-- ============================================================
-- 第二批升級（與 migrations/003_upgrade.sql 相同）
-- ============================================================

-- ---------- 1. 類型與標籤清單 ----------

create or replace function public.preset_category_ids()
returns text[] language sql immutable parallel safe as $$
  select array['meal','snack','cafe','dessert','bakery','bistro','latenight',
               'bookstore','culture','lifestyle','oldhouse','arts','beauty']
$$;

create or replace function public.preset_tags()
returns text[] language sql immutable parallel safe as $$
  select array['有貓','有狗','寵物友善','不限時','有插座','一人友善','深夜營業','素食友善',
               '早餐','復古裝潢','銅板價','氣氛安靜','老闆親切','親子友善']
$$;

-- 中文名稱或舊名稱 → 類型 id；不認得的視為自訂類型，原樣保留
create or replace function public.category_id(t text)
returns text language sql immutable parallel safe as $$
  select case trim(coalesce(t, ''))
    when '正餐' then 'meal' when '小吃' then 'snack' when '咖啡廳' then 'cafe'
    when '甜點飲品' then 'dessert' when '甜點' then 'dessert'
    when '烘焙麵包' then 'bakery' when '甜點烘焙' then 'bakery'
    when '餐酒館' then 'bistro' when '深夜食堂' then 'latenight' when '獨立書店' then 'bookstore'
    when '文創小店' then 'culture' when '書店文創' then 'culture'
    when '選物店' then 'lifestyle' when '生活選物' then 'lifestyle'
    when '老屋空間' then 'oldhouse' when '藝文展演' then 'arts' when '美髮養生' then 'beauty'
    else trim(coalesce(t, '')) end
$$;

-- 類型陣列是否合法：1～3 個；每個是預設 id、'other'，或 2～10 字的自訂類型
create or replace function public.valid_categories(c text[])
returns boolean language sql immutable parallel safe as $$
  select c is not null and cardinality(c) between 1 and 3
     and not exists (
       select 1 from unnest(c) x
       where not (x = any(public.preset_category_ids()) or x = 'other' or char_length(x) between 2 and 10))
$$;

-- ---------- 2. 多類型欄位與遷移 ----------

alter table public.shops add column if not exists categories text[] not null default '{}';
alter table public.shops alter column category set default 'other';
update public.shops set categories = array[category] where cardinality(categories) = 0;

alter table public.shops drop constraint if exists shops_category_check;
alter table public.shops drop constraint if exists shops_category_valid;
alter table public.shops add constraint shops_category_valid
  check (category = any(public.preset_category_ids()) or category = 'other');
alter table public.shops drop constraint if exists shops_categories_valid;
alter table public.shops add constraint shops_categories_valid check (public.valid_categories(categories));

alter table public.submissions add column if not exists categories text[] not null default '{}';
update public.submissions set categories = array[category]
 where cardinality(categories) = 0 and coalesce(category, '') <> '';

-- 讓 category（主要類型）永遠跟 categories 同步：
--   · 只給 category（舊版程式）→ 自動補成 categories
--   · 只改 category → 把它移到 categories 第一個
--   · category ＝ categories 中第一個預設類型；全是自訂類型時為 'other'
create or replace function public.sync_shop_categories()
returns trigger language plpgsql as $$
begin
  if new.categories is null or cardinality(new.categories) = 0 then
    new.categories := array[coalesce(nullif(new.category, ''), 'other')];
  elsif tg_op = 'UPDATE' and new.category is distinct from old.category
        and new.categories is not distinct from old.categories then
    new.categories := (array_prepend(new.category, array_remove(new.categories, new.category)))[1:3];
  end if;
  new.categories := (
    select array_agg(x order by o) from (
      select trim(c) as x, min(ord) as o
      from unnest(new.categories) with ordinality u(c, ord)
      where trim(c) <> '' and trim(c) <> 'other'
      group by trim(c)) t);
  if new.categories is null then new.categories := array['other']; end if;
  new.category := coalesce(
    (select c from unnest(new.categories) with ordinality u(c, ord)
      where c = any(public.preset_category_ids()) order by ord limit 1),
    'other');
  return new;
end $$;

drop trigger if exists shops_sync_categories on public.shops;
create trigger shops_sync_categories before insert or update on public.shops
  for each row execute function public.sync_shop_categories();


-- ---------- 3. 舊標籤更名（可重複執行：第二次不會有符合的資料） ----------

update public.shops set tags = array_replace(tags, '素食', '素食友善') where '素食' = any(tags);
update public.shops set tags = array_replace(tags, '深夜', '深夜營業') where '深夜' = any(tags);
update public.shops
   set categories = (array_prepend('bookstore', array_remove(categories, 'bookstore')))[1:3],
       tags = array_remove(tags, '獨立書店')
 where '獨立書店' = any(tags);

update public.submissions set tags = array_replace(tags, '素食', '素食友善') where '素食' = any(tags);
update public.submissions set tags = array_replace(tags, '深夜', '深夜營業') where '深夜' = any(tags);
update public.submissions
   set categories = (array_prepend('bookstore', array_remove(categories, 'bookstore')))[1:3],
       tags = array_remove(tags, '獨立書店')
 where '獨立書店' = any(tags);

-- 公開檢視表：在最後面加上 categories（原有欄位順序不變，每日快照與舊版前台都不受影響）
create or replace view public.shops_public with (security_invoker = true) as
  select id, city, district, name, category, tags, mrt, note,
         map_url as "mapUrl", status, boost_count, categories
  from public.shops
  where status = 'approved';

-- ---------- 4. 群眾免審補標籤紀錄 ----------

create table if not exists public.shop_tag_logs (
  id          bigint generated always as identity primary key,
  shop_id     text not null references public.shops(id) on delete cascade,
  tag         text not null,
  ip_hash     text not null default '',
  device_id   text not null default '',
  reverted    boolean not null default false,
  reverted_at timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists shop_tag_logs_time on public.shop_tag_logs (created_at desc);
create index if not exists shop_tag_logs_ip_time on public.shop_tag_logs (ip_hash, created_at desc);
create index if not exists shop_tag_logs_device_time on public.shop_tag_logs (device_id, created_at desc);

-- ---------- 5. 自訂標籤待審 ----------

create table if not exists public.tag_suggestions (
  id          bigint generated always as identity primary key,
  shop_id     text not null references public.shops(id) on delete cascade,
  tag         text not null check (char_length(tag) between 2 and 12),
  ip_hash     text not null default '',
  device_id   text not null default '',
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at  timestamptz not null default now(),
  reviewed_at timestamptz
);
create index if not exists tag_suggestions_status_time on public.tag_suggestions (status, created_at);
create index if not exists tag_suggestions_ip_time on public.tag_suggestions (ip_hash, created_at desc);
create index if not exists tag_suggestions_device_time on public.tag_suggestions (device_id, created_at desc);

alter table public.shop_tag_logs   enable row level security;
alter table public.tag_suggestions enable row level security;

-- 兩張表都只有管理員能讀、改、刪；新增只能經過 Edge Function（service_role）
drop policy if exists tag_logs_admin_read on public.shop_tag_logs;
create policy tag_logs_admin_read on public.shop_tag_logs for select to authenticated using (public.is_admin());
drop policy if exists tag_logs_admin_update on public.shop_tag_logs;
create policy tag_logs_admin_update on public.shop_tag_logs for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists tag_logs_admin_delete on public.shop_tag_logs;
create policy tag_logs_admin_delete on public.shop_tag_logs for delete to authenticated using (public.is_admin());

drop policy if exists tag_sugg_admin_read on public.tag_suggestions;
create policy tag_sugg_admin_read on public.tag_suggestions for select to authenticated using (public.is_admin());
drop policy if exists tag_sugg_admin_update on public.tag_suggestions;
create policy tag_sugg_admin_update on public.tag_suggestions for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists tag_sugg_admin_delete on public.tag_suggestions;
create policy tag_sugg_admin_delete on public.tag_suggestions for delete to authenticated using (public.is_admin());

-- ---------- 6. 函式 ----------

-- 訪客補上預設標籤（只給 service_role）：白名單、不可重複、同一 IP 或裝置 24 小時最多 5 個
create or replace function public.add_crowd_tag(p_shop_id text, p_tag text, p_ip_hash text, p_device_id text)
returns text[] language plpgsql security definer set search_path = public as $$
declare cur text[]; n integer;
begin
  if not (p_tag = any(public.preset_tags())) then raise exception 'INVALID_TAG'; end if;
  select tags into cur from public.shops where id = p_shop_id and status = 'approved' for update;
  if not found then raise exception 'NO_SHOP'; end if;
  if p_tag = any(cur) then raise exception 'ALREADY_TAGGED'; end if;
  select count(*) into n from public.shop_tag_logs
   where created_at > now() - interval '24 hours'
     and ((coalesce(p_ip_hash, '') <> '' and ip_hash = p_ip_hash)
       or (coalesce(p_device_id, '') <> '' and device_id = p_device_id));
  if n >= 5 then raise exception 'DAILY_LIMIT'; end if;

  update public.shops set tags = array_append(tags, p_tag) where id = p_shop_id returning tags into cur;
  insert into public.shop_tag_logs (shop_id, tag, ip_hash, device_id)
  values (p_shop_id, p_tag, coalesce(p_ip_hash, ''), coalesce(p_device_id, ''));
  return cur;
end $$;

-- 訪客建議自訂標籤（只給 service_role）：同店同標籤待審中不重複；同一來源 24 小時最多 10 則
create or replace function public.suggest_tag(p_shop_id text, p_tag text, p_ip_hash text, p_device_id text)
returns text language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not exists (select 1 from public.shops where id = p_shop_id and status = 'approved') then
    raise exception 'NO_SHOP';
  end if;
  if exists (select 1 from public.tag_suggestions
             where shop_id = p_shop_id and status = 'pending'
               and public.name_key(tag) = public.name_key(p_tag)) then
    return 'already';
  end if;
  select count(*) into n from public.tag_suggestions
   where created_at > now() - interval '24 hours'
     and ((coalesce(p_ip_hash, '') <> '' and ip_hash = p_ip_hash)
       or (coalesce(p_device_id, '') <> '' and device_id = p_device_id));
  if n >= 10 then raise exception 'DAILY_LIMIT'; end if;
  insert into public.tag_suggestions (shop_id, tag, ip_hash, device_id)
  values (p_shop_id, trim(p_tag), coalesce(p_ip_hash, ''), coalesce(p_device_id, ''));
  return 'created';
end $$;

-- 管理員：撤銷一筆群眾補標籤（從店家標籤中移除）
create or replace function public.revert_crowd_tag(p_log_id bigint)
returns text[] language plpgsql security definer set search_path = public as $$
declare l public.shop_tag_logs; cur text[];
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  select * into l from public.shop_tag_logs where id = p_log_id for update;
  if not found or l.reverted then raise exception 'NOT_ACTIVE'; end if;
  update public.shops set tags = array_remove(tags, l.tag) where id = l.shop_id returning tags into cur;
  update public.shop_tag_logs set reverted = true, reverted_at = now() where id = p_log_id;
  return cur;
end $$;

-- 管理員：核准自訂標籤（可先修改文字），自動寫入該店家
create or replace function public.approve_tag_suggestion(p_id bigint, p_tag text default null)
returns text[] language plpgsql security definer set search_path = public as $$
declare s public.tag_suggestions; t text; cur text[];
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  select * into s from public.tag_suggestions where id = p_id and status = 'pending' for update;
  if not found then raise exception 'NOT_PENDING'; end if;
  t := coalesce(nullif(trim(p_tag), ''), s.tag);
  if char_length(t) not between 1 and 20 then raise exception 'INVALID_TAG'; end if;
  update public.shops set tags = case when t = any(tags) then tags else array_append(tags, t) end
   where id = s.shop_id returning tags into cur;
  update public.tag_suggestions set status = 'approved', tag = left(t, 12), reviewed_at = now() where id = p_id;
  return cur;
end $$;

create or replace function public.reject_tag_suggestion(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  update public.tag_suggestions set status = 'rejected', reviewed_at = now()
   where id = p_id and status = 'pending';
  if not found then raise exception 'NOT_PENDING'; end if;
end $$;

-- 核准投稿：改為多類型（舊版單一類型的函式一併移除）
drop function if exists public.approve_submission(bigint, text, text, text, text[], text, text);
create or replace function public.approve_submission(
  p_id bigint, p_name text, p_district text, p_categories text[],
  p_tags text[], p_note text, p_map_url text)
returns text language plpgsql security definer set search_path = public as $$
declare s public.submissions; new_id text; cats text[];
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  select * into s from public.submissions where id = p_id and status = 'pending' for update;
  if not found then raise exception 'NOT_PENDING'; end if;

  cats := coalesce(nullif(p_categories, '{}'), nullif(s.categories, '{}'), array[s.category]);
  cats := (select array_agg(public.category_id(c)) from unnest(cats) c);
  if not public.valid_categories(cats) then raise exception 'INVALID_CATEGORY'; end if;

  new_id := public.new_shop_id(s.city);
  begin
    insert into public.shops (id, city, district, name, categories, tags, note, map_url, status)
    values (new_id, s.city, coalesce(nullif(trim(p_district), ''), s.district),
            coalesce(nullif(trim(p_name), ''), s.name), cats,
            coalesce(p_tags, s.tags), coalesce(p_note, ''), coalesce(nullif(trim(p_map_url), ''), s.map_url),
            'approved');
  exception when unique_violation then
    raise exception 'DUPLICATE';
  end;

  update public.submissions set status = 'approved', shop_id = new_id, reviewed_at = now() where id = p_id;
  return new_id;
end $$;

-- 批次匯入：支援 categories 陣列（中文名稱或 id 皆可）與舊的 category 欄位
create or replace function public.import_shops(p_items jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  it jsonb; v_id text; v_city text; v_district text; v_name text; v_cats text[];
  ins integer := 0; skipped jsonb := '[]'::jsonb;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if jsonb_typeof(p_items) <> 'array' then raise exception 'BAD_INPUT'; end if;

  for it in select * from jsonb_array_elements(p_items) loop
    v_city     := public.norm_city(it->>'city');
    v_district := trim(coalesce(it->>'district', ''));
    v_name     := trim(coalesce(it->>'name', ''));
    v_cats     := public.jsonb_text_array(it->'categories');
    if cardinality(v_cats) = 0 and coalesce(it->>'category', '') <> '' then v_cats := array[it->>'category']; end if;
    v_cats := (select array_agg(public.category_id(c)) from unnest(v_cats) c);

    if v_city = '' or v_district = '' or v_name = '' or char_length(v_name) > 60
       or v_cats is null or not public.valid_categories(v_cats) then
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

    insert into public.shops (id, city, district, name, categories, tags, mrt, note, map_url, status)
    values (v_id, v_city, v_district, v_name, v_cats,
            public.jsonb_text_array(it->'tags'), public.jsonb_text_array(it->'mrt'),
            coalesce(it->>'note', ''), coalesce(it->>'mapUrl', it->>'map_url', ''), 'approved');
    ins := ins + 1;
  end loop;

  return jsonb_build_object('inserted', ins, 'skipped', skipped);
end $$;

-- ---------- 7. 完整 GRANT 權限 ----------
-- 原則：表格層級只開「需要的動作」，能碰哪些資料列由 RLS 決定。
-- anon＝未登入訪客；authenticated＝已登入（含匿名身分與管理員）；service_role＝Edge Function。

grant usage on schema public to anon, authenticated, service_role;

revoke all on table public.shops from anon, authenticated;
grant select on table public.shops to anon, authenticated;
grant insert, update, delete on table public.shops to authenticated;
grant all on table public.shops to service_role;

revoke all on table public.shops_public from anon, authenticated;
grant select on table public.shops_public to anon, authenticated, service_role;

revoke all on table public.submissions from anon, authenticated;
grant select, update on table public.submissions to authenticated;
grant all on table public.submissions to service_role;

revoke all on table public.reports from anon, authenticated;
grant select, update on table public.reports to authenticated;
grant all on table public.reports to service_role;

revoke all on table public.feedback from anon, authenticated;
grant select, update, delete on table public.feedback to authenticated;
grant all on table public.feedback to service_role;

revoke all on table public.shop_tag_logs from anon, authenticated;
grant select, update, delete on table public.shop_tag_logs to authenticated;
grant all on table public.shop_tag_logs to service_role;

revoke all on table public.tag_suggestions from anon, authenticated;
grant select, update, delete on table public.tag_suggestions to authenticated;
grant all on table public.tag_suggestions to service_role;

revoke all on table public.banned_users from anon, authenticated;
grant select, insert, update, delete on table public.banned_users to authenticated;
grant all on table public.banned_users to service_role;

revoke all on table public.boosts from anon, authenticated;
grant all on table public.boosts to service_role;
revoke all on table public.admins from anon, authenticated;
grant all on table public.admins to service_role;

revoke all on all sequences in schema public from anon, authenticated;
grant usage, select on all sequences in schema public to service_role;

-- 清單與驗證函式：資料表限制條件會用到，開放給所有角色
grant execute on function public.preset_category_ids() to anon, authenticated, service_role;
grant execute on function public.preset_tags() to anon, authenticated, service_role;
grant execute on function public.category_id(text) to anon, authenticated, service_role;
grant execute on function public.valid_categories(text[]) to anon, authenticated, service_role;
grant execute on function public.is_admin() to anon, authenticated, service_role;

-- 只給 Edge Function
revoke execute on function public.add_crowd_tag(text, text, text, text) from public, anon, authenticated;
grant  execute on function public.add_crowd_tag(text, text, text, text) to service_role;
revoke execute on function public.suggest_tag(text, text, text, text) from public, anon, authenticated;
grant  execute on function public.suggest_tag(text, text, text, text) to service_role;
revoke execute on function public.new_shop_id(text) from public, anon, authenticated;
grant  execute on function public.new_shop_id(text) to service_role;
revoke execute on function public.find_duplicate(text, text, text) from public, anon, authenticated;
grant  execute on function public.find_duplicate(text, text, text) to service_role;

-- 登入者可呼叫（函式內再檢查管理員身分）
revoke execute on function public.boost_shop(text) from public, anon;
grant  execute on function public.boost_shop(text) to authenticated, service_role;
revoke execute on function public.approve_submission(bigint, text, text, text[], text[], text, text) from public, anon;
grant  execute on function public.approve_submission(bigint, text, text, text[], text[], text, text) to authenticated, service_role;
revoke execute on function public.reject_submission(bigint, text, boolean) from public, anon;
grant  execute on function public.reject_submission(bigint, text, boolean) to authenticated, service_role;
revoke execute on function public.import_shops(jsonb) from public, anon;
grant  execute on function public.import_shops(jsonb) to authenticated, service_role;
revoke execute on function public.revert_crowd_tag(bigint) from public, anon;
grant  execute on function public.revert_crowd_tag(bigint) to authenticated, service_role;
revoke execute on function public.approve_tag_suggestion(bigint, text) from public, anon;
grant  execute on function public.approve_tag_suggestion(bigint, text) to authenticated, service_role;
revoke execute on function public.reject_tag_suggestion(bigint) from public, anon;
grant  execute on function public.reject_tag_suggestion(bigint) to authenticated, service_role;

-- 觸發器函式不需要給任何角色直接呼叫
revoke execute on function public.sync_shop_categories() from public, anon, authenticated;
revoke execute on function public.limit_submissions() from public, anon, authenticated;
revoke execute on function public.limit_reports() from public, anon, authenticated;
revoke execute on function public.limit_feedback() from public, anon, authenticated;
revoke execute on function public.touch_updated_at() from public, anon, authenticated;

notify pgrst, 'reload schema';

-- ============================================================
-- 第三批升級（與 migrations/004_upgrade.sql 相同）
-- ============================================================

-- ---------- 1. 投稿人確認不是同一間店 ----------
alter table public.submissions add column if not exists dup_ack boolean not null default false;
alter table public.submissions add column if not exists dup_shop_id text;

-- ---------- 2. 合併核准 ----------
-- p_ids：同一組的所有待審投稿 id；只會新增 1 間店家，並把整組投稿都標記為已核准
create or replace function public.approve_submission_group(
  p_ids bigint[], p_name text, p_district text, p_categories text[],
  p_tags text[], p_note text, p_map_url text)
returns text language plpgsql security definer set search_path = public as $$
declare
  first_sub public.submissions;
  n_found integer;
  n_city integer;
  new_id text;
  cats text[];
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if p_ids is null or cardinality(p_ids) = 0 then raise exception 'BAD_INPUT'; end if;

  -- 鎖住整組，確認都還在待審
  perform 1 from public.submissions where id = any(p_ids) for update;
  select count(*), count(distinct city) into n_found, n_city
    from public.submissions where id = any(p_ids) and status = 'pending';
  if n_found <> cardinality(p_ids) then raise exception 'NOT_PENDING'; end if;
  if n_city <> 1 then raise exception 'MIXED_CITY'; end if;

  select * into first_sub from public.submissions where id = any(p_ids) order by created_at limit 1;

  cats := coalesce(nullif(p_categories, '{}'), nullif(first_sub.categories, '{}'), array[first_sub.category]);
  cats := (select array_agg(public.category_id(c)) from unnest(cats) c);
  if not public.valid_categories(cats) then raise exception 'INVALID_CATEGORY'; end if;

  new_id := public.new_shop_id(first_sub.city);
  begin
    insert into public.shops (id, city, district, name, categories, tags, note, map_url, status)
    values (new_id, first_sub.city,
            coalesce(nullif(trim(p_district), ''), first_sub.district),
            coalesce(nullif(trim(p_name), ''), first_sub.name),
            cats,
            coalesce(p_tags, first_sub.tags),
            coalesce(p_note, ''),
            coalesce(nullif(trim(p_map_url), ''), first_sub.map_url),
            'approved');
  exception when unique_violation then
    raise exception 'DUPLICATE';
  end;

  update public.submissions
     set status = 'approved', shop_id = new_id, reviewed_at = now()
   where id = any(p_ids);
  return new_id;
end $$;

-- ---------- 3. 整組退回 ----------
create or replace function public.reject_submission_group(p_ids bigint[], p_note text)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  update public.submissions
     set status = 'rejected', admin_note = coalesce(p_note, ''), reviewed_at = now()
   where id = any(p_ids) and status = 'pending';
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------- 4. GRANT ----------
grant usage on schema public to anon, authenticated, service_role;

revoke all on table public.shops from anon, authenticated;
grant select on table public.shops to anon, authenticated;
grant insert, update, delete on table public.shops to authenticated;
grant all on table public.shops to service_role;

revoke all on table public.shops_public from anon, authenticated;
grant select on table public.shops_public to anon, authenticated, service_role;

revoke all on table public.submissions from anon, authenticated;
grant select, update on table public.submissions to authenticated;
grant all on table public.submissions to service_role;

revoke all on table public.reports from anon, authenticated;
grant select, update on table public.reports to authenticated;
grant all on table public.reports to service_role;

revoke all on table public.feedback from anon, authenticated;
grant select, update, delete on table public.feedback to authenticated;
grant all on table public.feedback to service_role;

revoke all on table public.shop_tag_logs from anon, authenticated;
grant select, update, delete on table public.shop_tag_logs to authenticated;
grant all on table public.shop_tag_logs to service_role;

revoke all on table public.tag_suggestions from anon, authenticated;
grant select, update, delete on table public.tag_suggestions to authenticated;
grant all on table public.tag_suggestions to service_role;

revoke all on table public.banned_users from anon, authenticated;
grant select, insert, update, delete on table public.banned_users to authenticated;
grant all on table public.banned_users to service_role;

revoke all on table public.boosts from anon, authenticated;
grant all on table public.boosts to service_role;
revoke all on table public.admins from anon, authenticated;
grant all on table public.admins to service_role;

revoke all on all sequences in schema public from anon, authenticated;
grant usage, select on all sequences in schema public to service_role;

revoke execute on function public.approve_submission_group(bigint[], text, text, text[], text[], text, text) from public, anon;
grant  execute on function public.approve_submission_group(bigint[], text, text, text[], text[], text, text) to authenticated, service_role;
revoke execute on function public.reject_submission_group(bigint[], text) from public, anon;
grant  execute on function public.reject_submission_group(bigint[], text) to authenticated, service_role;

notify pgrst, 'reload schema';

-- ============================================================
-- 第四批升級（與 migrations/005_upgrade.sql 相同）
-- ============================================================

-- ---------- 1. 個人雲端紀錄 ----------

create table if not exists public.user_data (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  fav        jsonb not null default '{}'::jsonb,   -- { 店家id: 收藏時間(毫秒) }
  visited    jsonb not null default '{}'::jsonb,   -- { 店家id: { ts: 登陸時間, memo: 私人備忘 } }
  rev        integer not null default 0,           -- 版本號：每次寫入 +1
  updated_at timestamptz not null default now(),
  constraint user_data_fav_object check (jsonb_typeof(fav) = 'object'),
  constraint user_data_visited_object check (jsonb_typeof(visited) = 'object'),
  constraint user_data_size check (octet_length(fav::text) + octet_length(visited::text) < 1000000)
);

-- 是否為 Google 等正式登入（排除「推一把」用的匿名身分）
create or replace function public.is_signed_in_user()
returns boolean language sql stable as $$
  select auth.uid() is not null
     and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
$$;

alter table public.user_data enable row level security;

drop policy if exists user_data_own_select on public.user_data;
create policy user_data_own_select on public.user_data for select to authenticated
  using (user_id = auth.uid() and public.is_signed_in_user());
drop policy if exists user_data_own_insert on public.user_data;
create policy user_data_own_insert on public.user_data for insert to authenticated
  with check (user_id = auth.uid() and public.is_signed_in_user());
drop policy if exists user_data_own_update on public.user_data;
create policy user_data_own_update on public.user_data for update to authenticated
  using (user_id = auth.uid() and public.is_signed_in_user())
  with check (user_id = auth.uid() and public.is_signed_in_user());
drop policy if exists user_data_own_delete on public.user_data;
create policy user_data_own_delete on public.user_data for delete to authenticated
  using (user_id = auth.uid() and public.is_signed_in_user());

-- ---------- 2. 附版本號的寫入 ----------
-- p_rev 是前端最後一次讀到的版本號。版本號不同代表另一台裝置剛寫過：
-- 不寫入，回傳雲端最新內容，讓前端把自己尚未送出的變更套上去後再試一次。
-- 以呼叫者身分執行（security invoker），所以同樣受上面的 RLS 保護。
create or replace function public.save_user_data(p_fav jsonb, p_visited jsonb, p_rev integer)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare cur public.user_data;
begin
  if not public.is_signed_in_user() then raise exception 'LOGIN_REQUIRED'; end if;
  if jsonb_typeof(p_fav) <> 'object' or jsonb_typeof(p_visited) <> 'object' then raise exception 'BAD_INPUT'; end if;

  select * into cur from public.user_data where user_id = auth.uid() for update;
  if not found then
    if coalesce(p_rev, 0) <> 0 then
      return jsonb_build_object('ok', false, 'rev', 0, 'fav', '{}'::jsonb, 'visited', '{}'::jsonb);
    end if;
    insert into public.user_data (user_id, fav, visited, rev) values (auth.uid(), p_fav, p_visited, 1);
    return jsonb_build_object('ok', true, 'rev', 1);
  end if;

  if cur.rev <> coalesce(p_rev, -1) then
    return jsonb_build_object('ok', false, 'rev', cur.rev, 'fav', cur.fav, 'visited', cur.visited);
  end if;

  update public.user_data
     set fav = p_fav, visited = p_visited, rev = cur.rev + 1, updated_at = now()
   where user_id = auth.uid();
  return jsonb_build_object('ok', true, 'rev', cur.rev + 1);
end $$;

-- ---------- 3. 店家相關貼文與新聞 ----------

create table if not exists public.shop_links (
  id          bigint generated always as identity primary key,
  shop_id     text not null references public.shops(id) on delete cascade,
  url         text not null check (char_length(url) between 10 and 500 and url like 'https://%'),
  url_key     text not null,                       -- 去除追蹤參數後的比對鍵
  title       text not null check (char_length(title) between 4 and 40),
  platform    text not null check (platform in ('ig', 'threads', 'fb', 'youtube', 'ptt', 'dcard', 'news')),
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  source      text not null default 'crowd' check (source in ('crowd', 'submission', 'admin')),
  ip_hash     text not null default '',
  device_id   text not null default '',
  created_at  timestamptz not null default now(),
  approved_at timestamptz
);
-- 同一間店不能重複出現同一個網址（含已退回的，避免同一則垃圾連結一再送出）
create unique index if not exists shop_links_unique_url on public.shop_links (shop_id, url_key);
create index if not exists shop_links_shop_status on public.shop_links (shop_id, status, approved_at desc);
create index if not exists shop_links_status_time on public.shop_links (status, created_at);
create index if not exists shop_links_ip_time on public.shop_links (ip_hash, created_at desc);
create index if not exists shop_links_device_time on public.shop_links (device_id, created_at desc);

alter table public.shop_links enable row level security;

-- 所有人只能讀已核准的；管理員可以讀全部、修改、刪除；新增只能經過 Edge Function（service_role）
drop policy if exists shop_links_read on public.shop_links;
create policy shop_links_read on public.shop_links for select to anon, authenticated
  using (status = 'approved' or public.is_admin());
drop policy if exists shop_links_admin_update on public.shop_links;
create policy shop_links_admin_update on public.shop_links for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists shop_links_admin_delete on public.shop_links;
create policy shop_links_admin_delete on public.shop_links for delete to authenticated
  using (public.is_admin());

-- ---------- 4. 函式 ----------

-- 群眾送出連結（只給 service_role）：店家要已上架、不可重複、同一來源 24 小時最多 5 筆
create or replace function public.add_shop_link(
  p_shop_id text, p_url text, p_url_key text, p_title text, p_platform text, p_ip_hash text, p_device_id text)
returns text language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not exists (select 1 from public.shops where id = p_shop_id and status = 'approved') then
    raise exception 'NO_SHOP';
  end if;
  if exists (select 1 from public.shop_links where shop_id = p_shop_id and url_key = p_url_key) then
    return 'already';
  end if;
  select count(*) into n from public.shop_links
   where source = 'crowd' and created_at > now() - interval '24 hours'
     and ((coalesce(p_ip_hash, '') <> '' and ip_hash = p_ip_hash)
       or (coalesce(p_device_id, '') <> '' and device_id = p_device_id));
  if n >= 5 then raise exception 'DAILY_LIMIT'; end if;
  insert into public.shop_links (shop_id, url, url_key, title, platform, source, ip_hash, device_id)
  values (p_shop_id, p_url, p_url_key, trim(p_title), p_platform, 'crowd', coalesce(p_ip_hash, ''), coalesce(p_device_id, ''));
  return 'created';
end $$;

-- 管理員：核准（可同時微調標題）
create or replace function public.approve_shop_link(p_id bigint, p_title text default null)
returns void language plpgsql security definer set search_path = public as $$
declare t text;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  select coalesce(nullif(trim(p_title), ''), title) into t from public.shop_links where id = p_id and status = 'pending' for update;
  if not found then raise exception 'NOT_PENDING'; end if;
  if char_length(t) not between 4 and 40 then raise exception 'INVALID_TITLE'; end if;
  update public.shop_links set status = 'approved', title = t, approved_at = now() where id = p_id;
end $$;

create or replace function public.reject_shop_link(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  update public.shop_links set status = 'rejected' where id = p_id and status = 'pending';
  if not found then raise exception 'NOT_PENDING'; end if;
end $$;

-- 合併核准投稿，並把勾選的佐證連結一併公開（p_links：[{url, url_key, title, platform}]）
-- 與 004 的同名函式並存：沒帶 p_links 時呼叫的是 004 版本，帶了才是這一版。
create or replace function public.approve_submission_group(
  p_ids bigint[], p_name text, p_district text, p_categories text[],
  p_tags text[], p_note text, p_map_url text, p_links jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare new_id text; l jsonb;
begin
  if jsonb_typeof(coalesce(p_links, '[]'::jsonb)) <> 'array' then raise exception 'BAD_INPUT'; end if;
  new_id := public.approve_submission_group(p_ids, p_name, p_district, p_categories, p_tags, p_note, p_map_url);
  for l in select * from jsonb_array_elements(coalesce(p_links, '[]'::jsonb)) loop
    begin
      insert into public.shop_links (shop_id, url, url_key, title, platform, status, source, approved_at)
      values (new_id, l->>'url', coalesce(nullif(l->>'url_key', ''), l->>'url'), trim(l->>'title'), l->>'platform',
              'approved', 'submission', now())
      on conflict (shop_id, url_key) do nothing;
    exception when check_violation or not_null_violation then
      raise exception 'INVALID_LINK';
    end;
  end loop;
  return new_id;
end $$;

-- ---------- 5. GRANT ----------
grant usage on schema public to anon, authenticated, service_role;

revoke all on table public.user_data from anon, authenticated;
grant select, insert, update, delete on table public.user_data to authenticated;
grant all on table public.user_data to service_role;

revoke all on table public.shop_links from anon, authenticated;
grant select on table public.shop_links to anon, authenticated;
grant update, delete on table public.shop_links to authenticated;
grant all on table public.shop_links to service_role;

revoke all on table public.shops from anon, authenticated;
grant select on table public.shops to anon, authenticated;
grant insert, update, delete on table public.shops to authenticated;
grant all on table public.shops to service_role;

revoke all on table public.shops_public from anon, authenticated;
grant select on table public.shops_public to anon, authenticated, service_role;

revoke all on table public.submissions from anon, authenticated;
grant select, update on table public.submissions to authenticated;
grant all on table public.submissions to service_role;

revoke all on table public.reports from anon, authenticated;
grant select, update on table public.reports to authenticated;
grant all on table public.reports to service_role;

revoke all on table public.feedback from anon, authenticated;
grant select, update, delete on table public.feedback to authenticated;
grant all on table public.feedback to service_role;

revoke all on table public.shop_tag_logs from anon, authenticated;
grant select, update, delete on table public.shop_tag_logs to authenticated;
grant all on table public.shop_tag_logs to service_role;

revoke all on table public.tag_suggestions from anon, authenticated;
grant select, update, delete on table public.tag_suggestions to authenticated;
grant all on table public.tag_suggestions to service_role;

revoke all on table public.banned_users from anon, authenticated;
grant select, insert, update, delete on table public.banned_users to authenticated;
grant all on table public.banned_users to service_role;

revoke all on table public.boosts from anon, authenticated;
grant all on table public.boosts to service_role;
revoke all on table public.admins from anon, authenticated;
grant all on table public.admins to service_role;

revoke all on all sequences in schema public from anon, authenticated;
grant usage, select on all sequences in schema public to service_role;

grant execute on function public.is_signed_in_user() to anon, authenticated, service_role;

revoke execute on function public.save_user_data(jsonb, jsonb, integer) from public, anon;
grant  execute on function public.save_user_data(jsonb, jsonb, integer) to authenticated, service_role;

revoke execute on function public.add_shop_link(text, text, text, text, text, text, text) from public, anon, authenticated;
grant  execute on function public.add_shop_link(text, text, text, text, text, text, text) to service_role;

revoke execute on function public.approve_shop_link(bigint, text) from public, anon;
grant  execute on function public.approve_shop_link(bigint, text) to authenticated, service_role;
revoke execute on function public.reject_shop_link(bigint) from public, anon;
grant  execute on function public.reject_shop_link(bigint) to authenticated, service_role;

revoke execute on function public.approve_submission_group(bigint[], text, text, text[], text[], text, text, jsonb) from public, anon;
grant  execute on function public.approve_submission_group(bigint[], text, text, text[], text[], text, text, jsonb) to authenticated, service_role;

notify pgrst, 'reload schema';

-- ============================================================
-- 第五批升級（與 migrations/006_upgrade.sql 相同）
-- ============================================================

-- ---------- 1. 座標欄位 ----------

alter table public.shops add column if not exists lat double precision;
alter table public.shops add column if not exists lng double precision;
alter table public.shops drop constraint if exists shops_latlng_valid;
alter table public.shops add constraint shops_latlng_valid check (
  (lat is null and lng is null)
  or (lat is not null and lng is not null and lat between -90 and 90 and lng between -180 and 180));

alter table public.submissions add column if not exists lat double precision;
alter table public.submissions add column if not exists lng double precision;
alter table public.submissions drop constraint if exists submissions_latlng_valid;
alter table public.submissions add constraint submissions_latlng_valid check (
  (lat is null and lng is null)
  or (lat is not null and lng is not null and lat between -90 and 90 and lng between -180 and 180));

create index if not exists shops_missing_coords on public.shops (id) where lat is null;

-- ---------- 2. 公開檢視表：最後面加上 lat、lng ----------

create or replace view public.shops_public with (security_invoker = true) as
  select id, city, district, name, category, tags, mrt, note,
         map_url as "mapUrl", status, boost_count, categories, lat, lng
  from public.shops
  where status = 'approved';

-- ---------- 3. 核准投稿時自動帶入座標 ----------

create or replace function public.copy_submission_coords()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'approved' and new.shop_id is not null and new.lat is not null
     and (old.status is distinct from 'approved') then
    update public.shops set lat = new.lat, lng = new.lng
     where id = new.shop_id and lat is null;
  end if;
  return new;
end $$;

drop trigger if exists submissions_copy_coords on public.submissions;
create trigger submissions_copy_coords after update on public.submissions
  for each row execute function public.copy_submission_coords();

-- ---------- 4. 批次匯入支援 lat、lng ----------

-- 把 jsonb 裡的數字或數字字串轉成 double；空白、格式錯誤都回傳 null
create or replace function public.jsonb_num(j jsonb)
returns double precision language plpgsql immutable as $$
begin
  if j is null or jsonb_typeof(j) = 'null' then return null; end if;
  if jsonb_typeof(j) = 'number' then return (j #>> '{}')::double precision; end if;
  if jsonb_typeof(j) = 'string' and trim(j #>> '{}') ~ '^-?[0-9]+(\.[0-9]+)?$' then
    return trim(j #>> '{}')::double precision;
  end if;
  return null;
end $$;

create or replace function public.import_shops(p_items jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  it jsonb; v_id text; v_city text; v_district text; v_name text; v_cats text[];
  v_lat double precision; v_lng double precision;
  ins integer := 0; skipped jsonb := '[]'::jsonb;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if jsonb_typeof(p_items) <> 'array' then raise exception 'BAD_INPUT'; end if;

  for it in select * from jsonb_array_elements(p_items) loop
    v_city     := public.norm_city(it->>'city');
    v_district := trim(coalesce(it->>'district', ''));
    v_name     := trim(coalesce(it->>'name', ''));
    v_cats     := public.jsonb_text_array(it->'categories');
    if cardinality(v_cats) = 0 and coalesce(it->>'category', '') <> '' then v_cats := array[it->>'category']; end if;
    v_cats := (select array_agg(public.category_id(c)) from unnest(v_cats) c);

    -- 座標：兩個都有效才採用，否則一律存為空值
    v_lat := public.jsonb_num(it->'lat');
    v_lng := public.jsonb_num(it->'lng');
    if v_lat is null or v_lng is null or v_lat not between -90 and 90 or v_lng not between -180 and 180 then
      v_lat := null; v_lng := null;
    end if;

    if v_city = '' or v_district = '' or v_name = '' or char_length(v_name) > 60
       or v_cats is null or not public.valid_categories(v_cats) then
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

    insert into public.shops (id, city, district, name, categories, tags, mrt, note, map_url, status, lat, lng)
    values (v_id, v_city, v_district, v_name, v_cats,
            public.jsonb_text_array(it->'tags'), public.jsonb_text_array(it->'mrt'),
            coalesce(it->>'note', ''), coalesce(it->>'mapUrl', it->>'map_url', ''), 'approved', v_lat, v_lng);
    ins := ins + 1;
  end loop;

  return jsonb_build_object('inserted', ins, 'skipped', skipped);
end $$;

-- ---------- 5. GRANT ----------
grant usage on schema public to anon, authenticated, service_role;

revoke all on table public.shops from anon, authenticated;
grant select on table public.shops to anon, authenticated;
grant insert, update, delete on table public.shops to authenticated;
grant all on table public.shops to service_role;

revoke all on table public.shops_public from anon, authenticated;
grant select on table public.shops_public to anon, authenticated, service_role;

revoke all on table public.submissions from anon, authenticated;
grant select, update on table public.submissions to authenticated;
grant all on table public.submissions to service_role;

revoke all on table public.reports from anon, authenticated;
grant select, update on table public.reports to authenticated;
grant all on table public.reports to service_role;

revoke all on table public.feedback from anon, authenticated;
grant select, update, delete on table public.feedback to authenticated;
grant all on table public.feedback to service_role;

revoke all on table public.shop_tag_logs from anon, authenticated;
grant select, update, delete on table public.shop_tag_logs to authenticated;
grant all on table public.shop_tag_logs to service_role;

revoke all on table public.tag_suggestions from anon, authenticated;
grant select, update, delete on table public.tag_suggestions to authenticated;
grant all on table public.tag_suggestions to service_role;

revoke all on table public.shop_links from anon, authenticated;
grant select on table public.shop_links to anon, authenticated;
grant update, delete on table public.shop_links to authenticated;
grant all on table public.shop_links to service_role;

revoke all on table public.user_data from anon, authenticated;
grant select, insert, update, delete on table public.user_data to authenticated;
grant all on table public.user_data to service_role;

revoke all on table public.banned_users from anon, authenticated;
grant select, insert, update, delete on table public.banned_users to authenticated;
grant all on table public.banned_users to service_role;

revoke all on table public.boosts from anon, authenticated;
grant all on table public.boosts to service_role;
revoke all on table public.admins from anon, authenticated;
grant all on table public.admins to service_role;

revoke all on all sequences in schema public from anon, authenticated;
grant usage, select on all sequences in schema public to service_role;

grant execute on function public.jsonb_num(jsonb) to anon, authenticated, service_role;
revoke execute on function public.copy_submission_coords() from public, anon, authenticated;
revoke execute on function public.import_shops(jsonb) from public, anon;
grant  execute on function public.import_shops(jsonb) to authenticated, service_role;

notify pgrst, 'reload schema';

-- =====================================================================
-- 第六批升級（與 migrations/007_upgrade.sql 相同）
-- =====================================================================
-- =====================================================================
-- 洋流航圖 第六批升級（007）：新增「有狗」預設標籤、清除批次匯入的誤判標籤
-- 可以重複執行：
--   * preset_tags() 會更新成最新清單
--   * 「清除既有標籤」只會在第一次執行時進行（以 upgrade_runs 紀錄），
--     之後重跑不會再清掉訪客或管理員新加上的標籤
-- 不新增也不更改既有資料表欄位。
-- =====================================================================

-- ---------- 1. 預設標籤清單（與 assets/util.js、submit、shop-tags 函式一致） ----------
create or replace function public.preset_tags()
returns text[] language sql immutable parallel safe as $$
  select array['有貓','有狗','寵物友善','不限時','有插座','一人友善','深夜營業','素食友善',
               '早餐','復古裝潢','銅板價','氣氛安靜','老闆親切','親子友善']
$$;
grant execute on function public.preset_tags() to anon, authenticated, service_role;

-- ---------- 2. 投稿重複比對加速：同縣市的上架店家 ----------
create index if not exists shops_city_status on public.shops (city, status);

-- ---------- 3. 一次性升級紀錄（只給資料庫內部使用，前台讀不到） ----------
create table if not exists public.upgrade_runs (
  key    text primary key,
  ran_at timestamptz not null default now(),
  note   text not null default ''
);
alter table public.upgrade_runs enable row level security;
revoke all on public.upgrade_runs from anon, authenticated;
grant select, insert, update, delete on public.upgrade_runs to service_role;

-- ---------- 4. 清除批次匯入時由關鍵字自動帶入的標籤（只執行一次） ----------
-- 保留：訪客透過「＋補充標籤」加上、且沒有被管理員撤銷的預設標籤（shop_tag_logs），
--       以及管理員核准的訪客自訂標籤（tag_suggestions.status = 'approved'）。
-- 其餘標籤全部清空，之後交由群眾標籤協作重新累積。
do $$
declare
  n_shops int;
  n_kept  int;
begin
  if exists (select 1 from public.upgrade_runs where key = '007_tag_reset') then
    raise notice '007：標籤已在 % 清除過，這次略過', (select ran_at from public.upgrade_runs where key = '007_tag_reset');
    return;
  end if;

  with crowd as (
    select shop_id, tag from public.shop_tag_logs where not reverted
    union
    select shop_id, tag from public.tag_suggestions where status = 'approved'
  ),
  target as (
    select s.id,
           coalesce(array(
             select t from unnest(s.tags) with ordinality as u(t, i)
              where exists (select 1 from crowd c where c.shop_id = s.id and c.tag = u.t)
              order by u.i
           ), '{}') as kept
      from public.shops s
     where cardinality(s.tags) > 0
  ),
  upd as (
    update public.shops s
       set tags = t.kept
      from target t
     where s.id = t.id and s.tags is distinct from t.kept
    returning cardinality(t.kept) as k
  )
  select count(*), count(*) filter (where k > 0) into n_shops, n_kept from upd;

  insert into public.upgrade_runs (key, note)
  values ('007_tag_reset', format('清除 %s 間店家的標籤，其中 %s 間保留了群眾標籤', n_shops, n_kept));
  raise notice '007：已清除 % 間店家的標籤（其中 % 間保留了群眾標籤）', n_shops, n_kept;
end $$;

-- ---------- 5. 權限（重申，與前幾批一致） ----------
grant select on public.shops_public to anon, authenticated, service_role;

-- =====================================================================
-- v9.5 升級（與 migrations/008_upgrade.sql 相同）
-- =====================================================================
-- =====================================================================
-- 洋流航圖 v9.5（008）：新增預設類型「快餐店」(fastfood)、「手搖」(drink)
-- 選用但建議執行；可以重複執行。不新增資料表、不改欄位。
--
-- 沒執行也能用：資料庫原本就接受 2～10 字的自訂類型，所以 fastfood／drink 一樣能存、
-- 前台也能篩選。差別只在：店家「只有」這兩種類型時，主要類型欄位 category 會記成 'other'。
-- 執行後兩者成為正式預設類型，category 會正確記錄。
-- =====================================================================

create or replace function public.preset_category_ids()
returns text[] language sql immutable parallel safe as $$
  select array['meal','snack','fastfood','cafe','dessert','drink','bakery','bistro','latenight',
               'bookstore','culture','lifestyle','oldhouse','arts','beauty']
$$;
grant execute on function public.preset_category_ids() to anon, authenticated, service_role;

-- 中文名稱 → 類型 id（批次匯入、舊資料用）
create or replace function public.category_id(t text)
returns text language sql immutable parallel safe as $$
  select case trim(coalesce(t, ''))
    when '正餐' then 'meal' when '小吃' then 'snack' when '快餐店' then 'fastfood' when '快餐' then 'fastfood'
    when '咖啡廳' then 'cafe'
    when '甜點飲品' then 'dessert' when '甜點' then 'dessert'
    when '手搖' then 'drink' when '手搖飲' then 'drink' when '手搖飲料' then 'drink'
    when '烘焙麵包' then 'bakery' when '甜點烘焙' then 'bakery'
    when '餐酒館' then 'bistro' when '深夜食堂' then 'latenight' when '獨立書店' then 'bookstore'
    when '文創小店' then 'culture' when '書店文創' then 'culture'
    when '選物店' then 'lifestyle' when '生活選物' then 'lifestyle'
    when '老屋空間' then 'oldhouse' when '藝文展演' then 'arts' when '美髮養生' then 'beauty'
    else trim(coalesce(t, '')) end
$$;
grant execute on function public.category_id(text) to anon, authenticated, service_role;

-- 讓已經用 fastfood／drink 存進去的店家，重新計算主要類型
update public.shops set categories = categories
 where categories && array['fastfood','drink'];

-- =====================================================================
-- 洋流航圖 v9.6.4（009）：新增預設類型「刺青」(tattoo)
-- 選用但建議執行；可以重複執行。不新增資料表、不改欄位，只更新兩個函式。
--
-- 沒執行也能用：資料庫原本就接受 2～10 字的自訂類型，所以 tattoo 一樣能存、
-- 前台也能篩選。差別只在：店家「只有」刺青這個類型時，主要類型欄位 category 會記成 'other'。
-- 執行後刺青成為正式預設類型，category 會正確記錄為 'tattoo'。
-- =====================================================================

create or replace function public.preset_category_ids()
returns text[] language sql immutable parallel safe as $$
  select array['meal','snack','fastfood','cafe','dessert','drink','bakery','bistro','latenight',
               'bookstore','culture','lifestyle','oldhouse','arts','beauty','tattoo']
$$;
grant execute on function public.preset_category_ids() to anon, authenticated, service_role;

-- 中文名稱 → 類型 id（批次匯入、舊資料用）
create or replace function public.category_id(t text)
returns text language sql immutable parallel safe as $$
  select case trim(coalesce(t, ''))
    when '正餐' then 'meal' when '小吃' then 'snack' when '快餐店' then 'fastfood' when '快餐' then 'fastfood'
    when '咖啡廳' then 'cafe'
    when '甜點飲品' then 'dessert' when '甜點' then 'dessert'
    when '手搖' then 'drink' when '手搖飲' then 'drink' when '手搖飲料' then 'drink'
    when '烘焙麵包' then 'bakery' when '甜點烘焙' then 'bakery'
    when '餐酒館' then 'bistro' when '深夜食堂' then 'latenight' when '獨立書店' then 'bookstore'
    when '文創小店' then 'culture' when '書店文創' then 'culture'
    when '選物店' then 'lifestyle' when '生活選物' then 'lifestyle'
    when '老屋空間' then 'oldhouse' when '藝文展演' then 'arts' when '美髮養生' then 'beauty'
    when '刺青' then 'tattoo' when '刺青店' then 'tattoo' when '紋身' then 'tattoo'
    else trim(coalesce(t, '')) end
$$;
grant execute on function public.category_id(text) to anon, authenticated, service_role;

-- 讓已經用 tattoo（或中文「刺青」自訂類型）存進去的店家，重新計算主要類型
update public.shops set categories = array(select public.category_id(c) from unnest(categories) c)
 where categories && array['tattoo','刺青','刺青店','紋身'];
