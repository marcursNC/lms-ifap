-- Annule 20261129042300_fiches_formation. Les textes saisis dans les trois colonnes sont perdus ;
-- les images déjà déposées restent dans le stockage, sans plus être lisibles.
drop policy course_covers_select on storage.objects;
drop policy course_covers_insert on storage.objects;
drop policy course_covers_delete on storage.objects;
alter table public.courses
  drop constraint courses_thumbnail_own,
  drop constraint courses_summary_length,
  drop column summary,
  drop column programme,
  drop column validation_info;
