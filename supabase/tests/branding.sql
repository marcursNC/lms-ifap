-- Tests du socle multi-employeurs. Base jetable uniquement.
\set ON_ERROR_STOP 1
\pset footer off
begin;
\o /dev/null
create schema t;
create table t.res(n serial, nom text, ok boolean, detail text);
create table t.who(k text primary key, uid uuid);
insert into t.who values
 ('ifap_admin','a0000000-0000-0000-0000-000000000001'),
 ('a_admin','a0000000-0000-0000-0000-000000000002'),
 ('a_learner','a0000000-0000-0000-0000-000000000003'),
 ('b_admin','a0000000-0000-0000-0000-000000000004'),
 ('ifap_suspendu','a0000000-0000-0000-0000-000000000005');

insert into public.organizations(id,name,kind) values
 ('10000000-0000-0000-0000-000000000001','T IFAP branding','collectivite'),
 ('10000000-0000-0000-0000-000000000002','T Employeur A','collectivite'),
 ('10000000-0000-0000-0000-000000000003','T Employeur B','organisme');

insert into public.organization_members(organization_id,user_id,role) values
 ('10000000-0000-0000-0000-000000000001','a0000000-0000-0000-0000-000000000001','platform_admin'),
 ('10000000-0000-0000-0000-000000000002','a0000000-0000-0000-0000-000000000002','org_admin'),
 ('10000000-0000-0000-0000-000000000002','a0000000-0000-0000-0000-000000000003','learner'),
 ('10000000-0000-0000-0000-000000000003','a0000000-0000-0000-0000-000000000004','org_admin');
insert into public.organization_members(organization_id,user_id,role,is_active) values
 ('10000000-0000-0000-0000-000000000001','a0000000-0000-0000-0000-000000000005','platform_admin',false);

insert into public.organization_sites(organization_id,slug) values
 ('10000000-0000-0000-0000-000000000001','t-ifap-branding'),
 ('10000000-0000-0000-0000-000000000002','t-employeur-a'),
 ('10000000-0000-0000-0000-000000000003','t-employeur-b');

insert into public.learners(organization_id,user_id,first_name,last_name,email,is_active) values
 ('10000000-0000-0000-0000-000000000002','a0000000-0000-0000-0000-000000000003','Agent','Test','agent.test@example.nc',true);

insert into public.organization_branding(organization_id,display_name,welcome_text) values
 ('10000000-0000-0000-0000-000000000001','T IFAP','Bienvenue'),
 ('10000000-0000-0000-0000-000000000002','T Employeur A','Bienvenue A'),
 ('10000000-0000-0000-0000-000000000003','T Employeur B','Bienvenue B');

create function t.chk(nom text, qui text, q text, attendu text) returns void language plpgsql as $f$
declare n bigint := 0; err text; code text; res boolean;
begin
  begin
    perform set_config('test.uid', coalesce((select uid::text from t.who where k=qui),''), true);
    if qui = 'anonyme' then set local role anon;
    elsif qui = 'service_role' then set local role service_role;
    elsif qui <> 'systeme' then set local role authenticated; end if;
    execute q; get diagnostics n = row_count;
    reset role;
    raise exception using errcode='ZZ999';
  exception
    when sqlstate 'ZZ999' then null;
    when others then err := sqlerrm; code := sqlstate;
  end;
  reset role;
  res := case
    when attendu='ok' then err is null and n>0
    when attendu='refus' then (err is null and n=0) or coalesce(code in ('22023','42501','P0001','P0002','23505','23514'),false)
    else err is null and n=attendu::bigint
  end;
  insert into t.res(nom,ok,detail) values (nom,res,coalesce(code||' '||err,n||' ligne(s)'));
end $f$;

-- Accès public aux métadonnées des espaces actifs.
select t.chk('visiteur : espace actif visible','anonyme',
  $$select 1 from public.organization_sites where slug='t-employeur-a'$$,'1');
