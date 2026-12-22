import { resolveMediaUrl } from './api';
import type { Song, Artist, Album, Playlist } from '../types/music';
import type { Profile } from '../types';

export function normalizeArtist(a: any): Artist | undefined {
  if (!a) return undefined;
  return {
    id: a.id,
    name: a.name,
    bio: a.bio ?? null,
    image_url: resolveMediaUrl(a.image_url),
    created_at: a.created_at,
    updated_at: a.updated_at,
  };
}

export function normalizeAlbum(al: any): Album | undefined {
  if (!al) return undefined;
  return {
    id: al.id,
    title: al.title,
    artist_id: al.artist_id ?? null,
    cover_image_url: resolveMediaUrl(al.cover_image_url),
    release_year: al.release_year ?? null,
    created_at: al.created_at,
    updated_at: al.updated_at,
    artist: normalizeArtist(al.artist),
  };
}

export function normalizeSong(s: any): Song {
  const audioUrl = resolveMediaUrl(s.compressed_audio_url || s.audio_url) || s.audio_url || '';
  return {
    id: s.id,
    title: s.title,
    artist_id: s.artist_id ?? null,
    album_id: s.album_id ?? null,
    duration: s.duration ?? null,
    genre: s.genre ?? null,
    release_year: s.release_year ?? null,
    audio_url: audioUrl,
    compressed_audio_url: s.compressed_audio_url ? resolveMediaUrl(s.compressed_audio_url) : null,
    cover_image_url: resolveMediaUrl(s.cover_image_url),
    play_count: Number(s.play_count ?? 0),
    created_at: s.created_at,
    updated_at: s.updated_at,
    artist: normalizeArtist(s.artist),
    album: normalizeAlbum(s.album),
  };
}

export function normalizeProfile(p: any): Profile | null {
  if (!p) return null;
  return {
    id: p.id,
    username: p.username,
    display_name: p.display_name ?? null,
    avatar_url: resolveMediaUrl(p.avatar_url),
    bio: p.bio ?? null,
    is_admin: Boolean(p.is_admin || p.role === 'admin'),
    created_at: p.created_at,
    updated_at: p.updated_at,
  };
}

export function normalizePlaylist(p: any): Playlist & { tracks?: Song[]; song_count: number } {
  return {
    id: p.id,
    user_id: p.user_id,
    name: p.name,
    description: p.description ?? null,
    cover_image_url: resolveMediaUrl(p.cover_image_url),
    is_public: Boolean(p.is_public ?? p.visibility === 'public'),
    is_system: Boolean(p.is_system),
    created_at: p.created_at,
    updated_at: p.updated_at,
    song_count: Number(p.song_count ?? p.track_count ?? p.tracks?.length ?? p.songs?.length ?? 0),
    songs: Array.isArray(p.songs)
      ? p.songs.map(normalizeSong)
      : Array.isArray(p.tracks)
        ? p.tracks.map(normalizeSong)
        : undefined,
    tracks: Array.isArray(p.tracks) ? p.tracks.map(normalizeSong) : undefined,
  };
}
