-- Réparations : évaluation, lien d'inscription, classe virtuelle. Base jetable uniquement. Données fictives.
\set ON_ERROR_STOP 1
\pset footer off
begin;
\o /dev/null
create schema t;
create table t.res(n serial, nom text, ok boolean, detail text);
create table t.who(k text primary key, uid uuid);
insert into t.who select k, ('a0000000-0000-0000-0000-00000000000'||i)::uuid from (values
 ('ifap_admin',1),('ifap_formateur',2),('col_admin',3),('col_formateur',4),('apprenant',5),('second',6),('agent_ifap',7),('autre_admin',8)) v(k,i);
create function t.id(p text, i int) returns uuid language sql immutable as $$ select (p||'0000000-0000-0000-0000-'||lpad(i::text,12,'0'))::uuid $$;
insert into public.organizations(id,name,kind) values (t.id('1',1),'T IFAP','ifap'),(t.id('1',2),'T Commune','collectivite'),(t.id('1',3),'T Autre','collectivite');
insert into public.organization_members(organization_id,user_id,role)
select t.id('1',o), w.uid, r::public.member_role from (values ('ifap_admin',1,'org_admin'),('ifap_formateur',1,'trainer'),('col_admin',2,'org_admin'),
 ('col_formateur',2,'trainer'),('apprenant',2,'learner'),('second',2,'learner'),('agent_ifap',1,'learner'),('autre_admin',3,'org_admin')) v(k,o,r) join t.who w using(k);
insert into public.learners(id,organization_id,user_id,first_name,last_name)
select t.id('2',i), t.id('1',o), (select uid from t.who where k=who), 'Test', who from (values (1,2,'apprenant'),(2,2,'second'),(3,1,'agent_ifap')) v(i,o,who);
-- 1 en ligne complète, 2 sans condition, 3 ressources seules, 4 présentiel chez un tiers, 5 présentiel interne IFAP,
-- 6 libre inscription, 7 formation de la commune avec séance, 8 ressource + séance chez un tiers
insert into public.courses(id,owner_organization_id,title,visibility,status)
select t.id('3',i), t.id('1',case when i=7 then 2 else 1 end), 'T cours '||i, case when i=7 then 'private' else 'ifap_catalog' end,'published' from generate_series(1,8) i;
insert into public.course_modules(id,course_id,title,position,content_type) select t.id('4',i),t.id('3',i),'M',1,'text' from generate_series(1,8) i;
insert into public.course_resources(id,course_id,module_id,title,resource_type,is_required) values
 (t.id('b',11),t.id('3',1),t.id('4',1),'R','pdf',true),(t.id('b',31),t.id('3',3),t.id('4',3),'R','pdf',true),
 (t.id('b',32),t.id('3',3),t.id('4',3),'Facultative','pdf',false),(t.id('b',33),t.id('3',3),null,'Hors module','pdf',true),
 (t.id('b',61),t.id('3',6),t.id('4',6),'R','pdf',true),(t.id('b',81),t.id('3',8),t.id('4',8),'R','pdf',true);
insert into public.evaluations(id,course_id,title,pass_score,is_required) values (t.id('5',1),t.id('3',1),'E1',50,true),(t.id('5',2),t.id('3',1),'E2',50,true);
insert into public.deployments(id,course_id,target_organization_id,status,enrollment_mode)
select t.id('8',i), t.id('3',i), t.id('1',case when i=5 then 1 else 2 end), 'available', case when i=6 then 'self_service' else 'manager' end::public.enrollment_mode from generate_series(1,8) i;
-- inscription n : déploiement d, apprenant l
create function t.enr(i int, d int, l int, extra text default '', vals text default '') returns text language sql as $$
 select format('insert into public.enrollments(id,deployment_id,learner_id,enrollment_mode%s) values (%L,%L,%L,%L%s)',extra,t.id('9',i),t.id('8',d),t.id('2',l),
  case when d=6 then 'self_service' else 'manager' end,vals) $$;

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
  reset role; perform set_config('test.uid','',true);
  res := case
    when attendu='ok' then err is null and n>0
    when attendu='refus' then (err is null and n=0) or coalesce(code in ('42501','P0001','23505','23503'),false)
    else err is null and n=attendu::bigint end;
  insert into t.res(nom,ok,detail) values (nom,res,coalesce(code||' '||err, n||' ligne(s)'));
end $f$;
-- état d'une inscription : statut, progression, attestations (total), attestations valides
create function t.etat(nom text, i int, st text, prog numeric, att int, valides int default null) returns void language plpgsql as $f$
declare r record;
begin
  select e.status, e.progress,
    (select count(*) from public.attestations a where a.enrollment_id=e.id) a,
    (select count(*) from public.attestations a where a.enrollment_id=e.id and a.revoked_at is null) v
  into r from public.enrollments e where e.id=t.id('9',i);
  insert into t.res(nom,ok,detail) values (nom, coalesce(r.status=st and r.progress=prog and r.a=att and r.v=coalesce(valides,att),false),
    format('%s %s%% att=%s valides=%s', r.status, r.progress, r.a, r.v));
