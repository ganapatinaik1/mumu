package com.example.app;

import android.app.Notification;
import android.app.PendingIntent;
import android.content.Intent;
import android.graphics.Bitmap;
import android.os.IBinder;
import android.os.PowerManager;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.media.app.NotificationCompat.MediaStyle;
import androidx.media.session.MediaButtonReceiver;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;

public class MediaSessionService extends android.app.Service {
    public interface MediaControlListener { void onMediaControl(String action, long position); }

    private static MediaSessionCompat mediaSession;
    private static MediaControlListener mediaControlListener;
    private static Bitmap currentArtwork;
    private PowerManager.WakeLock wakeLock;
    private static final String CHANNEL_ID = "mumu_media_channel";
    private static final int NOTIFICATION_ID_INT = 101;
    private static final String ACTION_UPDATE_NOTIFICATION = "com.example.app.UPDATE_NOTIFICATION";
    private static final String ACTION_STOP_FOREGROUND = "com.example.app.STOP_FOREGROUND";

    public static void setMediaControlListener(MediaControlListener listener) { mediaControlListener = listener; }
    public static MediaSessionCompat getMediaSession() { return mediaSession; }
    public static void setArtwork(Bitmap artwork) { currentArtwork = artwork; }

    @Override public void onCreate() {
        super.onCreate();
        createNotificationChannel();
        mediaSession = new MediaSessionCompat(this, "mumu_media_session");
        mediaSession.setFlags(MediaSessionCompat.FLAG_HANDLES_MEDIA_BUTTONS | MediaSessionCompat.FLAG_HANDLES_TRANSPORT_CONTROLS);
        mediaSession.setCallback(new MediaSessionCompat.Callback() {
            @Override public void onPlay() { dispatch("play", 0); }
            @Override public void onPause() { dispatch("pause", 0); }
            @Override public void onStop() { dispatch("stop", 0); }
            @Override public void onSkipToNext() { dispatch("next", 0); }
            @Override public void onSkipToPrevious() { dispatch("previous", 0); }
            @Override public void onSeekTo(long position) { dispatch("seek", position); }
        });
        MumuMediaButtonReceiver.setMediaSession(mediaSession);
    }

