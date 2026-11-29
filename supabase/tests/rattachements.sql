-- Tests du lot 2, étape 1 : périodes chez un employeur. Base jetable uniquement. Données fictives.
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
-- exécute en se faisant passer pour un profil, en conservant l'effet
create function t.faire(qui text, q text) returns void language plpgsql as $f$
begin
  perform set_config('test.uid', coalesce(t.uid(qui)::text,''), true);
  if qui <> 'systeme' then set local role authenticated; end if;
  execute q; reset role;
end $f$;

-- Fiches : 1 agente (A), 2 collègue (A), 3 sans compte (A)
insert into public.learners(id,organization_id,user_id,first_name,last_name,external_reference) values
 (t.id('2',1),t.id('1',2),t.uid('agent'),'Test','Agente','M-001'),
 (t.id('2',2),t.id('1',2),t.uid('collegue'),'Test','Collègue','M-002'),
 (t.id('2',3),t.id('1',2),null,'Test','SansCompte',null);
-- Formations privées IFAP : 1 suivie, 2 non suivie, 4 demandée (en attente), 5 annulée ; 3 catalogue
insert into public.courses(id,owner_organization_id,title,visibility,status)
select t.id('3',n),t.id('1',1),'T formation '||n,case when n=3 then 'ifap_catalog' else 'private' end,'published' from generate_series(1,5) n;
insert into public.course_modules(id,course_id,title,position,content_type) values (t.id('4',1),t.id('3',1),'Module',1,'text');
insert into public.course_resources(course_id,module_id,title,resource_type,external_url,position,is_required)
 values (t.id('3',1),t.id('4',1),'Lien','link','https://exemple.test',1,false);
insert into public.evaluations(id,course_id,title,pass_score,is_required) values (t.id('5',1),t.id('3',1),'Évaluation',50,true);
insert into public.evaluation_questions(id,evaluation_id,question_text,question_type,points,position)
 values (t.id('6',1),t.id('5',1),'Q','single_choice',1,1);
insert into public.evaluation_options(id,question_id,option_text,is_correct,position) values (t.id('7',1),t.id('6',1),'Oui',true,1);
-- déployé par l'administrateur IFAP : les formations privées exigent son identité
select set_config('test.uid',t.uid('ifap_admin')::text,true);
insert into public.deployments(id,course_id,target_organization_id,status,enrollment_mode)
select t.id('8',n),t.id('3',n),t.id('1',2),'available',(case when n=3 then 'self_service' else 'manager' end)::public.enrollment_mode from generate_series(1,5) n;
insert into public.deployments(id,course_id,target_organization_id,status,enrollment_mode) values (t.id('8',6),t.id('3',3),t.id('1',3),'available','manager');
select set_config('test.uid','',true);
insert into public.enrollments(id,deployment_id,learner_id,status) values
 (t.id('9',1),t.id('8',1),t.id('2',1),'enrolled'),(t.id('9',4),t.id('8',4),t.id('2',1),'pending'),
 (t.id('9',5),t.id('8',5),t.id('2',1),'enrolled'),(t.id('9',2),t.id('8',2),t.id('2',2),'enrolled');
select t.faire('a_admin',format('select public.cancel_enrollment(%L)',t.id('9',5)));

-- 1. Identifiant d'agent et dates
select t.chk('chaque fiche a un agent','systeme','select 1 from public.learners l join public.agents a on a.id=l.agent_id','3');
select t.chk('agent relié au compte','systeme',format('select 1 from public.agents a join public.learners l on l.agent_id=a.id where a.user_id=%L and l.user_id=%L',t.uid('agent'),t.uid('agent')),'1');
select t.chk('fiche sans compte : agent sans compte','systeme',format('select 1 from public.agents a join public.learners l on l.agent_id=a.id where l.id=%L and a.user_id is null',t.id('2',3)),'1');
select t.chk('période ouverte datée du jour à Nouméa','systeme','select 1 from public.learners where ended_on is null and started_on=(now() at time zone ''Pacific/Noumea'')::date','3');

