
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
