-- Lot 2, étape 1 : compte à vie et périodes chez un employeur (fondations).
-- Une fiche apprenant devient une période chez un employeur ; un identifiant d'agent relie les périodes.
-- Compatible avec l'application en place tant qu'aucune période n'est fermée.

-- 1. Identifiant d'agent -----------------------------------------------------------------------
create table public.agents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique,
  created_at timestamptz not null default now()
);
alter table public.agents enable row level security;
revoke all on public.agents from anon, authenticated;
grant select on public.agents to authenticated;
create policy agents_select on public.agents for select to authenticated
  using (user_id = (select auth.uid()) or app_private.is_platform_admin());

-- 2. Périodes ----------------------------------------------------------------------------------
alter table public.learners
  add column agent_id uuid,
  add column started_on date,
  add column ended_on date;

-- reprise des fiches existantes : un agent par compte, un agent par fiche sans compte
insert into public.agents (user_id) select distinct user_id from public.learners where user_id is not null;
update public.learners l set agent_id = a.id from public.agents a where a.user_id = l.user_id;
update public.learners set agent_id = gen_random_uuid() where agent_id is null;
insert into public.agents (id) select agent_id from public.learners where user_id is null;
update public.learners set started_on = (created_at at time zone 'Pacific/Noumea')::date;

alter table public.learners
  alter column agent_id set not null,
  alter column started_on set default (now() at time zone 'Pacific/Noumea')::date,
  alter column started_on set not null,
  add constraint learners_agent_id_fkey foreign key (agent_id) references public.agents(id),
  add constraint learners_period_check check (ended_on is null or ended_on >= started_on);

create index learners_agent_idx on public.learners (agent_id);
create unique index learners_one_open_period_per_agent on public.learners (agent_id) where ended_on is null;
create unique index learners_one_open_period_per_user on public.learners (user_id)
  where ended_on is null and user_id is not null;
drop index public.learners_org_external_ref_uidx;
create unique index learners_org_external_ref_uidx on public.learners (organization_id, external_reference)
  where external_reference is not null and ended_on is null;

-- 3. Protection des fiches ---------------------------------------------------------------------
-- Fonction exécutée avec les droits de l'appelant : « current_user » distingue un compte connecté
-- d'une fonction de la base (qui agit sous son propriétaire).
create function app_private.protect_learner_affiliation()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user not in ('authenticated', 'anon') then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.user_id is not null or new.agent_id is not null or new.ended_on is not null
       or new.started_on <> (now() at time zone 'Pacific/Noumea')::date then
      raise exception 'Le compte et les dates d''une fiche ne se saisissent pas' using errcode = '42501';
    end if;
    return new;
  end if;

  if old.ended_on is not null then
    raise exception 'Cette période est terminée : la fiche ne se modifie plus' using errcode = '42501';
  end if;

  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id
       or new.user_id is distinct from old.user_id
       or new.agent_id is distinct from old.agent_id
       or new.organization_id is distinct from old.organization_id
       or new.started_on is distinct from old.started_on
       or new.ended_on is distinct from old.ended_on then
      raise exception 'Le compte, l''organisation et les dates d''une fiche ne se modifient pas' using errcode = '42501';
    end if;
    return new;
  end if;

  -- suppression : seulement une fiche vierge
  if old.user_id is not null
     or exists (select 1 from public.enrollments e where e.learner_id = old.id)
     or exists (select 1 from public.attendance a where a.learner_id = old.id)
     or exists (select 1 from public.evaluation_attempts t where t.learner_id = old.id) then
    raise exception 'Une fiche reliée à un compte ou portant un historique ne se supprime pas' using errcode = '42501';
  end if;
  return old;
end $$;

-- Crée ou retrouve l'agent d'une fiche, et garde compte et agent cohérents.
create function app_private.attach_agent()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_agent uuid; v_user uuid; named boolean;
begin
  -- l'appelant (le système seulement) a-t-il désigné lui-même l'agent ?
  if tg_op = 'INSERT' then
    named := new.agent_id is not null;
  else
    named := new.agent_id is distinct from old.agent_id;
    if not named and new.user_id is not distinct from old.user_id then return new; end if;
  end if;

  -- compte retiré d'une fiche : l'agent ne le perd que si aucune autre période ne le porte
  if tg_op = 'UPDATE' and not named and new.user_id is null then
    update public.agents a set user_id = null
    where a.id = new.agent_id
      and not exists (select 1 from public.learners l
                      where l.agent_id = a.id and l.id <> new.id and l.user_id is not null);
    return new;
  end if;

  select id into v_agent from public.agents where user_id = new.user_id;

  if not named then
    -- compte déjà connu : la fiche rejoint son agent
    if v_agent is not null then
      new.agent_id := v_agent;
      return new;
    end if;
    if tg_op = 'INSERT' then
      insert into public.agents (user_id) values (new.user_id) returning id into new.agent_id;
      return new;
    end if;
  end if;

  select user_id into v_user from public.agents where id = new.agent_id for update;
  if new.user_id is null then
    new.user_id := v_user;  -- la période reprend le compte de l'agent
    return new;
  end if;
  if v_agent is not null and v_agent <> new.agent_id then
    raise exception 'Ce compte appartient à un autre agent';
  end if;
  if v_user = new.user_id then return new; end if;
  if (named and v_user is not null)
     or exists (select 1 from public.learners l
                where l.agent_id = new.agent_id and l.id <> new.id and l.user_id is not null) then
    raise exception 'Cet agent est déjà relié à un autre compte';
  end if;
  update public.agents set user_id = new.user_id where id = new.agent_id;
  return new;
