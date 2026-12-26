-- Искрик v2. Apply AFTER v1; no DROP/TRUNCATE, no reset, no rewriting existing check-ins.
begin;
alter table iskrik_private.days
 add column ritual1 text check (ritual1 is null or (seat1 and ritual1 in ('warm','feed','play'))),
 add column ritual2 text check (ritual2 is null or (seat2 and ritual2 in ('warm','feed','play')));
-- Null on an already-checked v1 seat is presented as classic “warm”. New v2 writes choose explicitly.
-- One private, cryptographically generated seed per active pair; necessarily replaced on re-pair.
-- No routing tokens, chat IDs, inline message IDs, raw queries or text of Telegram messages persisted.
create table iskrik_private.card_seeds (
 nest uuid primary key references iskrik_private.nests(id) on delete cascade,
 seed bytea not null default (uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()))
);
alter table iskrik_private.card_seeds enable row level security;
revoke all on iskrik_private.card_seeds from public,anon,authenticated,service_role;
create function iskrik_private.new_card_seed() returns trigger language plpgsql set search_path='' as $$
begin insert into iskrik_private.card_seeds(nest) values(new.id);return new;end $$;
create trigger iskrik_pair_new_seed after insert on iskrik_private.nests
 for each row execute function iskrik_private.new_card_seed();
insert into iskrik_private.card_seeds(nest) select id from iskrik_private.nests;
-- 32 hex characters fit Telegram's 64-byte callback limit, including the callback prefix.
-- This is an opaque *public routing label*, never a bearer credential: acceptance always requires the
-- server-authenticated actor's current pair and that pair's freshly computed local day in the same transaction.
-- Fixed-size seed/date and an allowlisted action are used only for deterministic pseudonyms and equality.
-- Exactly three distinct labels per pair/day; no INSERT, receiver ID or unbounded card table on user typing.
create function iskrik_private.card_label(k bytea,d date,m text) returns text
 language sql immutable strict set search_path='' as $$
 select left(encode(sha256(k || int4send(d-date '2000-01-01') || convert_to(m,'UTF8')),'hex'),32)
$$;
revoke all on function iskrik_private.new_card_seed() from public,anon,authenticated,service_role;
revoke all on function iskrik_private.card_label(bytea,date,text) from public,anon,authenticated,service_role;

create or replace function iskrik_private.view_for(a bigint,t timestamptz) returns jsonb
language plpgsql stable set search_path='' as $$
declare u iskrik_private.people%rowtype; p iskrik_private.nests%rowtype; x iskrik_private.days%rowtype;
 d date; s int:=0; m date; st text; tz text:='Europe/Moscow';
 mine text; partner text; mood text:='quiet'; week jsonb;
begin
 select * into u from iskrik_private.people where actor=a;
 if u.nest is not null then select * into p from iskrik_private.nests where id=u.nest; tz:=p.timezone; end if;
 d:=(t at time zone tz)::date;
 -- Compare seven actual date keys in the pair timezone; restored dates are not fabricated check-ins.
 select jsonb_agg(jsonb_build_object('day',d-offsets.back,
   'mine',coalesce(case when u.seat=1 then w.seat1 else w.seat2 end,false),
   'partner',coalesce(case when u.seat=1 then w.seat2 else w.seat1 end,false)) order by offsets.back desc)
 into week from generate_series(0,6) offsets(back) left join iskrik_private.days w on w.nest=p.id and w.day=d-offsets.back;
 if p.id is null then return jsonb_build_object('paired',false,'pair_tag','solo','pet_name','Искрик','stage',0,'streak',0,'best',0,'day',d,'timezone',tz,'my_checkin',false,'partner_checkin',false,'reminders',false,'can_restore',false,'status','solo','week',week,
 'ritual',jsonb_build_object('mine',null,'partner',null,'mood','quiet')); end if;
 select * into x from iskrik_private.days where nest=p.id and day=d;
 mine:=case when u.seat=1 and x.seat1 then coalesce(x.ritual1,'warm') when u.seat=2 and x.seat2 then coalesce(x.ritual2,'warm') end;
 partner:=case when u.seat=2 and x.seat1 then coalesce(x.ritual1,'warm') when u.seat=1 and x.seat2 then coalesce(x.ritual2,'warm') end;
 mood:=case when mine is null and partner is null then 'quiet' when mine is null or partner is null then 'waiting'
   when mine<>partner then 'together' when mine='feed' then 'fed' when mine='play' then 'playful' else 'warm' end;
 s:=iskrik_private.run_at(p.id,case when coalesce(x.seat1 and x.seat2,false) then d else d-1 end);
 m:=iskrik_private.bridge_day(p.id,d,tz,t);
 st:=case when x.seat1 and x.seat2 then 'complete' when m is not null then 'restorable' when x.seat1 or x.seat2 then 'waiting' when s>0 then 'active' else 'ready' end;
 return jsonb_build_object('paired',true,'pair_tag',replace(p.id::text,'-',''),'pet_name',p.pet_name,
 'stage',case when s>=30 then 4 when s>=14 then 3 when s>=7 then 2 when s>=3 then 1 else 0 end,
 'streak',s,'best',greatest(s,p.best),'day',d,'timezone',tz,
 'my_checkin',coalesce(case when u.seat=1 then x.seat1 else x.seat2 end,false),
 'partner_checkin',coalesce(case when u.seat=1 then x.seat2 else x.seat1 end,false),
 'reminders',u.reminders,'can_restore',m is not null,'status',st,'week',week,'ritual',jsonb_build_object('mine',mine,'partner',partner,'mood',mood));
