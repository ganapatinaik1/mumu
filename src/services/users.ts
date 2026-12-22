import type { Profile } from '../types';
import { apiFetch, resolveMediaUrl } from './api';

function normalizeProfile(u: any): Profile {
  return {
    id: u.id,
    username: u.username,
    display_name: u.display_name ?? null,
    avatar_url: resolveMediaUrl(u.avatar_url),
    bio: u.bio ?? null,
    is_admin: Boolean(u.is_admin || u.role === 'admin'),
    created_at: u.created_at,
    updated_at: u.updated_at,
  };
}

export const getPublicProfile = async (username: string): Promise<Profile> => {
  const { user } = await apiFetch<{ user: any }>(
    `/api/users/by-username/${encodeURIComponent(username)}`
  );
  return normalizeProfile(user);
};

export const getPublicProfileById = async (id: string): Promise<Profile> => {
  const { user } = await apiFetch<{ user: any }>(`/api/users/${encodeURIComponent(id)}`);
  return normalizeProfile(user);
};
