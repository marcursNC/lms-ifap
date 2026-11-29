-- Éditeur d'évaluations : les gestionnaires d'une formation créent et modifient ses évaluations.
-- Les écritures passent uniquement par ces fonctions. Dès qu'un agent a répondu, les questions
-- et le seuil sont figés.
-- Retour arrière : supabase/rollback/20261129060000_editeur_evaluations.sql

create function public.get_course_evaluations(p_course uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not app_private.can_manage_course_content(p_course) then
    raise exception 'Action non autorisée' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', e.id, 'title', e.title, 'description', e.description,
      'pass_score', e.pass_score, 'is_required', e.is_required,
      'locked', exists (select 1 from public.evaluation_attempts a where a.evaluation_id = e.id),
      'questions', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', q.id, 'text', q.question_text, 'type', q.question_type, 'points', q.points,
          'explanation', q.explanation,
          'options', coalesce((
            select jsonb_agg(jsonb_build_object('id', o.id, 'text', o.option_text, 'correct', o.is_correct)
                             order by o.position, o.id)
            from public.evaluation_options o where o.question_id = q.id), '[]'::jsonb))
          order by q.position, q.id)
        from public.evaluation_questions q where q.evaluation_id = e.id), '[]'::jsonb))
      order by e.title, e.id)
    from public.evaluations e where e.course_id = p_course), '[]'::jsonb);
end $$;