end $$;


create or replace function public.iskrik_action(p_actor bigint,p_action text,p_arg text default '',p_request_id text default '') returns jsonb
language plpgsql security definer set search_path='' as $$
declare t timestamptz:=statement_timestamp(); u iskrik_private.people%rowtype; p iskrik_private.nests%rowtype;
 rec iskrik_private.receipts%rowtype; i iskrik_private.invites%rowtype; x iskrik_private.days%rowtype;
 n uuid; d date; m date; c text; good boolean:=true; st jsonb; outp jsonb; chosen text;
begin
 if p_actor is null or p_actor<=0 or p_actor>4503599627370495 then return jsonb_build_object('ok',false,'code','invalid_request','state',iskrik_private.view_for(null,t)); end if;
 if p_action='state' then return jsonb_build_object('ok',true,'code','state','state',iskrik_private.view_for(p_actor,t)); end if;
 if p_action is null or p_action not in ('invite','join','checkin','care','restore','rename','reminders','leave','forget') then return jsonb_build_object('ok',false,'code','unknown_action','state',iskrik_private.view_for(p_actor,t)); end if;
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
 elsif p_action='care' and p_arg not in ('warm','feed','play') then good:=false;c:='invalid_arg';
 elsif p_action in ('care','checkin') then
   chosen:=case when p_action='checkin' then 'warm' else p_arg end;
   select * into x from iskrik_private.days where nest=p.id and day=d;
   if coalesce(case when u.seat=1 then x.seat1 else x.seat2 end,false) then c:='already_checked';
   else
     insert into iskrik_private.days as prev(nest,day,seat1,seat2,ritual1,ritual2)
       values(p.id,d,u.seat=1,u.seat=2,case when u.seat=1 then chosen end,case when u.seat=2 then chosen end)
       on conflict(nest,day) do update set
         seat1=prev.seat1 or excluded.seat1, seat2=prev.seat2 or excluded.seat2,
         ritual1=case when not prev.seat1 and excluded.seat1 then excluded.ritual1 else prev.ritual1 end,
         ritual2=case when not prev.seat2 and excluded.seat2 then excluded.ritual2 else prev.ritual2 end
       returning * into x;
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


-- Issuing a card is a pure, constant-size read. The sender must already have joined the pair.
create function public.iskrik_inline_card(p_actor bigint,p_mode text) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare tok text;
begin
 if p_actor is null or p_actor not between 1 and 4503599627370495 then return jsonb_build_object('ok',false,'code','invalid_request'); end if;
 if p_mode is null or p_mode not in ('warm','feed','play') then return jsonb_build_object('ok',false,'code','invalid_arg'); end if;
 select iskrik_private.card_label(s.seed,(statement_timestamp() at time zone p.timezone)::date,p_mode)
 into tok from iskrik_private.people u join iskrik_private.nests p on p.id=u.nest
 join iskrik_private.card_seeds s on s.nest=p.id where u.actor=p_actor;
 if tok is null then return jsonb_build_object('ok',false,'code','not_paired'); end if;
 return jsonb_build_object('ok',true,'code','inline_card','token',tok);
end $$;

-- Authenticate in Telegram webhook, then compare only against the *current actor's own nest*.
-- Same lock order as iskrik_action: actor → nest. No fetch/HTTP inside the transaction.
-- The nest row lock spans comparison + existing daily check-in; no gap for re-pairing.
create function public.iskrik_inline_spark(p_actor bigint,p_token text,p_request_id text) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare k bytea; d date; ritual text; result jsonb;
begin
 if p_actor is null or p_actor not between 1 and 4503599627370495 or
    p_request_id is null or length(p_request_id) not between 1 and 128 or p_request_id !~ '^[A-Za-z0-9:_-]+$'
 then return jsonb_build_object('ok',false,'code','invalid_request'); end if;
 if p_token is null or length(p_token)<>32 or p_token !~ '^[0-9a-f]{32}$'
 then return jsonb_build_object('ok',false,'code','inline_unavailable'); end if;
 perform pg_advisory_xact_lock(p_actor);
 select s.seed,(statement_timestamp() at time zone p.timezone)::date into k,d
 from iskrik_private.people u join iskrik_private.nests p on p.id=u.nest
 join iskrik_private.card_seeds s on s.nest=p.id where u.actor=p_actor for update of p;
 if k is not null then
   select m into ritual from unnest(array['warm','feed','play']) modes(m)
   where iskrik_private.card_label(k,d,m)=p_token;
 end if;
 if ritual is null then return jsonb_build_object('ok',false,'code','inline_unavailable'); end if;
 result:=public.iskrik_action(p_actor,'care',ritual,p_request_id);
 -- The shared/forwarded card must never reveal even its participants' private state.
 return jsonb_build_object('ok',result->'ok','code',result->'code');
end $$;
revoke all on function public.iskrik_inline_card(bigint,text) from public,anon,authenticated,service_role;
revoke all on function public.iskrik_inline_spark(bigint,text,text) from public,anon,authenticated,service_role;
grant execute on function public.iskrik_inline_card(bigint,text) to service_role;
grant execute on function public.iskrik_inline_spark(bigint,text,text) to service_role;
commit;
