-- Only user-submitted text from the private Mini App pair chat. No Telegram group or DM ingestion.
begin;
create table iskrik_private.chat_threads(
 nest uuid primary key references iskrik_private.nests(id) on delete cascade,
 last_seq integer not null check(last_seq>0)
);
create table iskrik_private.chat_lines(
 nest uuid not null references iskrik_private.nests(id) on delete cascade,
 seq integer not null check (seq>0), seat smallint not null check(seat in(1,2)),
 request_id text not null, body text not null check (char_length(body) between 1 and 1000),
 created_at timestamptz not null default statement_timestamp(),
 primary key (nest,seq), unique (nest,seat,request_id)
);
create index iskrik_chat_line_expiry on iskrik_private.chat_lines(created_at);
alter table iskrik_private.chat_threads enable row level security;
alter table iskrik_private.chat_lines enable row level security;
revoke all on iskrik_private.chat_threads,iskrik_private.chat_lines from public,anon,authenticated,service_role;

create function public.iskrik_chat_purge() returns integer language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 with gone as(select nest,seq from iskrik_private.chat_lines where created_at<statement_timestamp()-interval '7 days'
               order by created_at limit 1000 for update skip locked)
 delete from iskrik_private.chat_lines l using gone g where (l.nest,l.seq)=(g.nest,g.seq);
 get diagnostics n = row_count; return n;
end $$;
revoke all on function public.iskrik_chat_purge() from public,anon,authenticated,service_role;
grant execute on function public.iskrik_chat_purge() to service_role;

create function public.iskrik_chat(p_actor bigint,p_action text,p_arg text,p_request_id text default '') returns jsonb
language plpgsql security definer set search_path='' as $$
declare t timestamptz:=statement_timestamp(); opts jsonb; p iskrik_private.nests%rowtype;
 seatno smallint; d date; latest integer; cutoff timestamptz:=statement_timestamp()-interval '7 days';
 cursor_v integer; is_after boolean:=false; lim integer:=30; outrows jsonb; more boolean; body_text text;
 l iskrik_private.chat_lines%rowtype; rr iskrik_private.receipts%rowtype; care jsonb;
 denied constant jsonb:='{"ok":false,"code":"stale_chat"}'::jsonb;
 bad constant jsonb:='{"ok":false,"code":"invalid_message"}'::jsonb;