-- 2. Protections (gestionnaires connectés)
create function t.ins(cols text, vals text, org int default 2) returns text language sql as $$
 select format('insert into public.learners(organization_id,first_name,last_name%s) values (%L,''Test'',''Neuf''%s)',cols,t.id('1',org),vals) $$;
create function t.upd(n int, s text) returns text language sql as $$ select format('update public.learners set %s where id=%L',s,t.id('2',n)) $$;
create function t.del(n int) returns text language sql as $$ select format('delete from public.learners where id=%L',t.id('2',n)) $$;
select t.chk('admin : crée une fiche comme aujourd''hui','a_admin',t.ins('',''),'ok');
select t.chk('formateur : crée une fiche comme aujourd''hui','a_formateur',t.ins('',''),'ok');
select t.chk('admin : crée une fiche reliée à un compte, refus','a_admin',t.ins(',user_id',format(',%L',t.uid('nouveau'))),'refus');
select t.chk('formateur : idem, refus','a_formateur',t.ins(',user_id',format(',%L',t.uid('nouveau'))),'refus');
select t.chk('plateforme : idem, refus','plateforme',t.ins(',user_id',format(',%L',t.uid('nouveau'))),'refus');
select t.chk('admin : crée une période fermée, refus','a_admin',t.ins(',ended_on',',current_date + 1'),'refus');
select t.chk('admin : antidate une fiche, refus','a_admin',t.ins(',started_on',$s$,date '2020-01-01'$s$),'refus');
select t.chk('admin : choisit l''agent, refus','a_admin',t.ins(',agent_id',format(',(select agent_id from public.learners where id=%L)',t.id('2',2))),'refus');
select t.chk('admin : modifie le nom','a_admin',t.upd(1,$s$last_name='Renommée'$s$),'ok');
select t.chk('admin : suspend une fiche','a_admin',t.upd(3,'is_active=false'),'ok');
select t.chk('admin : relie un compte, refus','a_admin',t.upd(3,format('user_id=%L',t.uid('nouveau'))),'refus');
select t.chk('formateur : relie un compte, refus','a_formateur',t.upd(3,format('user_id=%L',t.uid('nouveau'))),'refus');
select t.chk('admin : délie un compte, refus','a_admin',t.upd(1,'user_id=null'),'refus');
select t.chk('admin des deux : déplace une fiche, refus','double_admin',t.upd(3,format('organization_id=%L',t.id('1',3))),'refus');
select t.chk('plateforme : déplace une fiche, refus','plateforme',t.upd(3,format('organization_id=%L',t.id('1',3))),'refus');
select t.chk('admin : ferme une période, refus','a_admin',t.upd(1,'ended_on=current_date + 1'),'refus');
select t.chk('admin : modifie la date de début, refus','a_admin',t.upd(1,$s$started_on=date '2020-01-01'$s$),'refus');
select t.chk('admin : change l''agent, refus','a_admin',t.upd(3,format('agent_id=(select agent_id from public.learners where id=%L)',t.id('2',2))),'refus');
select t.chk('admin : change l''identifiant de fiche, refus','a_admin',t.upd(3,'id=gen_random_uuid()'),'refus');
select t.chk('admin : supprime une fiche vierge','a_admin',t.del(3),'ok');
select t.chk('admin : supprime une fiche reliée, refus','a_admin',t.del(2),'refus');
insert into public.learners(id,organization_id,first_name,last_name) values (t.id('2',4),t.id('1',2),'Test','Historique');
insert into public.enrollments(deployment_id,learner_id,status) values (t.id('8',2),t.id('2',4),'enrolled');
select t.chk('admin : supprime une fiche avec inscription, refus','a_admin',t.del(4),'refus');
select t.chk('formateur : idem, refus','a_formateur',t.del(4),'refus');
insert into public.learners(id,organization_id,first_name,last_name) values (t.id('2',5),t.id('1',2),'Test','Présence');
insert into public.sessions(id,deployment_id,title) values (t.id('e',2),t.id('8',2),'Séance');
insert into public.attendance(session_id,learner_id,present) values (t.id('e',2),t.id('2',5),true);
select t.chk('admin : supprime une fiche avec une présence seule, refus','a_admin',t.del(5),'refus');
select t.chk('formateur : idem, refus','a_formateur',t.del(5),'refus');
select t.chk('plateforme : idem, refus','plateforme',t.del(5),'refus');

