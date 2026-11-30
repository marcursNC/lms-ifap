-- Socle multi-employeurs : URL dédiée et identité visuelle par organisation.
-- Le slug et l'activation restent sous contrôle de la plateforme IFAP.
-- Les administrateurs d'une organisation ne gèrent que son identité visuelle.

create table public.organization_sites (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  slug text not null unique,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint organization_sites_slug_format check (
    char_length(slug) between 2 and 50
    and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
  )
);

create table public.organization_branding (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  display_name text not null,
  welcome_text text,
  logo_path text,
  background_path text,
  primary_color text not null default '#1F4E79',
  secondary_color text not null default '#2C7DA0',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint organization_branding_display_name_length check (
    char_length(display_name) between 1 and 100
  ),
  constraint organization_branding_welcome_length check (
    welcome_text is null or char_length(welcome_text) <= 500
  ),
  constraint organization_branding_primary_color check (
    primary_color ~ '^#[0-9A-Fa-f]{6}$'
  ),
  constraint organization_branding_secondary_color check (
    secondary_color ~ '^#[0-9A-Fa-f]{6}$'
  ),
  constraint organization_branding_logo_path check (
    logo_path is null or (
      split_part(logo_path, '/', 1) = organization_id::text
      and logo_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]+\.(png|jpg|jpeg|webp)$'
    )
  ),
  constraint organization_branding_background_path check (
    background_path is null or (
      split_part(background_path, '/', 1) = organization_id::text
      and background_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]+\.(png|jpg|jpeg|webp)$'
    )
  )
);

alter table public.organization_sites enable row level security;
alter table public.organization_branding enable row level security;

revoke all on public.organization_sites from anon, authenticated;
revoke all on public.organization_branding from anon, authenticated;
grant select on public.organization_sites to anon, authenticated;
grant select on public.organization_branding to anon, authenticated;
grant insert, update on public.organization_sites to authenticated;
grant insert, update on public.organization_branding to authenticated;

-- L'identifiant d'espace est public uniquement lorsque l'espace est actif.
create policy organization_sites_public_read
  on public.organization_sites for select to anon
  using (is_active);

create policy organization_sites_member_read
  on public.organization_sites for select to authenticated
  using (
    is_active
    or app_private.is_platform_admin()
    or app_private.is_org_member(organization_id)
  );

-- Seule l'administration centrale crée ou modifie les URL et leur activation.
create policy organization_sites_platform_insert
  on public.organization_sites for insert to authenticated
  with check (app_private.is_platform_admin());

create policy organization_sites_platform_update
  on public.organization_sites for update to authenticated
  using (app_private.is_platform_admin())
  with check (app_private.is_platform_admin());

-- Les informations de marque publiées sont lisibles avant connexion.
create policy organization_branding_public_read
  on public.organization_branding for select to anon
  using (
    exists (
      select 1 from public.organization_sites s
      where s.organization_id = organization_branding.organization_id
        and s.is_active
    )
  );

create policy organization_branding_member_read
  on public.organization_branding for select to authenticated
  using (
    exists (
      select 1 from public.organization_sites s
      where s.organization_id = organization_branding.organization_id
        and s.is_active
    )
    or app_private.is_platform_admin()
    or app_private.is_org_member(organization_id)
  );

-- L'employeur peut personnaliser son espace, mais pas son slug ni son activation.
create policy organization_branding_admin_update
  on public.organization_branding for update to authenticated
  using (
    app_private.is_platform_admin()
    or app_private.is_org_member(organization_id, array['org_admin'::public.member_role])
  )
  with check (
    app_private.is_platform_admin()
    or app_private.is_org_member(organization_id, array['org_admin'::public.member_role])
  );

-- Les lignes sont créées lors du provisionnement d'une organisation par IFAP.
create policy organization_branding_platform_insert
  on public.organization_branding for insert to authenticated
  with check (app_private.is_platform_admin());

-- Amorçage des organisations existantes. Les slugs techniques des autres organisations
-- pourront être renommés par l'administration centrale après vérification de leur disponibilité.
insert into public.organization_sites (organization_id, slug)
select
  o.id,
  case
    when o.kind::text = 'ifap' then 'ifap'
    when o.name = 'Collectivité de démonstration' then 'collectivite-demo'
    else 'organisation-' || left(replace(o.id::text, '-', ''), 8)
  end
from public.organizations o
on conflict (organization_id) do nothing;

insert into public.organization_branding (organization_id, display_name, welcome_text, primary_color, secondary_color)
select
  o.id,
  o.name,
  'Accédez à vos formations et suivez votre parcours.',
  case when o.kind::text = 'ifap' then '#00747A' else '#1F4E79' end,
  case when o.kind::text = 'ifap' then '#00585C' else '#2C7DA0' end
from public.organizations o
on conflict (organization_id) do nothing;

-- Bucket public pour les seuls médias de marque. Les opérations d'écriture restent protégées
-- par les politiques RLS sur storage.objects.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'organization-branding',
  'organization-branding',
  true,
  3145728,
  array['image/png', 'image/jpeg', 'image/webp']::text[]
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy organization_branding_files_select
  on storage.objects for select to authenticated
  using (
    bucket_id = 'organization-branding'
    and exists (
      select 1
      from public.organization_branding b
      where b.organization_id::text = (storage.foldername(name))[1]
        and (
          app_private.is_platform_admin()
          or app_private.is_org_member(b.organization_id, array['org_admin'::public.member_role])
        )
    )
  );

create policy organization_branding_files_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'organization-branding'
    and exists (
      select 1
      from public.organization_branding b
      where b.organization_id::text = (storage.foldername(name))[1]
        and (
          app_private.is_platform_admin()
          or app_private.is_org_member(b.organization_id, array['org_admin'::public.member_role])
        )
    )
  );

create policy organization_branding_files_update
  on storage.objects for update to authenticated
  using (
    bucket_id = 'organization-branding'
    and exists (
      select 1
      from public.organization_branding b
      where b.organization_id::text = (storage.foldername(name))[1]
        and (
          app_private.is_platform_admin()
          or app_private.is_org_member(b.organization_id, array['org_admin'::public.member_role])
        )
    )
  )
  with check (
    bucket_id = 'organization-branding'
    and exists (
      select 1
      from public.organization_branding b
      where b.organization_id::text = (storage.foldername(name))[1]
        and (
          app_private.is_platform_admin()
          or app_private.is_org_member(b.organization_id, array['org_admin'::public.member_role])
        )
    )
  );

create policy organization_branding_files_delete
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'organization-branding'
    and exists (
      select 1
      from public.organization_branding b
      where b.organization_id::text = (storage.foldername(name))[1]
        and (
          app_private.is_platform_admin()
          or app_private.is_org_member(b.organization_id, array['org_admin'::public.member_role])
        )
    )
  );
