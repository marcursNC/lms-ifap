-- Désignation du premier administrateur d'un espace employeur.
-- L'invitation email est réalisée par une Edge Function avec Auth Admin API.
-- Cette fonction SQL ne peut être appelée que par le rôle service_role.

alter table public.organization_sites
  add column initial_admin_assigned_at timestamptz;

-- Droits explicites nécessaires à l'Edge Function de confiance ; aucune clé élevée côté client.
grant select, update on public.organization_sites to service_role;
grant select, insert, update on public.organization_members to service_role;

create or replace function public.assign_initial_organization_admin(
  p_organization_id uuid,
  p_user_id uuid
)
returns void
language plpgsql
security invoker
set search_path = public
as $function$
begin
  if current_user <> 'service_role' then
    raise exception 'Opération réservée au service de provisionnement.'
      using errcode = '42501';
  end if;

  if p_organization_id is null or p_user_id is null then
    raise exception 'Organisation et utilisateur obligatoires.'
      using errcode = '22023';
  end if;

  -- Le marqueur et l'affiliation sont écrits dans la même transaction.
  update public.organization_sites
     set initial_admin_assigned_at = now(),
         updated_at = now()
   where organization_id = p_organization_id
     and is_active
     and initial_admin_assigned_at is null;

  if not found then
    raise exception 'Cet espace est inactif ou possède déjà un administrateur initial.'
      using errcode = '23505';
  end if;

  if exists (
    select 1 from public.organization_members
     where organization_id = p_organization_id
       and role = 'org_admin'::public.member_role
  ) then
    raise exception 'Cet espace possède déjà un administrateur.'
      using errcode = '23505';
  end if;

  insert into public.organization_members(organization_id, user_id, role)
  values (p_organization_id, p_user_id, 'org_admin'::public.member_role)
  on conflict (organization_id, user_id) do update
    set role = case
      when public.organization_members.role = 'platform_admin'::public.member_role
        then 'platform_admin'::public.member_role
      else 'org_admin'::public.member_role
    end;
end;
$function$;

revoke all on function public.assign_initial_organization_admin(uuid, uuid) from public, anon, authenticated;
grant execute on function public.assign_initial_organization_admin(uuid, uuid) to service_role;