-- 3. Table des agents
select t.chk('agent : lit son identifiant','agent','select * from public.agents','1');
select t.chk('admin employeur : ne lit pas la table','a_admin','select * from public.agents','0');
select t.chk('anonyme : ne lit pas la table','anonyme','select * from public.agents','refus');
select t.chk('agent : n''ajoute pas','agent','insert into public.agents default values','refus');
select t.chk('agent : ne modifie pas','agent','update public.agents set user_id=null','refus');
select t.chk('admin : ne supprime pas','a_admin','delete from public.agents','refus');

-- 4. Avant le départ, rien ne change
select t.chk('membre : lit les déploiements de son organisation','agent','select * from public.deployments','5');
select t.chk('autre employeur : ne lit pas ces déploiements','b_admin',format('select * from public.deployments where target_organization_id=%L',t.id('1',2)),'0');

-- une formation avec module SCORM, ressource à consulter et séance, suivie avant le départ
create function t.v(k text) returns text language sql stable as $$ select coalesce(nullif(current_setting('t.'||k, true),''),'00000000-0000-0000-0000-000000000000') $$;
insert into public.courses(id,owner_organization_id,title,visibility,status) values (t.id('3',6),t.id('1',1),'T formation 6','private','published');
insert into public.course_modules(id,course_id,title,position,content_type) values (t.id('4',6),t.id('3',6),'Module',1,'text');
select t.faire('ifap_admin',format('select set_config(%L, public.scorm_register_package(%L,%L,''Module'',''index.html'',null,1,1000)::text, true)','t.p',t.id('3',6),t.id('4',6)));
select t.faire('ifap_admin',format('insert into storage.objects(bucket_id,name) values (''scorm-packages'',%L)',t.id('3',6)::text||'/'||t.v('p')||'/index.html'));
select t.faire('ifap_admin',format('select set_config(%L, public.scorm_finalize_package(%L)::text, true)','t.r',t.v('p')));
insert into public.course_resources(id,course_id,module_id,title,resource_type,external_url,position,is_required)
 values (t.id('b',1),t.id('3',6),t.id('4',6),'Lien','link','https://exemple.test',2,true);
select set_config('test.uid',t.uid('ifap_admin')::text,true);
insert into public.deployments(id,course_id,target_organization_id,status,enrollment_mode) values (t.id('8',7),t.id('3',6),t.id('1',2),'available','manager');
select set_config('test.uid','',true);
insert into public.enrollments(id,deployment_id,learner_id,status) values (t.id('9',7),t.id('8',7),t.id('2',1),'enrolled');
insert into public.sessions(id,deployment_id,title) values (t.id('e',1),t.id('8',7),'Séance');
insert into public.session_enrollments(session_id,enrollment_id) values (t.id('e',1),t.id('9',7));

