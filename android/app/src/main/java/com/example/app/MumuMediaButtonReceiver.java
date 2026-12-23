package com.example.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.view.KeyEvent;
import android.support.v4.media.session.MediaSessionCompat;

public class MumuMediaButtonReceiver extends BroadcastReceiver {
    private static MediaSessionCompat mediaSession;

    public static void setMediaSession(MediaSessionCompat session) {
        mediaSession = session;
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (Intent.ACTION_MEDIA_BUTTON.equals(intent.getAction())) {
            KeyEvent event = intent.getParcelableExtra(Intent.EXTRA_KEY_EVENT);
            if (event != null && event.getAction() == KeyEvent.ACTION_DOWN) {
                if (mediaSession != null) {
                    androidx.media.session.MediaButtonReceiver.handleIntent(mediaSession, intent);
                }
            }
        }
    }
}
