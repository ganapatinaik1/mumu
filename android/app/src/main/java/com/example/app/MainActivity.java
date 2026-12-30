package com.example.app;

import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppUpdatesPlugin.class);
        registerPlugin(MediaSessionPlugin.class);
        registerPlugin(NativeDataPlugin.class);
        registerPlugin(NativePlaybackPlugin.class);
        registerPlugin(PlayerUiPlugin.class);
        registerPlugin(BrowseUiPlugin.class);
        registerPlugin(YTStreamProxyPlugin.class);
        registerPlugin(YtExtractPlugin.class);
        registerPlugin(YtBrowsePlugin.class);
        super.onCreate(savedInstanceState);

        // Disable native overscroll / rubber-band effect on the WebView
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().setOverScrollMode(View.OVER_SCROLL_NEVER);
            getBridge().getWebView().getSettings().setMixedContentMode(
                    android.webkit.WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
            );
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == 44107) {
            YTStreamProxyPlugin.handleActivityResultFrom(this, requestCode, resultCode, data);
        }
    }
}
