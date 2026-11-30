-- Gestion sécurisée des membres par employeur.
-- La suspension est locale à l'organisation : elle ne désactive jamais le compte Auth global.

alter table public.organization_members
  add column is_active boolean not null default true;

create index organization_members_org_active_idx
  on public.organization_members (organization_id, is_active, role);

-- Les appartenances suspendues ne donnent plus accès aux ressources de l'organisation.
create or replace function app_private.is_org_member(p_org uuid, p_roles public.member_role[] default null)
returns boolean
language plpgsql
security definer
set search_path = public, app_private
as $function$
begin
  if (select auth.uid()) is null then return false; end if;
  return exists (
    select 1
    from public.organization_members om
    where om.organization_id = p_org
      and om.user_id = (select auth.uid())
      and om.is_active
      and (p_roles is null or om.role = any(p_roles))
  );
end;
$function$;

create or replace function app_private.is_platform_admin()
returns boolean
language plpgsql
security definer
set search_path = public, app_private
as $function$
begin
  if (select auth.uid()) is null then return false; end if;
  return exists (
    select 1
    from public.organization_members om
    where om.user_id = (select auth.uid())
      and om.role = 'platform_admin'::public.member_role
      and om.is_active
  );
end;
$function$;

revoke all on function app_private.is_org_member(uuid, public.member_role[]) from public, anon;
revoke all on function app_private.is_platform_admin() from public, anon;
grant execute on function app_private.is_org_member(uuid, public.member_role[]) to authenticated;
grant execute on function app_private.is_platform_admin() to authenticated;

-- Verrouille l'organisation avant de compter les administrateurs actifs :
-- deux opérations concurrentes ne peuvent pas retirer simultanément le dernier admin.
create or replace function app_private.protect_last_active_organization_admin()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_remaining bigint;
  v_removing boolean := false;
begin
  if tg_op = 'DELETE' then
    v_removing := old.is_active and old.role in (
      'org_admin'::public.member_role,
      'platform_admin'::public.member_role
    );
  else
    v_removing := old.is_active
      and old.role in ('org_admin'::public.member_role, 'platform_admin'::public.member_role)
      and (not new.is_active or new.role is distinct from old.role);
  end if;

  if not v_removing then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  if old.role = 'org_admin'::public.member_role then
    perform 1
      from public.organizations o
      where o.id = old.organization_id
      for update;

    select count(*) into v_remaining
      from public.organization_members m
      where m.organization_id = old.organization_id
        and m.id <> old.id
        and m.role = 'org_admin'::public.member_role
        and m.is_active;

    if v_remaining = 0 then
      raise exception 'Impossible de retirer ou suspendre le dernier administrateur actif de cet espace.'
        using errcode = '23514';
    end if;
  end if;

  if old.role = 'platform_admin'::public.member_role then
    perform pg_advisory_xact_lock(7319042026);

    select count(*) into v_remaining
      from public.organization_members m
      where m.id <> old.id
        and m.role = 'platform_admin'::public.member_role
        and m.is_active;

    if v_remaining = 0 then
      raise exception 'Impossible de retirer ou suspendre le dernier administrateur de plateforme actif.'
        using errcode = '23514';
    end if;
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$function$;

revoke all on function app_private.protect_last_active_organization_admin() from public, anon, authenticated;

create trigger organization_members_protect_last_admin
before update of role, is_active or delete on public.organization_members
for each row execute function app_private.protect_last_active_organization_admin();

-- Les changements de rôle passent par des RPC qui contrôlent le périmètre et les rôles.
create or replace function public.set_organization_member_role(
  p_membership_id uuid,
  p_role public.member_role
)
returns void
language plpgsql
security invoker
set search_path = public, app_private
as $function$
declare
  v_member public.organization_members%rowtype;
