-- La modification du slug d'un portail est réservée à un administrateur de plateforme actif.
-- Le contrôle direct sur sa propre appartenance évite une dépendance de politique imbriquée.
drop policy if exists organization_sites_platform_update on public.organization_sites;

create policy organization_sites_platform_update
  on public.organization_sites
  for update to authenticated
  using (
    exists (
      select 1
      from public.organization_members om
      where om.user_id = (select auth.uid())
        and om.role = 'platform_admin'::public.member_role
        and om.is_active
    )
  )
  with check (
    exists (
      select 1
      from public.organization_members om
      where om.user_id = (select auth.uid())
        and om.role = 'platform_admin'::public.member_role
        and om.is_active
    )
  );