begin
 if p_actor is null or p_actor not between 1 and 4503599627370495 or
 p_action is null or p_action not in('chat_read','chat_send') or p_arg is null or octet_length(p_arg)>8192 then return bad; end if;
 begin opts:=p_arg::jsonb; exception when others then return bad; end;
 if jsonb_typeof(opts) is distinct from 'object' or jsonb_typeof(opts->'pair_tag') is distinct from 'string' or (opts->>'pair_tag') !~ '^[0-9a-f]{32}$' then return denied; end if;
 if p_action='chat_send' then
  if p_request_id is null or p_request_id !~ '^web:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89aAbB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' or
     jsonb_typeof(opts->'text') is distinct from 'string' or (opts - array['pair_tag','text']::text[])<>'{}'::jsonb then return bad; end if;
  body_text:=btrim(replace(replace(opts->>'text',chr(13)||chr(10),chr(10)),chr(13),chr(10)), E' \t\n');
  if char_length(body_text) not between 1 and 1000 or translate(body_text,E'\n\t','') ~ '[[:cntrl:]]' or body_text ~ U&'[\202A-\202E\2066-\2069]' then return bad; end if;
  perform pg_advisory_xact_lock(p_actor);
  select n.* into p from iskrik_private.people u join iskrik_private.nests n on n.id=u.nest
   where u.actor=p_actor and replace(n.id::text,'-','')=(opts->>'pair_tag') for update of n;
 else
  if (opts - array['pair_tag','after','before']::text[])<>'{}'::jsonb or ((opts?'after') and (opts?'before')) then return bad; end if;
  if (opts?'after') or (opts?'before') then
    is_after:=opts?'after';
    if jsonb_typeof(coalesce(opts->'after',opts->'before')) is distinct from 'number'
       or coalesce(opts->>'after',opts->>'before') !~ '^[0-9]{1,10}$' then return bad; end if;
    begin cursor_v:=coalesce(opts->>'after',opts->>'before')::int;exception when others then return bad;end;
    if not is_after and cursor_v<1 then return bad; end if;
  end if;
  select n.* into p from iskrik_private.people u join iskrik_private.nests n on n.id=u.nest
    where u.actor=p_actor and replace(n.id::text,'-','')=(opts->>'pair_tag');
 end if;
 if p.id is null then return denied; end if;
 select seat into seatno from iskrik_private.people where actor=p_actor and nest=p.id;
 if seatno is null then return denied; end if;
 if p_action='chat_read' then
   -- All list operations are scoped to one current nest; an id in another pair is meaningless.
   with page as (select x.seq,x.seat,x.body,x.created_at from iskrik_private.chat_lines x
     where x.nest=p.id and x.created_at>=cutoff and
       (cursor_v is null or (is_after and x.seq>cursor_v) or (not is_after and x.seq<cursor_v))
     order by case when is_after then x.seq end asc,case when not is_after then x.seq end desc limit 31),
     ranked as(select page.*,row_number() over (order by case when is_after then seq end asc,case when not is_after then seq end desc) rn from page)
   select coalesce(jsonb_agg(jsonb_build_object('id',seq,'mine',seat=seatno,'text',body,'at',created_at) order by seq) filter(where rn<=lim),'[]'::jsonb),
     count(*)>lim into outrows,more from ranked;
   return jsonb_build_object('ok',true,'code','chat_read','messages',outrows,'has_more',more);
 end if;
 select * into rr from iskrik_private.receipts where actor=p_actor and request_id=p_request_id and created_at>=cutoff;
 if found then
   if rr.action<>'chat_send' then return bad; end if;
   select * into l from iskrik_private.chat_lines where nest=p.id and seat=seatno and request_id=p_request_id and created_at>=cutoff;
   if l.seq is null or l.body is distinct from body_text then return bad; end if;
   outrows:=jsonb_build_array(jsonb_build_object('id',l.seq,'mine',true,'text',l.body,'at',l.created_at));
   return iskrik_private.with_look(jsonb_build_object('ok',true,'code','chat_sent','messages',outrows,'has_more',false,'state',iskrik_private.view_for(p_actor,t)),p_actor);
 end if;
 if (select count(*) from iskrik_private.receipts where actor=p_actor and action='chat_send' and created_at>t-interval '15 seconds')>=8 or
    (select count(*) from iskrik_private.receipts where actor=p_actor and created_at>t-interval '1 minute')>=30 then
   return jsonb_build_object('ok',false,'code','throttled');
 end if;
 d:=(t at time zone p.timezone)::date;
 -- The nest lock spans both the canonical game action and the inserted chat line. No extra spark
 -- if the actor already played /spark, performed a ritual or used inline during this common day.
 if not exists(select from iskrik_private.days x where x.nest=p.id and x.day=d and (case seatno when 1 then x.seat1 else x.seat2 end)) then
   care:=public.iskrik_action(p_actor,'care','warm','chatauto:'||p_request_id);
   if not coalesce((care->>'ok')::boolean,false) then
      return jsonb_build_object('ok',false,'code',case when care->>'code'='throttled' then 'throttled' else 'stale_chat' end);
   end if;
 end if;
 insert into iskrik_private.chat_threads as th(nest,last_seq) values(p.id,1)
  on conflict(nest) do update set last_seq=th.last_seq+1 returning last_seq into latest;
 insert into iskrik_private.chat_lines(nest,seq,seat,request_id,body,created_at)
  values(p.id,latest,seatno,p_request_id,body_text,t);
 insert into iskrik_private.receipts(actor,request_id,action,ok,code,created_at) values(p_actor,p_request_id,'chat_send',true,'chat_sent',t)
   on conflict(actor,request_id) do update set action=excluded.action,ok=excluded.ok,code=excluded.code,created_at=excluded.created_at;
 delete from iskrik_private.chat_lines where nest=p.id and (seq<=latest-240 or created_at<cutoff);
 perform iskrik_private.sweep(t);
 return iskrik_private.with_look(jsonb_build_object('ok',true,'code','chat_sent','messages',jsonb_build_array(
  jsonb_build_object('id',latest,'mine',true,'text',body_text,'at',t)),'has_more',false,'state',iskrik_private.view_for(p_actor,t)),p_actor);
end $$;
revoke all on function public.iskrik_chat(bigint,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.iskrik_chat(bigint,text,text,text) to service_role;
commit;
