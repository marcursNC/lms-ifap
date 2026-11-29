-- Éditeur d'évaluations. Base jetable uniquement. Données fictives.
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

-- brouillon : k=type, corrects = rangs des bonnes réponses
create function t.q(typ text, corrects int[], n int default 3, pts numeric default 1) returns jsonb language sql as $$
 select jsonb_build_object('text','Question','type',typ,'points',pts,'explanation','Parce que',
  'options',(select jsonb_agg(jsonb_build_object('text','R'||i,'correct',i = any(corrects)) order by i) from generate_series(1,n) i)) $$;
create function t.ev(variadic qs jsonb[]) returns jsonb language sql as $$
 select jsonb_build_object('title','Quiz','description','D','pass_score',50,'is_required',true,'questions',to_jsonb(qs)) $$;
create function t.save(d jsonb, c int default 2, ev uuid default null) returns text language sql as $$
 select format('select public.save_evaluation(%L,%L::jsonb,%L)',t.id('3',c),d,ev) $$;
create function t.mienne() returns uuid language sql as $$ select id from public.evaluations where course_id=t.id('3',2) limit 1 $$;
create function t.lire(c int default 2) returns text language sql as $$ select format('select public.get_course_evaluations(%L)',t.id('3',c)) $$;
create function t.del() returns text language sql as $$ select format('select public.delete_evaluation(%L)',t.mienne()) $$;
create function t.vrai(nom text, cond boolean) returns void language sql as $$ insert into t.res(nom,ok,detail) values (nom,coalesce(cond,false),'') $$;

