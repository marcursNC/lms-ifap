-- Unifie le slug métier des organisations avec le slug public du portail employeur.
-- organization_sites est la source de vérité pour le routage /espace/:slug.
-- organizations.slug reste synchronisé pour le formulaire d'inscription existant.

update public.organizations o
set slug = s.slug
from public.organization_sites s
where s.organization_id = o.id
  and o.slug is distinct from s.slug;

create or replace function app_private.sync_organization_slug_from_site()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  update public.organizations
     set slug = new.slug
   where id = new.organization_id
     and slug is distinct from new.slug;
  return new;
end;
$function$;

revoke all on function app_private.sync_organization_slug_from_site() from public, anon, authenticated;

create trigger organization_sites_sync_organization_slug
after insert or update of slug on public.organization_sites
for each row execute function app_private.sync_organization_slug_from_site();

-- Le provisionnement reste atomique et exige une appartenance plateforme active.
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

  insert into public.organizations(name, kind, slug)
  values (btrim(p_name), p_kind, p_slug)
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
