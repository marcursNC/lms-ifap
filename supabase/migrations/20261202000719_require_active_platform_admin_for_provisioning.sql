-- Empêche un ancien administrateur de plateforme suspendu de provisionner un employeur.
-- Le rôle platform_admin n'est effectif que lorsque l'appartenance est active.

create or replace function public.provision_organization(
  p_name text,
  p_kind public.organization_kind,
  p_slug text,
  p_display_name text default null
)
returns uuid
language plpgsql
security invoker
set search_path = public, app_private
as $function$
declare
  v_organization_id uuid;
  v_display_name text;
begin
  if not exists (
    select 1
    from public.organization_members om
    where om.user_id = (select auth.uid())
      and om.role = 'platform_admin'::public.member_role
      and om.is_active
  ) then
    raise exception 'Réservé à l’administration centrale IFAP.'
      using errcode = '42501';
  end if;

  if p_name is null or char_length(btrim(p_name)) not between 2 and 150 then
    raise exception 'Le nom de l’organisation doit comporter entre 2 et 150 caractères.'
      using errcode = '22023';
  end if;

  if p_slug is null or char_length(p_slug) not between 2 and 50
     or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    raise exception 'Le slug doit contenir 2 à 50 caractères minuscules, chiffres ou tirets.'
      using errcode = '22023';
  end if;

  v_display_name := coalesce(nullif(btrim(p_display_name), ''), btrim(p_name));

  insert into public.organizations(name, kind)
  values (btrim(p_name), p_kind)
  returning id into v_organization_id;

  insert into public.organization_sites(organization_id, slug, is_active)
  values (v_organization_id, p_slug, true);

  insert into public.organization_branding(
    organization_id, display_name, welcome_text, primary_color, secondary_color
  )
  values (
    v_organization_id,
    v_display_name,
    'Accédez à vos formations et suivez votre parcours.',
    '#1F4E79',
    '#2C7DA0'
  );

  return v_organization_id;
end;
$function$;

revoke all on function public.provision_organization(text, public.organization_kind, text, text) from public, anon;
grant execute on function public.provision_organization(text, public.organization_kind, text, text) to authenticated;
