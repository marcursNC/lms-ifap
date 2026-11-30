-- Tests du flux d'inscription autonome. Base jetable uniquement.
\set ON_ERROR_STOP 1
begin;

insert into auth.users(id,email,email_confirmed_at) values
 ('a0000000-0000-0000-0000-000000000021','agent1@example.test',now()),
 ('a0000000-0000-0000-0000-000000000022','agent2@example.test',now()),
 ('a0000000-0000-0000-0000-000000000023','agent3@example.test',now()),
 ('a0000000-0000-0000-0000-000000000024','admin1@example.test',now()),
 ('a0000000-0000-0000-0000-000000000025','admin2@example.test',now()),
 ('a0000000-0000-0000-0000-000000000026','trainer@example.test',now()),
 ('a0000000-0000-0000-0000-000000000027','unconfirmed@example.test',null);

insert into public.organizations(id,name,kind,slug,registration_enabled,registration_requires_approval) values
 ('10000000-0000-0000-0000-000000000021','Employeur test A','collectivite','employeur-test-a',true,true),
 ('10000000-0000-0000-0000-000000000022','Employeur test B','collectivite','employeur-test-b',true,false),
 ('10000000-0000-0000-0000-000000000023','Employeur fermé','collectivite','employeur-ferme',false,true);

-- Les nouveaux employeurs reçoivent un slug, et restent fermés par défaut.
insert into public.organizations(id,name,kind) values
 ('10000000-0000-0000-0000-000000000024','Nouvel employeur','collectivite');
do $$
begin
  if not exists (
    select 1 from public.organizations
    where id='10000000-0000-0000-0000-000000000024'
      and slug like 'nouvel-employeur-%'
      and registration_enabled = false
      and registration_requires_approval = true
  ) then raise exception 'Un nouvel employeur doit recevoir un slug et rester fermé par défaut'; end if;
end $$;

-- La vue publique ne révèle que les employeurs ayant explicitement ouvert les inscriptions.
set local role anon;
do $$
begin
  if exists (select 1 from public.registration_organizations where slug = 'employeur-ferme') then
    raise exception 'Un employeur fermé ne doit pas apparaître dans la vue publique';
  end if;
  if not exists (select 1 from public.registration_organizations where slug = 'employeur-test-a') then
    raise exception 'Un employeur ouvert doit apparaître dans la vue publique';
  end if;
  begin
    perform public.submit_organization_registration(
      '10000000-0000-0000-0000-000000000021','Anonyme','Test',null,null
    );
    raise exception 'Une personne anonyme ne doit pas pouvoir soumettre une demande';
  exception when insufficient_privilege then
    null;
  end;
  begin
    perform public.update_organization_registration_settings(
      '10000000-0000-0000-0000-000000000021',true,false
    );
    raise exception 'Une personne anonyme ne doit pas modifier les paramètres';
  exception when insufficient_privilege then
    null;
  end;
end $$;
reset role;

insert into public.organization_members(organization_id,user_id,role) values
 ('10000000-0000-0000-0000-000000000021','a0000000-0000-0000-0000-000000000024','org_admin'),
 ('10000000-0000-0000-0000-000000000021','a0000000-0000-0000-0000-000000000026','trainer'),
 ('10000000-0000-0000-0000-000000000022','a0000000-0000-0000-0000-000000000025','org_admin');

-- Fiche créée en amont par l'employeur (par exemple via un import RH).
-- L'inscription autonome devra réutiliser cette fiche après confirmation de l'e-mail.
insert into public.learners(
 id, organization_id, first_name, last_name, email, job_title, department, is_active, agent_id, started_on
) values (
 'b0000000-0000-0000-0000-000000000021',
 '10000000-0000-0000-0000-000000000021',
 'Ada', 'Agent', 'agent1@example.test', 'Gestionnaire', 'Finances', true, null,
 (now() at time zone 'Pacific/Noumea')::date
);