end $f$;
create function t.act(i int, typ text, res int default null, md int default null) returns text language sql as $$
 select format('insert into public.learning_activity_log(enrollment_id,activity_type,resource_id,module_id) values (%L,%L,%L,%L)',t.id('9',i),typ,
  case when res is not null then t.id('b',res) end, case when md is not null then t.id('4',md) end) $$;
create function t.tentative(ev int, l int) returns text language sql as $$
 select format('insert into public.evaluation_attempts(evaluation_id,learner_id,score,passed) values (%L,%L,100,true)',t.id('5',ev),t.id('2',l)) $$;
create function t.rpc(f text, i int, motif text default null) returns text language sql as $$
 select format('select public.%I(%L%s)',f,t.id('9',i),case when motif is not null then ','||quote_literal(motif) else '' end) $$;
-- l'identifiant est lu par le système : le refus vient de la fonction, pas d'une attestation invisible
create function t.revoquer(i int, motif text) returns text language sql as $$
 select format('select public.revoke_attestation(%L,%L)',(select id from public.attestations where enrollment_id=t.id('9',i) order by revoked_at nulls first limit 1),motif) $$;
create function t.seance(i int, d int, seuil int default 80) returns text language sql as $$
 select format('insert into public.sessions(id,deployment_id,title,start_at,end_at,required_attendance_percent) values (%L,%L,''S'',now()-interval ''2 hours'',now()-interval ''1 hour'',%s)',t.id('c',i),t.id('8',d),seuil) $$;
create function t.porter(s int, i int) returns text language sql as $$
 select format('insert into public.session_enrollments(session_id,enrollment_id) values (%L,%L)',t.id('c',s),t.id('9',i)) $$;
create function t.presence(s int, l int, present boolean) returns text language sql as $$
 select format('insert into public.attendance(session_id,learner_id,present) values (%L,%L,%L) on conflict (session_id,learner_id) do update set present=excluded.present',t.id('c',s),t.id('2',l),present) $$;

insert into public.evaluation_questions(id,evaluation_id,question_text,question_type,position,points) values
 (t.id('6',1),t.id('5',1),'Q1','single_choice',1,1),(t.id('6',2),t.id('5',1),'Q2','multiple_choice',2,1);
insert into public.evaluation_options(id,question_id,option_text,is_correct,position) values
 (t.id('7',11),t.id('6',1),'vrai',true,1),(t.id('7',12),t.id('6',1),'faux',false,2),
 (t.id('7',21),t.id('6',2),'a',true,1),(t.id('7',22),t.id('6',2),'b',true,2),(t.id('7',23),t.id('6',2),'c',false,3);
create function t.copie(q1 int, q2 int[]) returns jsonb language sql as $$
 select jsonb_build_object(t.id('6',1)::text, jsonb_build_array(t.id('7',q1)), t.id('6',2)::text, (select jsonb_agg(t.id('7',x)) from unnest(q2) x)) $$;
create function t.soumettre(a jsonb, ev int default 1) returns text language sql as $$
 select format('select * from public.submit_evaluation(%L,%L::jsonb)',t.id('5',ev),a) $$;
create function t.note(nom text, l int, attendu numeric, reussi boolean) returns void language sql as $$
 insert into t.res(nom,ok,detail) select nom, coalesce(score=attendu and passed=reussi,false), coalesce(score::text,'aucune')||' '||coalesce(passed::text,'')
 from (select 1) x left join lateral (select score,passed from public.evaluation_attempts where learner_id=t.id('2',l) order by attempted_at desc, score desc limit 1) a on true $$;

