-- Tests du lot 2, étape 2 : espace de l'agent. Base jetable uniquement. Données fictives.
\set ON_ERROR_STOP 1
\pset footer off
begin;
\o /dev/null
create schema t;
create table t.res(n serial, nom text, ok boolean, detail text);
create table t.who(k text primary key, uid uuid);
insert into t.who values
 ('ifap_admin','a0000000-0000-0000-0000-000000000001'),
 ('a_admin','a0000000-0000-0000-0000-000000000002'),('a_formateur','a0000000-0000-0000-0000-000000000003'),
 ('b_admin','a0000000-0000-0000-0000-000000000004'),('agent','a0000000-0000-0000-0000-000000000005'),
 ('collegue','a0000000-0000-0000-0000-000000000006'),('double_admin','a0000000-0000-0000-0000-000000000007'),
 ('plateforme','a0000000-0000-0000-0000-000000000008'),('nouveau','a0000000-0000-0000-0000-000000000009');
insert into public.organizations(id,name,kind) values
 ('10000000-0000-0000-0000-000000000001','T IFAP','ifap'),
 ('10000000-0000-0000-0000-000000000002','T Collectivité A','collectivite'),
 ('10000000-0000-0000-0000-000000000003','T Collectivité B','collectivite');
insert into public.organization_members(organization_id,user_id,role)
select ('10000000-0000-0000-0000-00000000000'||o)::uuid, w.uid, r::public.member_role
from (values ('ifap_admin',1,'org_admin'),('a_admin',2,'org_admin'),('a_formateur',2,'trainer'),('b_admin',3,'org_admin'),
 ('agent',2,'learner'),('collegue',2,'learner'),('double_admin',2,'org_admin'),('double_admin',3,'org_admin'),
 ('plateforme',1,'platform_admin')) v(k,o,r) join t.who w using(k);

create function t.chk(nom text, qui text, q text, attendu text, conserver boolean default false) returns void language plpgsql as $f$
declare n bigint := 0; err text; code text; res boolean;
begin
  begin
    perform set_config('test.uid', coalesce((select uid::text from t.who where k=qui),''), true);
    if qui = 'anonyme' then set local role anon;
    elsif qui <> 'systeme' then set local role authenticated; end if;
    execute q; get diagnostics n = row_count;
    reset role;
    if not conserver then raise exception using errcode='ZZ999'; end if;
  exception
    when sqlstate 'ZZ999' then null;
    when others then err := sqlerrm; code := sqlstate;
  end;
  reset role;
  res := case
    when attendu='ok' then err is null and n>0
    when attendu='refus' then (err is null and n=0) or coalesce(code in ('42501','P0001','23505','23514'),false)
    else err is null and n=attendu::bigint end;
  insert into t.res(nom,ok,detail) values (nom,res,coalesce(code||' '||err, n||' ligne(s)'));
end $f$;

