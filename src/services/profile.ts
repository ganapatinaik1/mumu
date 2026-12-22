import type { Profile } from '../types';
import { apiFetch, apiUpload, resolveMediaUrl } from './api';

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

export const getUserProfile = async (userId: string): Promise<Profile> => {
  const { user } = await apiFetch<{ user: any }>(`/api/users/${encodeURIComponent(userId)}`);
  return normalizeProfile(user);
};

export const uploadAvatar = async (userId: string, file: File): Promise<string> => {
  const fileExt = file.name.split('.').pop() || 'jpg';
  const fileName = `avatar-${userId.slice(0, 8)}-${Date.now()}.${fileExt}`;
  return apiUpload('cover-art', file, fileName);
};

export const updateUserProfile = async (
  _userId: string,
  profileData: Partial<Omit<Profile, 'id' | 'is_admin' | 'created_at' | 'updated_at'>>
): Promise<Profile> => {
  const { user } = await apiFetch<{ user: any }>('/api/auth/me', {
    method: 'PATCH',
    body: JSON.stringify(profileData),
  });
  return normalizeProfile(user);
};

export const checkUsernameAvailability = async (username: string): Promise<boolean> => {
  const cleanUsername = username.toLowerCase().trim();
  if (cleanUsername.length < 3 || cleanUsername.length > 24) {
    return false;
  }
  if (!/^[a-z0-9_]+$/.test(cleanUsername)) {
    return false;
  }

  try {
    const res = await apiFetch<{ available: boolean }>(
      `/api/auth/check-username?username=${encodeURIComponent(cleanUsername)}`
    );
    return Boolean(res.available);
  } catch (err: any) {
    console.warn('Could not query username availability via API:', err?.message);
    return true;
  }
};
