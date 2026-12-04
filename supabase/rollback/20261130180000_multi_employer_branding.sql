-- Retour arrière du socle multi-employeurs.
-- Si des fichiers ont déjà été téléversés, le bucket est rendu privé et conservé
-- afin de ne pas supprimer les médias de marque sans décision explicite.

drop policy if exists organization_branding_files_delete on storage.objects;
drop policy if exists organization_branding_files_update on storage.objects;
drop policy if exists organization_branding_files_insert on storage.objects;
drop policy if exists organization_branding_files_select on storage.objects;

update storage.buckets
set public = false
where id = 'organization-branding';

drop table if exists public.organization_branding cascade;
drop table if exists public.organization_sites cascade;

delete from storage.buckets b
where b.id = 'organization-branding'
  and not exists (
    select 1 from storage.objects o where o.bucket_id = b.id
  );
