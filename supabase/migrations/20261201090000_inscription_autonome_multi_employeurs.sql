-- Inscription autonome multi-employeurs.
-- Les agents peuvent demander un rattachement depuis la LMS générale ou le portail de leur employeur.
-- Le rattachement est validé par défaut par un administrateur de l'organisation.

alter table public.organizations
  add column slug text,
  add column registration_enabled boolean not null default false,
  add column registration_requires_approval boolean not null default true;

update public.organizations
set slug = case when kind = 'ifap'::public.organization_kind then 'ifap'
                else trim(both '-' from regexp_replace(lower(name), '[^a-z0-9]+', '-', 'g')) || '-' || left(id::text, 8)
           end
where slug is null;

create unique index organizations_slug_uidx on public.organizations(slug) where slug is not null;
alter table public.organizations
  add constraint organizations_slug_format check (slug is null or slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$');

-- Les organisations créées après cette migration reçoivent aussi un slug stable.
create function app_private.assign_organization_slug()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_base text;
begin
  if new.slug is null or trim(new.slug) = '' then
    if new.kind = 'ifap'::public.organization_kind then
      new.slug := 'ifap';
    else
      v_base := trim(both '-' from regexp_replace(lower(new.name), '[^a-z0-9]+', '-', 'g'));
      new.slug := coalesce(nullif(v_base, ''), 'employeur') || '-' || left(new.id::text, 8);
    end if;
  end if;
  return new;
end;
$$;

create trigger organizations_assign_slug
before insert on public.organizations
for each row execute function app_private.assign_organization_slug();

-- Vue publique strictement limitée aux informations nécessaires au formulaire d'inscription.
create policy organizations_registration_public on public.organizations
  for select to anon, authenticated using (registration_enabled and slug is not null);
revoke select on public.organizations from anon;
grant select (id, name, slug) on public.organizations to anon;
create view public.registration_organizations
  with (security_invoker = true) as
  select id, name, slug
  from public.organizations
  where registration_enabled and slug is not null;
grant select on public.registration_organizations to anon, authenticated;

create table public.organization_registration_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  first_name text not null check (length(trim(first_name)) between 1 and 100),
  last_name text not null check (length(trim(last_name)) between 1 and 100),
  email text not null,
  job_title text,
  department text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id)
);

create unique index organization_registration_one_pending_per_user
  on public.organization_registration_requests(user_id) where status = 'pending';
create index organization_registration_org_status_idx
  on public.organization_registration_requests(organization_id, status, created_at desc);

alter table public.organization_registration_requests enable row level security;
revoke all on public.organization_registration_requests from anon, authenticated;
grant select on public.organization_registration_requests to authenticated;
create policy organization_registration_requests_read on public.organization_registration_requests
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or app_private.is_platform_admin()
    or app_private.is_org_member(
      organization_id,
      array['org_admin', 'platform_admin']::public.member_role[]
    )
  );
-- Aucun INSERT/UPDATE/DELETE direct : les écritures passent par les fonctions contrôlées.

