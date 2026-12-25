package io.github.teraraa.terastack.ace;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.SystemClock;
import android.os.Bundle;
import android.webkit.WebView;
import android.widget.Button;
import android.widget.LinearLayout;
import android.webkit.WebViewClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.util.Collections;

public class MainActivity extends Activity {
    protected boolean isVendor() { return false; }
    private String pageUrl() { return ORIGIN + "/assets/index.html?role=" + (isVendor() ? "vendor" : "owner"); }
    private WebView webView;
    private long lastAlert = -10000L;
    private static final String CHANNEL = "ace-water";
    private static final String ORIGIN = "https://appassets.androidplatform.net";

    private void requestAlerts() {
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, 41);
        }
    }

    private void showWaterAlert() {
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return;
        long now = SystemClock.elapsedRealtime();
        if (now - lastAlert < 2000L) return;
        lastAlert = now;
        NotificationManager manager = getSystemService(NotificationManager.class);
        Notification.Builder builder;
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(new NotificationChannel(CHANNEL, "仮想ウォーターサーバー", NotificationManager.IMPORTANCE_DEFAULT));
            builder = new Notification.Builder(this, CHANNEL);
        } else {
            builder = new Notification.Builder(this);
        }
        PendingIntent open = PendingIntent.getActivity(this, isVendor() ? 42 : 41, new Intent(this, isVendor() ? VendorActivity.class : MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        manager.notify(isVendor() ? 42 : 41, builder.setSmallIcon(R.drawable.ic_notification)
            .setColor(getColor(R.color.terastack_green))
            .setContentTitle("Terastack ACE · 仮想水量不足")
            .setContentText("仮想ウォーターサーバーの水量が不足しています。")
            .setContentIntent(open).setAutoCancel(true).build());
    }
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        WebViewAssetLoader assets = new WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this)).build();
        webView = new WebView(this);
        WebView.setWebContentsDebuggingEnabled(false);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        webView.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                WebResourceResponse response = assets.shouldInterceptRequest(request.getUrl());
                return response != null ? response : new WebResourceResponse(
                    "text/plain", "UTF-8", 403, "Blocked", java.util.Collections.emptyMap(),
                    new java.io.ByteArrayInputStream(new byte[0]));
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !pageUrl().equals(request.getUrl().toString());
            }
        });
        // Restrict the two fixed notification commands to the bundled main-frame origin.
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(webView, "AceNotifications",
                Collections.singleton(ORIGIN), (view, message, sourceOrigin, isMainFrame, replyProxy) -> {
                    if (!isMainFrame || !"https".equals(sourceOrigin.getScheme()) ||
                        !"appassets.androidplatform.net".equals(sourceOrigin.getHost()) ||
                        (sourceOrigin.getPort() != -1 && sourceOrigin.getPort() != 443)) return;
                    String command = message.getData();
                    runOnUiThread(() -> {
                        if (isFinishing() || isDestroyed()) return;
                        if ("permission".equals(command)) requestAlerts();
                        else if ("low-water".equals(command)) showWaterAlert();
                    });
                });
        }
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        Button switchMode = new Button(this);
        switchMode.setText(isVendor() ? "所有者モードへ" : "業者モードへ");
        switchMode.setOnClickListener(v -> {
            Intent intent = new Intent(this, isVendor() ? MainActivity.class : VendorActivity.class);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
            startActivity(intent);
        });
        layout.addView(switchMode);
        layout.addView(webView, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, 0, 1));
        setContentView(layout);
        webView.loadUrl(pageUrl());
    }
    @Override protected void onDestroy() {
        if (webView != null) { webView.destroy(); webView = null; }
        super.onDestroy();
    }
}
