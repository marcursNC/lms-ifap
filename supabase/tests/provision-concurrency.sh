#!/usr/bin/env bash
set -euo pipefail

DB="test_branding"
export PGHOST="${PGHOST:-127.0.0.1}"
export PGPORT="${PGPORT:-5432}"
export PGUSER="${PGUSER:-postgres}"
export PGPASSWORD="${PGPASSWORD:-postgres}"

ORG_ID="20000000-0000-0000-0000-000000000001"
USER_ID="b0000000-0000-0000-0000-000000000001"
ORG_B_ID="20000000-0000-0000-0000-000000000002"
CROSS_USER_ID="b0000000-0000-0000-0000-000000000002"
EMAIL="concurrency.provision@example.test"
FIRST_LOG="$(mktemp)"
SECOND_LOG="$(mktemp)"
CROSS_FIRST_LOG="$(mktemp)"
CROSS_SECOND_LOG="$(mktemp)"
trap 'rm -f "$FIRST_LOG" "$SECOND_LOG" "$CROSS_FIRST_LOG" "$CROSS_SECOND_LOG"' EXIT

psql -v ON_ERROR_STOP=1 -d "$DB" <<SQL
insert into public.organizations(id, name, kind)
values ('$ORG_ID', 'T Provision Concurrence A', 'collectivite');
insert into public.organizations(id, name, kind)
values ('$ORG_B_ID', 'T Provision Concurrence B', 'collectivite');
update public.organizations
set slug='concurrency-b', registration_enabled=true, registration_requires_approval=false
where id='$ORG_B_ID';
insert into auth.users(id, email, email_confirmed_at)
values ('$USER_ID', '$EMAIL', now()),
       ('$CROSS_USER_ID', 'cross.provision@example.test', now())
on conflict (id) do nothing;
SQL

CALL="select public.provision_organization_member(
  '$ORG_ID',
  '$USER_ID',
  'learner'::public.member_role,
  '$EMAIL',
  'Concurrent',
  'Test'
);"

# La première session conserve le verrou transactionnel pendant trois secondes.
{
  printf '%s\n' "begin;" "set local role service_role;" "$CALL" '\echo FIRST_RPC_DONE' "select pg_sleep(3);" "commit;"
} | psql -q -v ON_ERROR_STOP=1 -d "$DB" >"$FIRST_LOG" 2>&1 &
FIRST_PID=$!

# Attendre que la première RPC ait acquis le verrou avant de démarrer la seconde.
for _ in $(seq 1 100); do
  if grep -q 'FIRST_RPC_DONE' "$FIRST_LOG"; then break; fi
  if ! kill -0 "$FIRST_PID" 2>/dev/null; then
    cat "$FIRST_LOG"
    wait "$FIRST_PID" || true
    echo "La première session s'est terminée avant d'acquérir le verrou." >&2
    exit 1
  fi
  sleep 0.1
done
if ! grep -q 'FIRST_RPC_DONE' "$FIRST_LOG"; then
  cat "$FIRST_LOG"
  echo "Délai dépassé en attendant la première RPC." >&2
  exit 1
fi

# Cette session doit attendre le verrou, puis réussir de façon idempotente.
psql -q -v ON_ERROR_STOP=1 -d "$DB" \
  -c "begin; set local role service_role; $CALL commit;" >"$SECOND_LOG" 2>&1 || {
    cat "$SECOND_LOG"
    exit 1
  }

wait "$FIRST_PID" || {
  cat "$FIRST_LOG"
  exit 1
}

COUNTS="$(psql -Atq -v ON_ERROR_STOP=1 -d "$DB" -c "
select
  (select count(*) from public.organization_members
   where organization_id='$ORG_ID' and user_id='$USER_ID' and role='learner' and is_active)
  || ':' ||
  (select count(*) from public.learners
   where organization_id='$ORG_ID' and user_id='$USER_ID' and ended_on is null)
  || ':' ||
  (select count(distinct agent_id) from public.learners
   where organization_id='$ORG_ID' and user_id='$USER_ID' and ended_on is null);
