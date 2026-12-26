-- Искрик. Server-only PostgREST endpoints, private tables. All business state is in this transaction.
begin;
create schema iskrik_private;
revoke all on schema iskrik_private from public, anon, authenticated, service_role;
create table iskrik_private.nests (
  id uuid primary key default gen_random_uuid(), timezone text not null default 'Europe/Moscow',
  pet_name text not null default 'Искрик' check(char_length(pet_name) between 1 and 24),
  best integer not null default 0 check(best>=0), born_at timestamptz not null default now()
);
create table iskrik_private.people (
  actor bigint primary key check(actor>0), nest uuid references iskrik_private.nests on delete set null,
  seat smallint check(seat in(1,2)), reminders boolean not null default false,
  check ((nest is null)=(seat is null)), unique(nest,seat)
);
create table iskrik_private.invites (
  digest bytea primary key, owner_id bigint not null unique references iskrik_private.people on delete cascade,
  expires_at timestamptz not null
);
create index invites_exp on iskrik_private.invites(expires_at);
create table iskrik_private.days (
  nest uuid not null references iskrik_private.nests on delete cascade, day date not null,
  seat1 boolean not null default false, seat2 boolean not null default false,
  restored_at timestamptz, primary key(nest,day), check(restored_at is null or not(seat1 and seat2))
);
create index restored_fuse on iskrik_private.days(nest,restored_at desc) where restored_at is not null;
-- Receipts deliberately have neither message contents, names, invite tokens nor initData.
create table iskrik_private.receipts (
  actor bigint not null, request_id text not null, action text not null, code text not null,
  ok boolean not null, created_at timestamptz not null default now(), primary key(actor,request_id)
);
create index receipts_ttl on iskrik_private.receipts(created_at);
create index receipts_budget on iskrik_private.receipts(actor,created_at desc);
create table iskrik_private.nudges (
  actor bigint not null references iskrik_private.people on delete cascade, day date not null,
  primary key(actor,day)
);
create index nudges_ttl on iskrik_private.nudges(day);
-- Defense in depth: no tables in the exposed public schema, no client grants/policies anywhere.
alter table iskrik_private.nests enable row level security;
alter table iskrik_private.people enable row level security;
alter table iskrik_private.invites enable row level security;
alter table iskrik_private.days enable row level security;
alter table iskrik_private.receipts enable row level security;
alter table iskrik_private.nudges enable row level security;
revoke all on all tables in schema iskrik_private from public,anon,authenticated,service_role;

-- Walk an indexed, continuous run. Each real paired date earns one; a restored date earns zero.
create function iskrik_private.run_at(n uuid, d date) returns integer
language sql stable set search_path = '' as $$
 with recursive chain(day,points) as (
   select x.day,(x.seat1 and x.seat2)::int from iskrik_private.days x
   where x.nest=n and x.day=d and ((x.seat1 and x.seat2) or x.restored_at is not null)
   union all
   select x.day,(x.seat1 and x.seat2)::int from chain c join iskrik_private.days x
     on x.nest=n and x.day=c.day-1 and ((x.seat1 and x.seat2) or x.restored_at is not null)
 ) select coalesce(sum(points),0)::int from chain
$$;

-- Only bridge precisely one missed date, within 48 real hours of the end of that day,
-- at most once per rolling 30 days. On second eligible day the intervening date MUST be complete.
create function iskrik_private.bridge_day(n uuid, d date, tz text, at_time timestamptz) returns date
language plpgsql stable set search_path='' as $$
declare m date;
begin
 if exists(select from iskrik_private.days where nest=n and restored_at > at_time-interval '30 days') then return null; end if;
 for back in 1..2 loop
   m:=d-back;
   if at_time >= (((m+1)::timestamp at time zone tz) + interval '48 hours') then continue; end if;
   if exists(select from iskrik_private.days where nest=n and day=m and ((seat1 and seat2) or restored_at is not null)) then continue; end if;
   if back=2 and not exists(select from iskrik_private.days where nest=n and day=m+1 and seat1 and seat2) then continue; end if;
   if iskrik_private.run_at(n,m-1)>=3 then return m; end if;
 end loop;
 return null;
end $$;

