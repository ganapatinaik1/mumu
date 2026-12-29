# Combined release runbook

Use this in place of the discovery-only deployment steps. The release is staged
locally only. Do not deploy the checkout's full server tree. On the inspected VM
PM2 mumu-api runs /home/ubuntu/mumu-server/dist/index.js from ~/mumu-server.
The live auth routes include other OAuth handling, index mounts additional APIs,
and catalog search filters archived songs. All three must survive rollout.

## Create the candidate locally

Use a secure shell with MUMU_KEY pointing at the SSH key. Keep the snapshot and
candidate private. Never include the production environment file.

```bash
set -euo pipefail
umask 077
work=$(mktemp -d)
mkdir "$work/base"
ssh -i "$MUMU_KEY" ubuntu@129.225.68.119 'tar -C ~/mumu-server -cf - src package.json package-lock.json tsconfig.json' | tar -xf - -C "$work/base"
python3 server/stage-release.py "$work/base" "$work/candidate"
diff -ru "$work/base/src" "$work/candidate/src" > "$work/review.diff" || test $? = 1
npm ci --ignore-scripts --prefix "$work/candidate"
npm run build --prefix "$work/candidate"
```

Inspect review.diff. The helper refuses changed source hashes and existing output.
Repeat the snapshot comparison immediately before promotion. Also compare dependencies,
running dist and PM2 settings with the original deployment. Stop on unexpected drift.

* routes/catalog.ts only mounts the new routes/discovery.ts. No changes to the
  existing search or recent history logic. The live history query already sorts
  correctly and returns 50 rows.
* routes/sync.ts already implements revision checks, server timestamps and locking.
  The patch locks friendship on invite and checks acceptance again at join.
  room.ts allows native IDs, canonical watch links and MuMu stream paths, restricts
  initialization to the host and tolerates absent command history.
* routes/friends.ts retains the live recipient-only response and private pending
  requests. Removing a friendship also closes its active and pending sessions.
* routes/users.ts adds DELETE /me with typed confirmation and serialized last-admin
  protection. middleware/auth.ts verifies current membership and role against
  PostgreSQL. Optional endpoints treat missing users as anonymous. Login, signing,
  provider code, index, package versions and storage paths remain as deployed.

## Database prerequisites

Use an isolated staging database with the live schema, a pre-existing staging admin,
no real user data, a separate JWT secret, no production OAuth secrets and separate
storage. Provision a private staging host or container with loopback-only published
port 4400. The server itself binds 0.0.0.0. Never point smoke checks at a forwarding
tunnel to production. Run SQL as the staging API owner or grant the runtime role
the permissions below. Use a pg_service.conf entry with protected credentials.

```bash
psql 'service=mumu_stage' -X -v ON_ERROR_STOP=1 --single-transaction -f server/db/discovery.sql
psql 'service=mumu_stage' -X -v ON_ERROR_STOP=1 <<'SQL'
SELECT current_database(),current_user;
SELECT count(*) AS admins FROM public.users WHERE role='admin';
SELECT conrelid::regclass,pg_get_constraintdef(oid)
FROM pg_constraint WHERE confrelid='public.users'::regclass OR conrelid='public.sync_sessions'::regclass;
SELECT column_name,data_type FROM information_schema.columns WHERE table_name='sync_sessions';
SELECT count(*) AS orphan_sessions FROM public.sync_sessions s
WHERE s.status IN ('active','pending') AND NOT EXISTS (
 SELECT 1 FROM public.friendships f WHERE status='accepted'
 AND f.requester_id IN (s.host_id,s.guest_id) AND f.addressee_id IN (s.host_id,s.guest_id));
SQL
```

The inspected VM already has UUID members, JSONB sync_state, timestamps, pending,
active, ended and declined statuses, accepted friendships, liked_songs and
listening_history. No sync DDL is needed. Require at least one admin. Resolve
orphan sessions with their owners before promotion. Verify both member FKs
cascade on user deletion, as do owned playlists, likes, listens, follows, saves,
friendships, hosted jams, memberships and both discovery tables. playlist_tracks
added_by becomes NULL. Shared songs, external logins, backup copies and media
files are not deleted by this endpoint. Review media retention separately.

Runtime needs existing user SELECT/UPDATE (row locks)/DELETE, friendship and sync
CRUD, history/likes SELECT, discovery_history SELECT/INSERT/UPDATE and
discovery_receipts SELECT/INSERT/DELETE. Verify indexes and constraints if tables
already exist. Only apply discovery.sql, never the fresh-install schema.
Launch the candidate with PORT=4400, staging DATABASE_URL, JWT_SECRET, STORAGE_DIR
and PUBLIC_BASE_URL supplied through the isolated staging environment.

## Manual staging smoke checks

Run only inside the disposable staging environment. The following Bash session
creates two random listeners. It uses no real device identities or music files.
Keep shell tracing off. Requires curl, jq and openssl.