end $$;

-- ordre des déclencheurs : alphabétique, la protection passe d'abord
create trigger learners_a_protect before insert or update or delete on public.learners
  for each row execute function app_private.protect_learner_affiliation();
create trigger learners_b_agent before insert or update of user_id, agent_id on public.learners
  for each row execute function app_private.attach_agent();

-- 4. Lecture par sa propre inscription ---------------------------------------------------------
-- Un agent qui n'est plus membre de l'organisation lit encore ce qu'il suit, et rien d'autre.
create function app_private.has_own_enrollment(p_deployment uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.enrollments e
    join public.learners l on l.id = e.learner_id
    where e.deployment_id = p_deployment
      and l.user_id = (select auth.uid()) and l.is_active
      and e.status not in ('pending', 'cancelled'));
$$;

create function app_private.has_own_course_enrollment(p_course uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.deployments d
    where d.course_id = p_course and app_private.has_own_enrollment(d.id));
$$;

revoke all on function app_private.has_own_enrollment(uuid), app_private.has_own_course_enrollment(uuid) from public, anon;
grant execute on function app_private.has_own_enrollment(uuid), app_private.has_own_course_enrollment(uuid) to authenticated;

alter policy deployments_select on public.deployments using (
  app_private.is_platform_admin()
  or app_private.is_org_member(target_organization_id)
  or exists (select 1 from public.courses c
             where c.id = deployments.course_id and app_private.is_org_member(c.owner_organization_id))
  or app_private.has_own_enrollment(id)
);

alter policy evaluations_select on public.evaluations using (
  exists (select 1 from public.courses c
          where c.id = evaluations.course_id
            and (app_private.is_platform_admin()
                 or app_private.is_org_member(c.owner_organization_id)
                 or exists (select 1 from public.deployments d
                            where d.course_id = c.id and app_private.is_org_member(d.target_organization_id))))
  or app_private.has_own_course_enrollment(course_id)
);

-- 5. Nouvelles inscriptions : périodes ouvertes seulement --------------------------------------
alter policy enrollments_insert_learner on public.enrollments with check (
  enrollment_mode = 'self_service'::public.enrollment_mode
  and exists (
    select 1 from public.learners l
    join public.deployments d on d.target_organization_id = l.organization_id
    where l.id = enrollments.learner_id and l.user_id = auth.uid() and l.ended_on is null
      and d.id = enrollments.deployment_id
      and d.status = 'available'::public.deployment_status
      and d.enrollment_mode = 'self_service'::public.enrollment_mode
      and (d.available_from is null or d.available_from <= now())
      and (d.available_until is null or d.available_until >= now())
      and (d.enrollment_deadline is null or d.enrollment_deadline >= now()))
);

-- fonctions existantes, reprises à l'identique avec la condition de période ouverte
create or replace function app_private.enforce_enrollment_rules()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  target_org uuid; cap integer; current_count integer; deadline timestamptz;
  dep_status public.deployment_status; c_owner uuid; c_visibility text;
