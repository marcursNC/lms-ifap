-- Retour à l'état d'avant l'éditeur d'évaluations. Les évaluations créées sont conservées.
drop trigger completion_on_evaluation on public.evaluations;
drop function public.get_course_evaluations(uuid);
drop function public.save_evaluation(uuid, jsonb, uuid);
drop function public.delete_evaluation(uuid);
create or replace function public.submit_evaluation(p_evaluation_id uuid, p_answers jsonb)
returns table (attempt_id uuid, score numeric, passed boolean)
language sql security definer set search_path = '' as $$
  select * from app_private.submit_evaluation(p_evaluation_id, p_answers);
$$;
grant insert, update, delete, truncate
  on public.evaluations, public.evaluation_questions, public.evaluation_options to anon, authenticated;