begin
  if p_membership_id is null or p_role is null then
    raise exception 'Membre et rôle obligatoires.' using errcode = '22023';
  end if;

  select * into v_member
    from public.organization_members
    where id = p_membership_id;

  if not found then
    raise exception 'Membre introuvable dans votre périmètre.' using errcode = 'P0002';
  end if;

  if not exists (
       select 1 from public.organization_members m
       where m.user_id = (select auth.uid())
         and m.role = 'platform_admin'::public.member_role
         and m.is_active
     )
     and not exists (
       select 1 from public.organization_members m
       where m.organization_id = v_member.organization_id
         and m.user_id = (select auth.uid())
         and m.role = 'org_admin'::public.member_role
         and m.is_active
     ) then
    raise exception 'Action réservée à un administrateur de cet employeur.' using errcode = '42501';
  end if;

  if p_role = 'platform_admin'::public.member_role and not exists (
    select 1 from public.organization_members m
    where m.user_id = (select auth.uid())
      and m.role = 'platform_admin'::public.member_role
      and m.is_active
  ) then
    raise exception 'Seule l’administration centrale peut attribuer le rôle platform_admin.' using errcode = '42501';
  end if;

  if p_role = 'learner'::public.member_role and not exists (
    select 1 from public.learners l
    where l.organization_id = v_member.organization_id
      and l.user_id = v_member.user_id
  ) then
    raise exception 'Créez ou rattachez d’abord une fiche apprenant pour cet utilisateur.' using errcode = '23514';
  end if;

  update public.organization_members
     set role = p_role
   where id = p_membership_id;
end;
$function$;

create or replace function public.set_organization_member_active(
  p_membership_id uuid,
  p_is_active boolean
)
returns void
language plpgsql
security invoker
set search_path = public, app_private
as $function$
declare
  v_member public.organization_members%rowtype;
begin
  if p_membership_id is null or p_is_active is null then
    raise exception 'Membre et statut obligatoires.' using errcode = '22023';
  end if;

  select * into v_member
    from public.organization_members
    where id = p_membership_id;

  if not found then
    raise exception 'Membre introuvable dans votre périmètre.' using errcode = 'P0002';
  end if;

  if not exists (
       select 1 from public.organization_members m
       where m.user_id = (select auth.uid())
         and m.role = 'platform_admin'::public.member_role
         and m.is_active
     )
     and not exists (
       select 1 from public.organization_members m
       where m.organization_id = v_member.organization_id
         and m.user_id = (select auth.uid())
         and m.role = 'org_admin'::public.member_role
         and m.is_active
     ) then
    raise exception 'Action réservée à un administrateur de cet employeur.' using errcode = '42501';
  end if;

  if v_member.role = 'platform_admin'::public.member_role and not exists (
    select 1 from public.organization_members m
    where m.user_id = (select auth.uid())
      and m.role = 'platform_admin'::public.member_role
      and m.is_active
  ) then
    raise exception 'Un administrateur d’employeur ne peut pas suspendre un administrateur de plateforme.' using errcode = '42501';
  end if;

  update public.organization_members
     set is_active = p_is_active
   where id = p_membership_id;
end;
$function$;

revoke all on function public.set_organization_member_role(uuid, public.member_role) from public, anon;
revoke all on function public.set_organization_member_active(uuid, boolean) from public, anon;
grant execute on function public.set_organization_member_role(uuid, public.member_role) to authenticated;
grant execute on function public.set_organization_member_active(uuid, boolean) to authenticated;

-- La suspension d'une affiliation empêche l'accès aux formations propres à cette période,
-- sans toucher aux périodes closes chez les anciens employeurs.
create or replace function app_private.has_own_enrollment(p_deployment uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.enrollments e
    join public.learners l on l.id = e.learner_id
    where e.deployment_id = p_deployment
      and l.user_id = (select auth.uid())
      and l.is_active
      and e.status not in ('pending', 'cancelled')
      and not exists (
        select 1
        from public.organization_members m
        where m.organization_id = l.organization_id
          and m.user_id = l.user_id
          and not m.is_active
      )
  );
$function$;

revoke all on function app_private.has_own_enrollment(uuid) from public, anon;
grant execute on function app_private.has_own_enrollment(uuid) to authenticated;

create or replace function public.my_affiliations()
returns table (
  learner_id uuid,
  organization_id uuid,
  organization_name text,
  first_name text,
  last_name text,
  started_on date,
  ended_on date,
  is_active boolean
)
language sql
stable
security definer
set search_path = ''
as $function$
  select
    l.id,
    l.organization_id,
    o.name::text,
    l.first_name::text,
    l.last_name::text,
    l.started_on,
    l.ended_on,
    (l.is_active and coalesce(m.is_active, true)) as is_active
  from public.learners l
  join public.organizations o on o.id = l.organization_id
  left join public.organization_members m
    on m.organization_id = l.organization_id
   and m.user_id = l.user_id
  where l.user_id = (select auth.uid())
  order by (l.ended_on is null) desc, l.started_on desc, l.id;
$function$;

revoke all on function public.my_affiliations() from public, anon;
grant execute on function public.my_affiliations() to authenticated;
