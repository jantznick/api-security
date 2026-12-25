#!/usr/bin/env bash
# Adds someone who already signed up on the home copy to the Acme Retail organization, or gives someone
# who is in it another role. The owner stays the owner.
#   add-member.sh you@example.com [viewer|member|admin]     (default: admin)
set -euo pipefail
email=${1:?usage: add-member.sh EMAIL [viewer|member|admin]}
role=${2:-admin}
case $role in viewer | member | admin) ;; *) echo "role must be viewer, member or admin" >&2; exit 2 ;; esac

added=$(docker exec -i ag-db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -qAt -v ON_ERROR_STOP=1 -v email="$1" -v role="$2"' sh "$email" "$role" <<'SQL'
INSERT INTO "Membership" (id, "organizationId", "userId", role, "updatedAt")
SELECT gen_random_uuid(), o.id, u.id, :'role'::"OrgRole", now()
FROM "User" u, "Organization" o
WHERE u.email = lower(:'email') AND o.slug = 'acme-retail'
ON CONFLICT ("organizationId", "userId") DO UPDATE
  SET role = CASE WHEN "Membership".role = 'owner' THEN "Membership".role ELSE EXCLUDED.role END,
      "customRoleId" = NULL, "updatedAt" = now()
RETURNING role;
SQL
)
[ -n "$added" ] || { echo "No account with that email on the home copy yet: sign up first at https://app.apiglimpse.jantz.me" >&2; exit 1; }
echo "In Acme Retail as $added."
