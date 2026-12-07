-- ============================================================
-- 洋流航圖 · 第五批升級（006）：店家座標（附近店家功能）
-- 已部署過 005 的專案：在 SQL Editor 貼上這整份執行一次（可重複執行）。
-- 全新安裝：直接執行 schema.sql（已包含 002～006），再執行 seed.sql。
--
-- 內容：
--   1. shops、submissions 新增選填的 lat／lng（範圍檢查＋必須同時有值或同時為空）
--   2. shops_public 在最後面加上 lat、lng（前台與每日快照自動帶出，舊欄位順序不變）
--   3. 投稿被核准時，若新店家還沒有座標，自動帶入投稿附的座標（觸發器，不更動既有核准函式）
--   4. JSON 批次匯入支援選填的 lat、lng
--   5. 完整 GRANT（重申既有權限，新欄位沿用資料表權限）
-- 附近店家的距離計算完全在使用者的瀏覽器裡進行，資料庫不會收到使用者的位置。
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