-- 5. Départ de l'agente vers B (fait par le système : la fonction vient à l'étape 3)
select t.chk('deux périodes ouvertes pour un compte, refus','systeme',format($s$insert into public.learners(organization_id,user_id,first_name,last_name) values (%L,%L,'Test','Agente')$s$,t.id('1',3),t.uid('agent')),'refus');
select t.chk('fin avant le début, refus','systeme',t.upd(1,'ended_on=started_on - 1'),'refus');
select t.chk('matricule repris tant que la période est ouverte, refus','systeme',format($s$insert into public.learners(organization_id,first_name,last_name,external_reference) values (%L,'T','D','M-001')$s$,t.id('1',2)),'refus');
update public.learners set ended_on=started_on where id=t.id('2',1);
delete from public.organization_members where user_id=t.uid('agent') and organization_id=t.id('1',2);
insert into public.learners(id,organization_id,user_id,first_name,last_name) values (t.id('2',11),t.id('1',3),t.uid('agent'),'Test','Agente');
insert into public.organization_members(organization_id,user_id,role) values (t.id('1',3),t.uid('agent'),'learner');
select t.chk('même agent sur les deux périodes','systeme',format('select distinct agent_id from public.learners where user_id=%L',t.uid('agent')),'1');
select t.chk('matricule libéré après fermeture','systeme',format($s$insert into public.learners(organization_id,first_name,last_name,external_reference) values (%L,'T','D','M-001')$s$,t.id('1',2)),'ok');

-- 6. Agente partie : ce qu'elle suit, et rien d'autre
create function t.lire(tab text, col text, v uuid) returns text language sql as $$ select format('select 1 from public.%I where %I=%L',tab,col,v) $$;
select t.chk('lit le déploiement qu''elle suit','agent',t.lire('deployments','id',t.id('8',1)),'1');
select t.chk('lit la formation','agent',t.lire('courses','id',t.id('3',1)),'1');
select t.chk('lit les modules','agent',t.lire('course_modules','course_id',t.id('3',1)),'1');
select t.chk('lit les ressources','agent',t.lire('course_resources','course_id',t.id('3',1)),'1');
select t.chk('lit l''évaluation','agent',t.lire('evaluations','id',t.id('5',1)),'1');
select t.chk('lit les questions','agent',t.lire('evaluation_questions','evaluation_id',t.id('5',1)),'1');
select t.chk('déploiement non suivi : rien','agent',t.lire('deployments','id',t.id('8',2)),'0');
select t.chk('formation non suivie : rien','agent',t.lire('courses','id',t.id('3',2)),'0');
select t.chk('demande en attente : déploiement fermé','agent',t.lire('deployments','id',t.id('8',4)),'0');
select t.chk('inscription annulée : déploiement fermé','agent',t.lire('deployments','id',t.id('8',5)),'0');
select t.chk('plus de membres de A','agent',t.lire('organization_members','organization_id',t.id('1',2)),'0');
select t.chk('plus l''organisation A','agent',t.lire('organizations','id',t.id('1',2)),'0');
select t.chk('plus les autres fiches de A','agent',format('select 1 from public.learners where organization_id=%L and user_id is distinct from %L',t.id('1',2),t.uid('agent')),'0');
select t.chk('voit ses deux fiches','agent','select 1 from public.learners','2');
select t.chk('auto-inscription chez l''ancien employeur, refus','agent',format($s$insert into public.enrollments(deployment_id,learner_id,enrollment_mode,status) values (%L,%L,'self_service','enrolled')$s$,t.id('8',3),t.id('2',1)),'refus');
update public.deployments set enrollment_mode='link' where id=t.id('8',3);
insert into public.enrollment_links(deployment_id,token) values (t.id('8',3),t.id('c',1));
select t.chk('lien de l''ancien employeur, refus','agent',format('select public.enroll_with_link(%L)',t.id('c',1)),'refus');
update public.learners set is_active=false where id=t.id('2',1);
select t.chk('fiche suspendue : lecture coupée','agent',t.lire('deployments','id',t.id('8',1)),'0');
update public.learners set is_active=true where id=t.id('2',1);