create function t.id(p text, n int) returns uuid language sql immutable as $$ select (p||'0000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid $$;
create function t.uid(k text) returns uuid language sql stable as $$ select uid from t.who w where w.k=$1 $$;
create function t.faire(qui text, q text) returns void language plpgsql as $f$
begin
  perform set_config('test.uid', coalesce(t.uid(qui)::text,''), true);
  if qui <> 'systeme' then set local role authenticated; end if;
  execute q; reset role; perform set_config('test.uid','',true);
end $f$;

-- Une agente passée de A à B ; la même formation du catalogue suivie chez les deux.
insert into public.learners(id,organization_id,user_id,first_name,last_name) values
 (t.id('2',1),t.id('1',2),t.uid('agent'),'Test','Agente'),
 (t.id('2',2),t.id('1',2),t.uid('collegue'),'Test','Collègue');
insert into public.courses(id,owner_organization_id,title,visibility,status)
select t.id('3',n),t.id('1',1),'T formation '||n,'ifap_catalog','published' from generate_series(1,3) n;
insert into public.evaluations(id,course_id,title,pass_score,is_required) values
 (t.id('5',1),t.id('3',1),'E1',50,true),(t.id('5',2),t.id('3',2),'E2',50,true);
insert into public.evaluation_questions(id,evaluation_id,question_text,question_type,points,position)
select t.id('6',n),t.id('5',n),'Q','single_choice',1,1 from generate_series(1,2) n;
insert into public.evaluation_options(id,question_id,option_text,is_correct,position)
select t.id('7',n),t.id('6',n),'Oui',true,1 from generate_series(1,2) n;
insert into public.deployments(id,course_id,target_organization_id,status,enrollment_mode) values
 (t.id('8',1),t.id('3',1),t.id('1',2),'available','manager'),(t.id('8',2),t.id('3',2),t.id('1',2),'available','manager'),
 (t.id('8',3),t.id('3',1),t.id('1',3),'available','manager'),(t.id('8',4),t.id('3',3),t.id('1',2),'available','manager');
-- l'identifiant 9/1 (ancienne période) précède 9/3 : l'ordre par identifiant choisirait l'ancienne
insert into public.enrollments(id,deployment_id,learner_id,status) values
 (t.id('9',1),t.id('8',1),t.id('2',1),'enrolled'),(t.id('9',2),t.id('8',2),t.id('2',1),'enrolled'),
 (t.id('9',4),t.id('8',4),t.id('2',1),'enrolled'),(t.id('9',5),t.id('8',1),t.id('2',2),'enrolled');
update public.learners set ended_on=started_on where id=t.id('2',1);
delete from public.organization_members where user_id=t.uid('agent');
insert into public.learners(id,organization_id,user_id,first_name,last_name) values (t.id('2',11),t.id('1',3),t.uid('agent'),'Test','Agente');
insert into public.organization_members(organization_id,user_id,role) values (t.id('1',3),t.uid('agent'),'learner');
insert into public.enrollments(id,deployment_id,learner_id,status) values (t.id('9',3),t.id('8',3),t.id('2',11),'enrolled');

-- 1. Mes employeurs
select t.chk('agente : ses deux périodes','agent','select * from public.my_affiliations()','2');
select t.chk('nom de l''ancien employeur','agent',$s$select 1 from public.my_affiliations() where organization_name='T Collectivité A' and ended_on is not null$s$,'1');
select t.chk('nom de l''employeur actuel','agent',$s$select 1 from public.my_affiliations() where organization_name='T Collectivité B' and ended_on is null and is_active$s$,'1');
select t.chk('collègue : sa seule période','collegue','select * from public.my_affiliations()','1');
select t.chk('admin sans fiche : rien','a_admin','select * from public.my_affiliations()','0');
select t.chk('anonyme : refus','anonyme','select * from public.my_affiliations()','refus');
select t.chk('l''ancienne organisation reste illisible','agent',format('select 1 from public.organizations where id=%L',t.id('1',2)),'0');

-- 2. Évaluation rattachée à l'inscription désignée
create function t.rendre(ev int, enr int default null) returns text language sql as $$
 select format('select * from public.submit_evaluation(%L,%L::jsonb%s)',t.id('5',ev),jsonb_build_object(t.id('6',ev)::text,jsonb_build_array(t.id('7',ev))),
   case when enr is null then '' else format(',%L',t.id('9',enr)) end) $$;
create function t.copies(fiche int) returns text language sql as $$ select format('select 1 from public.evaluation_attempts where learner_id=%L',t.id('2',fiche)) $$;
select t.chk('inscription d''autrui : refus','agent',t.rendre(1,5),'refus');
select t.chk('inscription d''une autre formation : refus','agent',t.rendre(1,2),'refus');
select t.chk('inscription inconnue : refus','agent',t.rendre(1,99),'refus');
select t.chk('collègue sur l''inscription de l''agente : refus','collegue',t.rendre(1,1),'refus');
select t.chk('anonyme : refus','anonyme',t.rendre(1,1),'refus');
select t.faire('a_admin',format('select public.cancel_enrollment(%L)',t.id('9',4)));
select t.chk('rien n''a été écrit','systeme','select 1 from public.evaluation_attempts','0');

-- sans inscription désignée : la période ouverte est préférée
select t.faire('agent',t.rendre(1));
select t.chk('sans désignation : copie sur la période ouverte','systeme',t.copies(11),'1');
select t.chk('rien sur la période terminée','systeme',t.copies(1),'0');
select t.chk('nouvelle inscription terminée','systeme',format($s$select 1 from public.enrollments where id=%L and status='completed'$s$,t.id('9',3)),'1');
select t.chk('ancienne inscription inchangée','systeme',format($s$select 1 from public.enrollments where id=%L and status='enrolled'$s$,t.id('9',1)),'1');
-- avec désignation : l'ancienne période
select t.faire('agent',t.rendre(1,1));
select t.chk('désignée : copie sur l''ancienne période','systeme',t.copies(1),'1');
select t.chk('ancienne inscription terminée','systeme',format($s$select 1 from public.enrollments where id=%L and status='completed'$s$,t.id('9',1)),'1');
select t.chk('désignée : la nouvelle période n''a qu''une copie','systeme',t.copies(11),'1');
-- une seule période possible, terminée : acceptée sans désignation
select t.chk('sans désignation, période terminée seule : acceptée','agent',t.rendre(2),'ok');
select t.chk('inscription annulée : refus','agent',format('select * from public.submit_evaluation(%L,%L::jsonb,%L)',t.id('5',1),jsonb_build_object(t.id('6',1)::text,jsonb_build_array(t.id('7',1))),t.id('9',4)),'refus');
update public.deployments set status='archived' where id=t.id('8',2);
select t.chk('déploiement archivé : refus','agent',t.rendre(2,2),'refus');
update public.learners set is_active=false where id=t.id('2',1);
select t.chk('fiche suspendue : refus','agent',t.rendre(1,1),'refus');

-- 3. Sans employeur
update public.learners set is_active=true where id=t.id('2',1);
update public.learners set ended_on=started_on where id=t.id('2',11);
delete from public.organization_members where user_id=t.uid('agent');
select t.chk('sans employeur : ses périodes restent lisibles','agent','select * from public.my_affiliations() where ended_on is not null','2');
select t.chk('sans employeur : catalogue en consultation','agent',$s$select 1 from public.courses where visibility='ifap_catalog' and status='published'$s$,'3');
select t.chk('sans employeur : ses inscriptions restent lisibles','agent','select 1 from public.enrollments','4');
select t.chk('sans employeur : nouvelle inscription refusée','agent',format($s$insert into public.enrollments(deployment_id,learner_id,status,enrollment_mode) values (%L,%L,'enrolled','self_service')$s$,t.id('8',4),t.id('2',11)),'refus');

\o
select n, case when ok then 'OK ' else 'ECHEC' end as r, nom, left(detail,90) detail from t.res where not ok order by n;
select count(*) filter (where ok) as reussis, count(*) filter (where not ok) as echecs from t.res;
rollback;
