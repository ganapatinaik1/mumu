# Discovery release and reversal

Production inspection on Dec 30 IST found a different server entry point and
catalog route from main. The VM catalog already sorts recent history, limits
it to 50 and excludes archived songs in search. Preserve these changes and
existing OAuth, provider, sync and jams routes. Do not publish this repository's
whole server directory over the running one.

## Preparation

1. Snapshot the active release including its built output and record the PM2
   entry point, database backup and current hashes in protected storage. Recompare
   the live files against the reviewed release before changing anything. The
   inspected catalog.ts SHA-256 was
   c614fd22ff23a0b1431d75d787ceb971071622658268c3d511ac36fcd38a1df5.
2. In a staged copy of the deployed source add only src/routes/discovery.ts
   from this branch. In the existing routes/catalog.ts import discovery from
   './discovery.js' and mount router.use(discovery) before catch-all routes.
   Use the existing authenticated middleware and pool. Confirm no duplicate
   /home or /listens paths. The module requires the existing listening_history,
   liked_songs and users columns. No provider, auth or sync update is required.
3. Review server/db/discovery.sql against the live database definitions and
   role. Apply only that file in a transaction using psql with ON_ERROR_STOP
   and --single-transaction. Grant the API role SELECT, INSERT and UPDATE on
   discovery_history and SELECT, INSERT and DELETE on discovery_receipts when
   the migration role differs. Do not run the full schema on an existing DB.
4. Compile the staged release, then on staging check two profiles, replay a
   batch twice, simulate a dropped response, and check deletion cascades.
   Confirm inactive sessions cannot access summaries. Review before switching
   the API release and reloading only mumu-api. Check health, previous search
   behavior and error rates. No deployment or staging checks were performed here.

## Rollback

Restore the prior release and reload only mumu-api. Leave additive tables in
place for replay safety and preserve the existing API environment. Clients
continue using local history and defer uploads. Do not purge receipts or
tables as part of rollback. If retiring the feature, arrange a separate
review of data retention and backups first.

## Remaining differences from Metrolist

MuMu caches provider pages in memory with account-scoped query keys, an
Android HTTP client and at most 128 cursor handles. Cold launches need network
for fresh provider metadata. A full offline Room catalog, offline media
replication, native playback after OS process death, provider history imports
and a cross-device queue are outside this discovery release. No background
worker runs after Android kills the process. Only qualified play summaries
travel across devices. Daily listening time and saved display data stay local.