begin
  select d.target_organization_id, d.capacity, d.enrollment_deadline, d.status, c.owner_organization_id, c.visibility
    into target_org, cap, deadline, dep_status, c_owner, c_visibility
  from public.deployments d join public.courses c on c.id = d.course_id
  where d.id = new.deployment_id;

  if exists (select 1 from public.learners l where l.id = new.learner_id and l.ended_on is not null) then
    raise exception 'Cet agent a quitté cette organisation';
  end if;
  if not exists (select 1 from public.learners l
                 where l.id = new.learner_id and l.organization_id = target_org and l.is_active) then
    raise exception 'L''apprenant doit être actif et appartenir à l''organisation destinataire';
  end if;
  if dep_status <> 'available'::public.deployment_status then
    raise exception 'Ce déploiement n''accepte plus d''inscription';
  end if;
  if new.enrollment_mode = 'self_service'::public.enrollment_mode
     and target_org <> c_owner and c_visibility <> 'ifap_catalog' then
    raise exception 'L''auto-inscription est impossible pour cette formation';
  end if;
  if tg_op = 'INSERT' and deadline is not null and now() > deadline then
    raise exception 'La date limite d''inscription est dépassée';
  end if;
  if tg_op = 'INSERT' and cap is not null then
    select count(*) into current_count from public.enrollments e
    where e.deployment_id = new.deployment_id and e.status <> 'cancelled';
    if current_count >= cap then
      raise exception 'La capacité du déploiement est atteinte';
    end if;
  end if;
  return new;
end $$;

create or replace function public.reactivate_enrollment(p_enrollment uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare e record; n integer;
begin
  select en.status, en.started_at, en.deployment_id, l.organization_id, l.is_active, l.ended_on, d.course_id,
         d.status as deployment_status, d.capacity into e
  from public.enrollments en
  join public.learners l on l.id = en.learner_id
  join public.deployments d on d.id = en.deployment_id
  where en.id = p_enrollment for update of en;
  if not found or not (app_private.is_course_owner_admin(e.course_id)
      or app_private.is_org_member(e.organization_id, array['org_admin','trainer','platform_admin']::public.member_role[])) then
    raise exception 'Action non autorisée' using errcode = '42501';
  end if;
  if e.status not in ('cancelled','pending') then raise exception 'Cette inscription n''est ni annulée ni en attente'; end if;
  if e.deployment_status <> 'available'::public.deployment_status then
    raise exception 'Ce déploiement n''accepte plus d''inscription';
  end if;
  if not e.is_active then raise exception 'Cet apprenant n''est plus actif'; end if;
  if e.ended_on is not null then raise exception 'Cet agent a quitté cette organisation'; end if;
  select count(*) into n from public.enrollments x where x.deployment_id = e.deployment_id and x.status <> 'cancelled';
  if e.capacity is not null and n >= e.capacity then raise exception 'La capacité du déploiement est atteinte'; end if;
  update public.enrollments
  set status = case when e.started_at is null then 'enrolled' else 'in_progress' end
  where id = p_enrollment;
  perform app_private.apply_completion(p_enrollment);
end $$;

create or replace function app_private.enroll_with_link(p_token uuid)
returns public.enrollments
language plpgsql security definer set search_path = '' as $$
declare
  v_link public.enrollment_links; v_learner uuid; v_enrollment public.enrollments;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;

  select * into v_link from public.enrollment_links where token = p_token for update;
  if not found or not v_link.is_active or (v_link.expires_at is not null and v_link.expires_at < now()) then
    raise exception 'invalid_or_expired_link';
  end if;

  if not exists (select 1 from public.learners l where l.user_id = auth.uid() and l.is_active and l.ended_on is null) then
    raise exception 'learner_profile_not_found';
  end if;

  -- la fiche retenue est celle de l'organisation destinataire du déploiement
  select l.id into v_learner
  from public.deployments d
  join public.learners l on l.organization_id = d.target_organization_id
    and l.user_id = auth.uid() and l.is_active and l.ended_on is null
  where d.id = v_link.deployment_id
  limit 1;
  if v_learner is null then raise exception 'link_not_available_for_learner'; end if;

  -- déjà inscrit : on rend l'inscription, même si le lien est épuisé
  select * into v_enrollment from public.enrollments
  where deployment_id = v_link.deployment_id and learner_id = v_learner;
  if found then
    if v_enrollment.status = 'cancelled' then raise exception 'enrollment_cancelled'; end if;
    return v_enrollment;
  end if;

  if v_link.max_uses is not null and v_link.uses_count >= v_link.max_uses then
    raise exception 'invalid_or_expired_link';
  end if;
  if not exists (select 1 from public.deployments d
                 where d.id = v_link.deployment_id and d.status = 'available'
                   and d.enrollment_mode = 'link'
                   and (d.available_from is null or d.available_from <= now())
                   and (d.available_until is null or d.available_until >= now())
                   and (d.enrollment_deadline is null or d.enrollment_deadline >= now())) then
    raise exception 'link_not_available_for_learner';
  end if;

  insert into public.enrollments(deployment_id, learner_id, enrollment_mode, enrollment_source, status)
  values (v_link.deployment_id, v_learner, 'link', p_token::text, 'enrolled')
  returning * into v_enrollment;
  update public.enrollment_links set uses_count = uses_count + 1 where id = v_link.id;
  return v_enrollment;
end $$;
