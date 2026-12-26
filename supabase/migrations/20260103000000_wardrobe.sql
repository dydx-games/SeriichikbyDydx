-- Искрик 3: общий гардероб. Это миграция вперёд: пары, приглашения, дни, согласия,
-- настройки, receipts и метки v1/v2 не пересоздаются. Старая клиентская версия совместима.
begin;

-- Source of truth for unlocks on the server. No currency and no random drops.
create function iskrik_private.look_min(slot text, item text) returns integer
language sql immutable strict set search_path='' as $sql$
  select c.days from (values
    ('skin','amber',0),('skin','cream',0),('skin','moss',0),('skin','plum',3),('skin','tide',7),('skin','ink',14),
    ('accessory','none',0),('accessory','scarf',0),('accessory','leaf',0),('accessory','beret',3),('accessory','satchel',7),('accessory','crown',30),
    ('scene','meadow',0),('scene','attic',0),('scene','tram',3),('scene','pier',7),
    ('decor','none',0),('decor','mug',0),('decor','plant',0),('decor','books',3),('decor','lantern',7),('decor','radio',14)
  ) c(category,id,days) where c.category=slot and c.id=item
$sql$;
revoke all on function iskrik_private.look_min(text,text) from public, anon, authenticated, service_role;
alter table iskrik_private.nests
 add column skin text not null default 'amber' check (iskrik_private.look_min('skin',skin) is not null),
 add column accessory text not null default 'none' check (iskrik_private.look_min('accessory',accessory) is not null),
 add column scene text not null default 'meadow' check (iskrik_private.look_min('scene',scene) is not null),
 add column decor text not null default 'none' check (iskrik_private.look_min('decor',decor) is not null),
 add column look_rev integer not null default 0 check (look_rev>=0);
-- Only a digest of a bounded preset patch; never Telegram text, initData or user-entered names.
alter table iskrik_private.receipts add column look_request_hash bytea;

