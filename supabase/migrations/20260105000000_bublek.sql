-- Бублек: имя по умолчанию для НОВЫХ питомцев и предпросмотра без пары.
-- Forward only; existing names (including the old default), wardrobes, streaks,
-- invitations, receipts, chat history and permissions are unchanged.
begin;
alter table iskrik_private.nests alter column pet_name set default 'Бублек';

-- Keep the precise v2 state implementation; only the solo preview's literal changes.
-- CREATE OR REPLACE preserves the signature, ACLs and existing caller dependencies.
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
 if p.id is null then return jsonb_build_object('paired',false,'pair_tag','solo','pet_name','Бублек','stage',0,'streak',0,'best',0,'day',d,'timezone',tz,'my_checkin',false,'partner_checkin',false,'reminders',false,'can_restore',false,'status','solo','week',week,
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
commit;