-- Crée (p_evaluation nul) ou remplace une évaluation. Une fois des réponses enregistrées,
-- le brouillon ne contient plus de questions et le seuil reste le même.
create function public.save_evaluation(p_course uuid, p_draft jsonb, p_evaluation uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := p_evaluation; v_title text := btrim(coalesce(p_draft ->> 'title', ''));
  v_description text := nullif(btrim(coalesce(p_draft ->> 'description', '')), '');
  v_required boolean := coalesce((p_draft ->> 'is_required')::boolean, false);
  v_pass numeric; v_current_pass numeric; v_locked boolean := false;
  q jsonb; o jsonb; v_question uuid; v_type text; v_points numeric; n integer; n_correct integer;
  i integer := 0; j integer;
begin
  if p_course is null or not app_private.can_manage_course_content(p_course) then
    raise exception 'Action non autorisée' using errcode = '42501';
  end if;
  if v_title = '' then raise exception 'Donnez un titre à l''évaluation'; end if;
  if coalesce(jsonb_typeof(p_draft -> 'pass_score'), '') <> 'number' then
    raise exception 'Indiquez un seuil de réussite entre 0 et 100';
  end if;
  v_pass := (p_draft ->> 'pass_score')::numeric;
  if v_pass < 0 or v_pass > 100 then raise exception 'Indiquez un seuil de réussite entre 0 et 100'; end if;

  if p_evaluation is not null then
    -- le verrou fait attendre une copie en cours de correction
    select e.pass_score into v_current_pass from public.evaluations e
    where e.id = p_evaluation and e.course_id = p_course for update;
    if not found then raise exception 'Évaluation introuvable' using errcode = '42501'; end if;
    v_locked := exists (select 1 from public.evaluation_attempts a where a.evaluation_id = p_evaluation);
  end if;

  if v_locked then
    if p_draft ? 'questions' or v_pass is distinct from v_current_pass then
      raise exception 'Des réponses existent : les questions et le seuil ne se modifient plus';
    end if;
    update public.evaluations set title = v_title, description = v_description, is_required = v_required
    where id = p_evaluation;
    return p_evaluation;
  end if;

  if coalesce(jsonb_typeof(p_draft -> 'questions'), '') <> 'array'
     or jsonb_array_length(p_draft -> 'questions') = 0 then
    raise exception 'Ajoutez au moins une question';
  end if;

  for q in select value from jsonb_array_elements(p_draft -> 'questions') loop
    i := i + 1;
    v_type := q ->> 'type';
    if btrim(coalesce(q ->> 'text', '')) = '' then raise exception 'Question % : l''énoncé est vide', i; end if;
    if v_type is null or v_type not in ('single_choice','multiple_choice','true_false') then
      raise exception 'Question % : type inconnu', i;
    end if;
    if coalesce(jsonb_typeof(q -> 'points'), '') <> 'number' or (q ->> 'points')::numeric <= 0 then
      raise exception 'Question % : le nombre de points doit être positif', i;
    end if;
    if coalesce(jsonb_typeof(q -> 'options'), '') <> 'array' then
      raise exception 'Question % : proposez au moins deux réponses', i;
    end if;
    select count(*), count(*) filter (where value -> 'correct' = 'true'::jsonb) into n, n_correct
    from jsonb_array_elements(q -> 'options');
    if n < 2 then raise exception 'Question % : proposez au moins deux réponses', i; end if;
    if v_type = 'true_false' and n <> 2 then raise exception 'Question % : vrai ou faux demande deux réponses', i; end if;
    if exists (select 1 from jsonb_array_elements(q -> 'options') x where btrim(coalesce(x.value ->> 'text', '')) = '') then
      raise exception 'Question % : une réponse est vide', i;
    end if;
    if v_type = 'multiple_choice' and n_correct = 0 then
      raise exception 'Question % : cochez au moins une bonne réponse', i;
    end if;
    if v_type <> 'multiple_choice' and n_correct <> 1 then
      raise exception 'Question % : cochez une seule bonne réponse', i;
    end if;
  end loop;

  if p_evaluation is null then
    insert into public.evaluations (course_id, title, description, pass_score, is_required)
    values (p_course, v_title, v_description, v_pass, v_required) returning id into v_id;
  else
    update public.evaluations
    set title = v_title, description = v_description, pass_score = v_pass, is_required = v_required
    where id = p_evaluation;
    delete from public.evaluation_questions where evaluation_id = p_evaluation;
  end if;

  i := 0;
  for q in select value from jsonb_array_elements(p_draft -> 'questions') loop
    i := i + 1;
    insert into public.evaluation_questions (evaluation_id, question_text, question_type, position, points, explanation)
    values (v_id, btrim(q ->> 'text'), q ->> 'type', i, (q ->> 'points')::numeric,
            nullif(btrim(coalesce(q ->> 'explanation', '')), ''))
    returning id into v_question;
    j := 0;
    for o in select value from jsonb_array_elements(q -> 'options') loop
      j := j + 1;
      insert into public.evaluation_options (question_id, option_text, is_correct, position)
      values (v_question, btrim(o ->> 'text'), coalesce(o -> 'correct' = 'true'::jsonb, false), j);
    end loop;
  end loop;
  return v_id;
end $$;

create function public.delete_evaluation(p_evaluation uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_course uuid;
begin
  select course_id into v_course from public.evaluations where id = p_evaluation for update;
  if v_course is null or not app_private.can_manage_course_content(v_course) then
    raise exception 'Évaluation introuvable ou action non autorisée' using errcode = '42501';
  end if;
  if exists (select 1 from public.evaluation_attempts a where a.evaluation_id = p_evaluation) then
    raise exception 'Des réponses existent : cette évaluation ne se supprime plus. Rendez-la facultative.';
  end if;
  delete from public.evaluations where id = p_evaluation;
end $$;

-- Une copie corrigée ne croise pas une modification des questions.
create or replace function public.submit_evaluation(p_evaluation_id uuid, p_answers jsonb)
returns table (attempt_id uuid, score numeric, passed boolean)
language sql security definer set search_path = '' as $$
  select e.id from public.evaluations e where e.id = p_evaluation_id for share;
  select * from app_private.submit_evaluation(p_evaluation_id, p_answers);
$$;

-- Ajouter, rendre obligatoire ou supprimer une évaluation recalcule les parcours en cours.
create trigger completion_on_evaluation
  after insert or delete or update of is_required on public.evaluations
  for each row execute function app_private.completion_from_content();

revoke insert, update, delete, truncate
  on public.evaluations, public.evaluation_questions, public.evaluation_options from anon, authenticated;

revoke all on function
  public.get_course_evaluations(uuid), public.save_evaluation(uuid, jsonb, uuid), public.delete_evaluation(uuid)
from public, anon;
grant execute on function
  public.get_course_evaluations(uuid), public.save_evaluation(uuid, jsonb, uuid), public.delete_evaluation(uuid)
to authenticated;
