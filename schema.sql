-- 메챠읽어보라멜레온 대기소: Supabase SQL Editor에서 전체 실행
create table if not exists public.queue_settings (
  id integer primary key check (id = 1),
  max_waiting integer not null default 50 check (max_waiting between 1 and 10000)
);
insert into public.queue_settings(id,max_waiting) values (1,50) on conflict (id) do nothing;

create table if not exists public.tickets (
  ticket_no bigint generated always as identity primary key,
  status text not null default 'waiting' check (status in ('waiting','called','done','cancelled')),
  created_at timestamptz not null default now()
);
create table if not exists public.admins(user_id uuid primary key references auth.users(id) on delete cascade);
-- 소유 토큰은 별도 비공개 테이블에 보관합니다.
create table if not exists public.ticket_claims(
  ticket_no bigint primary key references public.tickets(ticket_no) on delete cascade,
  owner_token uuid not null
);

alter table public.queue_settings enable row level security;
alter table public.tickets enable row level security;
alter table public.admins enable row level security;
alter table public.ticket_claims enable row level security;

drop policy if exists "public read tickets" on public.tickets;
create policy "public read tickets" on public.tickets for select to anon, authenticated using (true);
drop policy if exists "public read settings" on public.queue_settings;
create policy "public read settings" on public.queue_settings for select to anon, authenticated using (true);
-- admins / ticket_claims는 브라우저에서 직접 읽거나 수정할 수 없습니다.

create or replace function public.issue_ticket(p_owner_token uuid)
returns bigint language plpgsql security definer set search_path = public as $$
declare new_no bigint; max_n integer; waiting_n integer;
begin
  if p_owner_token is null then raise exception '번호표 소유 토큰이 필요합니다.'; end if;
  perform pg_advisory_xact_lock(731902);
  select max_waiting into max_n from queue_settings where id=1 for update;
  select count(*) into waiting_n from tickets where status='waiting';
  if waiting_n >= max_n then raise exception '대기 접수가 마감되었습니다.'; end if;
  insert into tickets(status) values('waiting') returning ticket_no into new_no;
  insert into ticket_claims(ticket_no,owner_token) values(new_no,p_owner_token);
  return new_no;
end; $$;

create or replace function public.cancel_my_ticket(p_ticket_no bigint,p_owner_token uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_owner_token is null or not exists(
    select 1 from ticket_claims where ticket_no=p_ticket_no and owner_token=p_owner_token
  ) then raise exception '이 번호표를 취소할 권한이 없습니다.'; end if;
  update tickets set status='cancelled'
  where ticket_no=p_ticket_no and status='waiting';
  if not found then raise exception '취소할 수 있는 대기표가 아닙니다.'; end if;
end; $$;

create or replace function public.call_next()
returns bigint language plpgsql security definer set search_path = public as $$
declare next_no bigint;
begin
  if auth.uid() is null or not exists(select 1 from admins where user_id=auth.uid()) then
    raise exception '관리자 권한이 필요합니다.';
  end if;
  select ticket_no into next_no from tickets where status='waiting' order by ticket_no limit 1 for update;
  if next_no is null then raise exception '대기자가 없습니다.'; end if;
  update tickets set status='called' where ticket_no=next_no;
  return next_no;
end; $$;

create or replace function public.admin_set_ticket_status(p_ticket_no bigint,p_status text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not exists(select 1 from admins where user_id=auth.uid()) then
    raise exception '관리자 권한이 필요합니다.';
  end if;
  if p_status not in ('done','cancelled') then raise exception '허용되지 않은 상태입니다.'; end if;
  update tickets set status=p_status where ticket_no=p_ticket_no and status in ('waiting','called');
  if not found then raise exception '상태를 변경할 수 없습니다.'; end if;
end; $$;

create or replace function public.admin_set_limit(p_limit integer)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not exists(select 1 from admins where user_id=auth.uid()) then
    raise exception '관리자 권한이 필요합니다.';
  end if;
  if p_limit < 1 or p_limit > 10000 then raise exception '1~10000 사이로 설정해 주세요.'; end if;
  update queue_settings set max_waiting=p_limit where id=1;
end; $$;

revoke all on function public.issue_ticket(uuid) from public;
grant execute on function public.issue_ticket(uuid) to anon, authenticated;
revoke all on function public.cancel_my_ticket(bigint,uuid) from public;
grant execute on function public.cancel_my_ticket(bigint,uuid) to anon, authenticated;
revoke all on function public.call_next() from public;
grant execute on function public.call_next() to authenticated;
revoke all on function public.admin_set_ticket_status(bigint,text) from public;
grant execute on function public.admin_set_ticket_status(bigint,text) to authenticated;
revoke all on function public.admin_set_limit(integer) from public;
grant execute on function public.admin_set_limit(integer) to authenticated;

alter publication supabase_realtime add table public.tickets;
alter publication supabase_realtime add table public.queue_settings;
