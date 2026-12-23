package com.example.app;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.util.Log;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;

public class YTSignInActivity extends Activity {
    private static final String TAG = "YTStreamProxySignIn";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        final String signInUrl = getIntent() != null ? getIntent().getStringExtra("signInUrl") : null;
        if (signInUrl == null) {
            finish();
            return;
        }

        WebView webView = new WebView(this);
        webView.getSettings().setJavaScriptEnabled(true);
        webView.getSettings().setDomStorageEnabled(true);
        webView.getSettings().setAllowFileAccess(false);
        webView.getSettings().setJavaScriptCanOpenWindowsAutomatically(true);
        webView.setWebChromeClient(new WebChromeClient());
        setContentView(webView);

        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(webView, true);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                if (url.startsWith("mumu://") || url.startsWith("https://www.youtube.com/signin")) {
                    // keep navigating inside the webview for youtube flows
                }
                if (url.contains("accounts.google.com") && url.contains("OAuth")) {
                    // OAuth/redirect handled by normal navigation
                }
                return false;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (url.contains("m.youtube.com") || url.contains("music.youtube.com") || url.contains("youtube.com")) {
                    // Give cookies a moment to settle, then check whether we're signed in
                    view.postDelayed(() -> {
                        String cookies = YTStreamProxyPlugin.readYtCookiesForSignIn();
                        Log.i(TAG, "Sign-in check url=" + url + " hasSapisid=" + cookies.contains("SAPISID="));
                        if (cookies.contains("SAPISID=") || cookies.contains("__Secure-3PAPISID=")) {
                            Intent result = new Intent();
                            result.putExtra("cookie", cookies);
                            setResult(Activity.RESULT_OK, result);
                            finish();
                        }
                    }, 1200);
                }
            }
        });

        webView.loadUrl(signInUrl);
    }
}
