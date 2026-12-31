-- CashPlay Version 1 database. Run in Supabase SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Player',
  points bigint not null default 0 check (points >= 0),
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists public.wallets (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  available_balance numeric(12,2) not null default 0 check (available_balance >= 0),
  pending_balance numeric(12,2) not null default 0 check (pending_balance >= 0),
  updated_at timestamptz not null default now()
);
create table if not exists public.activities (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(id) on delete cascade,
  activity_type text not null, points_earned integer not null default 0, created_at timestamptz not null default now()
);
create table if not exists public.offers (
  id uuid primary key default gen_random_uuid(), title text not null, description text not null,
  points_reward integer not null default 0 check (points_reward >= 0), real_reward_amount numeric(12,2) not null default 0 check (real_reward_amount >= 0),
  offer_type text not null check (offer_type in ('points','cash')), terms text not null default '', active boolean not null default true,
  created_at timestamptz not null default now(), ends_at timestamptz
);
create table if not exists public.offer_submissions (
  id uuid primary key default gen_random_uuid(), offer_id uuid not null references public.offers(id), user_id uuid not null references public.profiles(id) on delete cascade,
  proof text not null, status text not null default 'pending' check (status in ('pending','approved','rejected')), reviewed_by uuid references public.profiles(id), reviewed_at timestamptz, created_at timestamptz not null default now()
);
create table if not exists public.wallet_transactions (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('reward','withdrawal','adjustment')), amount numeric(12,2) not null check (amount > 0),
  status text not null default 'completed', note text not null default '', created_at timestamptz not null default now()
);
create table if not exists public.withdrawals (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(id) on delete cascade,
  amount numeric(12,2) not null check (amount >= 5), network text not null, momo_number text not null, account_name text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','paid')),
  admin_note text not null default '', reviewed_by uuid references public.profiles(id), reviewed_at timestamptz, created_at timestamptz not null default now()
);
alter table public.wallet_transactions add column if not exists withdrawal_id uuid references public.withdrawals(id) on delete set null;

create or replace function public.cashplay_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles(id, display_name) values (new.id, coalesce(nullif(new.raw_user_meta_data->>'display_name',''), split_part(coalesce(new.email,'Player'),'@',1)));
  insert into public.wallets(user_id) values (new.id);
  return new;
end; $$;
drop trigger if exists cashplay_auth_user_created on auth.users;
create trigger cashplay_auth_user_created after insert on auth.users for each row execute procedure public.cashplay_new_user();

