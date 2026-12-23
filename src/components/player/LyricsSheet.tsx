import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronDown, Mic2, Loader2 } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { registerPlugin } from '@capacitor/core';

interface LyricsSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  artistName: string;
  accentRgb: string; // "r, g, b"
  videoId?: string | null;
  currentTime?: number;
  streamingUrl?: string | null;
}

interface YtExtractPlugin {
  lyrics(options: { videoId: string; cookie?: string; artist?: string; title?: string }): Promise<{ lines: { text: string; start: number; end: number }[] }>;
}
const YtExtract = registerPlugin<YtExtractPlugin>('YtExtract');

const YT_ID = /(?:youtu\.be\/|v=|\/embed\/|\/v\/|\/e\/)([A-Za-z0-9_-]{11})/;

export const LyricsSheet: React.FC<LyricsSheetProps> = ({ open, onClose, title, artistName, accentRgb, videoId, currentTime, streamingUrl }) => {
  const [lines, setLines] = useState<{ text: string; start: number; end: number }[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // resolve videoId from explicit prop or the streaming url
  const resolvedVideoId = videoId || (streamingUrl ? (streamingUrl.match(YT_ID)?.[1] ?? null) : null);

  useEffect(() => {
    if (!open) return;
    setLines(null);
    setError(null);
    if (!resolvedVideoId || !Capacitor.isNativePlatform()) {
      setError('Lyrics are only available in the Android app for now.');
      return;
    }
    setLoading(true);
    YtExtract.lyrics({ videoId: resolvedVideoId!, artist: artistName, title })
      .then((res) => {
        if (res?.lines?.length) setLines(res.lines);
        else setError('Lyrics not found for this track.');
      })
      .catch(() => setError('Lyrics not available for this track.'))
      .finally(() => setLoading(false));
  }, [open, resolvedVideoId, title, artistName]);

  // find active line
  const activeIdx = lines && currentTime != null
    ? lines.findIndex((l) => currentTime >= l.start && currentTime < (l.end || l.start + 5000))
    : -1;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[121] flex flex-col"
          initial={{ y: '100%' }}
          animate={{ y: 0 }}
          exit={{ y: '100%' }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          style={{
            background: `linear-gradient(180deg, rgba(${accentRgb}, 0.35) 0%, rgba(10,10,12,0.97) 40%, #0a0a0c 100%)`,
          }}
        >
          <div className="absolute inset-0 backdrop-blur-2xl bg-black/30" />

          <div className="relative flex flex-col h-full pt-safe">
            <div className="flex items-center justify-between px-5 py-3 flex-shrink-0">
              <button onClick={onClose} className="p-2 -ml-2 active:scale-90 transition-transform">
                <ChevronDown className="h-6 w-6 text-white" />
              </button>
              <div className="text-center">
                <p className="text-[11px] font-semibold text-white/60 uppercase tracking-widest">Lyrics</p>
              </div>
              <div className="w-10" />
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-6">
              {loading && (
                <div className="h-full flex flex-col items-center justify-center gap-3 text-white/60">
                  <Loader2 className="h-7 w-7 animate-spin" />
                  <span className="text-sm">Fetching lyrics…</span>
                </div>
              )}

              {!loading && error && (
                <div className="h-full flex flex-col items-center justify-center gap-3 text-center">
                  <Mic2 className="h-8 w-8 text-white/30" />
                  <p className="text-white/60 text-sm leading-relaxed">{error}</p>
                </div>
              )}

              {!loading && !error && lines && lines.length > 0 && (
                <div className="relative">
                  {/* anchor so the active line sits near the vertical center */}
                  <div style={{ transform: 'translateY(-35%)' }}>
                    {lines.map((line, i) => {
                      const active = i === activeIdx;
                      return (
                        <p
                          key={i}
                          className={`whitespace-pre-wrap transition-all duration-300 ${
                            active
                              ? 'text-white font-bold text-xl leading-relaxed my-4 scale-[1.02]'
                              : 'text-white/45 text-base leading-relaxed my-2'
                          }`}
                        >
                          {line.text}
                        </p>
                      );
                    })}
                  </div>
                </div>
              )}

              {!loading && !error && lines && lines.length === 0 && (
                <div className="h-full flex flex-col items-center justify-center gap-3 text-center">
                  <Mic2 className="h-8 w-8 text-white/30" />
                  <p className="text-white/50 text-sm">No lyrics found for this track.</p>
                </div>
              )}
            </div>

            <div className="h-24 flex-shrink-0" />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
