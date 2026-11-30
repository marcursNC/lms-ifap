-- Les mutations du portail sont réalisées par une RPC contrôlée.
-- Aucune mise à jour directe de organization_sites depuis le navigateur.
drop policy if exists organization_sites_platform_update on public.organization_sites;

create or replace function public.update_organization_site(
  p_organization_id uuid,
  p_slug text default null,
  p_is_active boolean default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.organization_members om
    where om.user_id = v_user
      and om.role = 'platform_admin'::public.member_role
      and om.is_active
  ) then
    raise exception 'Réservé à un administrateur de plateforme actif.'
      using errcode = '42501';
  end if;

  if p_organization_id is null or (p_slug is null and p_is_active is null) then
    raise exception 'Organisation et modification requises.'
      using errcode = '22023';
  end if;

  if p_slug is not null and (
    char_length(p_slug) not between 2 and 50
    or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
  ) then
    raise exception 'Le slug doit contenir 2 à 50 caractères minuscules, chiffres ou tirets.'
      using errcode = '22023';
  end if;

  update public.organization_sites
     set slug = coalesce(p_slug, slug),
         is_active = coalesce(p_is_active, is_active),
         updated_at = now()
   where organization_id = p_organization_id;

  if not found then
    raise exception 'Espace employeur introuvable.'
      using errcode = 'P0002';
  end if;

  if p_slug is not null then
    update public.organizations
       set slug = p_slug
     where id = p_organization_id;
  end if;
end;
$function$;

revoke all on function public.update_organization_site(uuid, text, boolean) from public, anon;
grant execute on function public.update_organization_site(uuid, text, boolean) to authenticated;
