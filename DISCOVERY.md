# MuMu discovery

## Where results come from

Metrolist's shared HomeViewModel combines account browse shelves and local history.
Its RelatedSongs helper records radio edges, and SongDao counts recommendations shared
by recent, weekly and lifetime seeds. Artist and album screens request metadata and
continuations separately. MuMu uses the same general approach with its own smaller
on-device history, React Query and the existing Android browse library.

Home requests provider shelves and chips with the available browse session. A shelf
title such as Feel Good Pop comes from the provider. Its presence depends on the
account, region and current response. No genre labels are inferred. Discover can
open each mix, playlist, album or artist independently. Dynamic playlists can use
the provider queue if the playlist track list is empty. More recommendations and
Load more tracks fetch the next page. Play and shuffle operate on loaded tracks.

## Personalization

* Playback progress counts after 20 seconds or half a short track. Pauses and
  large position jumps contribute nothing. The device retains up to 150 songs per
  MuMu ID with daily time estimates for 90 days. Extra time is saved every 30
  seconds of playback. The last partial interval can be lost.
* Recent, weekly and longer term plays supply up to four radio seeds. The most
  recent seed and frequent listens get priority. Radio results are cached in
  memory for an hour. Overlap between seeds boosts a song. Artist weight uses
  logarithmic play counts discounted by age. The last ten plays are penalized
  and Quick Picks allows two tracks per artist. Fresh profiles fall back to
  provider shelves and existing recommendations.
* The leading artist drives community playlist search and related artist lookup.
  Related tracks, mix names, release years and credits depend on provider metadata.
  Forgotten favorites uses older listening time compared with the last month,
  or older likes when a matching track is available.
* Account-scoped listening summaries store video ID, artist, play count and
  last play on the API. Local daily totals remain on device. Without the API
  update, qualified listening still works locally. New writes queue locally for up to 30 days or 300 plays. A reconnect, resume,
  startup, qualified play or two-minute timer drains up to three batches of 25.
  Acknowledged IDs are removed. Old builds did not retain event IDs, so their
  unacknowledged totals remain device-only to avoid double counting. The server
  stores idempotency receipts for 32 days, pruned at the next successful write.
  Server counts and local counts merge by maximum, never by blind addition.
  Saved favorites supply artist boosts and fallback radio seeds. Home refreshes
  active remote summaries every five minutes and on app resume.
  Provider sessions can be shared on a device, so raw provider shelves may overlap
  between profiles even when local recommendations diverge.

## Server integration

Apply server/db/discovery.sql once to the existing PostgreSQL database before
deploying the catalog route changes. New databases include the table in schema_v3.
GET /api/catalog/home and POST /api/catalog/listens use authenticated user IDs.
Merge route changes into the deployed API while preserving its additional routes.
Provider cookies, queue cursors, and stream URLs are not sent to these endpoints.