create function app_private.activate_organization_registration(
  p_request_id uuid,
  p_reviewer uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.organization_registration_requests;
  v_learner uuid;
begin
  select * into r
  from public.organization_registration_requests
  where id = p_request_id
  for update;

  if not found or r.status <> 'pending' then
    raise exception 'Cette demande n''est plus en attente';
  end if;

  if exists (
    select 1 from public.learners
    where user_id = r.user_id and ended_on is null
  ) then
    raise exception 'Ce compte possède déjà un rattachement employeur actif';
  end if;

  insert into public.learners (
    organization_id, first_name, last_name, email, job_title, department, is_active
  )
  values (
    r.organization_id, r.first_name, r.last_name, r.email, r.job_title, r.department, true
  )
  returning id into v_learner;

  -- Le déclencheur existant attache le compte à l'agent créé pour la fiche.
  update public.learners set user_id = r.user_id where id = v_learner;

  insert into public.organization_members (organization_id, user_id, role)
  values (r.organization_id, r.user_id, 'learner'::public.member_role)
  on conflict (organization_id, user_id) do nothing;

  update public.organization_registration_requests
  set status = 'approved', reviewed_at = now(), reviewed_by = p_reviewer
  where id = p_request_id;
end;
$$;
revoke all on function app_private.activate_organization_registration(uuid, uuid) from public, anon, authenticated;

create function public.submit_organization_registration(
  p_organization_id uuid,
  p_first_name text,
  p_last_name text,
  p_job_title text default null,
  p_department text default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_email text;
  v_email_confirmed_at timestamptz;
  v_requires_approval boolean;
  v_request uuid;
  v_existing_org uuid;
  v_status text;
begin
  if v_user is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  if length(trim(coalesce(p_first_name, ''))) not between 1 and 100
     or length(trim(coalesce(p_last_name, ''))) not between 1 and 100 then
    raise exception 'Veuillez renseigner un prénom et un nom valides';
  end if;

  select email, email_confirmed_at into v_email, v_email_confirmed_at
  from auth.users where id = v_user;
  if v_email is null then
    raise exception 'Adresse e-mail du compte introuvable';
  end if;
  if v_email_confirmed_at is null then
    raise exception 'Veuillez d’abord confirmer votre adresse e-mail';
  end if;

  select registration_requires_approval into v_requires_approval
  from public.organizations
  where id = p_organization_id and registration_enabled and slug is not null;

  if not found then
    raise exception 'Les inscriptions ne sont pas ouvertes pour cet employeur';
  end if;

  if exists (select 1 from public.learners where user_id = v_user and ended_on is null) then
    raise exception 'Ce compte possède déjà un rattachement employeur actif';
  end if;

  select id, organization_id, status into v_request, v_existing_org, v_status
  from public.organization_registration_requests
  where user_id = v_user and status = 'pending'
  limit 1;

  if found then
    if v_existing_org <> p_organization_id then
      raise exception 'Une demande de rattachement est déjà en attente pour un autre employeur';
    end if;
    return v_status;
  end if;

  insert into public.organization_registration_requests (
    organization_id, user_id, first_name, last_name, email, job_title, department
  )
  values (
    p_organization_id, v_user, trim(p_first_name), trim(p_last_name), lower(v_email),
    nullif(trim(coalesce(p_job_title, '')), ''),
    nullif(trim(coalesce(p_department, '')), '')
  )
  returning id, status into v_request, v_status;

  if not v_requires_approval then
    perform app_private.activate_organization_registration(v_request, null);
    v_status := 'approved';
  end if;

  return v_status;
end;
$$;
revoke all on function public.submit_organization_registration(uuid, text, text, text, text) from public, anon;
grant execute on function public.submit_organization_registration(uuid, text, text, text, text) to authenticated;

create function public.review_organization_registration(
  p_request_id uuid,
  p_approve boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_status text;
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select organization_id, status into v_org, v_status
  from public.organization_registration_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Demande introuvable';
  end if;

  if not (
    app_private.is_platform_admin()
    or app_private.is_org_member(
      v_org,
      array['org_admin', 'platform_admin']::public.member_role[]
    )
  ) then
    raise exception 'Action non autorisée' using errcode = '42501';
  end if;

  if v_status <> 'pending' then
    raise exception 'Cette demande a déjà été traitée';
  end if;

  if p_approve then
    perform app_private.activate_organization_registration(p_request_id, v_user);
  else
    update public.organization_registration_requests
    set status = 'rejected', reviewed_at = now(), reviewed_by = v_user
    where id = p_request_id;
  end if;
end;
$$;
revoke all on function public.review_organization_registration(uuid, boolean) from public, anon;
grant execute on function public.review_organization_registration(uuid, boolean) to authenticated;
);

-- Les organisations créées après cette migration reçoivent aussi un slug stable.
create function app_private.assign_organization_slug()
returns trigger
language plpgsql
set search_path = ''
as $
declare
  v_base text;
begin
  if new.slug is null or trim(new.slug) = '' then
    if new.kind = 'ifap'::public.organization_kind then
      new.slug := 'ifap';
    else
      v_base := trim(both '-' from regexp_replace(lower(new.name), '[^a-z0-9]+', '-', 'g'));
      new.slug := coalesce(nullif(v_base, ''), 'employeur') || '-' || left(new.id::text, 8);
    end if;
  end if;
  return new;
end;
$;

create trigger organizations_assign_slug
before insert on public.organizations
for each row execute function app_private.assign_organization_slug();

-- Vue publique strictement limitée aux informations nécessaires au formulaire d'inscription.
create policy organizations_registration_public on public.organizations
  for select to anon, authenticated using (registration_enabled and slug is not null);
revoke select on public.organizations from anon;
grant select (id, name, slug) on public.organizations to anon;
create view public.registration_organizations
  with (security_invoker = true) as
  select id, name, slug
  from public.organizations
  where registration_enabled and slug is not null;
grant select on public.registration_organizations to anon, authenticated;

create table public.organization_registration_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  first_name text not null check (length(trim(first_name)) between 1 and 100),
  last_name text not null check (length(trim(last_name)) between 1 and 100),
  email text not null,
  job_title text,
  department text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id)
);

create unique index organization_registration_one_pending_per_user
  on public.organization_registration_requests(user_id) where status = 'pending';
create index organization_registration_org_status_idx
  on public.organization_registration_requests(organization_id, status, created_at desc);

alter table public.organization_registration_requests enable row level security;
revoke all on public.organization_registration_requests from anon, authenticated;
grant select on public.organization_registration_requests to authenticated;
create policy organization_registration_requests_read on public.organization_registration_requests
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or app_private.is_platform_admin()
    or app_private.is_org_member(
      organization_id,
      array['org_admin', 'platform_admin']::public.member_role[]
    )
  );