-- 7. Ancien employeur
select t.chk('A : voit la fiche partie','a_admin',t.lire('learners','id',t.id('2',1)),'1');
select t.chk('A : ne voit pas la nouvelle fiche','a_admin',t.lire('learners','id',t.id('2',11)),'0');
select t.chk('A : ne modifie plus la fiche partie','a_admin',t.upd(1,$s$last_name='X'$s$),'refus');
select t.chk('A : formateur non plus','a_formateur',t.upd(1,'is_active=false'),'refus');
select t.chk('A : plateforme non plus','plateforme',t.upd(1,$s$last_name='X'$s$),'refus');
select t.chk('A : ne supprime pas la fiche partie','a_admin',t.del(1),'refus');
select t.chk('A : n''inscrit plus l''agente','a_admin',format($s$insert into public.enrollments(deployment_id,learner_id,status) values (%L,%L,'enrolled')$s$,t.id('8',2),t.id('2',1)),'refus');
select t.chk('système : inscription sur période fermée refusée','systeme',format($s$insert into public.enrollments(deployment_id,learner_id,status) values (%L,%L,'enrolled')$s$,t.id('8',2),t.id('2',1)),'refus');
select t.chk('A : ne réactive pas une inscription annulée','a_admin',format('select public.reactivate_enrollment(%L)',t.id('9',5)),'refus');
select t.chk('A : peut annuler une inscription du parti','a_admin',format('select public.cancel_enrollment(%L)',t.id('9',1)),'ok');

-- 8. Elle termine ; seul l'ancien employeur voit le résultat
select t.faire('agent',format('select * from public.submit_evaluation(%L,%L::jsonb)',t.id('5',1),jsonb_build_object(t.id('6',1)::text,jsonb_build_array(t.id('7',1)))));
select t.chk('inscription terminée après le départ','systeme',format($s$select 1 from public.enrollments where id=%L and status='completed'$s$,t.id('9',1)),'1');
select t.chk('agente : voit son attestation','agent','select 1 from public.attestations','1');
select t.chk('A : voit le résultat','a_admin',t.lire('enrollments','id',t.id('9',1)),'1');
select t.chk('A : voit l''attestation','a_admin',t.lire('attestations','enrollment_id',t.id('9',1)),'1');
select t.chk('B : ne voit pas l''inscription','b_admin',t.lire('enrollments','id',t.id('9',1)),'0');
select t.chk('B : ne voit pas l''attestation','b_admin','select 1 from public.attestations','0');
select t.chk('B : ne voit pas les tentatives','b_admin','select 1 from public.evaluation_attempts','0');
select t.chk('B : ne voit pas l''ancienne fiche','b_admin',t.lire('learners','id',t.id('2',1)),'0');
select t.chk('B : voit la nouvelle fiche','b_admin',t.lire('learners','id',t.id('2',11)),'1');
select t.chk('B : inscrit la nouvelle fiche','b_admin',format($s$insert into public.enrollments(deployment_id,learner_id,status) values (%L,%L,'enrolled')$s$,t.id('8',6),t.id('2',11)),'ok');

-- 9. Rattachement d'un compte par le système (comptes existants)
insert into public.learners(id,organization_id,first_name,last_name) values (t.id('2',12),t.id('1',3),'Test','ARelier');
select t.chk('système relie un compte neuf','systeme',t.upd(12,format('user_id=%L',t.uid('nouveau'))),'ok',true);
select t.chk('l''agent suit le compte','systeme',format('select 1 from public.agents a join public.learners l on l.agent_id=a.id where l.id=%L and a.user_id=%L',t.id('2',12),t.uid('nouveau')),'1');
update public.learners set ended_on=started_on where id=t.id('2',12);
insert into public.learners(id,organization_id,first_name,last_name) values (t.id('2',13),t.id('1',2),'Test','Retour');
select t.chk('système relie un compte connu','systeme',t.upd(13,format('user_id=%L',t.uid('nouveau'))),'ok',true);
select t.chk('la fiche rejoint l''agent existant','systeme',format('select distinct agent_id from public.learners where id in (%L,%L)',t.id('2',12),t.id('2',13)),'1');

