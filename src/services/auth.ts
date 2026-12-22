import { Capacitor } from '@capacitor/core';
import { API_BASE_URL, apiFetch, setAuthToken } from './api';
import { checkUsernameAvailability } from './profile';

export const signUpUser = async (
  email: string,
  password: string,
  username: string,
  displayName: string
) => {
  const cleanUsername = username.toLowerCase().trim();
  const usernameRegex = /^[a-z0-9_]{3,24}$/;
  if (!usernameRegex.test(cleanUsername)) {
    throw new Error('Username must be 3-24 characters, lowercase, numbers, and underscores only.');
  }

  const isAvailable = await checkUsernameAvailability(cleanUsername);
  if (!isAvailable) {
    throw new Error('This username is already taken. Please choose another.');
  }

  const data = await apiFetch<{ user: any; token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      email: email.trim().toLowerCase(),
      password,
      username: cleanUsername,
      display_name: displayName.trim() || cleanUsername,
    }),
  });

  setAuthToken(data.token);
  return data;
};

export const loginUser = async (identifier: string, password: string) => {
  const data = await apiFetch<{ user: any; token: string }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      identifier: identifier.trim().toLowerCase(),
      password,
    }),
  });

  setAuthToken(data.token);
  return data;
};

export const startGoogleSignIn = () => {
  if (Capacitor.isNativePlatform()) {
    const authUrl = `${API_BASE_URL}/api/auth/google?platform=android`;
    window.open(authUrl, '_system');
  } else {
    const redirectOrigin = encodeURIComponent(window.location.origin);
    window.location.href = `${API_BASE_URL}/api/auth/google?platform=web&redirect=${redirectOrigin}`;
  }
};

export const logoutUser = async () => {
  setAuthToken(null);
};

export const sendPasswordResetEmail = async (_email: string) => {
  throw new Error(
    'Email password recovery is not configured on this server yet. Please sign in with Google or contact the server admin.'
  );
};

export const updatePassword = async (newPassword: string) => {
  return apiFetch('/api/auth/password', {
    method: 'POST',
    body: JSON.stringify({ password: newPassword }),
  });
};
