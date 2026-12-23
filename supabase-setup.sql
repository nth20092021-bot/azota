-- =============================================================================
-- Azotôm — Thiết lập Supabase cho tính năng Tạo đề & Chia sẻ link
-- =============================================================================
-- Cách dùng: Supabase Dashboard -> SQL Editor -> New query -> dán toàn bộ file
-- này -> Run. An toàn khi chạy lại nhiều lần (idempotent).
--
-- Bảo mật (RLS):
--   custom_exams:
--     - Ai có link (anon + authenticated) đều SELECT được đề để làm bài.
--     - Chỉ người đã đăng nhập Google (authenticated) mới INSERT được, và
--       creator_id phải bằng auth.uid() của chính họ.
--     - Chỉ chủ đề (creator_id = auth.uid()) mới UPDATE / DELETE được đề của mình.
--   submissions:
--     - Ai cũng INSERT được bài nộp (học sinh không cần đăng nhập), miễn là
--       exam_id trỏ tới một đề đang tồn tại.
--     - Chỉ chủ đề mới SELECT / UPDATE / DELETE được bài nộp của đề mình.
-- =============================================================================

create extension if not exists pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. Bảng đề tự tạo
-- -----------------------------------------------------------------------------
create table if not exists public.custom_exams (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  time_limit integer check (time_limit is null or (time_limit between 1 and 600)),
  questions jsonb not null default '[]'::jsonb check (jsonb_typeof(questions) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.custom_exams alter column creator_id drop not null;

create index if not exists custom_exams_creator_id_created_at_idx
  on public.custom_exams (creator_id, created_at desc);

-- -----------------------------------------------------------------------------
-- 2. Bảng bài nộp
-- -----------------------------------------------------------------------------
create table if not exists public.submissions (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.custom_exams (id) on delete cascade,
  student_name text not null default '' check (char_length(student_name) <= 100),
  student_class text not null default '' check (char_length(student_class) <= 50),
  answers jsonb,
  score numeric(6, 2) check (score is null or score >= 0),
  correct_count integer check (correct_count is null or correct_count >= 0),
  total_count integer check (total_count is null or total_count >= 0),
  submitted_at timestamptz not null default now()
);

create index if not exists submissions_exam_id_submitted_at_idx
  on public.submissions (exam_id, submitted_at desc);

-- -----------------------------------------------------------------------------
-- 3. Tự cập nhật updated_at khi sửa đề
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_custom_exams_updated_at on public.custom_exams;
create trigger trg_custom_exams_updated_at
  before update on public.custom_exams
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 4. Bật Row Level Security
-- -----------------------------------------------------------------------------
alter table public.custom_exams enable row level security;
alter table public.submissions enable row level security;

-- -----------------------------------------------------------------------------
-- 5. Quyền bảng (GRANT) — RLS vẫn là lớp kiểm soát chính
-- -----------------------------------------------------------------------------
revoke all on public.custom_exams from anon, authenticated;
revoke all on public.submissions from anon, authenticated;

grant select, insert, update on public.custom_exams to anon, authenticated;
grant delete on public.custom_exams to authenticated;

grant insert on public.submissions to anon, authenticated;
grant select, update, delete on public.submissions to authenticated;

-- -----------------------------------------------------------------------------
-- 6. Chính sách RLS — custom_exams
-- -----------------------------------------------------------------------------
drop policy if exists "custom_exams_select_public" on public.custom_exams;
create policy "custom_exams_select_public"
  on public.custom_exams
  for select
  to anon, authenticated
  using (true);

drop policy if exists "custom_exams_insert_owner" on public.custom_exams;
drop policy if exists "custom_exams_insert_public" on public.custom_exams;
create policy "custom_exams_insert_public"
  on public.custom_exams
  for insert
  to anon, authenticated
  with check (creator_id is null or auth.uid() = creator_id);

drop policy if exists "custom_exams_update_owner" on public.custom_exams;
drop policy if exists "custom_exams_update_public" on public.custom_exams;
create policy "custom_exams_update_public"
  on public.custom_exams
  for update
  to anon, authenticated
  using (creator_id is null or auth.uid() = creator_id)
  with check (creator_id is null or auth.uid() = creator_id);

drop policy if exists "custom_exams_delete_owner" on public.custom_exams;
create policy "custom_exams_delete_owner"
  on public.custom_exams
  for delete
  to authenticated
  using (auth.uid() = creator_id);

-- -----------------------------------------------------------------------------
-- 7. Chính sách RLS — submissions
-- -----------------------------------------------------------------------------
drop policy if exists "submissions_insert_anyone" on public.submissions;
create policy "submissions_insert_anyone"
  on public.submissions
  for insert
  to anon, authenticated
  with check (
    exists (
      select 1 from public.custom_exams e where e.id = exam_id
    )
  );

drop policy if exists "submissions_select_owner" on public.submissions;
create policy "submissions_select_owner"
  on public.submissions
  for select
  to authenticated
  using (
    exists (
      select 1 from public.custom_exams e
      where e.id = exam_id and e.creator_id = auth.uid()
    )
  );

drop policy if exists "submissions_update_owner" on public.submissions;
create policy "submissions_update_owner"
  on public.submissions
  for update
  to authenticated
  using (
    exists (
      select 1 from public.custom_exams e
      where e.id = exam_id and e.creator_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.custom_exams e
      where e.id = exam_id and e.creator_id = auth.uid()
    )
  );

drop policy if exists "submissions_delete_owner" on public.submissions;
create policy "submissions_delete_owner"
  on public.submissions
  for delete
  to authenticated
  using (
    exists (
      select 1 from public.custom_exams e
      where e.id = exam_id and e.creator_id = auth.uid()
    )
  );

-- Yêu cầu PostgREST tải lại schema cache để nhận bảng/chính sách mới
notify pgrst, 'reload schema';