create function iskrik_private.view_for(a bigint,t timestamptz) returns jsonb
language plpgsql stable set search_path='' as $$
declare u iskrik_private.people%rowtype; p iskrik_private.nests%rowtype; x iskrik_private.days%rowtype;
 d date; s int:=0; m date; st text; tz text:='Europe/Moscow';
begin
 select * into u from iskrik_private.people where actor=a;
 if u.nest is not null then select * into p from iskrik_private.nests where id=u.nest; tz:=p.timezone; end if;
 d:=(t at time zone tz)::date;
 if p.id is null then return jsonb_build_object('paired',false,'pair_tag','solo','pet_name','Искрик','stage',0,'streak',0,'best',0,'day',d,'timezone',tz,'my_checkin',false,'partner_checkin',false,'reminders',false,'can_restore',false,'status','solo'); end if;
 select * into x from iskrik_private.days where nest=p.id and day=d;
 s:=iskrik_private.run_at(p.id,case when coalesce(x.seat1 and x.seat2,false) then d else d-1 end);
 m:=iskrik_private.bridge_day(p.id,d,tz,t);
 st:=case when x.seat1 and x.seat2 then 'complete' when m is not null then 'restorable' when x.seat1 or x.seat2 then 'waiting' when s>0 then 'active' else 'ready' end;
 return jsonb_build_object('paired',true,'pair_tag',replace(p.id::text,'-',''),'pet_name',p.pet_name,
 'stage',case when s>=30 then 4 when s>=14 then 3 when s>=7 then 2 when s>=3 then 1 else 0 end,
 'streak',s,'best',greatest(s,p.best),'day',d,'timezone',tz,
 'my_checkin',coalesce(case when u.seat=1 then x.seat1 else x.seat2 end,false),
 'partner_checkin',coalesce(case when u.seat=1 then x.seat2 else x.seat1 end,false),
 'reminders',u.reminders,'can_restore',m is not null,'status',st);
end $$;

create function iskrik_private.sweep(t timestamptz) returns void language plpgsql set search_path='' as $$
begin
 -- Cheap, indexed housekeeping on ordinary use even without a reminder cron. An entirely idle DB
 -- needs a scheduled sweep if a hard physical retention deadline is required. SKIP LOCKED avoids
 -- housekeeping waiting for a different transaction's active invite or receipt.
 delete from iskrik_private.receipts r using (select actor,request_id from iskrik_private.receipts where created_at<t-interval '7 days' order by created_at limit 32 for update skip locked) gone where r.actor=gone.actor and r.request_id=gone.request_id;
 delete from iskrik_private.invites i using (select digest from iskrik_private.invites where expires_at<=t order by expires_at limit 8 for update skip locked) gone where i.digest=gone.digest;
 delete from iskrik_private.nudges a using (select actor,day from iskrik_private.nudges where day < (t at time zone 'UTC')::date-8 order by day limit 16 for update skip locked) gone where a.actor=gone.actor and a.day=gone.day;
end $$;

create function public.iskrik_action(p_actor bigint,p_action text,p_arg text default '',p_request_id text default '') returns jsonb
language plpgsql security definer set search_path='' as $$
declare t timestamptz:=statement_timestamp(); u iskrik_private.people%rowtype; p iskrik_private.nests%rowtype;
 rec iskrik_private.receipts%rowtype; i iskrik_private.invites%rowtype; x iskrik_private.days%rowtype;
 n uuid; d date; m date; c text; good boolean:=true; st jsonb; outp jsonb; dig bytea;
