-- ============================================================
-- 洋流航圖 · 第一批功能升級（002）
-- 已經部署過舊版的專案：在 SQL Editor 貼上這整份執行一次即可（可重複執行）。
-- 全新安裝：直接執行 schema.sql（已包含這份內容），不需要另外跑這個檔案。
--
-- 內容：
--   1. submissions 新增 source_level（佐證連結分級：trusted 綠燈／unknown 黃燈）
--   2. 新增意見箱 feedback 資料表（只能經過 Edge Function 寫入，僅管理員可讀寫）
--   3. 所有資料表、檢視表、序列與函式的完整 GRANT 權限
--      （新版 Supabase 預設不再自動開放新資料表給 API，必須明確授權）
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