-- E. Droits
select t.chk('E1 anonyme : pas d''écriture','anonyme',t.save(t.ev(t.q('single_choice','{1}'))),'refus');
select t.chk('E2 stagiaire : refus','apprenant',t.save(t.ev(t.q('single_choice','{1}'))),'refus');
select t.chk('E3 admin d''une organisation cliente : refus','col_admin',t.save(t.ev(t.q('single_choice','{1}'))),'refus');
select t.chk('E4 formateur d''une organisation cliente : refus','col_formateur',t.save(t.ev(t.q('single_choice','{1}'))),'refus');
select t.chk('E5 stagiaire : pas de lecture du corrigé','apprenant',t.lire(),'refus');
select t.chk('E6 admin client : pas de lecture du corrigé IFAP','col_admin',t.lire(),'refus');
-- V. Contrôles du contenu
select t.chk('V1 titre vide','ifap_admin',t.save(t.ev(t.q('single_choice','{1}'))||'{"title":"  "}'),'refus');
select t.chk('V2 seuil hors bornes','ifap_admin',t.save(t.ev(t.q('single_choice','{1}'))||'{"pass_score":101}'),'refus');
select t.chk('V3 aucune question','ifap_admin',t.save(t.ev(t.q('single_choice','{1}'))||'{"questions":[]}'),'refus');
select t.chk('V4 questions absentes','ifap_admin',t.save('{"title":"x","pass_score":50}'),'refus');
select t.chk('V5 une seule réponse','ifap_admin',t.save(t.ev(t.q('single_choice','{1}',1))),'refus');
select t.chk('V6 choix unique à deux bonnes réponses','ifap_admin',t.save(t.ev(t.q('single_choice','{1,2}'))),'refus');
select t.chk('V7 choix multiple sans bonne réponse','ifap_admin',t.save(t.ev(t.q('multiple_choice','{}'))),'refus');
select t.chk('V8 vrai/faux à trois réponses','ifap_admin',t.save(t.ev(t.q('true_false','{1}',3))),'refus');
select t.chk('V9 type inconnu','ifap_admin',t.save(t.ev(t.q('libre','{1}'))),'refus');
select t.chk('V10 points nuls','ifap_admin',t.save(t.ev(t.q('single_choice','{1}',3,0))),'refus');
select t.chk('V11 énoncé vide','ifap_admin',t.save(t.ev(t.q('single_choice','{1}')||'{"text":""}')),'refus');
select t.chk('V12 réponse vide','ifap_admin',t.save(t.ev(jsonb_set(t.q('single_choice','{1}'),'{options,0,text}','""'))),'refus');
select t.vrai('V13 aucune évaluation créée sur le cours 2',not exists(select 1 from public.evaluations where course_id=t.id('3',2)));
-- C. Création, lecture, modification
select t.chk('C1 formateur IFAP crée','ifap_formateur',t.save(t.ev(t.q('single_choice','{2}'),t.q('multiple_choice','{1,3}'),t.q('true_false','{1}',2))),'1',true);
select t.vrai('C2 trois questions ordonnées', (select array_agg(position order by position) from public.evaluation_questions where evaluation_id=t.mienne())='{1,2,3}');
select t.vrai('C3 bonnes réponses enregistrées', (select count(*) from public.evaluation_options o join public.evaluation_questions q on q.id=o.question_id where q.evaluation_id=t.mienne() and o.is_correct)=4);
select t.chk('C4 le corrigé se relit','ifap_admin',format('select 1 where (public.get_course_evaluations(%L)->0->''questions''->0->''options''->1->>''correct'')::boolean and not (public.get_course_evaluations(%1$L)->0->>''locked'')::boolean',t.id('3',2)),'1');
select t.chk('C5 modification complète tant que personne n''a répondu','ifap_admin',t.save(t.ev(t.q('single_choice','{1}')),2,t.mienne()),'1',true);
select t.vrai('C6 une question, même identifiant d''évaluation', (select count(*) from public.evaluation_questions where evaluation_id=t.mienne())=1 and (select count(*) from public.evaluations where course_id=t.id('3',2))=1);
select t.chk('C7 évaluation d''une autre formation refusée','ifap_admin',t.save(t.ev(t.q('single_choice','{1}')),3,t.mienne()),'refus');
-- W. Écritures directes fermées
select t.chk('W1 pas de modification directe','ifap_admin','update public.evaluations set pass_score=0','refus');
select t.chk('W2 pas de suppression directe','ifap_admin','delete from public.evaluations','refus');
select t.chk('W3 pas de question directe','ifap_admin',format('insert into public.evaluation_questions(evaluation_id,question_text,question_type) values (%L,''x'',''single_choice'')',t.mienne()),'refus');
select t.chk('W4 pas de réponse directe','ifap_admin','update public.evaluation_options set is_correct=true','refus');
-- P. Progression et verrouillage
select t.chk('P1 inscription au cours 2','col_admin',t.enr(1,2,1),'ok',true);
insert into public.course_resources(id,course_id,module_id,title,resource_type,is_required) values (t.id('b',21),t.id('3',2),t.id('4',2),'R','pdf',true);
select t.chk('P2 ressource faite','apprenant',format('insert into public.learning_activity_log(enrollment_id,activity_type,resource_id,module_id) values (%L,''resource_completed'',%L,%L)',t.id('9',1),t.id('b',21),t.id('4',2)),'1',true);
select t.etat('P3 à mi-parcours : évaluation obligatoire à faire',1,'in_progress',50,0);
select t.chk('P4 rendre facultative termine le parcours','ifap_admin',t.save(t.ev(t.q('single_choice','{1}'))||'{"is_required":false}',2,t.mienne()),'1');
select t.chk('P5 supprimer sans réponse : permis','ifap_admin',t.del(),'1');
select t.chk('P6 le stagiaire répond juste','apprenant',(select format('select * from public.submit_evaluation(%L,%L::jsonb)',t.mienne(),jsonb_build_object(q.id::text,jsonb_build_array(o.id))) from public.evaluation_questions q join public.evaluation_options o on o.question_id=q.id and o.is_correct where q.evaluation_id=t.mienne()),'1',true);
select t.etat('P7 parcours terminé, attestation',1,'completed',100,1);
select t.chk('P8 questions verrouillées après réponse','ifap_admin',t.save(t.ev(t.q('single_choice','{2}')),2,t.mienne()),'refus');
select t.chk('P9 seuil verrouillé','ifap_admin',t.save('{"title":"Quiz","pass_score":10,"is_required":true}',2,t.mienne()),'refus');
select t.chk('P10 titre et caractère obligatoire modifiables','ifap_admin',t.save('{"title":"Quiz corrigé","pass_score":50,"is_required":false}',2,t.mienne()),'1',true);
select t.vrai('P11 titre changé, tentative et réponses conservées', (select title from public.evaluations where id=t.mienne())='Quiz corrigé' and (select count(*) from public.evaluation_attempts where evaluation_id=t.mienne())=1 and (select count(*) from public.evaluation_responses)=1);
select t.chk('P12 suppression refusée après réponse','ifap_admin',t.del(),'refus');
select t.chk('P13 corrigé signalé verrouillé','ifap_admin',format('select 1 where (public.get_course_evaluations(%L)->0->>''locked'')::boolean',t.id('3',2)),'1');
select t.etat('P14 le parcours terminé le reste',1,'completed',100,1);
-- N. Ajouter une évaluation obligatoire recalcule les parcours ouverts
select t.chk('N1 second agent inscrit','col_admin',t.enr(2,2,2),'ok',true);
select t.chk('N2 il fait la ressource','second',format('insert into public.learning_activity_log(enrollment_id,activity_type,resource_id,module_id) values (%L,''resource_completed'',%L,%L)',t.id('9',2),t.id('b',21),t.id('4',2)),'1',true);
select t.etat('N3 terminé (évaluation devenue facultative)',2,'completed',100,1);
select t.chk('N4 parcours sur le cours 3','col_admin',t.enr(3,3,1),'ok',true);
select t.chk('N5 une ressource sur deux','apprenant',format('insert into public.learning_activity_log(enrollment_id,activity_type,resource_id,module_id) values (%L,''resource_completed'',%L,%L)',t.id('9',3),t.id('b',31),t.id('4',3)),'1',true);
select t.etat('N6 à 50 %',3,'in_progress',50,0);
select t.chk('N7 évaluation obligatoire ajoutée','ifap_admin',t.save(t.ev(t.q('single_choice','{1}')),3),'1',true);
select t.etat('N8 progression recalculée',3,'in_progress',33.33,0);
select t.chk('N9 suppression','ifap_admin',format('select public.delete_evaluation((select id from public.evaluations where course_id=%L))',t.id('3',3)),'1',true);
select t.etat('N10 progression rétablie',3,'in_progress',50,0);

\o
select n, nom, left(detail,110) detail from t.res where not ok order by n;
select count(*) filter (where ok) as reussis, count(*) filter (where not ok) as echecs from t.res;
rollback;
