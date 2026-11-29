-- Répare trois fonctions inutilisables : correction d'une évaluation, inscription par lien,
-- événements de classe virtuelle. Les fonctions publiques deviennent le point d'entrée contrôlé :
-- le schéma app_private reste fermé.

-- 1. Évaluation -------------------------------------------------------------------------------
create or replace function app_private.submit_evaluation(p_evaluation_id uuid, p_answers jsonb)
returns table (attempt_id uuid, score numeric, passed boolean)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_learner uuid; v_pass numeric; v_max numeric; v_earned numeric := 0;
  v_attempt uuid; v_score numeric; v_passed boolean;
  v_selected uuid[]; v_correct uuid[]; v_ok boolean;
  question record;
begin
  if auth.uid() is null then raise exception 'Connexion requise'; end if;

  -- la fiche retenue est celle qui porte une inscription ouverte à cette formation
  select l.id, coalesce(ev.pass_score, 0) into v_learner, v_pass
  from public.evaluations ev
  join public.deployments d on d.course_id = ev.course_id and d.status <> 'archived'::public.deployment_status
  join public.enrollments en on en.deployment_id = d.id
    and en.status in ('enrolled','started','in_progress','awaiting_validation','completed')
  join public.learners l on l.id = en.learner_id and l.user_id = auth.uid() and l.is_active
  where ev.id = p_evaluation_id
  order by en.id
  limit 1;
  if v_learner is null then raise exception 'Cette évaluation ne vous est pas ouverte'; end if;

  select coalesce(sum(q.points), 0) into v_max
  from public.evaluation_questions q where q.evaluation_id = p_evaluation_id;
  if v_max = 0 then raise exception 'Cette évaluation n''a aucune question notée'; end if;

  if exists (select 1 from public.evaluation_questions q
             where q.evaluation_id = p_evaluation_id
               and coalesce(jsonb_typeof(p_answers -> q.id::text), '') <> 'array') then
    raise exception 'Répondez à toutes les questions';
  end if;

  insert into public.evaluation_attempts (evaluation_id, learner_id, score, max_score, passed, attempted_at)
  values (p_evaluation_id, v_learner, 0, v_max, false, now())
  returning id into v_attempt;

  for question in
    select q.id, q.points from public.evaluation_questions q
    where q.evaluation_id = p_evaluation_id order by q.position
  loop
    select coalesce(array_agg(distinct a.value::uuid order by a.value::uuid), '{}') into v_selected
    from jsonb_array_elements_text(p_answers -> question.id::text) a;
    select coalesce(array_agg(o.id order by o.id), '{}') into v_correct
    from public.evaluation_options o where o.question_id = question.id and o.is_correct;
    v_ok := v_selected = v_correct;
    if v_ok then v_earned := v_earned + question.points; end if;
    insert into public.evaluation_responses (attempt_id, question_id, selected_option_ids, is_correct, points_awarded)
    values (v_attempt, question.id, v_selected, v_ok, case when v_ok then question.points else 0 end);
  end loop;

  v_score := round(v_earned / v_max * 100, 2);
  v_passed := v_score >= v_pass;
  update public.evaluation_attempts t
  set score = v_score, passed = v_passed,
      feedback = case when v_passed then 'Évaluation réussie.'
                      else 'Évaluation non réussie. Vous pouvez reprendre le parcours.' end
  where t.id = v_attempt;

  return query select v_attempt, v_score, v_passed;
end $$;
create or replace function public.submit_evaluation(p_evaluation_id uuid, p_answers jsonb)
returns table (attempt_id uuid, score numeric, passed boolean)
language sql security definer set search_path = '' as $$
  select * from app_private.submit_evaluation(p_evaluation_id, p_answers);
$$;
revoke all on function public.submit_evaluation(uuid, jsonb) from public, anon;
grant execute on function public.submit_evaluation(uuid, jsonb) to authenticated;

-- Les réponses corrigées ne s'écrivent que par la correction.
revoke insert, update, delete, truncate on public.evaluation_responses from anon, authenticated;
drop policy evaluation_responses_self on public.evaluation_responses;
create policy evaluation_responses_self on public.evaluation_responses for select to authenticated
  using (exists (select 1 from public.evaluation_attempts a join public.learners l on l.id = a.learner_id
                 where a.id = evaluation_responses.attempt_id and l.user_id = (select auth.uid())));

-- 2. Inscription par lien ---------------------------------------------------------------------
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
create or replace function public.enroll_with_link(p_token uuid)
returns public.enrollments
language sql security definer set search_path = '' as $$
  select * from app_private.enroll_with_link(p_token);
$$;
revoke all on function public.enroll_with_link(uuid) from public, anon;
grant execute on function public.enroll_with_link(uuid) to authenticated;

-- 3. Classe virtuelle : le webhook (rôle service) n'avait aucune fonction à appeler -----------
create function public.record_virtual_classroom_event(
  p_provider public.virtual_classroom_provider, p_external_event_id text, p_external_session_id text,
  p_event_type text, p_occurred_at timestamptz, p_payload jsonb)
returns uuid
language sql security definer set search_path = '' as $$
  select app_private.record_virtual_classroom_event(p_provider, p_external_event_id,
    p_external_session_id, p_event_type, p_occurred_at, p_payload);
$$;
revoke all on function public.record_virtual_classroom_event(public.virtual_classroom_provider,text,text,text,timestamptz,jsonb)
  from public, anon, authenticated;
grant execute on function public.record_virtual_classroom_event(public.virtual_classroom_provider,text,text,text,timestamptz,jsonb)
  to service_role;
