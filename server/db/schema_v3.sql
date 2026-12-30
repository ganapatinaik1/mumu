-- ============================================================
-- MuMu V3 Schema — Standalone PostgreSQL (Oracle Micro VM)
-- ============================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- ─── REUSABLE UPDATED_AT TRIGGER ─────────────────────────────
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ─── USERS & PROFILES ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.users (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email          text UNIQUE NOT NULL,
  password_hash  text,
  google_id      text UNIQUE,
  auth_provider  text NOT NULL DEFAULT 'local',
  username       text UNIQUE NOT NULL,
  display_name   text,
  avatar_url     text,
  bio            text,
  role           text NOT NULL DEFAULT 'listener' CHECK (role IN ('listener', 'admin')),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT username_length CHECK (char_length(username) BETWEEN 3 AND 24),
  CONSTRAINT username_chars  CHECK (username ~ '^[a-z0-9_]+$')
);

CREATE INDEX IF NOT EXISTS idx_users_username_trgm ON public.users USING gin (username gin_trgm_ops);
CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─── ARTISTS ─────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.artists (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  bio         text,
  image_url   text,
  is_verified boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT artist_name_not_empty CHECK (char_length(trim(name)) > 0)
);

CREATE INDEX IF NOT EXISTS idx_artists_name_trgm ON public.artists USING gin (name gin_trgm_ops);
CREATE TRIGGER trg_artists_updated_at BEFORE UPDATE ON public.artists FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─── ALBUMS ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.albums (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title            text NOT NULL,
  artist_id        uuid REFERENCES public.artists(id) ON DELETE SET NULL,
  album_type       text NOT NULL DEFAULT 'album' CHECK (album_type IN ('album', 'single', 'ep')),
  cover_image_url  text,
  release_year     int CHECK (release_year BETWEEN 1900 AND 2100),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT album_title_not_empty CHECK (char_length(trim(title)) > 0)
);

CREATE INDEX IF NOT EXISTS idx_albums_artist_id ON public.albums(artist_id);
CREATE INDEX IF NOT EXISTS idx_albums_title_trgm ON public.albums USING gin (title gin_trgm_ops);
CREATE TRIGGER trg_albums_updated_at BEFORE UPDATE ON public.albums FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─── SONGS (MASTER CATALOG) ──────────────────────────────────
CREATE TABLE IF NOT EXISTS public.songs (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title                text NOT NULL,
  artist_id            uuid REFERENCES public.artists(id) ON DELETE SET NULL,
  album_id             uuid REFERENCES public.albums(id)  ON DELETE SET NULL,
  duration             int CHECK (duration IS NULL OR duration >= 0), -- seconds
  genre                text,
  release_year         int CHECK (release_year BETWEEN 1900 AND 2100),
  audio_url            text NOT NULL,
  compressed_audio_url text,
  cover_image_url      text,
  bitrate_kbps     int,
  file_size_bytes  bigint,
  audio_format     text DEFAULT 'mp3',
  waveform_peaks   jsonb,          -- optional array of 0-100 peaks for instant UI waveform
  lyrics           text,           -- plain lyrics
  synced_lyrics    text,           -- LRC timestamped lyrics
  play_count       bigint NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT song_title_not_empty CHECK (char_length(trim(title)) > 0)
);

CREATE INDEX IF NOT EXISTS idx_songs_artist_id   ON public.songs(artist_id);
CREATE INDEX IF NOT EXISTS idx_songs_album_id    ON public.songs(album_id);
CREATE INDEX IF NOT EXISTS idx_songs_genre       ON public.songs(genre);
CREATE INDEX IF NOT EXISTS idx_songs_created_at  ON public.songs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_songs_title_trgm  ON public.songs USING gin (title gin_trgm_ops);
CREATE TRIGGER trg_songs_updated_at BEFORE UPDATE ON public.songs FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─── SONG ARTISTS (COLLABORATIONS / FEATURES) ────────────────
CREATE TABLE IF NOT EXISTS public.song_artists (
  song_id    uuid REFERENCES public.songs(id)   ON DELETE CASCADE NOT NULL,
  artist_id  uuid REFERENCES public.artists(id) ON DELETE CASCADE NOT NULL,
  role       text NOT NULL DEFAULT 'featured' CHECK (role IN ('primary', 'featured', 'producer')),
  PRIMARY KEY (song_id, artist_id, role)
);

-- ─── PLAYLISTS ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.playlists (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid REFERENCES public.users(id) ON DELETE CASCADE NOT NULL,
  name              text NOT NULL,
  description       text,
  cover_image_url   text,
  visibility        text NOT NULL DEFAULT 'private' CHECK (visibility IN ('public', 'unlisted', 'private')),
  is_system         boolean NOT NULL DEFAULT false,
  is_collaborative  boolean NOT NULL DEFAULT false,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT playlist_name_length CHECK (char_length(trim(name)) BETWEEN 1 AND 100)
);

