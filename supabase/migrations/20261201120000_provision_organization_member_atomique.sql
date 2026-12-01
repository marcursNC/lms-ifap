-- Provisionnement transactionnel d'un membre d'employeur.
-- La fonction est réservée à service_role : l'autorisation métier est vérifiée dans l'Edge Function.
-- Le verrou global par compte sérialise aussi les tentatives vers deux employeurs différents.
-- Le second verrou cible le couple organisation/compte pour rendre l'intention explicite.

create or replace function public.provision_organization_member(
  p_organization_id uuid,
  p_user_id uuid,
  p_role public.member_role,
  p_email text,
  p_first_name text default null,
  p_last_name text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_member public.organization_members%rowtype;
  v_learner public.learners%rowtype;
  v_email text;
  v_membership_exists boolean := false;
begin
  if p_organization_id is null or p_user_id is null or p_role is null then
    raise exception 'Organisation, compte et rôle obligatoires.' using errcode = '22023';
  end if;
  v_email := lower(trim(coalesce(p_email, '')));
  if v_email = '' or length(v_email) > 254 then
    raise exception 'Adresse email invalide.' using errcode = '22023';
  end if;
  if p_role = 'platform_admin'::public.member_role then
    -- La restriction de ce rôle est également contrôlée par l'Edge Function.
    null;
  end if;
  if p_role = 'learner'::public.member_role
     and (length(trim(coalesce(p_first_name, ''))) not between 1 and 100
       or length(trim(coalesce(p_last_name, ''))) not between 1 and 100) then
    raise exception 'Le prénom et le nom sont obligatoires pour un apprenant.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('member-user:' || p_user_id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('member-org:' || p_organization_id::text || ':' || p_user_id::text, 0));

  perform 1 from public.organizations o where o.id = p_organization_id for update;
  if not found then
    raise exception 'Employeur introuvable.' using errcode = 'P0002';
  end if;
  if not exists (select 1 from auth.users u where u.id = p_user_id and lower(u.email) = v_email) then
    raise exception 'Le compte Auth ne correspond pas à cette adresse email.' using errcode = '23514';
  end if;

  select * into v_member
  from public.organization_members m
  where m.organization_id = p_organization_id and m.user_id = p_user_id
  for update;
  if found then
    if v_member.is_active and v_member.role = p_role then
      v_membership_exists := true;
    else
      raise exception 'Ce compte est déjà rattaché à cet employeur avec un autre rôle ou un statut suspendu.' using errcode = '23505';
    end if;
  end if;

  if p_role = 'learner'::public.member_role then
    -- Un agent ne peut avoir qu'une seule période ouverte, quel que soit l'employeur.
    perform 1 from public.learners l
    where l.user_id = p_user_id and l.ended_on is null
    for update;
    if exists (select 1 from public.learners l
      where l.user_id = p_user_id and l.ended_on is null
        and l.organization_id <> p_organization_id) then
      raise exception 'Cet agent possède déjà une affiliation active auprès d’un autre employeur.' using errcode = '23514';
    end if;

    select * into v_learner
    from public.learners l
    where l.organization_id = p_organization_id
      and l.ended_on is null
      and (l.user_id = p_user_id or lower(l.email) = v_email)
    order by (l.user_id = p_user_id) desc
    limit 1
    for update;

    if found then
      if v_learner.user_id is not null and v_learner.user_id <> p_user_id then
        raise exception 'Une fiche apprenant portant cette adresse est déjà reliée à un autre compte.' using errcode = '23514';
      end if;
      update public.learners
      set user_id = p_user_id,
          email = v_email,
          is_active = true,
          first_name = trim(p_first_name),
          last_name = trim(p_last_name)
      where id = v_learner.id;
    else
      insert into public.learners (
        organization_id, user_id, first_name, last_name, email, is_active
      ) values (
        p_organization_id, p_user_id, trim(p_first_name), trim(p_last_name), v_email, true
      );
    end if;
  end if;

  if not v_membership_exists then
    insert into public.organization_members(organization_id, user_id, role, is_active)
    values (p_organization_id, p_user_id, p_role, true);
  end if;
end;
$function$;

revoke all on function public.provision_organization_member(uuid, uuid, public.member_role, text, text, text)
  from public, anon, authenticated;
grant execute on function public.provision_organization_member(uuid, uuid, public.member_role, text, text, text)
  to service_role;
