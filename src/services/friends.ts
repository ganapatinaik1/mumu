import { apiFetch } from './api';
import { normalizeProfile } from './normalize';
import type { Friendship } from '../types/social';

function normalizeFriendship(f: any): Friendship {
  return {
    id: f.id,
    requester_id: f.requester_id,
    addressee_id: f.addressee_id,
    status: f.status,
    created_at: f.created_at,
    updated_at: f.updated_at,
    requester: normalizeProfile(f.requester) as any,
    addressee: normalizeProfile(f.addressee) as any,
  };
}

export const getFriendships = async (userId: string): Promise<Friendship[]> => {
  const { friendships } = await apiFetch<{ friendships: any[] }>(
    `/api/friends?userId=${encodeURIComponent(userId)}`
  );
  return (friendships ?? []).map(normalizeFriendship);
};

export const sendFriendRequest = async (addresseeId: string): Promise<Friendship> => {
  const { friendship } = await apiFetch<{ friendship: any }>('/api/friends/request', {
    method: 'POST',
    body: JSON.stringify({ addressee_id: addresseeId }),
  });
  return normalizeFriendship(friendship);
};

export const respondToFriendRequest = async (
  friendshipId: string,
  status: 'accepted' | 'rejected'
): Promise<Friendship> => {
  const { friendship } = await apiFetch<{ friendship: any }>(
    `/api/friends/${encodeURIComponent(friendshipId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }
  );
  return normalizeFriendship(friendship);
};

export const deleteFriendship = async (friendshipId: string): Promise<void> => {
  await apiFetch(`/api/friends/${encodeURIComponent(friendshipId)}`, {
    method: 'DELETE',
  });
};

export const getFriendshipBetween = async (
  _userId: string,
  otherUserId: string
): Promise<Friendship | null> => {
  const { friendship } = await apiFetch<{ friendship: any | null }>(
    `/api/friends/between/${encodeURIComponent(otherUserId)}`
  );
  return friendship ? normalizeFriendship(friendship) : null;
};