select t.chk('visiteur : branding actif visible','anonyme',
  $$select 1 from public.organization_branding where display_name='T Employeur A'$$,'1');

-- Le rôle org_admin peut modifier l'identité visuelle de son organisation.
select t.chk('admin A : branding de A modifiable','a_admin',
  $$update public.organization_branding set display_name='A personnalisé' where organization_id='10000000-0000-0000-0000-000000000002'$$,'ok');
select t.chk('admin A : branding de B interdit','a_admin',
  $$update public.organization_branding set display_name='Intrusion' where organization_id='10000000-0000-0000-0000-000000000003'$$,'refus');
select t.chk('apprenant A : branding interdit','a_learner',
  $$update public.organization_branding set display_name='Intrusion' where organization_id='10000000-0000-0000-0000-000000000002'$$,'refus');

-- Diagnostic des droits de la plateforme avant la modification du slug.
select t.chk('admin IFAP : rôle plateforme actif','ifap_admin',
  $q$select 1 where auth.uid()='a0000000-0000-0000-0000-000000000001'::uuid$q$,'1');
select t.chk('admin IFAP : appartenance plateforme active','ifap_admin',
  $q$select 1 from public.organization_members where user_id=auth.uid() and role='platform_admin' and is_active$q$,'1');
select t.chk('admin IFAP : lit sa configuration URL','ifap_admin',
  $q$select 1 from public.organization_sites where organization_id='10000000-0000-0000-0000-000000000001'$q$,'1');

-- Seule la plateforme peut modifier les slugs et l'activation.
select t.chk('admin A : slug non modifiable','a_admin',
  $q$select public.update_organization_site('10000000-0000-0000-0000-000000000002','nouveau-slug',null)$q$,'refus');
-- Cette mutation doit survivre au contrôle ; elle est donc exécutée hors de t.chk (qui annule ses sous-transactions).
select set_config('test.uid','a0000000-0000-0000-0000-000000000001',true);
set local role authenticated;
select public.update_organization_site('10000000-0000-0000-0000-000000000001','t-ifap-modifie',null);
reset role;
select t.chk('slug du portail modifié','systeme',
  $q$select 1 from public.organization_sites where organization_id='10000000-0000-0000-0000-000000000001' and slug='t-ifap-modifie'$q$,'1');
select t.chk('slug organisation synchronisé','systeme',
  $q$select 1 from public.organizations where id='10000000-0000-0000-0000-000000000001' and slug='t-ifap-modifie'$q$,'1');

-- Un espace désactivé ne doit plus exposer ses métadonnées au public.
update public.organization_sites set is_active=false
where organization_id='10000000-0000-0000-0000-000000000003';
select t.chk('visiteur : espace inactif invisible','anonyme',
  $$select 1 from public.organization_sites where slug='t-employeur-b'$$,'0');
select t.chk('visiteur : branding inactif invisible','anonyme',
  $$select 1 from public.organization_branding where display_name='T Employeur B'$$,'0');

-- Les fichiers sont strictement cloisonnés par dossier d'organisation.
insert into storage.objects(bucket_id,name) values
  ('organization-branding','10000000-0000-0000-0000-000000000002/test-logo.png');

select t.chk('admin A : téléverse dans A autorisé','a_admin',
  $$insert into storage.objects(bucket_id,name) values ('organization-branding','10000000-0000-0000-0000-000000000002/new-logo.png')$$,'ok');
select t.chk('admin A : téléverse dans B interdit','a_admin',
  $$insert into storage.objects(bucket_id,name) values ('organization-branding','10000000-0000-0000-0000-000000000003/intrusion.png')$$,'refus');
select t.chk('apprenant A : téléversement interdit','a_learner',
  $$insert into storage.objects(bucket_id,name) values ('organization-branding','10000000-0000-0000-0000-000000000002/intrusion.png')$$,'refus');