-- Always project the outfit through the actor's current membership. Anonymous/solo players
-- and old states for a departed pair get the public starter palette, not another pair's wardrobe.
create function iskrik_private.with_look(r jsonb, a bigint) returns jsonb
language sql stable set search_path='' as $sql$
 select jsonb_set(r,'{state,look}',coalesce(
   (select jsonb_build_object('skin',n.skin,'accessory',n.accessory,'scene',n.scene,'decor',n.decor,'rev',n.look_rev)
    from iskrik_private.people u join iskrik_private.nests n on n.id=u.nest
    where u.actor=a and replace(n.id::text,'-','')= r #>> '{state,pair_tag}'),
   '{"skin":"amber","accessory":"none","scene":"meadow","decor":"none","rev":0}'::jsonb))
$sql$;
revoke all on function iskrik_private.with_look(jsonb,bigint) from public, anon, authenticated, service_role;

-- Preserve v2's exact implementation behind a server-only dispatcher. Its old schema and
-- direct EXECUTE grant are removed; the exposed RPC signature, roles and defaults do not change.
alter function public.iskrik_action(bigint,text,text,text) set schema iskrik_private;
alter function iskrik_private.iskrik_action(bigint,text,text,text) rename to action_v2;
revoke all on function iskrik_private.action_v2(bigint,text,text,text) from public,anon,authenticated,service_role;

create function public.iskrik_action(p_actor bigint,p_action text,p_arg text default '',p_request_id text default '') returns jsonb
language plpgsql security definer set search_path='' as $pl$
declare
 t timestamptz:=statement_timestamp(); p iskrik_private.nests%rowtype;
 r iskrik_private.receipts%rowtype; j jsonb; k text; item text; reqhash bytea;
 needed integer; c text; good boolean:=false; write_receipt boolean:=false; new_look jsonb;
begin
 if p_action is distinct from 'dress' then
   return iskrik_private.with_look(iskrik_private.action_v2(p_actor,p_action,p_arg,p_request_id),p_actor);
 end if;
 if p_actor is null or p_actor not between 1 and 4503599627370495 or
    p_request_id is null or length(p_request_id) not between 1 and 128 or p_request_id !~ '^[A-Za-z0-9:_-]+$' then
   c:='invalid_request';
 elsif p_arg is null or octet_length(p_arg)>512 then c:='invalid_look';
 else
   begin j:=p_arg::jsonb;
   exception when invalid_text_representation or numeric_value_out_of_range or untranslatable_character then j:=null; end;
   if jsonb_typeof(j) is distinct from 'object' then c:='invalid_look';
   elsif jsonb_typeof(j->'pair_tag') is distinct from 'string' or (j->>'pair_tag') !~ '^[0-9a-f]{32}$'
      or jsonb_typeof(j->'rev') is distinct from 'number' or (j->>'rev') !~ '^(0|[1-9][0-9]{0,9})$'
      or not (j ?| array['skin','accessory','scene','decor'])
      or (j-array['skin','accessory','scene','decor','rev','pair_tag']) <> '{}'::jsonb then c:='invalid_look';
   end if;
 end if;
 if c is null then
   perform pg_advisory_xact_lock(p_actor);
   select n.* into p from iskrik_private.people u join iskrik_private.nests n on n.id=u.nest
    where u.actor=p_actor for update of n;
   if p.id is null then c:='not_paired';
   elsif replace(p.id::text,'-','')<>j->>'pair_tag' then c:='stale_look';
   else
     -- Pair tag is checked before idempotency so a receipt can never authorise re-pairing.
     reqhash:=sha256(convert_to(j::text,'UTF8'));
     delete from iskrik_private.receipts where actor=p_actor and created_at<t-interval '7 days';
     select * into r from iskrik_private.receipts where actor=p_actor and request_id=p_request_id;
     if found then
       if r.action='dress' and r.look_request_hash=reqhash then c:=r.code;good:=r.ok;
       else c:='invalid_request'; end if;
     elsif (select count(*) from iskrik_private.receipts where actor=p_actor and created_at>t-interval '1 minute')>=30 then c:='throttled';
     else
       write_receipt:=true;
       if j->>'rev'<>p.look_rev::text then c:='stale_look';
       else
         foreach k in array array['skin','accessory','scene','decor'] loop
           if j ? k then
             item:=j->>k;
             needed:=iskrik_private.look_min(k,item);
             if jsonb_typeof(j->k) is distinct from 'string' or needed is null then c:='invalid_look';exit;end if;
             if needed>p.best then c:='look_locked';exit;end if;
           end if;
         end loop;
         if c is null then
           new_look:=jsonb_build_object('skin',p.skin,'accessory',p.accessory,'scene',p.scene,'decor',p.decor) || (j-array['rev','pair_tag']);
           if p.skin=new_look->>'skin' and p.accessory=new_look->>'accessory' and p.scene=new_look->>'scene' and p.decor=new_look->>'decor' then c:='unchanged';
           else
             update iskrik_private.nests set skin=new_look->>'skin',accessory=new_look->>'accessory',
               scene=new_look->>'scene',decor=new_look->>'decor',look_rev=look_rev+1 where id=p.id;
             c:='dressed';
           end if;
           good:=true;
         end if;
       end if;
     end if;
   end if;
 end if;
 if write_receipt then
   insert into iskrik_private.receipts(actor,request_id,action,ok,code,created_at,look_request_hash)
   values(p_actor,p_request_id,'dress',good,c,t,reqhash);
   perform iskrik_private.sweep(t);
 end if;
 return iskrik_private.with_look(jsonb_build_object('ok',good,'code',c,'state',iskrik_private.view_for(p_actor,t)),p_actor);
end $pl$;
revoke all on function public.iskrik_action(bigint,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.iskrik_action(bigint,text,text,text) to service_role;
commit;