begin
 if p_actor is null or p_actor<=0 or p_actor>4503599627370495 then return jsonb_build_object('ok',false,'code','invalid_request','state',iskrik_private.view_for(null,t)); end if;
 if p_action='state' then return jsonb_build_object('ok',true,'code','state','state',iskrik_private.view_for(p_actor,t)); end if;
 if p_action is null or p_action not in ('invite','join','checkin','restore','rename','reminders','leave','forget') then return jsonb_build_object('ok',false,'code','unknown_action','state',iskrik_private.view_for(p_actor,t)); end if;
 if p_request_id is null or length(p_request_id) not between 1 and 128 or p_request_id !~ '^[A-Za-z0-9:_-]+$' or p_arg is null or octet_length(p_arg)>256 then return jsonb_build_object('ok',false,'code','invalid_request','state',iskrik_private.view_for(p_actor,t)); end if;
 -- Rare membership mutations share a short transaction lock; everyday activity uses only per-actor/per-pair locks.
 -- All topology actions take locks in the same order. No network calls inside any transaction.
 if p_action in ('invite','join','leave','forget') then perform pg_advisory_xact_lock(-73017301::bigint); end if;
 perform pg_advisory_xact_lock(p_actor);
 delete from iskrik_private.receipts where actor=p_actor and created_at<t-interval '7 days';
 select * into rec from iskrik_private.receipts where actor=p_actor and request_id=p_request_id and created_at >= t-interval '7 days';
 if found then
   good:=rec.ok; c:=rec.code;
   if rec.action<>p_action then good:=false; c:='invalid_request'; end if;
   outp:=jsonb_build_object('ok',good,'code',c,'state',iskrik_private.view_for(p_actor,t));
   if good and c='invite_created' then
     if exists(select from iskrik_private.invites where owner_id=p_actor and expires_at>t and digest=sha256(convert_to(p_arg,'UTF8'))) then outp:=outp||jsonb_build_object('invite_token',p_arg);
     else outp:=outp||jsonb_build_object('ok',false,'code','invalid_invite'); end if;
   end if;
   return outp;
 end if;
 -- Limit DB write amplification from one account. Throttled attempts create no durable receipt.
 if (select count(*) from iskrik_private.receipts where actor=p_actor and created_at>t-interval '1 minute')>=30 then return jsonb_build_object('ok',false,'code','throttled','state',iskrik_private.view_for(p_actor,t)); end if;
 select * into u from iskrik_private.people where actor=p_actor;
 if u.nest is not null then select * into p from iskrik_private.nests where id=u.nest for update;
   -- A partner may have closed this nest while this request was waiting to obtain its lock.
   if p.id is null then u.nest:=null; u.seat:=null; end if;
 end if;
 if p.id is not null then d:=(t at time zone p.timezone)::date; end if;
 if p_action='invite' then
   if u.nest is not null then good:=false; c:='already_paired';
   elsif p_arg !~ '^[0-9a-f]{32}$' then good:=false; c:='invalid_arg';
   else
     insert into iskrik_private.people(actor) values(p_actor) on conflict do nothing;
     insert into iskrik_private.invites(digest,owner_id,expires_at) values(sha256(convert_to(p_arg,'UTF8')),p_actor,t+interval '24 hours')
       on conflict(owner_id) do update set digest=excluded.digest,expires_at=excluded.expires_at;
     c:='invite_created';
   end if;
 elsif p_action='join' then
   if u.nest is not null then good:=false; c:='already_paired';
   else
     if p_arg ~ '^[0-9a-f]{32}$' then select * into i from iskrik_private.invites where digest=sha256(convert_to(p_arg,'UTF8')) and expires_at>t for update; end if;
     if i.owner_id is null then good:=false;c:='invalid_invite';
     elsif i.owner_id=p_actor then good:=false;c:='self_invite';
     elsif not exists(select from iskrik_private.people where actor=i.owner_id and nest is null) then good:=false;c:='invalid_invite';
     else
       insert into iskrik_private.nests default values returning id into n;
       update iskrik_private.people set nest=n,seat=1,reminders=false where actor=i.owner_id;
       insert into iskrik_private.people(actor,nest,seat,reminders) values(p_actor,n,2,false)
        on conflict(actor) do update set nest=n,seat=2,reminders=false;
       delete from iskrik_private.invites where owner_id in (p_actor,i.owner_id);
       c:='joined';
     end if;
   end if;
 elsif p_action in ('leave','forget') then
   if p_action='leave' and p.id is null then good:=false;c:='not_paired';
   elsif p_arg<>coalesce(replace(p.id::text,'-',''),'solo') then good:=false;c:='stale_confirmation';
   else
     if p.id is not null then
       delete from iskrik_private.nudges where actor in (select actor from iskrik_private.people where nest=p.id);
       -- Retain opaque receipts (no pair or content) until TTL: old Telegram retries must not affect a new pair.
       update iskrik_private.people set nest=null,seat=null,reminders=false where nest=p.id;
       delete from iskrik_private.nests where id=p.id;
     end if;
     if p_action='forget' then delete from iskrik_private.invites where owner_id=p_actor;delete from iskrik_private.receipts where actor=p_actor;delete from iskrik_private.people where actor=p_actor;c:='forgotten';
     else c:='left'; end if;
   end if;
 elsif p.id is null then good:=false;c:='not_paired';
 elsif p_action='checkin' then
   select * into x from iskrik_private.days where nest=p.id and day=d;
   if coalesce(case when u.seat=1 then x.seat1 else x.seat2 end,false) then c:='already_checked';
   else
     insert into iskrik_private.days(nest,day,seat1,seat2) values(p.id,d,u.seat=1,u.seat=2)
       on conflict(nest,day) do update set seat1=iskrik_private.days.seat1 or excluded.seat1,seat2=iskrik_private.days.seat2 or excluded.seat2 returning * into x;
     c:=case when x.seat1 and x.seat2 then 'day_complete' else 'checked_in' end;
     if c='day_complete' then update iskrik_private.nests set best=greatest(best,iskrik_private.run_at(p.id,d)) where id=p.id; end if;
   end if;
 elsif p_action='restore' then
   m:=iskrik_private.bridge_day(p.id,d,p.timezone,t);
   if m is null then good:=false;c:='restore_unavailable';
   else insert into iskrik_private.days(nest,day,restored_at) values(p.id,m,t) on conflict(nest,day) do update set restored_at=excluded.restored_at;
     update iskrik_private.nests set best=greatest(best,iskrik_private.run_at(p.id,d),iskrik_private.run_at(p.id,d-1)) where id=p.id;c:='restored'; end if;
 elsif p_action='rename' then
   if char_length(trim(p_arg)) not between 1 and 24 or trim(p_arg) ~ '[[:cntrl:]]' then good:=false;c:='invalid_name';
   else update iskrik_private.nests set pet_name=trim(p_arg) where id=p.id;c:='renamed'; end if;
 elsif p_action='reminders' then
   if p_arg not in ('on','off') then good:=false;c:='invalid_arg';
   else update iskrik_private.people set reminders=p_arg='on' where actor=p_actor;c:=case when p_arg='on' then 'reminders_on' else 'reminders_off' end; end if;
 end if;
 -- Keep no actor receipt after a successful erasure. A replay is harmless and remains guarded by pair_tag.
 if not (p_action='forget' and good) then
   insert into iskrik_private.receipts(actor,request_id,action,ok,code,created_at) values(p_actor,p_request_id,p_action,good,c,t)
     on conflict(actor,request_id) do update set action=excluded.action,code=excluded.code,ok=excluded.ok,created_at=excluded.created_at;
 end if;
 st:=iskrik_private.view_for(p_actor,t);outp:=jsonb_build_object('ok',good,'code',c,'state',st);
 if c='invite_created' and good then outp:=outp||jsonb_build_object('invite_token',p_arg); end if;
 perform iskrik_private.sweep(t);
 return outp;