create or replace function public.cashplay_daily_checkin(p_user_id uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare n integer := 10;
begin
  if exists(select 1 from public.activities where user_id=p_user_id and activity_type='daily_checkin' and created_at >= date_trunc('day', now())) then raise exception 'Daily bonus already claimed'; end if;
  update public.profiles set points=points+n where id=p_user_id;
  insert into public.activities(user_id,activity_type,points_earned) values(p_user_id,'daily_checkin',n);
  return jsonb_build_object('points_earned',n);
end; $$;

create or replace function public.cashplay_request_withdrawal(p_user_id uuid,p_amount numeric,p_network text,p_momo_number text,p_account_name text) returns jsonb language plpgsql security definer set search_path = public as $$
declare wid uuid;
begin
  if p_amount < 5 or p_amount > 10000 then raise exception 'Invalid amount'; end if;
  update public.wallets set available_balance=available_balance-p_amount, pending_balance=pending_balance+p_amount, updated_at=now()
   where user_id=p_user_id and available_balance >= p_amount;
  if not found then raise exception 'Insufficient available reward balance'; end if;
  insert into public.withdrawals(user_id,amount,network,momo_number,account_name) values(p_user_id,p_amount,p_network,p_momo_number,p_account_name) returning id into wid;
  insert into public.wallet_transactions(user_id,kind,amount,status,note,withdrawal_id) values(p_user_id,'withdrawal',p_amount,'pending','Withdrawal request submitted',wid);
  return jsonb_build_object('id',wid,'status','pending');
end; $$;

create or replace function public.cashplay_review_submission(p_submission_id uuid,p_admin_id uuid,p_approve boolean) returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.offer_submissions%rowtype; o public.offers%rowtype;
begin
  if not exists(select 1 from public.profiles where id=p_admin_id and is_admin=true) then raise exception 'Admin only'; end if;
  select * into s from public.offer_submissions where id=p_submission_id for update;
  if not found or s.status <> 'pending' then raise exception 'Submission not pending'; end if;
  select * into o from public.offers where id=s.offer_id;
  if p_approve then
    if o.offer_type='points' then update public.profiles set points=points+o.points_reward where id=s.user_id;
      insert into public.activities(user_id,activity_type,points_earned) values(s.user_id,'offer_reward',o.points_reward);
    else
      update public.wallets set available_balance=available_balance+o.real_reward_amount,updated_at=now() where user_id=s.user_id;
      insert into public.wallet_transactions(user_id,kind,amount,note) values(s.user_id,'reward',o.real_reward_amount,'Approved offer: '||o.title);
    end if;
  end if;
  update public.offer_submissions set status=case when p_approve then 'approved' else 'rejected' end, reviewed_by=p_admin_id,reviewed_at=now() where id=p_submission_id;
  return jsonb_build_object('status',case when p_approve then 'approved' else 'rejected' end);
end; $$;

create or replace function public.cashplay_review_withdrawal(p_withdrawal_id uuid,p_admin_id uuid,p_decision text,p_admin_note text default '') returns jsonb language plpgsql security definer set search_path = public as $$
declare w public.withdrawals%rowtype;
begin
  if not exists(select 1 from public.profiles where id=p_admin_id and is_admin=true) then raise exception 'Admin only'; end if;
  select * into w from public.withdrawals where id=p_withdrawal_id for update;
  if not found then raise exception 'Withdrawal not found'; end if;
  if p_decision not in ('approved','rejected','paid') then raise exception 'Invalid decision'; end if;
  if p_decision='paid' and w.status not in ('approved','pending') then raise exception 'Cannot mark this request paid'; end if;
  if p_decision='approved' and w.status <> 'pending' then raise exception 'Request is not pending'; end if;
  if p_decision='rejected' then
    if w.status not in ('pending','approved') then raise exception 'Request cannot be rejected'; end if;
    update public.wallets set pending_balance=greatest(0,pending_balance-w.amount),available_balance=available_balance+w.amount,updated_at=now() where user_id=w.user_id;
  elsif p_decision='paid' then
    update public.wallets set pending_balance=greatest(0,pending_balance-w.amount),updated_at=now() where user_id=w.user_id;
  end if;
  update public.withdrawals set status=p_decision,admin_note=coalesce(p_admin_note,''),reviewed_by=p_admin_id,reviewed_at=now() where id=p_withdrawal_id;
  update public.wallet_transactions set status=p_decision,note=case when p_admin_note<>'' then p_admin_note else note end where withdrawal_id=w.id;
  return jsonb_build_object('status',p_decision);
end; $$;

alter table public.profiles enable row level security;
alter table public.wallets enable row level security;
alter table public.activities enable row level security;
alter table public.offers enable row level security;
alter table public.offer_submissions enable row level security;
alter table public.wallet_transactions enable row level security;
alter table public.withdrawals enable row level security;
create policy "profiles read own" on public.profiles for select to authenticated using (id=auth.uid());
create policy "wallet read own or admin" on public.wallets for select to authenticated using (user_id=auth.uid() or exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_admin));
create policy "activities read own or admin" on public.activities for select to authenticated using (user_id=auth.uid() or exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_admin));
create policy "offers visible active" on public.offers for select to authenticated using (active=true or exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_admin));
create policy "submissions read own or admin" on public.offer_submissions for select to authenticated using (user_id=auth.uid() or exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_admin));
create policy "submit own offer" on public.offer_submissions for insert to authenticated with check (user_id=auth.uid());
create policy "transactions read own or admin" on public.wallet_transactions for select to authenticated using (user_id=auth.uid() or exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_admin));
create policy "withdrawals read own or admin" on public.withdrawals for select to authenticated using (user_id=auth.uid() or exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_admin));
-- No client insert/update policies for wallets, points, rewards, or withdrawals. Backend RPCs enforce these operations.
revoke all on function public.cashplay_daily_checkin(uuid) from public, authenticated;
grant execute on function public.cashplay_daily_checkin(uuid) to service_role;
revoke all on function public.cashplay_request_withdrawal(uuid,numeric,text,text,text) from public, authenticated;
grant execute on function public.cashplay_request_withdrawal(uuid,numeric,text,text,text) to service_role;
revoke all on function public.cashplay_review_submission(uuid,uuid,boolean) from public, authenticated;
grant execute on function public.cashplay_review_submission(uuid,uuid,boolean) to service_role;
revoke all on function public.cashplay_review_withdrawal(uuid,uuid,text,text) from public, authenticated;
grant execute on function public.cashplay_review_withdrawal(uuid,uuid,text,text) to service_role;
