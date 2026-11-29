-- Retour à l'état antérieur (fonctions de nouveau inutilisables).
drop function public.record_virtual_classroom_event(public.virtual_classroom_provider,text,text,text,timestamptz,jsonb);
CREATE OR REPLACE FUNCTION app_private.enroll_with_link(p_token uuid)
 RETURNS enrollments
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app_private'
AS $function$
declare
  v_link public.enrollment_links;
  v_learner public.learners;
  v_enrollment public.enrollments;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;

  select * into v_link
  from public.enrollment_links
  where token=p_token and is_active=true
    and (expires_at is null or expires_at >= now())
    and (max_uses is null or uses_count < max_uses)
  for update;

  if not found then raise exception 'invalid_or_expired_link'; end if;

  select * into v_learner
  from public.learners
  where user_id=auth.uid() and is_active=true
  limit 1;

  if not found then raise exception 'learner_profile_not_found'; end if;

  if not exists (
    select 1 from public.deployments d
    where d.id=v_link.deployment_id
      and d.status='available'
      and d.enrollment_mode='link'
      and d.target_organization_id=v_learner.organization_id
      and (d.available_from is null or d.available_from <= now())
      and (d.available_until is null or d.available_until >= now())
      and (d.enrollment_deadline is null or d.enrollment_deadline >= now())
  ) then
    raise exception 'link_not_available_for_learner';
  end if;

  select * into v_enrollment from public.enrollments
  where deployment_id=v_link.deployment_id and learner_id=v_learner.id;

  if found then return v_enrollment; end if;

  insert into public.enrollments(deployment_id,learner_id,enrollment_mode,enrollment_source,status)
  values(v_link.deployment_id,v_learner.id,'link',p_token::text,'enrolled')
  returning * into v_enrollment;

  update public.enrollment_links set uses_count=uses_count+1 where id=v_link.id;

  return v_enrollment;
end;
$function$
;
CREATE OR REPLACE FUNCTION app_private.submit_evaluation(p_evaluation_id uuid, p_answers jsonb)
 RETURNS TABLE(attempt_id uuid, score numeric, passed boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app_private'
AS $function$
declare
  v_learner_id uuid;
  v_attempt_id uuid;
  v_max numeric := 0;
  v_earned numeric := 0;
  v_pass_score numeric := 0;
  v_selected uuid[];
  v_correct uuid[];
  v_ok boolean;
  q record;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select l.id
    into v_learner_id
  from public.learners l
  where l.user_id = auth.uid()
    and l.is_active = true
  limit 1;

  if v_learner_id is null then
    raise exception 'Learner profile not found';
  end if;

  if not exists (
    select 1
    from public.evaluations e
    join public.deployments d on d.course_id = e.course_id
    join public.enrollments en on en.deployment_id = d.id
    where e.id = p_evaluation_id
      and en.learner_id = v_learner_id
  ) then
    raise exception 'Evaluation is not available for this learner';
  end if;

  select coalesce(e.pass_score, 0)
    into v_pass_score
  from public.evaluations e
  where e.id = p_evaluation_id;

  select coalesce(sum(q.points), 0)
    into v_max
  from public.evaluation_questions q
  where q.evaluation_id = p_evaluation_id;

  if v_max = 0 then
    raise exception 'Evaluation has no scored questions';
  end if;

  insert into public.evaluation_attempts (
    evaluation_id, learner_id, score, max_score, passed, attempted_at
  )
  values (
    p_evaluation_id, v_learner_id, 0, v_max, false, now()
  )
  returning id into v_attempt_id;

  for q in
    select id, points
    from public.evaluation_questions
    where evaluation_id = p_evaluation_id
    order by position
  loop
    if not (p_answers ? q.id::text) then
      raise exception 'All questions must be answered';
    end if;

    select coalesce(array_agg(distinct (value::text)::uuid), '{}'::uuid[])
      into v_selected
    from jsonb_array_elements(p_answers -> q.id::text) as x(value);

    select coalesce(array_agg(o.id order by o.id), '{}'::uuid[])
      into v_correct
    from public.evaluation_options o
    where o.question_id = q.id
      and o.is_correct = true;

    v_ok :=
      cardinality(v_selected) = cardinality(v_correct)
      and cardinality(v_selected) = (
        select count(*)
        from unnest(v_selected) s
        where s = any(v_correct)
      );

    if v_ok then
      v_earned := v_earned + q.points;
    end if;

    insert into public.evaluation_responses (
      attempt_id, question_id, selected_option_ids, is_correct, points_awarded
    )
    values (
      v_attempt_id, q.id, v_selected, v_ok,
      case when v_ok then q.points else 0 end
    );
  end loop;

  score := round((v_earned / v_max) * 100, 2);
  passed := score >= v_pass_score;

  update public.evaluation_attempts
  set score = submit_evaluation.score,
      max_score = v_max,
      passed = submit_evaluation.passed,
      feedback = case
        when submit_evaluation.passed then 'Évaluation réussie.'
        else 'Évaluation non réussie. Vous pouvez reprendre le parcours.'
      end
  where id = v_attempt_id;

  attempt_id := v_attempt_id;
  return next;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.enroll_with_link(p_token uuid)
 RETURNS enrollments
 LANGUAGE sql
 SET search_path TO 'public'
AS $function$ select app_private.enroll_with_link(p_token); $function$
;
CREATE OR REPLACE FUNCTION public.submit_evaluation(p_evaluation_id uuid, p_answers jsonb)
 RETURNS TABLE(attempt_id uuid, score numeric, passed boolean)
 LANGUAGE sql
 SET search_path TO 'public', 'app_private'
AS $function$
  select * from app_private.submit_evaluation(p_evaluation_id, p_answers);
$function$
;
drop policy evaluation_responses_self on public.evaluation_responses;
create policy evaluation_responses_self on public.evaluation_responses for all to authenticated
  using (exists (select 1 from public.evaluation_attempts a join public.learners l on l.id = a.learner_id
                 where a.id = evaluation_responses.attempt_id and l.user_id = auth.uid()))
  with check (exists (select 1 from public.evaluation_attempts a join public.learners l on l.id = a.learner_id
                 where a.id = evaluation_responses.attempt_id and l.user_id = auth.uid()));
grant INSERT on public.evaluation_responses to authenticated;
grant UPDATE on public.evaluation_responses to authenticated;
grant DELETE on public.evaluation_responses to authenticated;
grant TRUNCATE on public.evaluation_responses to authenticated;
grant INSERT on public.evaluation_responses to anon;
grant UPDATE on public.evaluation_responses to anon;
grant DELETE on public.evaluation_responses to anon;
grant TRUNCATE on public.evaluation_responses to anon;
grant execute on function public.submit_evaluation(uuid, jsonb) to anon;
grant execute on function public.enroll_with_link(uuid) to anon;
