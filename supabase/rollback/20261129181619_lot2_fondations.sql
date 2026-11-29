-- Retour arrière du lot 2, étape 1. Possible tant qu'aucune période n'est fermée.
begin;
do $$ begin
  if exists (select 1 from public.learners where ended_on is not null) then
    raise exception 'Retour arrière refusé : des périodes sont terminées. Seule l''application doit revenir en arrière.';
  end if;
end $$;

drop trigger learners_a_protect on public.learners;
drop trigger learners_b_agent on public.learners;
drop function app_private.protect_learner_affiliation();
drop function app_private.attach_agent();

alter policy deployments_select on public.deployments using (
  app_private.is_platform_admin()
  or app_private.is_org_member(target_organization_id)
  or exists (select 1 from public.courses c
             where c.id = deployments.course_id and app_private.is_org_member(c.owner_organization_id))
);
alter policy evaluations_select on public.evaluations using (
  exists (select 1 from public.courses c
          where c.id = evaluations.course_id
            and (app_private.is_platform_admin()
                 or app_private.is_org_member(c.owner_organization_id)
                 or exists (select 1 from public.deployments d
                            where d.course_id = c.id and app_private.is_org_member(d.target_organization_id))))
);
alter policy enrollments_insert_learner on public.enrollments with check (
  enrollment_mode = 'self_service'::public.enrollment_mode
  and exists (
    select 1 from public.learners l
    join public.deployments d on d.target_organization_id = l.organization_id
    where l.id = enrollments.learner_id and l.user_id = auth.uid()
      and d.id = enrollments.deployment_id
      and d.status = 'available'::public.deployment_status
      and d.enrollment_mode = 'self_service'::public.enrollment_mode
      and (d.available_from is null or d.available_from <= now())
      and (d.available_until is null or d.available_until >= now())
      and (d.enrollment_deadline is null or d.enrollment_deadline >= now()))
);
drop function app_private.has_own_course_enrollment(uuid);
drop function app_private.has_own_enrollment(uuid);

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
  select en.status, en.started_at, en.deployment_id, l.organization_id, l.is_active, d.course_id,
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

  if not exists (select 1 from public.learners l where l.user_id = auth.uid() and l.is_active) then
    raise exception 'learner_profile_not_found';
  end if;

  -- la fiche retenue est celle de l'organisation destinataire du déploiement
  select l.id into v_learner
  from public.deployments d
  join public.learners l on l.organization_id = d.target_organization_id
    and l.user_id = auth.uid() and l.is_active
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

drop index public.learners_one_open_period_per_user;
drop index public.learners_one_open_period_per_agent;
drop index public.learners_agent_idx;
drop index public.learners_org_external_ref_uidx;
create unique index learners_org_external_ref_uidx on public.learners using btree (organization_id, external_reference)
  where (external_reference is not null);
alter table public.learners
  drop constraint learners_period_check,
  drop constraint learners_agent_id_fkey,
  drop column agent_id,
  drop column started_on,
  drop column ended_on;
drop table public.agents;
commit;