-- Une adresse e-mail non confirmée ne peut pas demander de rattachement.
select set_config('request.jwt.claim.sub','a0000000-0000-0000-0000-000000000027',true);
set local role authenticated;
do $$
begin
  begin
    perform public.submit_organization_registration(
      '10000000-0000-0000-0000-000000000021','Non','Confirmé',null,null
    );
    raise exception 'Une adresse non confirmée doit être refusée';
  exception when raise_exception then
    if sqlerrm = 'Une adresse non confirmée doit être refusée' then raise; end if;
  end;
end $$;
reset role;

-- Demande de l'agent 1 : elle reste en attente et ne crée aucun accès employeur.
select set_config('request.jwt.claim.sub','a0000000-0000-0000-0000-000000000021',true);
set local role authenticated;
select public.submit_organization_registration(
 '10000000-0000-0000-0000-000000000021','Ada','Agent','Gestionnaire','Finances'
);

-- Une demande en attente ne peut pas être présentée comme une demande pour un autre employeur.
do $$
begin
  begin
    perform public.submit_organization_registration(
      '10000000-0000-0000-0000-000000000022','Ada','Agent',null,null
    );
    raise exception 'Une demande en attente auprès d''un autre employeur doit être signalée';
  exception when raise_exception then
    if sqlerrm = 'Une demande en attente auprès d''un autre employeur doit être signalée' then raise; end if;
  end;
end $$;
reset role;

do $$
begin
  if (select count(*) from public.organization_registration_requests
      where user_id='a0000000-0000-0000-0000-000000000021' and status='pending') <> 1 then
    raise exception 'La demande doit être en attente';
  end if;
  if exists (select 1 from public.learners where user_id='a0000000-0000-0000-0000-000000000021') then
    raise exception 'Une demande en attente ne doit pas créer de fiche apprenant';
  end if;
  if exists (select 1 from public.organization_members where user_id='a0000000-0000-0000-0000-000000000021') then
    raise exception 'Une demande en attente ne doit pas créer de membership';
  end if;
end $$;

-- Un formateur ne peut pas approuver.
select set_config('test.request_id',(select id::text from public.organization_registration_requests
where user_id='a0000000-0000-0000-0000-000000000021' and status='pending'),true);
select set_config('request.jwt.claim.sub','a0000000-0000-0000-0000-000000000026',true);
set local role authenticated;
do $$
begin
  begin
    perform public.review_organization_registration(current_setting('test.request_id')::uuid,true);
    raise exception 'Le formateur ne doit pas pouvoir approuver';
  exception when insufficient_privilege then
    null;
  end;
end $$;
reset role;

-- L'administrateur de l'employeur A peut approuver.
select set_config('request.jwt.claim.sub','a0000000-0000-0000-0000-000000000024',true);
set local role authenticated;
select public.review_organization_registration(current_setting('test.request_id')::uuid,true);
reset role;

do $$
begin
  if not exists (
    select 1 from public.learners l
    join public.agents a on a.id=l.agent_id and a.user_id=l.user_id
    where l.user_id='a0000000-0000-0000-0000-000000000021'
      and l.organization_id='10000000-0000-0000-0000-000000000021'
  ) then raise exception 'La fiche et son agent doivent être liés au compte'; end if;

  if (select count(*) from public.learners
      where user_id='a0000000-0000-0000-0000-000000000021'
        and organization_id='10000000-0000-0000-0000-000000000021') <> 1
     or not exists (select 1 from public.learners
        where id='b0000000-0000-0000-0000-000000000021'
          and user_id='a0000000-0000-0000-0000-000000000021') then
    raise exception 'Le compte doit réutiliser la fiche RH préexistante sans créer de doublon';
  end if;
  if not exists (
    select 1 from public.organization_members
    where user_id='a0000000-0000-0000-0000-000000000021'
      and organization_id='10000000-0000-0000-0000-000000000021' and role='learner'
  ) then raise exception 'Le rôle attribué doit être learner'; end if;
end $$;

