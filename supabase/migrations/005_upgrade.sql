-- ============================================================
-- 洋流航圖 · 第四批升級（005）：雲端同步、店家相關貼文與新聞
-- 已部署過 004 的專案：在 SQL Editor 貼上這整份執行一次（可重複執行）。
-- 全新安裝：直接執行 schema.sql（已包含 002～005），再執行 seed.sql。
--
-- 內容：
--   1. user_data：每位 Google 登入使用者一筆，備份收藏與登陸紀錄（只有本人能讀寫，匿名身分不行）
--   2. save_user_data：附版本號的安全寫入（兩台裝置同時寫入時不會互相蓋掉）
--   3. shop_links：店家相關貼文與新聞（先審後上，前端不能直接寫入）
--   4. 相關函式：群眾送出連結、核准／退回、合併核准投稿時一併公開佐證連結
--   5. 所有資料表、檢視表、序列與函式的完整 GRANT
-- 每日快照（keepalive.yml）只讀 shops_public，不受影響。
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