```bash
set -euo pipefail
set +x
api=http://127.0.0.1:4400/api
curl -fsS "$api/health" | jq -e '.database=="connected"'
register() {
  local name="qa_$(openssl rand -hex 6)"
  jq -n --arg name "$name" --arg pass "$(openssl rand -hex 24)" \
    '{email:($name+"@example.invalid"),username:$name,password:$pass}' |
    curl -fsS -H 'Content-Type: application/json' -d @- "$api/auth/register"
}
call() {
  local token=$1 method=$2 path=$3 body=${4:-}
  curl -fsS -H "Authorization: Bearer $token" -H 'Content-Type: application/json' \
    -X "$method" --data "$body" "$api/$path"
}
a=$(register)
b=$(register)
A=$(jq -er .token <<<"$a")
B=$(jq -er .token <<<"$b")
aid=$(jq -er .user.id <<<"$a")
bid=$(jq -er .user.id <<<"$b")
call "$A" GET auth/me | jq -e '.user.role=="listener"'
call "$B" GET auth/me | jq -e '.user.role=="listener"'
batch=$(jq -n --arg uid "$aid" '{account:$uid,events:[{id:"00000000-0000-4000-8000-000000000001",videoId:"qaFixture01",artist:"Fixture",at:(now*1000|floor)}]}')
call "$A" POST catalog/listens/batch "$batch"
call "$A" POST catalog/listens/batch "$batch"
call "$A" GET catalog/home | jq -e '.taste[0].plays==1'
call "$B" GET catalog/home | jq -e '.taste==[]'
friend=$(call "$A" POST friends/request "$(jq -n --arg id "$bid" '{addressee_id:$id}')" | jq -er .friendship.id)
call "$B" PATCH "friends/$friend" '{"status":"accepted"}'
sid=$(call "$A" POST sync/sessions "$(jq -n --arg id "$bid" '{guest_id:$id}')" | jq -er .session.id)
call "$B" PATCH "sync/sessions/$sid" '{"status":"active"}'
path="sync/sessions/$sid/state"
init='{"commandId":"fixture-001","baseRevision":0,"type":"init","song":{"id":"qaFixture01","title":"Fixture","audio_url":"ytmusic://qaFixture01"},"currentTime":0,"isPlaying":false}'
call "$A" POST "$path" "$init" | jq -e '.revision==1'
call "$A" POST "$path" "$init" | jq -e '.revision==1'
call "$B" GET "$path" | jq -e '.sync_state.revision==1 and .serverTime>0'
call "$B" POST "$path" '{"commandId":"fixture-002","baseRevision":1,"type":"seek","song":{"id":"qaFixture01"},"currentTime":12,"isPlaying":false}' | jq -e '.revision==2'
call "$A" GET "$path" | jq -e '.sync_state.currentTime==12'
call "$A" PATCH "sync/sessions/$sid" '{"status":"ended"}'
```

Also check a different command ID with stale revision returns 409, wrong account
batch returns 400, unauthenticated routes return 401 and a nonfriend invite
returns 403. A sender cannot accept their own invitation. Confirm last-admin
protection only on isolated fixtures. Do not use an actual admin for deletion.

Optional irreversible staging-only check, same shell, only after confirming the
throwaway identity and isolated database. No production deletion is part of rollout.

```bash
test "$(call "$A" GET auth/me | jq -r .user.id)" = "$aid"
test "$(jq -r .user.username <<<"$a")" != ""
[[ $(jq -r .user.username <<<"$a") =~ ^qa_[0-9a-f]{12}$ ]]
call "$A" DELETE users/me '{"confirmation":"DELETE"}'
test "$(curl -sS -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $A" "$api/auth/me")" = 401
call "$B" GET sync/sessions | jq -e '.active==null and .pending==[] and .sent==[]'
call "$B" GET auth/me | jq -e '.user.role=="listener"'
```

Verify no rows remain for aid in the FK tables. Discard the staging environment
after review. For physical testing use two fresh staging accounts and APKs built
with VITE_API_URL set to the private staging HTTPS origin, not the default APKs.
Invite from Friends, accept, play an authorized track, seek/pause/resume from each
side, change tracks, lock one phone, reconnect and leave. Record drift and any
duplicate transitions. Verify same-account history on a second device, offline
replay, account switching and deletion on a disposable profile. Staging URLs
for local storage require a reviewed staging-only host allowlist or use native
provider IDs. Never loosen production validation for testing.

## Approved promotion and rollback

1. After review take a protected database backup, verify restore separately,
   archive the existing source and dist with ownership and PM2 configuration,
   and recheck live hashes. Keep the existing secrets and provider config.
2. Apply discovery.sql in one transaction with the production service selected
   explicitly. Repeat the schema and grant checks. Stop on errors.
3. Stage reviewed source and compiled output as sibling directories on the same
   filesystem as ~/mumu-server. During a short maintenance window stop only
   mumu-api, rename existing src and dist to timestamped backups, rename staged
   directories into place, then start mumu-api with its existing PM2 settings.
   Do not replace node_modules, .env, Nginx or other services. Check health,
   archived catalog filtering, existing login, PM2 errors, database load and
   read-only discovery/session responses. Do not run fixture scripts on live.
4. On failure stop only mumu-api, move the candidate aside, restore the matching
   original src/dist pair and restart the same PM2 entry. Preserve the additive
   tables and receipts. Older room validation rejects native links. **After any
   deletion**, retain the membership checks or block old bearer tokens before
   rollback. An older middleware can trust a deleted user's JWT for 30 days.
   Rollback cannot undo deletions. Never restore a whole database over newer
   writes to recover one user. Disable deletion during initial rollout until
   sign-off and the retention and rollback procedure are approved.
