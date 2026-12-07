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