CREATE INDEX IF NOT EXISTS idx_playlists_user_id ON public.playlists(user_id);
CREATE TRIGGER trg_playlists_updated_at BEFORE UPDATE ON public.playlists FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─── PLAYLIST TRACKS (FRACTIONAL POSITIONING) ────────────────
CREATE TABLE IF NOT EXISTS public.playlist_tracks (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  playlist_id  uuid REFERENCES public.playlists(id) ON DELETE CASCADE NOT NULL,
  song_id      uuid REFERENCES public.songs(id)     ON DELETE CASCADE NOT NULL,
  added_by     uuid REFERENCES public.users(id)     ON DELETE SET NULL,
  position     double precision NOT NULL DEFAULT 1000.0,
  added_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE(playlist_id, song_id)
);

CREATE INDEX IF NOT EXISTS idx_playlist_tracks_order ON public.playlist_tracks(playlist_id, position);

-- ─── LIKED SONGS (FAVORITES) ─────────────────────────────────
CREATE TABLE IF NOT EXISTS public.liked_songs (
  user_id   uuid REFERENCES public.users(id) ON DELETE CASCADE NOT NULL,
  song_id   uuid REFERENCES public.songs(id) ON DELETE CASCADE NOT NULL,
  liked_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, song_id)
);

CREATE INDEX IF NOT EXISTS idx_liked_songs_user_liked ON public.liked_songs(user_id, liked_at DESC);

-- ─── LISTENING HISTORY ───────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.listening_history (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                   uuid REFERENCES public.users(id) ON DELETE CASCADE NOT NULL,
  song_id                   uuid REFERENCES public.songs(id) ON DELETE CASCADE NOT NULL,
  listened_seconds          int NOT NULL DEFAULT 0,
  completed                 boolean NOT NULL DEFAULT false,
  played_at                 timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_history_user_played ON public.listening_history(user_id, played_at DESC);
CREATE INDEX IF NOT EXISTS idx_history_song_id     ON public.listening_history(song_id);

-- ─── ARTIST FOLLOWS & ALBUM SAVES ────────────────────────────
CREATE TABLE IF NOT EXISTS public.artist_follows (
  user_id     uuid REFERENCES public.users(id)   ON DELETE CASCADE NOT NULL,
  artist_id   uuid REFERENCES public.artists(id) ON DELETE CASCADE NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, artist_id)
);

CREATE TABLE IF NOT EXISTS public.album_saves (
  user_id     uuid REFERENCES public.users(id)  ON DELETE CASCADE NOT NULL,
  album_id    uuid REFERENCES public.albums(id) ON DELETE CASCADE NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, album_id)
);

-- ─── FRIENDSHIPS ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.friendships (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id  uuid REFERENCES public.users(id) ON DELETE CASCADE NOT NULL,
  addressee_id  uuid REFERENCES public.users(id) ON DELETE CASCADE NOT NULL,
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE(requester_id, addressee_id)
);

CREATE INDEX IF NOT EXISTS idx_friendships_requester ON public.friendships(requester_id);
CREATE INDEX IF NOT EXISTS idx_friendships_addressee ON public.friendships(addressee_id);
CREATE TRIGGER trg_friendships_updated_at BEFORE UPDATE ON public.friendships FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─── GROUP JAM ROOMS ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.jam_rooms (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  host_id          uuid REFERENCES public.users(id) ON DELETE CASCADE NOT NULL,
  current_song_id  uuid REFERENCES public.songs(id) ON DELETE SET NULL,
  current_time_ms  int NOT NULL DEFAULT 0,
  is_playing       boolean NOT NULL DEFAULT false,
  status           text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'ended')),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.jam_members (
  room_id    uuid REFERENCES public.jam_rooms(id) ON DELETE CASCADE NOT NULL,
  user_id    uuid REFERENCES public.users(id)     ON DELETE CASCADE NOT NULL,
  joined_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, user_id)
);

CREATE TRIGGER trg_jam_rooms_updated_at BEFORE UPDATE ON public.jam_rooms FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─── COLLABORATIVE SYNC SESSIONS ─────────────────────────────
CREATE TABLE IF NOT EXISTS public.sync_sessions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  host_id     uuid REFERENCES public.users(id) ON DELETE CASCADE NOT NULL,
  guest_id    uuid REFERENCES public.users(id) ON DELETE CASCADE NOT NULL,
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'ended', 'declined')),
  sync_state  jsonb,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sync_sessions_host_id  ON public.sync_sessions(host_id);
CREATE INDEX IF NOT EXISTS idx_sync_sessions_guest_id ON public.sync_sessions(guest_id);
CREATE INDEX IF NOT EXISTS idx_sync_sessions_status   ON public.sync_sessions(status);
CREATE TRIGGER trg_sync_sessions_updated_at BEFORE UPDATE ON public.sync_sessions FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.discovery_history (
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  video_id text NOT NULL,
  artist text NOT NULL,
  plays integer NOT NULL DEFAULT 1,
  last_play timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id, video_id)
);
CREATE INDEX IF NOT EXISTS discovery_recent ON public.discovery_history(user_id, last_play DESC);

CREATE TABLE IF NOT EXISTS public.discovery_receipts (
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  event_id uuid NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id,event_id)
);
CREATE INDEX IF NOT EXISTS discovery_expiry ON public.discovery_receipts(user_id,received_at);
