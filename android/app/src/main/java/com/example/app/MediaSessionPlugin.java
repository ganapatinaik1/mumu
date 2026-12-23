package com.example.app;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Build;
import android.os.Bundle;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.core.app.ActivityCompat;
import androidx.media.app.NotificationCompat.MediaStyle;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.net.URL;
import java.net.HttpURLConnection;

@CapacitorPlugin(name = "MediaSession")
public class MediaSessionPlugin extends Plugin {

    private boolean isActive = false;
    private static volatile boolean appForeground = false;
    private String currentTitle = "";
    private String currentArtist = "";
    private String currentAlbum = "";
    private String currentArtworkUrl = "";
    private long currentDuration = 0;
    private Bitmap currentArtwork;
    private String currentState = "stopped";
    private long currentPosition = 0;

    private static final String CHANNEL_ID = "mumu_media_channel";
    private static final int NOTIFICATION_ID_INT = 101;
    private static final String ACTION_UPDATE_NOTIFICATION = "com.example.app.UPDATE_NOTIFICATION";
    private static final String ACTION_STOP_FOREGROUND = "com.example.app.STOP_FOREGROUND";

    @Override
    public void load() {
        createMediaSession();
        requestNotificationPermission();
    }

    private void requestNotificationPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(getContext(), Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(getActivity(),
                new String[] { Manifest.permission.POST_NOTIFICATIONS }, 101);
        }
    }

    private void createMediaSession() {
        MediaSessionService.setMediaControlListener((action, position) -> {
            JSObject data = createActionData(action);
            if ("seek".equals(action)) data.put("position", position / 1000.0);
            fireEvent("mediaButton", data);
        });
    }

    private JSObject createActionData(String action) {
        JSObject data = new JSObject();
        data.put("action", action);
        return data;
    }

    @PluginMethod
    public void updateMetadata(PluginCall call) {
        currentTitle = call.getString("title", "");
        currentArtist = call.getString("artist", "");
        currentAlbum = call.getString("album", "");
        currentArtworkUrl = call.getString("artworkUrl", "");
        currentDuration = (long) (call.getDouble("duration", 0.0) * 1000);

        currentArtwork = null;
        MediaSessionService.setArtwork(null);
        if (currentArtworkUrl != null && !currentArtworkUrl.isEmpty()) {
            loadArtworkAsync(currentArtworkUrl);
        } else if (isActive) {
            sendUpdateNotificationIntent();
        }

        if (isActive) {
            sendUpdateNotificationIntent();
        }

        call.resolve();
    }

    private void loadArtworkAsync(String url) {
        new Thread(() -> {
            try {
                URL imageUrl = new URL(url);
                HttpURLConnection connection = (HttpURLConnection) imageUrl.openConnection();
                connection.setDoInput(true);
                connection.connect();
                java.io.InputStream input = connection.getInputStream();
                Bitmap bitmap = BitmapFactory.decodeStream(input);
                if (bitmap != null) {
                    currentArtwork = bitmap;
                    MediaSessionService.setArtwork(bitmap);
                    if (isActive) {
                        getActivity().runOnUiThread(() -> sendUpdateNotificationIntent());
                    }
                }
            } catch (Exception e) {
                if (isActive) getActivity().runOnUiThread(() -> sendUpdateNotificationIntent());
            }
        }).start();
    }

    @PluginMethod
    public void updatePlaybackState(PluginCall call) {
        String state = call.getString("state", "stopped");
        double position = call.getDouble("position", 0.0);
        Double duration = call.getDouble("duration");
        if (duration != null && duration > 0) currentDuration = (long) (duration * 1000);
        updatePlaybackState(state, (long) (position * 1000));
        call.resolve();
    }

    private void updatePlaybackState(String state, long position) {
        currentState = state;
        currentPosition = position;
        isActive = !"stopped".equals(state);

        if (isActive) {
            startForegroundService();
            sendUpdateNotificationIntent();
        } else {
            stopForegroundService();
        }
    }

    @PluginMethod
    public void play(PluginCall call) {
        updatePlaybackState("playing", currentPosition);
        call.resolve();
    }

    @PluginMethod
    public void pause(PluginCall call) {
        updatePlaybackState("paused", currentPosition);
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        updatePlaybackState("stopped", 0);
        call.resolve();
    }

    @PluginMethod
    public void seekTo(PluginCall call) {
        double position = call.getDouble("position", 0.0);
        updatePlaybackState(currentState, (long) (position * 1000));
        call.resolve();
    }

    private void startForegroundService() {
        // Android 14+ forbids starting a foreground service from the background.
        // When the app isn't visible, do a plain (background-limited) start and
        // swallow failures so the plugin callback never crashes the bridge.
        if (!appForeground) {
            try {
                Intent si = new Intent(getContext(), MediaSessionService.class);
                si.setAction(ACTION_UPDATE_NOTIFICATION);
                si.putExtra("state", currentState);
                getContext().startService(si);
            } catch (Throwable t) {
                android.util.Log.w("MediaSessionPlugin", "Background FGS start blocked: " + t.getMessage());
            }
            return;
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                android.app.NotificationChannel channel = new android.app.NotificationChannel(
                    CHANNEL_ID,
                    getContext().getString(R.string.media_playback_channel),
                    android.app.NotificationManager.IMPORTANCE_LOW
                );
                channel.setDescription("Shows playback controls and current song info");
                android.app.NotificationManager manager = getContext().getSystemService(android.app.NotificationManager.class);
                if (manager != null) {
                    manager.createNotificationChannel(channel);
                }
            }

            Intent serviceIntent = new Intent(getContext(), MediaSessionService.class);
            serviceIntent.setAction(ACTION_UPDATE_NOTIFICATION);
            serviceIntent.putExtra("title", currentTitle);
            serviceIntent.putExtra("artist", currentArtist);
            serviceIntent.putExtra("album", currentAlbum);
            serviceIntent.putExtra("duration", currentDuration);
            serviceIntent.putExtra("position", currentPosition);
            serviceIntent.putExtra("state", currentState);
            serviceIntent.putExtra("isPlaying", true);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContextCompat.startForegroundService(getContext(), serviceIntent);
            } else {
                getContext().startService(serviceIntent);
            }
        } catch (Throwable t) {
            android.util.Log.w("MediaSessionPlugin", "FGS start failed: " + t.getMessage());
        }
    }

    private void sendUpdateNotificationIntent() {
        try {
            Intent serviceIntent = new Intent(getContext(), MediaSessionService.class);
            serviceIntent.setAction(ACTION_UPDATE_NOTIFICATION);
            serviceIntent.putExtra("title", currentTitle);
            serviceIntent.putExtra("artist", currentArtist);
            serviceIntent.putExtra("album", currentAlbum);
            serviceIntent.putExtra("duration", currentDuration);
            serviceIntent.putExtra("position", currentPosition);
            serviceIntent.putExtra("state", currentState);
            getContext().startService(serviceIntent);
        } catch (Throwable t) {
            android.util.Log.w("MediaSessionPlugin", "update notification start failed: " + t.getMessage());
        }
    }

    private void stopForegroundService() {
        try {
            Intent serviceIntent = new Intent(getContext(), MediaSessionService.class);
            serviceIntent.setAction(ACTION_STOP_FOREGROUND);
            getContext().startService(serviceIntent);
        } catch (Throwable t) {
            android.util.Log.w("MediaSessionPlugin", "stop foreground failed: " + t.getMessage());
        }
    }

    @Override
    protected void handleOnPause() {
        appForeground = false;
        super.handleOnPause();
        if (!"playing".equals(currentState)) {
            stopForegroundService();
        }
    }

    @Override
    protected void handleOnResume() {
        appForeground = true;
        super.handleOnResume();
        if (isActive && "playing".equals(currentState)) {
            sendUpdateNotificationIntent();
        }
    }

    @Override
    protected void handleOnDestroy() {
        MediaSessionService.setMediaControlListener(null);
        stopForegroundService();
        super.handleOnDestroy();
    }

    private void fireEvent(String eventName, JSObject data) {
        notifyListeners(eventName, data, false);
    }
}