-- Aucun INSERT/UPDATE/DELETE direct : les écritures passent par les fonctions contrôlées.

create function app_private.activate_organization_registration(
  p_request_id uuid,
  p_reviewer uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.organization_registration_requests;
  v_learner uuid;
begin
  select * into r
  from public.organization_registration_requests
  where id = p_request_id
  for update;

  if not found or r.status <> 'pending' then
    raise exception 'Cette demande n''est plus en attente';
  end if;

  if exists (
    select 1 from public.learners
    where user_id = r.user_id and ended_on is null
  ) then
    raise exception 'Ce compte possède déjà un rattachement employeur actif';
  end if;

  insert into public.learners (
    organization_id, first_name, last_name, email, job_title, department, is_active
  )
  values (
    r.organization_id, r.first_name, r.last_name, r.email, r.job_title, r.department, true
  )
  returning id into v_learner;

  -- Le déclencheur existant attache le compte à l'agent créé pour la fiche.
  update public.learners set user_id = r.user_id where id = v_learner;

  insert into public.organization_members (organization_id, user_id, role)
  values (r.organization_id, r.user_id, 'learner'::public.member_role)
  on conflict (organization_id, user_id) do nothing;

  update public.organization_registration_requests
  set status = 'approved', reviewed_at = now(), reviewed_by = p_reviewer
  where id = p_request_id;
end;
$$;
revoke all on function app_private.activate_organization_registration(uuid, uuid) from public, anon, authenticated;

create function public.submit_organization_registration(
  p_organization_id uuid,
  p_first_name text,
  p_last_name text,
  p_job_title text default null,
  p_department text default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_email text;
  v_email_confirmed_at timestamptz;
  v_requires_approval boolean;
  v_request uuid;
  v_existing_org uuid;
  v_status text;
begin
  if v_user is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  if length(trim(coalesce(p_first_name, ''))) not between 1 and 100
     or length(trim(coalesce(p_last_name, ''))) not between 1 and 100 then
    raise exception 'Veuillez renseigner un prénom et un nom valides';
  end if;

  select email, email_confirmed_at into v_email, v_email_confirmed_at
  from auth.users where id = v_user;
  if v_email is null then
    raise exception 'Adresse e-mail du compte introuvable';
  end if;
  if v_email_confirmed_at is null then
    raise exception 'Veuillez d’abord confirmer votre adresse e-mail';
  end if;

  select registration_requires_approval into v_requires_approval
  from public.organizations
  where id = p_organization_id and registration_enabled and slug is not null;

  if not found then
    raise exception 'Les inscriptions ne sont pas ouvertes pour cet employeur';
  end if;

  if exists (select 1 from public.learners where user_id = v_user and ended_on is null) then
    raise exception 'Ce compte possède déjà un rattachement employeur actif';
  end if;

  select id, organization_id, status into v_request, v_existing_org, v_status
  from public.organization_registration_requests
  where user_id = v_user and status = 'pending'
  limit 1;

  if found then
    if v_existing_org <> p_organization_id then
      raise exception 'Une demande de rattachement est déjà en attente pour un autre employeur';
    end if;
    return v_status;
  end if;

  insert into public.organization_registration_requests (
    organization_id, user_id, first_name, last_name, email, job_title, department
  )
  values (
    p_organization_id, v_user, trim(p_first_name), trim(p_last_name), lower(v_email),
    nullif(trim(coalesce(p_job_title, '')), ''),
    nullif(trim(coalesce(p_department, '')), '')
  )
  returning id, status into v_request, v_status;

  if not v_requires_approval then
    perform app_private.activate_organization_registration(v_request, null);
    v_status := 'approved';
  end if;

  return v_status;
end;
$$;
revoke all on function public.submit_organization_registration(uuid, text, text, text, text) from public, anon;
grant execute on function public.submit_organization_registration(uuid, text, text, text, text) to authenticated;

create function public.review_organization_registration(
  p_request_id uuid,
  p_approve boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_status text;
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select organization_id, status into v_org, v_status
  from public.organization_registration_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Demande introuvable';
  end if;

  if not (
    app_private.is_platform_admin()
    or app_private.is_org_member(
      v_org,
      array['org_admin', 'platform_admin']::public.member_role[]
    )
  ) then
    raise exception 'Action non autorisée' using errcode = '42501';
  end if;

  if v_status <> 'pending' then
    raise exception 'Cette demande a déjà été traitée';
  end if;

  if p_approve then
    perform app_private.activate_organization_registration(p_request_id, v_user);
  else
    update public.organization_registration_requests
    set status = 'rejected', reviewed_at = now(), reviewed_by = v_user
    where id = p_request_id;
  end if;
end;
$$;
revoke all on function public.review_organization_registration(uuid, boolean) from public, anon;
grant execute on function public.review_organization_registration(uuid, boolean) to authenticated;
