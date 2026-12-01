#!/usr/bin/env bash
set -euo pipefail

DB="test_branding"
export PGHOST="\${PGHOST:-127.0.0.1}"
export PGPORT="\${PGPORT:-5432}"
export PGUSER="\${PGUSER:-postgres}"
export PGPASSWORD="\${PGPASSWORD:-postgres}"

ORG_ID="20000000-0000-0000-0000-000000000001"
USER_ID="b0000000-0000-0000-0000-000000000001"
EMAIL="concurrency.provision@example.test"
FIRST_LOG="$(mktemp)"
SECOND_LOG="$(mktemp)"
trap 'rm -f "$FIRST_LOG" "$SECOND_LOG"' EXIT

psql -v ON_ERROR_STOP=1 -d "$DB" <<SQL
insert into public.organizations(id, name, kind)
values ('$ORG_ID', 'T Provision Concurrence', 'collectivite');
insert into auth.users(id, email, email_confirmed_at)
values ('$USER_ID', '$EMAIL', now())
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

echo "OK — deux sessions concurrentes, un membership, une période apprenant et un agent partagé."
