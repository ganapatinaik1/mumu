import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Capacitor } from '@capacitor/core';
import { Music2, Loader2, ExternalLink } from 'lucide-react';
import { isYouTubeSignedIn, signInToYouTube, signOutFromYouTube } from '../services/ytmusicClient';

interface Props {
  children: React.ReactNode;
}

/**
 * Startup YouTube sign-in gate (Metrolist-style).
 * On native Android, if there's no YouTube session it shows a full-screen
 * prompt. The user can still browse/play local tracks by choosing "Not now",
 * but YouTube Music playback will prompt again when needed.
 */
export const YouTubeSignInGate: React.FC<Props> = ({ children }) => {
  const [isNative, setIsNative] = useState(false);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setIsNative(Capacitor.isNativePlatform());
    if (!Capacitor.isNativePlatform()) {
      setSignedIn(false);
      return;
    }
    let active = true;
    isYouTubeSignedIn().then((ok) => {
      if (active) setSignedIn(ok);
    }).catch(() => {
      if (active) setSignedIn(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleSignIn = useCallback(async () => {
    setSigningIn(true);
    setError(null);
    try {
      const ok = await signInToYouTube();
      if (ok) {
        setSignedIn(true);
        setDismissed(false);
      } else {
        setError('Sign-in was cancelled or failed.');
      }
    } catch {
      setError('Could not open YouTube sign-in.');
    } finally {
      setSigningIn(false);
    }
  }, []);

  const handleNotNow = useCallback(() => {
    setDismissed(true);
  }, []);

  const handleSignOut = useCallback(async () => {
    await signOutFromYouTube();
    setSignedIn(false);
  }, []);

  // Only gate on native when not signed in and not dismissed
  const showGate = isNative && signedIn === false && !dismissed;

  return (
    <>
      {children}
      <AnimatePresence>
        {showGate && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] flex items-center justify-center bg-zinc-950/95 backdrop-blur-sm px-6"
          >
            <motion.div
              initial={{ scale: 0.96, y: 10 }}
              animate={{ scale: 1, y: 0 }}
              transition={{ type: 'spring', stiffness: 380, damping: 30 }}
              className="w-full max-w-sm rounded-2xl border border-white/10 bg-zinc-900 p-6 text-center shadow-2xl"
            >
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-zinc-800">
                <Music2 className="h-7 w-7 text-zinc-200" />
              </div>
              <h2 className="text-lg font-bold text-white">Sign in to YouTube Music</h2>
              <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                Connect your Google account so we can stream YouTube Music tracks directly on this device.
              </p>

              {error && <p className="mt-3 text-xs font-medium text-red-400">{error}</p>}

              <button
                onClick={handleSignIn}
                disabled={signingIn}
                className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-100 px-4 py-3 text-sm font-bold text-black active:bg-white disabled:opacity-60"
              >
                {signingIn ? <Loader2 className="h-4 w-4 animate-spin" /> : <ExternalLink className="h-4 w-4" />}
                {signingIn ? 'Opening sign-in…' : 'Sign in'}
              </button>

              <button
                onClick={handleNotNow}
                className="mt-2 w-full rounded-xl px-4 py-2.5 text-xs font-medium text-zinc-400 active:text-zinc-200"
              >
                Not now
              </button>

              <button
                onClick={handleSignOut}
                className="mt-1 w-full rounded-xl px-4 py-1.5 text-[11px] text-zinc-600 active:text-zinc-400"
              >
                Use a different account
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};

export default YouTubeSignInGate;