select t.chk('admin B : ne lit pas les fichiers de A','b_admin',
  $$select 1 from storage.objects where bucket_id='organization-branding' and name='10000000-0000-0000-0000-000000000002/test-logo.png'$$,'0');
select t.chk('admin A : supprime son fichier','a_admin',
  $$delete from storage.objects where bucket_id='organization-branding' and name='10000000-0000-0000-0000-000000000002/test-logo.png'$$,'ok');


-- Le provisionnement est atomique et réservé à l'administration centrale.
-- Appel réussi hors de t.chk : ce helper annule volontairement les effets de bord.
select set_config('test.uid','a0000000-0000-0000-0000-000000000001',true);
set local role authenticated;
select public.provision_organization('T Employeur provisionné','collectivite','t-employeur-provisionne','T Provisionné') as provisioned_org_id \gset
reset role;
select t.chk('admin organisation : provisionnement interdit','a_admin',
  $$select public.provision_organization('T Provisionnement interdit','organisme','t-provisionnement-interdit',null)$$,'refus');
select t.chk('admin IFAP suspendu : provisionnement interdit','ifap_suspendu',
  $$select public.provision_organization('T Provisionnement suspendu','organisme','t-provisionnement-suspendu',null)$$,'refus');
select t.chk('provisionnement : espace URL initialisé','ifap_admin',
  $q$select 1 from public.organization_sites s join public.organizations o on o.id=s.organization_id where s.slug='t-employeur-provisionne' and s.is_active and o.name='T Employeur provisionné'$q$,'1');
select t.chk('provisionnement : slug unique synchronisé','ifap_admin',
  $q$select 1 from public.organization_sites s join public.organizations o on o.id=s.organization_id where s.slug='t-employeur-provisionne' and o.slug=s.slug$q$,'1');
select t.chk('provisionnement : branding initialisé','ifap_admin',
  $$select 1 from public.organization_branding b join public.organization_sites s on s.organization_id=b.organization_id where s.slug='t-employeur-provisionne' and b.display_name='T Provisionné'$$,'1');

-- Désignation atomique du premier administrateur via le rôle technique service_role.
set local role service_role;
select public.assign_initial_organization_admin(
  :'provisioned_org_id'::uuid,
  'a0000000-0000-0000-0000-000000000005'
);
reset role;

select t.chk('premier administrateur : rôle org_admin attribué','ifap_admin',
  $$select 1 from public.organization_members m join public.organizations o on o.id=m.organization_id where o.name='T Employeur provisionné' and m.user_id='a0000000-0000-0000-0000-000000000005' and m.role='org_admin'$$,'1');
select t.chk('service role : accès aux tables nécessaires','systeme',
  $$select 1 where has_table_privilege('service_role','public.organization_sites','SELECT') and has_table_privilege('service_role','public.organization_sites','UPDATE') and has_table_privilege('service_role','public.organization_members','SELECT') and has_table_privilege('service_role','public.organization_members','INSERT') and has_table_privilege('service_role','public.organization_members','UPDATE')$$,'1');
select t.chk('rôle anon : fonction technique non exécutable','systeme',
  $$select 1 where has_function_privilege('anon','public.assign_initial_organization_admin(uuid,uuid)','EXECUTE')$$,'0');
select t.chk('rôle authenticated : fonction technique non exécutable','systeme',
  $$select 1 where has_function_privilege('authenticated','public.assign_initial_organization_admin(uuid,uuid)','EXECUTE')$$,'0');
select t.chk('premier administrateur : marqueur posé','ifap_admin',
  $$select 1 from public.organization_sites s join public.organizations o on o.id=s.organization_id where o.name='T Employeur provisionné' and s.initial_admin_assigned_at is not null$$,'1');
select t.chk('second administrateur initial : refusé','service_role',
  $$select public.assign_initial_organization_admin((select id from public.organizations where name='T Employeur provisionné'),'a0000000-0000-0000-0000-000000000006')$$,'refus');
