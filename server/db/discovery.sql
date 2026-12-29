CREATE TABLE IF NOT EXISTS public.discovery_history (
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  video_id text NOT NULL,
  artist text NOT NULL,
  plays integer NOT NULL DEFAULT 1,
  last_play timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id, video_id)
);
CREATE INDEX IF NOT EXISTS discovery_recent ON public.discovery_history(user_id, last_play DESC);