-- A. Évaluation
select t.chk('A1 non inscrit : refus','apprenant',t.soumettre(t.copie(11,'{21,22}')),'refus');
select t.chk('A2 inscription','col_admin',t.enr(1,1,1),'ok',true);
select t.chk('A3 anonyme refusé','anonyme',t.soumettre(t.copie(11,'{21,22}')),'refus');
select t.chk('A4 autre agent non inscrit refusé','second',t.soumettre(t.copie(11,'{21,22}')),'refus');
select t.chk('A5 réponses incomplètes refusées','apprenant',t.soumettre(jsonb_build_object(t.id('6',1)::text, jsonb_build_array(t.id('7',11)))),'refus');
select t.chk('A6 réponse non tabulaire refusée','apprenant',t.soumettre(jsonb_build_object(t.id('6',1)::text,'x',t.id('6',2)::text,'y')),'refus');
select t.chk('A7 aucune tentative gardée après refus','systeme','select * from public.evaluation_attempts','0');
select t.chk('A8 copie à moitié juste','apprenant',t.soumettre(t.copie(11,'{21}')),'1',true);
select t.note('A9 note 50, seuil 50 atteint',1,50,true);
delete from public.evaluation_attempts;
select t.chk('A10 case en trop : question fausse','apprenant',t.soumettre(t.copie(12,'{21,22,23}')),'1',true);
select t.note('A11 note 0',1,0,false);
delete from public.evaluation_responses; delete from public.evaluation_attempts;
select t.chk('A12 copie juste','apprenant',t.soumettre(t.copie(11,'{22,21}')),'1',true);
select t.note('A13 note 100',1,100,true);
select t.chk('A14 évaluation comptée dans la progression','systeme',format('select 1 from public.enrollments where id=%L and progress>0 and status=''in_progress''',t.id('9',1)),'1');
select t.chk('A15 le stagiaire ne modifie pas ses réponses corrigées','apprenant','update public.evaluation_responses set points_awarded=99, is_correct=true','refus');
select t.chk('A16 ni n''en supprime','apprenant','delete from public.evaluation_responses','refus');
select t.chk('A17 il les relit','apprenant','select * from public.evaluation_responses','2');
select t.chk('A18 un autre agent ne les lit pas','second','select * from public.evaluation_responses','0');
select t.chk('A19 les bonnes réponses restent cachées','apprenant','select is_correct from public.evaluation_options','refus');
update public.enrollments set status='cancelled' where id=t.id('9',1);
select t.chk('A20 inscription annulée : refus','apprenant',t.soumettre(t.copie(11,'{21,22}')),'refus');

-- B. Lien d'inscription
update public.deployments set enrollment_mode='link' where id in (t.id('8',2),t.id('8',3));
insert into public.enrollment_links(id,deployment_id,token,max_uses,expires_at,is_active) values
 (t.id('d',1),t.id('8',2),t.id('e',1),1,null,true),(t.id('d',2),t.id('8',3),t.id('e',2),null,now()-interval '1 day',true);
create function t.lien(i int) returns text language sql as $$ select format('select * from public.enroll_with_link(%L)',t.id('e',i)) $$;
select t.chk('B1 anonyme refusé','anonyme',t.lien(1),'refus');
select t.chk('B2 agent d''une autre organisation refusé','agent_ifap',t.lien(1),'refus');
select t.chk('B3 compte sans fiche refusé','autre_admin',t.lien(1),'refus');
select t.chk('B4 lien expiré refusé','apprenant',t.lien(2),'refus');
select t.chk('B5 inscription par le lien','apprenant',t.lien(1),'1',true);
select t.chk('B6 inscription créée à « inscrit »','systeme',format('select 1 from public.enrollments where deployment_id=%L and learner_id=%L and status=''enrolled'' and enrollment_mode=''link''',t.id('8',2),t.id('2',1)),'1');
select t.chk('B7 lien épuisé pour le suivant','second',t.lien(1),'refus');
select t.chk('B8 rouvrir le lien : même inscription','apprenant',t.lien(1),'1',true);
select t.chk('B9 compteur à 1','systeme',format('select 1 from public.enrollment_links where id=%L and uses_count=1',t.id('d',1)),'1');
update public.enrollments set status='cancelled' where deployment_id=t.id('8',2);
select t.chk('B10 inscription annulée : pas de faux succès','apprenant',t.lien(1),'refus');

-- C. Classe virtuelle
create function t.evt(k text) returns text language sql as $$
 select format('select 1 where public.record_virtual_classroom_event(''microsoft_teams'',%L,''m1'',''participant.joined'',now(),''{}''::jsonb) is not null',k) $$;
select t.chk('C1 anonyme refusé','anonyme',t.evt('a'),'refus');
select t.chk('C2 utilisateur connecté refusé','ifap_admin',t.evt('a'),'refus');
create function t.service(nom text, q text, attendu bigint) returns void language plpgsql as $f$
declare n bigint; err text;
begin
  begin set local role service_role; execute q; get diagnostics n = row_count; exception when others then err := sqlerrm; end;
  reset role;
  insert into t.res(nom,ok,detail) values (nom, coalesce(n=attendu,false), coalesce(err, n||' ligne(s)'));
end $f$;
select t.service('C3 le serveur enregistre un événement',t.evt('a'),1);
select t.service('C4 doublon ignoré',t.evt('a'),0);

\o
select n, nom, left(detail,110) detail from t.res where not ok order by n;
select count(*) filter (where ok) as reussis, count(*) filter (where not ok) as echecs from t.res;
rollback;