select t.chk('administrateur plateforme connecté : appel direct refusé','ifap_admin',
  $$select public.assign_initial_organization_admin((select id from public.organizations where name='T Employeur provisionné'),'a0000000-0000-0000-0000-000000000006')$$,'refus');


-- Lecture des membres : les administrateurs ne voient que leur périmètre employeur.
select t.chk('admin A : voit les deux membres de A','a_admin',
  $$select 1 from public.organization_members where organization_id='10000000-0000-0000-0000-000000000002'$$,'2');
select t.chk('admin A : ne voit aucun membre de B','a_admin',
  $$select 1 from public.organization_members where organization_id='10000000-0000-0000-0000-000000000003'$$,'0');
select t.chk('admin B : ne voit aucun membre de A','b_admin',
  $$select 1 from public.organization_members where organization_id='10000000-0000-0000-0000-000000000002'$$,'0');
select t.chk('apprenant A : ne voit pas les membres de B','a_learner',
  $$select 1 from public.organization_members where organization_id='10000000-0000-0000-0000-000000000003'$$,'0');

-- Gestion des membres : rôles contrôlés, suspension locale et protection du dernier admin.
select t.chk('admin A : peut promouvoir un apprenant en formateur','a_admin',
  $$select public.set_organization_member_role((select id from public.organization_members where user_id='a0000000-0000-0000-0000-000000000003' and organization_id='10000000-0000-0000-0000-000000000002'),'trainer'::public.member_role)$$,'ok');
select t.chk('admin A : peut réattribuer le rôle apprenant','a_admin',
  $$select public.set_organization_member_role((select id from public.organization_members where user_id='a0000000-0000-0000-0000-000000000003' and organization_id='10000000-0000-0000-0000-000000000002'),'learner'::public.member_role)$$,'ok');
select t.chk('admin A : ne peut pas attribuer platform_admin','a_admin',
  $$select public.set_organization_member_role((select id from public.organization_members where user_id='a0000000-0000-0000-0000-000000000003' and organization_id='10000000-0000-0000-0000-000000000002'),'platform_admin'::public.member_role)$$,'refus');
select t.chk('admin A : ne peut pas gérer un membre de B','a_admin',
  $$select public.set_organization_member_role((select id from public.organization_members where user_id='a0000000-0000-0000-0000-000000000004' and organization_id='10000000-0000-0000-0000-000000000003'),'trainer'::public.member_role)$$,'refus');
select t.chk('admin A : ne peut pas suspendre le dernier admin de A','a_admin',
  $$select public.set_organization_member_active((select id from public.organization_members where user_id='a0000000-0000-0000-0000-000000000002' and organization_id='10000000-0000-0000-0000-000000000002'),false)$$,'refus');
select set_config('test.uid','a0000000-0000-0000-0000-000000000002',true);
set local role authenticated;
select public.set_organization_member_active(
  (select id from public.organization_members where user_id='a0000000-0000-0000-0000-000000000003' and organization_id='10000000-0000-0000-0000-000000000002'),
  false
);
reset role;
select t.chk('service : suspension du membre enregistrée','systeme',
  $$select 1 from public.organization_members where organization_id='10000000-0000-0000-0000-000000000002' and user_id='a0000000-0000-0000-0000-000000000003' and not is_active$$,'1');
select t.chk('service : fiche apprenant liée au compte','systeme',
  $$select 1 from public.learners where organization_id='10000000-0000-0000-0000-000000000002' and user_id='a0000000-0000-0000-0000-000000000003'$$,'1');
select t.chk('membre suspendu : ne détient plus de droit dans A','a_learner',
  $$select 1 from public.organization_members where organization_id='10000000-0000-0000-0000-000000000002' and user_id=auth.uid()$$,'0');
select t.chk('membre suspendu : affiliation déclarée inactive','a_learner',
  $$select 1 from public.my_affiliations() where organization_id='10000000-0000-0000-0000-000000000002' and not is_active$$,'1');