-- Un compte déjà rattaché ne peut pas ouvrir une deuxième période.
select set_config('request.jwt.claim.sub','a0000000-0000-0000-0000-000000000021',true);
set local role authenticated;
do $$
begin
  begin
    perform public.submit_organization_registration(
      '10000000-0000-0000-0000-000000000022','Ada','Agent',null,null
    );
    raise exception 'Un second rattachement actif doit être refusé';
  exception when raise_exception then
    if sqlerrm = 'Un second rattachement actif doit être refusé' then raise; end if;
  end;
end $$;
reset role;

-- L'employeur B a explicitement activé l'approbation automatique.
select set_config('request.jwt.claim.sub','a0000000-0000-0000-0000-000000000022',true);
set local role authenticated;
select public.submit_organization_registration(
 '10000000-0000-0000-0000-000000000022','Benoit','Agent',null,null
);
reset role;

do $$
begin
  if not exists (select 1 from public.learners
    where user_id='a0000000-0000-0000-0000-000000000022'
      and organization_id='10000000-0000-0000-0000-000000000022' and ended_on is null) then
    raise exception 'L''approbation automatique doit créer la fiche active';
  end if;
end $$;

-- Un administrateur d'un autre employeur ne peut pas traiter cette demande.
select set_config('request.jwt.claim.sub','a0000000-0000-0000-0000-000000000023',true);
set local role authenticated;
select public.submit_organization_registration(
 '10000000-0000-0000-0000-000000000021','Chloé','Agent',null,null
);
reset role;
select set_config('test.request_id',(select id::text from public.organization_registration_requests
where user_id='a0000000-0000-0000-0000-000000000023' and status='pending'),true);
select set_config('request.jwt.claim.sub','a0000000-0000-0000-0000-000000000025',true);
set local role authenticated;
do $$
begin
  begin
    perform public.review_organization_registration(current_setting('test.request_id')::uuid,true);
    raise exception 'Un autre employeur ne doit pas pouvoir approuver';
  exception when insufficient_privilege then
    null;
  end;
end $$;
reset role;
select set_config('request.jwt.claim.sub','a0000000-0000-0000-0000-000000000024',true);
set local role authenticated;
select public.review_organization_registration(current_setting('test.request_id')::uuid,false);
reset role;

-- Un employeur fermé ne peut pas recevoir de demande.
select set_config('request.jwt.claim.sub','a0000000-0000-0000-0000-000000000023',true);
set local role authenticated;
do $$
begin
  begin
    perform public.submit_organization_registration(
      '10000000-0000-0000-0000-000000000023','Chloé','Agent',null,null
    );
    raise exception 'L''inscription d''un employeur fermé doit être refusée';
  exception when raise_exception then
    if sqlerrm = 'L''inscription d''un employeur fermé doit être refusée' then raise; end if;
  end;
end $$;
reset role;

-- Un apprenant ne peut pas modifier les paramètres de son employeur.
select set_config('request.jwt.claim.sub','a0000000-0000-0000-0000-000000000021',true);
set local role authenticated;
do $$
begin
  begin
    perform public.update_organization_registration_settings(
      '10000000-0000-0000-0000-000000000021',true,false
    );
    raise exception 'Un apprenant ne doit pas modifier les réglages';
  exception when insufficient_privilege then
    null;
  end;
end $$;
reset role;
-- Le formateur et l'administrateur d'un autre employeur ne peuvent pas modifier les réglages.
select set_config('request.jwt.claim.sub','a0000000-0000-0000-0000-000000000026',true);
set local role authenticated;
do $$
begin
  begin
    perform public.update_organization_registration_settings(
      '10000000-0000-0000-0000-000000000021',true,false
    );
    raise exception 'Un formateur ne doit pas modifier les réglages';
  exception when insufficient_privilege then
    null;
  end;
end $$;
reset role;