end $$;

create function public.iskrik_claim_reminders(p_limit integer default 50) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb; t timestamptz:=statement_timestamp();
begin
 with candidates as (
   select u.actor, (t at time zone p.timezone)::date as day from iskrik_private.people u
   join iskrik_private.nests p on p.id=u.nest
   left join iskrik_private.days x on x.nest=p.id and x.day=(t at time zone p.timezone)::date
   where u.reminders and extract(hour from t at time zone p.timezone)>=19 and extract(hour from t at time zone p.timezone)<21
     and not coalesce(case when u.seat=1 then x.seat1 else x.seat2 end,false)
     and not exists(select from iskrik_private.nudges a where a.actor=u.actor and a.day=(t at time zone p.timezone)::date)
   order by u.actor limit greatest(0,least(coalesce(p_limit,50),100)) for update of u skip locked
 ), claimed as (
   insert into iskrik_private.nudges(actor,day) select actor,day from candidates on conflict do nothing returning actor
 ) select coalesce(jsonb_agg(jsonb_build_object('chat_id',actor::text) order by actor),'[]'::jsonb) into result from claimed;
 perform iskrik_private.sweep(t);
 return result;
end $$;
revoke all on all functions in schema iskrik_private from public,anon,authenticated,service_role;
revoke all on function public.iskrik_action(bigint,text,text,text) from public,anon,authenticated,service_role;
revoke all on function public.iskrik_claim_reminders(integer) from public,anon,authenticated,service_role;
grant execute on function public.iskrik_action(bigint,text,text,text) to service_role;
grant execute on function public.iskrik_claim_reminders(integer) to service_role;
commit;
