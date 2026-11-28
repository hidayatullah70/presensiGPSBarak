package com.barak.presensi;

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.webkit.CookieManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import java.util.ArrayList;
import java.util.List;

public class MainActivity extends BridgeActivity {
    private static final int REQ_PERMISSIONS = 2807;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private int checkCount = 0;
    private SecurityGuard securityGuard;
    private boolean bridgeRegistered = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        securityGuard = new SecurityGuard(this);
        setupWebView();
        requestMissingPermissions();
    }

    private void requestMissingPermissions() {
        String[] needed = {
            Manifest.permission.ACCESS_FINE_LOCATION,
            Manifest.permission.ACCESS_COARSE_LOCATION,
            Manifest.permission.CAMERA
        };
        List<String> ask = new ArrayList<>();
        for (String p : needed) {
            if (ContextCompat.checkSelfPermission(this, p) != PackageManager.PERMISSION_GRANTED) ask.add(p);
        }
        if (!ask.isEmpty()) {
            ActivityCompat.requestPermissions(this, ask.toArray(new String[0]), REQ_PERMISSIONS);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_PERMISSIONS && securityGuard != null) {
            securityGuard.startLocationUpdates();
        }
    }

    private void setupWebView() {
        try {
            if (getBridge() != null) {
                WebView webView = getBridge().getWebView();
                if (webView != null) {
                    WebSettings settings = webView.getSettings();
                    settings.setJavaScriptEnabled(true);
                    settings.setDomStorageEnabled(true);
                    settings.setDatabaseEnabled(true);
                    settings.setMediaPlaybackRequiresUserGesture(false);
                    CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);
                    if (!bridgeRegistered && securityGuard != null) {
                        webView.addJavascriptInterface(securityGuard, "BarakSecurity");
                        bridgeRegistered = true;
                    }
                }
            }
        } catch (Exception ignored) {}
    }

    private final Runnable hideBannerRunnable = new Runnable() {
        @Override
        public void run() {
            try {
                if (getBridge() != null) {
                    WebView webView = getBridge().getWebView();
                    if (webView != null) {
                        // Sembunyikan HANYA baris peringatan di paling atas, jangan sembunyikan seluruh table karena iframe aplikasi ada di baris kedua table tersebut
                        String js = "(function() {" +
                                "var w = document.getElementById('warning');" +
                                "if (w) w.style.setProperty('display', 'none', 'important');" +
                                "var st = document.getElementById('hide-gas-banner-css');" +
                                "if (!st && document.head) {" +
                                "  st = document.createElement('style');" +
                                "  st.id = 'hide-gas-banner-css';" +
                                "  st.innerHTML = '#warning, .warning-bar, #warning-bar-table > tbody > tr:first-child, #warning-bar-table > tr:first-child { display: none !important; height: 0 !important; max-height: 0 !important; overflow: hidden !important; }';" +
                                "  document.head.appendChild(st);" +
                                "}" +
                                "})()";
                        webView.evaluateJavascript(js, null);
                    }
                }
            } catch (Exception ignored) {}

            checkCount++;
            if (checkCount < 20) {
                handler.postDelayed(this, 500);
            }
        }
    };

    @Override
    public void onResume() {
        super.onResume();
        setupWebView();
        if (securityGuard != null) securityGuard.startLocationUpdates();
        checkCount = 0;
        handler.post(hideBannerRunnable);
    }

    @Override
    public void onPause() {
        super.onPause();
        if (securityGuard != null) securityGuard.stopLocationUpdates();
        handler.removeCallbacks(hideBannerRunnable);
    }
}