")"

if [[ "$COUNTS" != "1:1:1" ]]; then
  echo "Résultat inattendu après les deux appels concurrents : $COUNTS (attendu 1:1:1)." >&2
  cat "$FIRST_LOG" "$SECOND_LOG"
  exit 1
fi


# Vérifier aussi deux employeurs différents pour le même compte neuf :
# la première transaction gagne ; la seconde attend le verrou utilisateur puis est refusée.
CROSS_EMAIL="cross.provision@example.test"
CROSS_CALL_A="select public.provision_organization_member(
  '$ORG_ID', '$CROSS_USER_ID', 'learner'::public.member_role,
  '$CROSS_EMAIL', 'Cross', 'Tenant'
);"
CROSS_CALL_B="set local role authenticated;
select set_config('request.jwt.claim.sub', '$CROSS_USER_ID', true);
select public.submit_organization_registration(
  '$ORG_B_ID', 'Cross', 'Tenant', null, null
);"

{
  printf '%s\n' "begin;" "set local role service_role;" "$CROSS_CALL_A" '\echo CROSS_RPC_DONE' "select pg_sleep(3);" "commit;"
} | psql -q -v ON_ERROR_STOP=1 -d "$DB" >"$CROSS_FIRST_LOG" 2>&1 &
CROSS_FIRST_PID=$!

for _ in $(seq 1 100); do
  if grep -q 'CROSS_RPC_DONE' "$CROSS_FIRST_LOG"; then break; fi
  if ! kill -0 "$CROSS_FIRST_PID" 2>/dev/null; then
    cat "$CROSS_FIRST_LOG"
    wait "$CROSS_FIRST_PID" || true
    echo "La première session inter-employeurs s'est terminée trop tôt." >&2
    exit 1
  fi
  sleep 0.1
done
if ! grep -q 'CROSS_RPC_DONE' "$CROSS_FIRST_LOG"; then
  cat "$CROSS_FIRST_LOG"
  echo "Délai dépassé en attendant la première RPC inter-employeurs." >&2
  exit 1
fi

if psql -q -v ON_ERROR_STOP=1 -d "$DB" \
  -c "begin; set local role service_role; $CROSS_CALL_B commit;" >"$CROSS_SECOND_LOG" 2>&1; then
  wait "$CROSS_FIRST_PID" || true
  echo "ÉCHEC — le flux d’inscription autonome a accepté un agent déjà rattaché." >&2
  cat "$CROSS_FIRST_LOG" "$CROSS_SECOND_LOG"
  exit 1
fi
wait "$CROSS_FIRST_PID" || {
  cat "$CROSS_FIRST_LOG"
  exit 1
}
if ! grep -qi 'rattachement employeur actif' "$CROSS_SECOND_LOG"; then
  echo "Le flux d’inscription autonome a échoué pour une raison inattendue." >&2
  cat "$CROSS_SECOND_LOG"
  exit 1
fi

CROSS_COUNTS="$(psql -Atq -v ON_ERROR_STOP=1 -d "$DB" -c "
select
  (select count(*) from public.organization_members
   where organization_id in ('$ORG_ID', '$ORG_B_ID') and user_id='$CROSS_USER_ID' and role='learner' and is_active)
  || ':' ||
  (select count(*) from public.learners
   where user_id='$CROSS_USER_ID' and ended_on is null)
  || ':' ||
  (select count(distinct agent_id) from public.learners
   where user_id='$CROSS_USER_ID' and ended_on is null);
")"
if [[ "$CROSS_COUNTS" != "1:1:1" ]]; then
  echo "Résultat inattendu après les appels inter-employeurs : $CROSS_COUNTS (attendu 1:1:1)." >&2
  cat "$CROSS_FIRST_LOG" "$CROSS_SECOND_LOG"
  exit 1
fi

echo "OK — le même compte ne peut pas obtenir deux affiliations actives via deux employeurs concurrents."

echo "OK — deux sessions concurrentes, un membership, une période apprenant et un agent partagé."