select set_config('test.uid','a0000000-0000-0000-0000-000000000002',true);
set local role authenticated;
select public.set_organization_member_active(
  (select id from public.organization_members where user_id='a0000000-0000-0000-0000-000000000003' and organization_id='10000000-0000-0000-0000-000000000002'),
  true
);
reset role;
select t.chk('membre réactivé : droits restaurés dans A','a_learner',
  $$select 1 from public.organization_members where organization_id='10000000-0000-0000-0000-000000000002' and user_id=auth.uid()$$,'1');
select t.chk('plateforme : impossible de supprimer le dernier platform_admin','ifap_admin',
  $$delete from public.organization_members where organization_id='10000000-0000-0000-0000-000000000001' and user_id='a0000000-0000-0000-0000-000000000001'$$,'refus');

-- Provisionnement membre transactionnel : compte Auth, affiliation et membership cohérents.
insert into auth.users(id,email,email_confirmed_at) values
 ('a0000000-0000-0000-0000-000000000009','provision.test@example.test',now())
on conflict (id) do nothing;
set local role service_role;
select public.provision_organization_member(
 '10000000-0000-0000-0000-000000000002',
 'a0000000-0000-0000-0000-000000000009',
 'learner'::public.member_role,
 'provision.test@example.test',
 'Provision',
 'Test'
);
reset role;
select t.chk('provisionnement atomique : membership créée','systeme',
 $$select 1 from public.organization_members where organization_id='10000000-0000-0000-0000-000000000002' and user_id='a0000000-0000-0000-0000-000000000009' and role='learner' and is_active$$,'1');
select t.chk('provisionnement atomique : fiche apprenant liée','systeme',
 $$select 1 from public.learners l join public.agents a on a.id=l.agent_id and a.user_id=l.user_id where l.organization_id='10000000-0000-0000-0000-000000000002' and l.user_id='a0000000-0000-0000-0000-000000000009' and l.ended_on is null$$,'1');
select t.chk('provisionnement atomique : RPC inaccessible à authenticated','systeme',
 $$select 1 where has_function_privilege('authenticated','public.provision_organization_member(uuid,uuid,public.member_role,text,text,text)','EXECUTE')$$,'0');
select t.chk('provisionnement atomique : RPC inaccessible à anon','systeme',
 $$select 1 where has_function_privilege('anon','public.provision_organization_member(uuid,uuid,public.member_role,text,text,text)','EXECUTE')$$,'0');
set local role service_role;
select public.provision_organization_member(
 '10000000-0000-0000-0000-000000000002',
 'a0000000-0000-0000-0000-000000000009',
 'learner'::public.member_role,
 'provision.test@example.test',
 'Provision',
 'Test'
);
reset role;
select t.chk('provisionnement atomique : reprise idempotente sans doublon','systeme',
 $$select 1 where
   (select count(*) from public.organization_members where organization_id='10000000-0000-0000-0000-000000000002' and user_id='a0000000-0000-0000-0000-000000000009') = 1
   and (select count(*) from public.learners where organization_id='10000000-0000-0000-0000-000000000002' and user_id='a0000000-0000-0000-0000-000000000009' and ended_on is null) = 1$$,'1');

-- Contrôle de la configuration du bucket public réservé aux médias de marque.
select t.chk('bucket branding présent et public','systeme',
  $$select 1 from storage.buckets where id='organization-branding' and public and file_size_limit=3145728$$,'1');

\o
select n, case when ok then 'OK ' else 'ECHEC' end as resultat, nom, left(detail,100) detail
from t.res where not ok order by n;
select count(*) filter (where ok) as reussis, count(*) filter (where not ok) as echecs from t.res;
do $f$
begin
  if exists (select 1 from t.res where not ok) then
    raise exception 'La suite multi-employeurs contient des contrôles en échec.';
  end if;
end
$f$;
rollback;
