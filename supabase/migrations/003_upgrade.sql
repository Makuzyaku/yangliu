-- ============================================================
-- 洋流航圖 · 第二批升級（003）：多類型店家、擴充標籤、群眾協作補標籤
-- 已部署過的專案：先確認跑過 002，再在 SQL Editor 貼上這整份執行一次（可重複執行）。
-- 全新安裝：直接執行 schema.sql（已包含 002 與 003），再執行 seed.sql。
--
-- 內容：
--   1. 類型與標籤清單（與前端 assets/util.js、Edge Functions 一致）
--   2. shops / submissions 新增 categories（多類型，最多 3 個），舊的單一類型自動遷移
--   3. 舊標籤更名：素食→素食友善、深夜→深夜營業；「獨立書店」由標籤改為類型
--   4. shop_tag_logs：訪客免審核補上的預設標籤紀錄（管理員可一鍵撤銷）
--   5. tag_suggestions：訪客建議的自訂標籤（管理員核准後才寫入）
--   6. 函式更新：核准投稿、批次匯入、補標籤、建議標籤、撤銷、核准／退回建議
--   7. 所有資料表、檢視表、序列與函式的完整 GRANT
-- ============================================================

-- ---------- 1. 類型與標籤清單 ----------

create or replace function public.preset_category_ids()
returns text[] language sql immutable parallel safe as $$
  select array['meal','snack','cafe','dessert','bakery','bistro','latenight',
               'bookstore','culture','lifestyle','oldhouse','arts','beauty']
$$;

create or replace function public.preset_tags()
returns text[] language sql immutable parallel safe as $$
  select array['有貓','寵物友善','不限時','有插座','一人友善','深夜營業','素食友善',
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
