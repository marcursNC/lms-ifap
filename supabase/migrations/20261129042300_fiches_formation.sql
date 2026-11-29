-- Fiches de formation : accroche, programme, validation et image de couverture.
-- Retour arrière : supabase/rollback/20261129042300_fiches_formation.sql

alter table public.courses
  add column summary text,
  add column programme text,
  add column validation_info text,
  add constraint courses_summary_length check (summary is null or char_length(summary) <= 200),
  -- l'image d'une formation est rangée dans son dossier
  add constraint courses_thumbnail_own check (thumbnail_path is null or split_part(thumbnail_path, '/', 1) = id::text);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('course-covers', 'course-covers', false, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = 2097152,
  allowed_mime_types = array['image/jpeg','image/png','image/webp'];

-- Lecture : le gestionnaire, ou toute personne qui voit la fiche portant cette image.
create policy course_covers_select on storage.objects for select to authenticated using (
  bucket_id = 'course-covers' and (
    exists (select 1 from public.courses c
            where c.id::text = split_part(objects.name, '/', 1) and app_private.can_manage_course_content(c.id))
    or exists (select 1 from public.courses c where c.thumbnail_path = objects.name)));

-- Pas de politique de mise à jour : une nouvelle image prend un nouveau nom.
create policy course_covers_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'course-covers'
  and exists (select 1 from public.courses c
              where c.id::text = split_part(objects.name, '/', 1) and app_private.can_manage_course_content(c.id)));

create policy course_covers_delete on storage.objects for delete to authenticated using (
  bucket_id = 'course-covers'
  and exists (select 1 from public.courses c
              where c.id::text = split_part(objects.name, '/', 1) and app_private.can_manage_course_content(c.id))
  and not exists (select 1 from public.courses c where c.thumbnail_path = objects.name));