    private void dispatch(String action, long position) {
        if (mediaControlListener != null) mediaControlListener.onMediaControl(action, position);
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) return START_NOT_STICKY;
        if (ACTION_STOP_FOREGROUND.equals(intent.getAction())) {
            stopForeground(true);
            NotificationManagerCompat.from(this).cancel(NOTIFICATION_ID_INT);
            if (mediaSession != null) mediaSession.setActive(false);
            stopSelf();
            return START_NOT_STICKY;
        }
        if (ACTION_UPDATE_NOTIFICATION.equals(intent.getAction())) {
            String title = intent.getStringExtra("title");
            String artist = intent.getStringExtra("artist");
            String album = intent.getStringExtra("album");
            Bitmap artwork = currentArtwork;
            long duration = intent.getLongExtra("duration", 0);
            long position = intent.getLongExtra("position", 0);
            String state = intent.getStringExtra("state");
            boolean isPlaying = "playing".equals(state);
            int stateValue = "paused".equals(state) ? PlaybackStateCompat.STATE_PAUSED :
                "buffering".equals(state) ? PlaybackStateCompat.STATE_BUFFERING :
                isPlaying ? PlaybackStateCompat.STATE_PLAYING : PlaybackStateCompat.STATE_STOPPED;
            mediaSession.setMetadata(new MediaMetadataCompat.Builder()
                .putString(MediaMetadataCompat.METADATA_KEY_TITLE, title)
                .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, artist)
                .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, album)
                .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, duration)
                .putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, artwork)
                .build());
            mediaSession.setPlaybackState(new PlaybackStateCompat.Builder().setState(stateValue, position, isPlaying ? 1f : 0f)
                .setActions(PlaybackStateCompat.ACTION_PLAY | PlaybackStateCompat.ACTION_PAUSE |
                    PlaybackStateCompat.ACTION_PLAY_PAUSE | PlaybackStateCompat.ACTION_STOP |
                    PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS | PlaybackStateCompat.ACTION_SKIP_TO_NEXT |
                    PlaybackStateCompat.ACTION_SEEK_TO).build());
            boolean active = stateValue != PlaybackStateCompat.STATE_STOPPED;
            mediaSession.setActive(active);
            updateWakeLock(isPlaying);
            if (isPlaying) {
                try { startForeground(NOTIFICATION_ID_INT,
                    buildNotification(title, artist, album, artwork, duration, position, true)); }
                catch (IllegalStateException blocked) {
                    updateWakeLock(false);
                    stopSelf();
                }
            } else {
                stopForeground(false);
                if (stateValue == PlaybackStateCompat.STATE_STOPPED) {
                    stopForeground(true);
                    NotificationManagerCompat.from(this).cancel(NOTIFICATION_ID_INT);
                    stopSelf();
                } else {
                    NotificationManagerCompat.from(this).notify(NOTIFICATION_ID_INT,
                        buildNotification(title, artist, album, artwork, duration, position, false));
                }
            }
        }
        return START_NOT_STICKY;
    }

    private Notification buildNotification(String title, String artist, String album, Bitmap artwork,
                                           long duration, long position, boolean isPlaying) {
        PendingIntent contentIntent = PendingIntent.getActivity(this, 0,
            new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle(title).setContentText(artist).setSubText(album).setSmallIcon(android.R.drawable.ic_media_play)
            .setLargeIcon(artwork).setContentIntent(contentIntent).setOngoing(isPlaying)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC).setCategory(NotificationCompat.CATEGORY_TRANSPORT)
            .setStyle(new MediaStyle().setMediaSession(mediaSession.getSessionToken()).setShowActionsInCompactView(0, 1, 2))
            .addAction(android.R.drawable.ic_media_previous, "Previous", MediaButtonReceiver.buildMediaButtonPendingIntent(this, PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS))
            .addAction(isPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                isPlaying ? "Pause" : "Play", MediaButtonReceiver.buildMediaButtonPendingIntent(this,
                    isPlaying ? PlaybackStateCompat.ACTION_PAUSE : PlaybackStateCompat.ACTION_PLAY))
            .addAction(android.R.drawable.ic_media_next, "Next", MediaButtonReceiver.buildMediaButtonPendingIntent(this, PlaybackStateCompat.ACTION_SKIP_TO_NEXT));
        if (duration > 0) {
            builder.setProgress((int) Math.min(Integer.MAX_VALUE, duration),
                (int) Math.min(duration, Math.max(0, position)), false);
        }
        return builder.build();
    }

    private void createNotificationChannel() {
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
            android.app.NotificationChannel channel = new android.app.NotificationChannel(CHANNEL_ID,
                getString(R.string.media_playback_channel), android.app.NotificationManager.IMPORTANCE_LOW);
            getSystemService(android.app.NotificationManager.class).createNotificationChannel(channel);
        }
    }

    private void updateWakeLock(boolean playing) {
        if (playing && wakeLock == null) {
            PowerManager powerManager = getSystemService(PowerManager.class);
            if (powerManager != null) {
                wakeLock = powerManager.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "mumu:Playback");
                wakeLock.setReferenceCounted(false);
                wakeLock.acquire();
            }
        } else if (!playing && wakeLock != null && wakeLock.isHeld()) {
            wakeLock.release();
            wakeLock = null;
        }
    }

    @Override public void onDestroy() {
        updateWakeLock(false);
        if (mediaSession != null) { mediaSession.release(); mediaSession = null; }
        currentArtwork = null;
        MumuMediaButtonReceiver.setMediaSession(null);
        NotificationManagerCompat.from(this).cancel(NOTIFICATION_ID_INT);
        super.onDestroy();
    }
    @Override public IBinder onBind(Intent intent) { return null; }
}
