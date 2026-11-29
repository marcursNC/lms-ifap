-- Retour arrière de 20261129185211_lot2_espace_agent.sql. Aucune donnée n'est touchée.
-- Publier d'abord la version précédente de l'application.
drop function public.my_affiliations();
drop function public.submit_evaluation(uuid, jsonb, uuid);
drop function app_private.submit_evaluation(uuid, jsonb, uuid);

create function app_private.submit_evaluation(p_evaluation_id uuid, p_answers jsonb)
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
revoke all on function app_private.submit_evaluation(uuid, jsonb) from public, anon;
grant execute on function app_private.submit_evaluation(uuid, jsonb) to authenticated;

create function public.submit_evaluation(p_evaluation_id uuid, p_answers jsonb)
returns table (attempt_id uuid, score numeric, passed boolean)
language sql security definer set search_path = '' as $$
  select e.id from public.evaluations e where e.id = p_evaluation_id for share;
  select * from app_private.submit_evaluation(p_evaluation_id, p_answers);
$$;
revoke all on function public.submit_evaluation(uuid, jsonb) from public, anon;
grant execute on function public.submit_evaluation(uuid, jsonb) to authenticated;
