-- Fiches de formation et images de couverture. Base jetable uniquement. Données fictives.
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

-- cours 1 : IFAP, catalogue ; cours 7 : privé de la commune ; cours 9 : brouillon privé de l'IFAP
insert into public.courses(id,owner_organization_id,title,visibility,status) values (t.id('3',9),t.id('1',1),'T brouillon','private','draft');
create function t.img(c int, n text default 'a.jpg') returns text language sql as $$ select t.id('3',c)::text||'/'||n $$;
create function t.depot(chemin text) returns text language sql as $$ select format('insert into storage.objects(bucket_id,name) values (''course-covers'',%L)',chemin) $$;
create function t.fichier(chemin text, verbe text default 'select 1 from') returns text language sql as $$ select format('%s storage.objects where bucket_id=''course-covers'' and name=%L',verbe,chemin) $$;
create function t.couv(c int, chemin text) returns text language sql as $$ select format('update public.courses set thumbnail_path=%L where id=%L',chemin,t.id('3',c)) $$;
create function t.vrai(nom text, ok boolean) returns void language sql as $$ insert into t.res(nom,ok,detail) values (nom,coalesce(ok,false),'') $$;

select t.vrai('S1 stockage privé, 2 Mo, images seulement',(select not public and file_size_limit=2097152 and allowed_mime_types=array['image/jpeg','image/png','image/webp'] from storage.buckets where id='course-covers'));
select t.chk('C1 gestionnaire écrit la fiche','ifap_admin',format('update public.courses set summary=''Accroche'', programme=''Étape 1'', validation_info=''Attestation'' where id=%L',t.id('3',1)),'1');
select t.chk('C2 formateur propriétaire aussi','ifap_formateur',format('update public.courses set summary=''A'' where id=%L',t.id('3',1)),'1');
select t.chk('C3 autre organisation refusée','col_admin',format('update public.courses set summary=''A'' where id=%L',t.id('3',1)),'refus');
select t.chk('C4 apprenant refusé','apprenant',format('update public.courses set summary=''A'' where id=%L',t.id('3',1)),'refus');
select t.chk('C6 200','ifap_admin',format('update public.courses set summary=repeat(''x'',200) where id=%L',t.id('3',1)),'1');
do $$ begin
  begin update public.courses set summary=repeat('x',201) where id=t.id('3',1); perform t.vrai('C7 201 refusée',false);
  exception when check_violation then perform t.vrai('C7 201 refusée',true); end;
end $$;
do $$ begin
  begin update public.courses set thumbnail_path=t.img(2) where id=t.id('3',1); perform t.vrai('C8 image d''une autre formation refusée',false);
  exception when check_violation then perform t.vrai('C8 image d''une autre formation refusée',true); end;
end $$;

select t.chk('D1 gestionnaire dépose','ifap_admin',t.depot(t.img(1)),'1',true);
select t.chk('D2 autre organisation ne dépose pas','col_admin',t.depot(t.img(1,'b.jpg')),'refus');
select t.chk('D3 apprenant ne dépose pas','apprenant',t.depot(t.img(1,'c.jpg')),'refus');
select t.chk('D4 anonyme ne dépose pas','anonyme',t.depot(t.img(1,'d.jpg')),'refus');
select t.chk('D5 chemin sans formation refusé','ifap_admin',t.depot('libre.jpg'),'refus');
select t.chk('D6 commune dépose sur sa formation','col_admin',t.depot(t.img(7)),'1',true);
select t.chk('D7 dépôt sur brouillon IFAP','ifap_admin',t.depot(t.img(9)),'1',true);
select t.chk('D8 image non rattachée : invisible à l''apprenant','apprenant',t.fichier(t.img(1)),'0');
select t.chk('D9 visible au gestionnaire','ifap_admin',t.fichier(t.img(1)),'1');
select t.chk('A1 rattachement','ifap_admin',t.couv(1,t.img(1)),'1',true);
select t.chk('A2 rattachement commune','col_admin',t.couv(7,t.img(7)),'1',true);
select t.chk('A3 rattachement brouillon','ifap_admin',t.couv(9,t.img(9)),'1',true);
select t.chk('L1 catalogue : visible à l''apprenant','apprenant',t.fichier(t.img(1)),'1');
select t.chk('L2 catalogue : visible d''une autre organisation','autre_admin',t.fichier(t.img(1)),'1');
select t.chk('L3 privée commune : visible à son apprenant','apprenant',t.fichier(t.img(7)),'1');
select t.chk('L4 privée commune : invisible d''une autre organisation','autre_admin',t.fichier(t.img(7)),'0');
select t.chk('L5 brouillon IFAP : invisible à la commune','col_admin',t.fichier(t.img(9)),'0');
select t.chk('L6 anonyme ne lit rien','anonyme',t.fichier(t.img(1)),'refus');
select t.chk('X1 image utilisée non supprimable','ifap_admin',t.fichier(t.img(1),'delete from'),'refus');
select t.chk('X2 retrait de l''image','ifap_admin',t.couv(1,null),'1',true);
select t.chk('X3 autre organisation ne supprime pas','col_admin',t.fichier(t.img(1),'delete from'),'refus');
select t.chk('X4 gestionnaire supprime l''image détachée','ifap_admin',t.fichier(t.img(1),'delete from'),'1');
select t.chk('X5 pas de remplacement en place','ifap_admin',format('update storage.objects set name=name where bucket_id=''course-covers'' and name=%L',t.img(9)),'refus');

\o
select n, nom, left(detail,110) detail from t.res where not ok order by n;
select count(*) filter (where ok) as reussis, count(*) filter (where not ok) as echecs from t.res;
rollback;