select set_config('request.jwt.claim.sub','a0000000-0000-0000-0000-000000000025',true);
set local role authenticated;
do $$
begin
  begin
    perform public.update_organization_registration_settings(
      '10000000-0000-0000-0000-000000000021',true,false
    );
    raise exception 'Un administrateur d''un autre employeur ne doit pas modifier les réglages';
  exception when insufficient_privilege then
    null;
  end;
end $$;
reset role;

-- L'administrateur de l'employeur A peut ouvrir les inscriptions et choisir l'approbation automatique.
select set_config('request.jwt.claim.sub','a0000000-0000-0000-0000-000000000024',true);
set local role authenticated;
select public.update_organization_registration_settings(
  '10000000-0000-0000-0000-000000000021',true,false
);
reset role;
do $$
begin
  if not exists (select 1 from public.organizations
    where id='10000000-0000-0000-0000-000000000021'
      and registration_enabled = true and registration_requires_approval = false) then
    raise exception 'Les réglages doivent être modifiés par l''administrateur autorisé';
  end if;
end $$;

-- Clôture d'une période : seul l'administrateur de l'employeur peut le faire.
select set_config('test.learner_id',(
  select id::text from public.learners
  where user_id='a0000000-0000-0000-0000-000000000022' and ended_on is null
),true);
select set_config('request.jwt.claim.sub','a0000000-0000-0000-0000-000000000026',true);
set local role authenticated;
do $$
begin
  begin
    perform public.end_organization_affiliation(current_setting('test.learner_id')::uuid);
    raise exception 'Un formateur ne doit pas clôturer une affiliation';
  exception when insufficient_privilege then
    null;
  end;
end $$;
reset role;

select set_config('request.jwt.claim.sub','a0000000-0000-0000-0000-000000000025',true);
set local role authenticated;
select public.end_organization_affiliation(
  (select id from public.learners where user_id='a0000000-0000-0000-0000-000000000022' and ended_on is null)
);
reset role;

do $$
begin
  if not exists (select 1 from public.learners
    where user_id='a0000000-0000-0000-0000-000000000022'
      and organization_id='10000000-0000-0000-0000-000000000022'
      and ended_on is not null and is_active) then
    raise exception 'La clôture doit conserver la fiche active pour l''historique';
  end if;
  if exists (select 1 from public.organization_members
    where user_id='a0000000-0000-0000-0000-000000000022'
      and organization_id='10000000-0000-0000-0000-000000000022'
      and role='learner') then
    raise exception 'Le rôle stagiaire doit être retiré de l''ancien employeur';
  end if;
end $$;

-- Après sa sortie de l'employeur B, l'agent peut rejoindre l'employeur A avec le même identifiant d'agent.
select set_config('request.jwt.claim.sub','a0000000-0000-0000-0000-000000000022',true);
set local role authenticated;
select public.submit_organization_registration(
  '10000000-0000-0000-0000-000000000021','Benoit','Agent',null,null
);
reset role;

do $$
begin
  if (select count(*) from public.learners
      where user_id='a0000000-0000-0000-0000-000000000022') <> 2 then
    raise exception 'Les deux périodes de l''agent doivent être conservées';
  end if;
  if (select count(distinct agent_id) from public.learners
      where user_id='a0000000-0000-0000-0000-000000000022') <> 1 then
    raise exception 'Les périodes successives doivent partager le même identifiant d''agent';
  end if;
  if (select count(*) from public.agents where user_id='a0000000-0000-0000-0000-000000000022') <> 1 then
    raise exception 'Un compte ne doit correspondre qu''à un seul agent';
  end if;
  if not exists (select 1 from public.organization_members
      where user_id='a0000000-0000-0000-0000-000000000022'
        and organization_id='10000000-0000-0000-0000-000000000021'
        and role='learner') then
    raise exception 'Le rôle stagiaire doit être créé chez le nouvel employeur';
  end if;
  if exists (select 1 from public.agents a
      where a.user_id is null and not exists (select 1 from public.learners l where l.agent_id=a.id)) then
    raise exception 'Aucun agent provisoire orphelin ne doit être conservé';
  end if;
end $$;

rollback;
