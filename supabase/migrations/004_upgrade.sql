-- ============================================================
-- 洋流航圖 · 第三批升級（004）：投稿防重與合併審核
-- 已部署過 003 的專案：在 SQL Editor 貼上這整份執行一次（可重複執行）。
-- 全新安裝：直接執行 schema.sql（已包含 002～004），再執行 seed.sql。
--
-- 內容：
--   1. submissions 新增 dup_ack／dup_shop_id：投稿人確認「這不是同一間店（例如不同分店）」的紀錄
--   2. approve_submission_group：同一間店的多筆待審投稿，一次合併核准成 1 間店家
--   3. reject_submission_group：整組退回
--   4. 新函式的 GRANT（並重申所有資料表的權限）
-- 前台的飄帶主題、成就勳章、盲盒抽店、口袋名單分享都是純前端功能，不需要資料庫異動。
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