-- 10. Ce que l'agente partie doit encore pouvoir faire
select t.chk('lit sa séance','agent',t.lire('sessions','id',t.id('e',1)),'1');
select t.chk('A : note sa présence','a_admin',format('insert into public.attendance(session_id,learner_id,present,attendance_percent) values (%L,%L,true,100)',t.id('e',1),t.id('2',1)),'ok',true);
select t.chk('lit sa présence','agent',t.lire('attendance','session_id',t.id('e',1)),'1');
select t.chk('trace la ressource consultée','agent',format($s$insert into public.learning_activity_log(enrollment_id,resource_id,module_id,activity_type) values (%L,%L,%L,'resource_completed')$s$,t.id('9',7),t.id('b',1),t.id('4',6)),'ok',true);
select t.chk('ouvre le module SCORM','agent',format('select public.scorm_open(%L,%L)',t.v('r'),t.id('9',7)),'ok',true);
select t.chk('enregistre le module SCORM','agent',format($s$select public.scorm_save(%L,%L,%L,'{"lesson_status":"completed"}'::jsonb)$s$,t.id('9',7),t.v('p'),t.id('d',1)),'ok',true);
select t.chk('tout est fait : attend la validation IFAP','systeme',format($s$select 1 from public.enrollments where id=%L and status='awaiting_validation'$s$,t.id('9',7)),'1');
select t.chk('IFAP valide après le départ','ifap_admin',format('select public.validate_enrollment(%L)',t.id('9',7)),'ok',true);
select t.chk('obtient la seconde attestation','agent','select 1 from public.attestations','2');
select t.chk('B : ne voit rien de cette formation','b_admin',t.lire('sessions','id',t.id('e',1)),'0');

-- 11. L'étape 3 crée une période pour un agent existant
create function t.periode(n int, ag int, u text default null, org int default 1) returns text language sql stable as $$
 select format('insert into public.learners(id,organization_id,first_name,last_name,agent_id,user_id) select %L,%L,''Test'',''Période'',agent_id,%L from public.learners where id=%L',
   t.id('2',n),t.id('1',org),t.uid(u),t.id('2',ag)) $$;
create function t.porte(n int, u text) returns text language sql stable as $$
 select format('select 1 from public.learners l join public.agents a on a.id=l.agent_id where l.id=%L and l.user_id is not distinct from %L and a.user_id is not distinct from %L',t.id('2',n),t.uid(u),t.uid(u)) $$;
update public.learners set ended_on=started_on where id=t.id('2',13);
select t.chk('période sans compte indiqué : acceptée','systeme',t.periode(14,13),'ok',true);
select t.chk('elle reprend le compte de l''agent','systeme',t.porte(14,'nouveau'),'1');
update public.learners set ended_on=started_on where id=t.id('2',14);
select t.chk('compte différent de celui de l''agent, refus','systeme',t.periode(15,13,'ifap_admin'),'refus');
select t.chk('compte d''un autre agent, refus','systeme',t.periode(15,13,'collegue'),'refus');
insert into public.learners(id,organization_id,first_name,last_name) values (t.id('2',16),t.id('1',1),'Test','Futur');
update public.learners set ended_on=started_on where id=t.id('2',16);
select t.chk('agent sans compte : nouvelle période reliée','systeme',t.periode(17,16,'b_admin'),'ok',true);
select t.chk('l''agent reçoit le compte','systeme',t.porte(17,'b_admin'),'1');
update public.learners set ended_on=started_on where id=t.id('2',17);
select t.chk('compte d''un agent sans période ouverte, refus','systeme',t.periode(18,13,'b_admin'),'refus');
select t.chk('délier une ancienne période','systeme',t.upd(12,'user_id=null'),'ok',true);
select t.chk('l''agent garde son compte','systeme',format('select 1 from public.agents where user_id=%L',t.uid('nouveau')),'1');

\o
select n, case when ok then 'OK ' else 'ECHEC' end as r, nom, left(detail,90) detail from t.res where not ok order by n;
select count(*) filter (where ok) as reussis, count(*) filter (where not ok) as echecs from t.res;
rollback;
