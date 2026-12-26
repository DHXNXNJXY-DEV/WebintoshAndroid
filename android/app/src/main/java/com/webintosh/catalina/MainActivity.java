package com.webintosh.catalina;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.AssetManager;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.RectF;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Message;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

public class MainActivity extends Activity {

    private static final String APP_ORIGIN = "https://appassets.androidplatform.net";
    private static final String APP_HOST = "appassets.androidplatform.net";
    private static final String OFFICE_CDN_HOST = "office-editor.ziziyi.com";
    private static final String OFFICE_CDN_PREFIX = "/v9.3.0.24-1/";
    private static final String OFFICE_WASM_HOST = "office.ziziyi.com";

    private static final int REQ_FILE_CHOOSER = 4101;
    private static final int REQ_MEDIA_PERMS = 4102;

    private FrameLayout rootLayout;
    private WebView mainWebView;
    private OccludingFrameLayout safariOverlayContainer;

    private final Map<String, WebView> safariTabs = new HashMap<>();
    private final Map<String, String> safariLastNavUrl = new HashMap<>();
    private String activeSafariTabId = "";
    private boolean safariVisible = false;

    private ValueCallback<Uri[]> pendingFileCallback;
    private PermissionRequest pendingWebPermission;
    private OnBackInvokedCallback backInvokedCallback;

    @SuppressLint({"SetJavaScriptEnabled", "ClickableViewAccessibility"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }

        rootLayout = new FrameLayout(this);
        rootLayout.setBackgroundColor(Color.BLACK);
        setContentView(rootLayout);
        applyImmersiveFullscreen();

        mainWebView = new WebView(this);
        configureWebView(mainWebView, false);
        mainWebView.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        mainWebView.setLongClickable(false);
        mainWebView.setHapticFeedbackEnabled(false);
        mainWebView.setOnLongClickListener(v -> true);
        mainWebView.setOnTouchListener((v, event) -> event.getPointerCount() > 1);
        mainWebView.setWebViewClient(new OfflineOsWebViewClient());
        mainWebView.setWebChromeClient(new MediaAwareWebChromeClient(true));
        mainWebView.addJavascriptInterface(new AndroidSafariBridge(), "AndroidSafariBridge");

        rootLayout.addView(mainWebView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        safariOverlayContainer = new OccludingFrameLayout(this);
        safariOverlayContainer.setBackgroundColor(Color.TRANSPARENT);
        safariOverlayContainer.setVisibility(View.GONE);
        rootLayout.addView(safariOverlayContainer, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            backInvokedCallback = this::handleBackNavigation;
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT,
                    backInvokedCallback
            );
        }

        mainWebView.loadUrl(APP_ORIGIN + "/index.html");
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applyImmersiveFullscreen();
        }
    }

    @SuppressWarnings("deprecation")
    private void applyImmersiveFullscreen() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            getWindow().setDecorFitsSystemWindows(false);
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                controller.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                controller.setSystemBarsBehavior(
                        WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                );
            }
        } else {
            View decor = getWindow().getDecorView();
            decor.setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_FULLSCREEN
            );
        }
    }

    @Override
    public boolean dispatchTouchEvent(MotionEvent ev) {
        // Strictly block multi-touch pinch zoom gestures across the entire app
        if (ev.getPointerCount() > 1 && ev.getActionMasked() != MotionEvent.ACTION_CANCEL) {
            return true;
        }
        return super.dispatchTouchEvent(ev);
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void configureWebView(WebView wv, boolean isSafariNativeBrowser) {
        wv.setOverScrollMode(View.OVER_SCROLL_NEVER);
        wv.setVerticalScrollBarEnabled(isSafariNativeBrowser);
        wv.setHorizontalScrollBarEnabled(false);

        WebSettings s = wv.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        s.setSupportMultipleWindows(isSafariNativeBrowser);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);

        // Strictly disable zoom controls and pinch zoom
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);

        if (isSafariNativeBrowser) {
            s.setUserAgentString(
                    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
                            + "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
            );
        }

        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(wv, true);
    }

    private static class OccludingFrameLayout extends FrameLayout {
        private final List<RectF> occludedRects = new ArrayList<>();

        OccludingFrameLayout(Context context) {
            super(context);
        }

        void setOccludedRects(List<RectF> rects) {
            occludedRects.clear();
            occludedRects.addAll(rects);
            invalidate();
        }

        private boolean isOccludedPoint(float x, float y) {
            for (int i = 0; i < occludedRects.size(); i++) {
                if (occludedRects.get(i).contains(x, y)) {
                    return true;
                }
            }
            return false;
        }

        @Override
        public boolean dispatchTouchEvent(MotionEvent ev) {
            if (ev.getActionMasked() == MotionEvent.ACTION_DOWN && isOccludedPoint(ev.getX(), ev.getY())) {
                return false;
            }
            return super.dispatchTouchEvent(ev);
        }

        @Override
        protected boolean drawChild(Canvas canvas, View child, long drawingTime) {
            if (occludedRects.isEmpty()) {
                return super.drawChild(canvas, child, drawingTime);
            }
            int save = canvas.save();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                for (int i = 0; i < occludedRects.size(); i++) {
                    canvas.clipOutRect(occludedRects.get(i));
                }
            }
            boolean result = super.drawChild(canvas, child, drawingTime);
            canvas.restoreToCount(save);
            return result;
        }
    }

    // Window dragging, resize handles, desktop/Finder marquee drag-select, and desktop icon dragging
    // are handled natively via React touch listeners; only apply CSS highlight suppression & zoom blocking here.
    private void injectAndroidTouchAndUiPatch(WebView wv) {
        String js = "(function(){\n"
                + "if(window.__webintoshAndroidPatched) return;\n"
                + "window.__webintoshAndroidPatched = true;\n"
                + "try {\n"
                + "  var style = document.createElement('style');\n"
                + "  style.id = 'webintosh-android-fixes';\n"
                + "  style.textContent = `\n"
                + "    *, *::before, *::after {\n"
                + "      -webkit-tap-highlight-color: transparent !important;\n"
                + "      -webkit-touch-callout: none !important;\n"
                + "      outline: none !important;\n"
                + "    }\n"
                + "    html, body, #root {\n"
                + "      touch-action: pan-x pan-y !important;\n"
                + "      overscroll-behavior: none !important;\n"
                + "      -webkit-user-select: none !important;\n"
                + "      user-select: none !important;\n"
                + "    }\n"
                + "    main, [data-desktop-icon-id], .mac-titlebar-active, .mac-titlebar-inactive, [data-window-drag-handle],\n"
                + "    .cursor-ew-resize, .cursor-ns-resize, .cursor-nwse-resize, .cursor-nesw-resize {\n"
                + "      touch-action: none !important;\n"
                + "    }\n"
                + "    input, textarea, [contenteditable='true'], .selectable, .selectable * {\n"
                + "      -webkit-user-select: text !important;\n"
                + "      user-select: text !important;\n"
                + "    }\n"
                + "    ::selection { background: transparent; }\n"
                + "    input::selection, textarea::selection { background: rgba(0,122,255,0.28); }\n"
                + "  `;\n"
                + "  (document.head || document.documentElement).appendChild(style);\n"
                + "} catch(e){}\n"
                + "['gesturestart','gesturechange','gestureend'].forEach(function(evt){\n"
                + "  window.addEventListener(evt, function(e){ e.preventDefault(); }, {passive:false, capture:true});\n"
                + "});\n"
                + "})();";
        wv.evaluateJavascript(js, null);
    }

    private class OfflineOsWebViewClient extends WebViewClient {
        @Override
        public void onPageFinished(WebView view, String url) {
            super.onPageFinished(view, url);
            injectAndroidTouchAndUiPatch(view);
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            String scheme = request.getUrl().getScheme();
            return !("https".equalsIgnoreCase(scheme) || "http".equalsIgnoreCase(scheme)
                    || "blob".equalsIgnoreCase(scheme) || "data".equalsIgnoreCase(scheme));
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String host = uri.getHost();
            String path = uri.getPath();
            if (host == null) return null;

            if (APP_HOST.equalsIgnoreCase(host) && path != null && path.startsWith("/api/")) {
                Map<String, String> headers = new HashMap<>();
                headers.put("Cache-Control", "no-store");
                return new WebResourceResponse(
                        "application/json",
                        "utf-8",
                        404,
                        "Offline",
                        headers,
                        new ByteArrayInputStream("{\"error\":\"offline\"}".getBytes(StandardCharsets.UTF_8))
                );
            }

            String assetRel = null;
            boolean isBrotliWasm = false;

            if (APP_HOST.equalsIgnoreCase(host)) {
                if (path == null || path.isEmpty() || "/".equals(path)) {
                    assetRel = "web/index.html";
                } else {
                    assetRel = "web/" + decodeAndCleanPath(path);
                }
                if ("web/office/x2t-3/x2t.wasm".equals(assetRel)) {
                    isBrotliWasm = true;
                }
            } else if (OFFICE_CDN_HOST.equalsIgnoreCase(host) && path != null && path.startsWith(OFFICE_CDN_PREFIX)) {
                String tail = decodeAndCleanPath(path.substring(OFFICE_CDN_PREFIX.length()));
                assetRel = "web/office/v9.3.0.24-1/" + tail;
            } else if (OFFICE_WASM_HOST.equalsIgnoreCase(host) && path != null && path.endsWith("x2t.wasm")) {
                assetRel = "web/office/x2t-3/x2t.wasm";
                isBrotliWasm = true;
            } else if ("fonts.googleapis.com".equalsIgnoreCase(host)) {
                assetRel = "web/fonts/google-fonts.css";
            }

            if (assetRel == null || assetRel.contains("..")) {
                return null;
            }

            try {
                AssetManager am = getAssets();
                InputStream is = am.open(assetRel);
                String mime = guessMimeType(assetRel);
                Map<String, String> headers = new HashMap<>();
                headers.put("Access-Control-Allow-Origin", "*");
                headers.put("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
                boolean isHtml = assetRel.endsWith(".html") || assetRel.endsWith(".htm");
                headers.put("Cache-Control", isHtml ? "no-cache" : "public, max-age=31536000, immutable");
                if (isBrotliWasm) {
                    mime = "application/wasm";
                    headers.put("Content-Encoding", "br");
                }
                return new WebResourceResponse(mime, "utf-8", 200, "OK", headers, is);
            } catch (IOException ignored) {
                if (assetRel.startsWith("web/kubeezcut/")
                        || assetRel.startsWith("web/soundscaper/")
                        || assetRel.startsWith("web/minipaint/")) {
                    Map<String, String> headers = new HashMap<>();
                    headers.put("Cache-Control", "no-store");
                    return new WebResourceResponse(
                            "text/plain",
                            "utf-8",
                            404,
                            "Not Found",
                            headers,
                            new ByteArrayInputStream("Not Found".getBytes(StandardCharsets.UTF_8))
                    );
                }
                return null;
            }
        }
    }

    private static String decodeAndCleanPath(String rawPath) {
        String p = rawPath;
        try {
            p = URLDecoder.decode(p, "UTF-8");
        } catch (Exception ignored) {
        }
        while (p.startsWith("/")) p = p.substring(1);
        return p;
    }

    private static String guessMimeType(String path) {
        String lower = path.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".html") || lower.endsWith(".htm")) return "text/html";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "application/javascript";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".gif")) return "image/gif";
        if (lower.endsWith(".ico")) return "image/x-icon";
        if (lower.endsWith(".woff2")) return "font/woff2";
        if (lower.endsWith(".woff")) return "font/woff";
        if (lower.endsWith(".ttf")) return "font/ttf";
        if (lower.endsWith(".wasm")) return "application/wasm";
        if (lower.endsWith(".ny")) return "text/plain";
        return "application/octet-stream";
    }

    private void handleWebPermissionRequest(final PermissionRequest request, final boolean allowAppOriginOnly) {
        runOnUiThread(() -> {
            Uri origin = request.getOrigin();
            String scheme = origin != null ? origin.getScheme() : "";
            String host = origin != null ? origin.getHost() : "";
            boolean isSecureOrigin = "https".equalsIgnoreCase(scheme);
            boolean isAppOrigin = isSecureOrigin && APP_HOST.equalsIgnoreCase(host);

            if (!isSecureOrigin || (allowAppOriginOnly && !isAppOrigin)) {
                request.deny();
                return;
            }

            String[] resources = request.getResources();
            if (resources == null || resources.length == 0) {
                request.deny();
                return;
            }

            boolean wantsCam = false;
            boolean wantsMic = false;
            for (String r : resources) {
                if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) wantsCam = true;
                if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) wantsMic = true;
            }

            List<String> missingAndroidPerms = new ArrayList<>();
            if (wantsCam && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                missingAndroidPerms.add(Manifest.permission.CAMERA);
            }
            if (wantsMic && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                missingAndroidPerms.add(Manifest.permission.RECORD_AUDIO);
            }

            if (!missingAndroidPerms.isEmpty()) {
                if (pendingWebPermission != null) {
                    try {
                        pendingWebPermission.deny();
                    } catch (Exception ignored) {
                    }
                }
                pendingWebPermission = request;
                requestPermissions(missingAndroidPerms.toArray(new String[0]), REQ_MEDIA_PERMS);
                return;
            }

            grantAllowedResources(request);
        });
    }

    private void grantAllowedResources(PermissionRequest request) {
        String[] requested = request.getResources();
        if (requested == null || requested.length == 0) {
            request.deny();
            return;
        }
        boolean hasCam = checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
        boolean hasMic = checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        List<String> allowed = new ArrayList<>();
        for (String r : requested) {
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) {
                if (hasCam) allowed.add(r);
            } else if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) {
                if (hasMic) allowed.add(r);
            } else if (PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID.equals(r)) {
                allowed.add(r);
            }
        }
        try {
            if (allowed.isEmpty()) {
                request.deny();
            } else {
                request.grant(allowed.toArray(new String[0]));
            }
        } catch (Exception ignored) {
        }
    }

    private class MediaAwareWebChromeClient extends WebChromeClient {
        private final boolean isMainOs;

        MediaAwareWebChromeClient(boolean isMainOs) {
            this.isMainOs = isMainOs;
        }

        @Override
        public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> filePathCallback, FileChooserParams fileChooserParams) {
            if (!isMainOs) return false;
            if (pendingFileCallback != null) {
                pendingFileCallback.onReceiveValue(null);
            }
            pendingFileCallback = filePathCallback;
            Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("*/*");
            if (fileChooserParams != null && fileChooserParams.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            }
            try {
                startActivityForResult(Intent.createChooser(intent, "Choose File"), REQ_FILE_CHOOSER);
                return true;
            } catch (Exception e) {
                pendingFileCallback = null;
                return false;
            }
        }

        @Override
        public void onPermissionRequest(final PermissionRequest request) {
            handleWebPermissionRequest(request, isMainOs);
        }

        @Override
        public void onPermissionRequestCanceled(PermissionRequest request) {
            if (pendingWebPermission == request) {
                pendingWebPermission = null;
            }
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_MEDIA_PERMS && pendingWebPermission != null) {
            PermissionRequest req = pendingWebPermission;
            pendingWebPermission = null;
            grantAllowedResources(req);
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQ_FILE_CHOOSER || pendingFileCallback == null) return;
        Uri[] results = null;
        if (resultCode == Activity.RESULT_OK && data != null) {
            ClipData clip = data.getClipData();
            if (clip != null && clip.getItemCount() > 0) {
                results = new Uri[clip.getItemCount()];
                for (int i = 0; i < clip.getItemCount(); i++) {
                    results[i] = clip.getItemAt(i).getUri();
                }
            } else if (data.getData() != null) {
                results = new Uri[]{data.getData()};
            }
        }
        pendingFileCallback.onReceiveValue(results);
        pendingFileCallback = null;
    }

    @SuppressLint("ClickableViewAccessibility")
    private WebView getOrCreateSafariTab(final String tabId) {
        WebView existing = safariTabs.get(tabId);
        if (existing != null) return existing;

        final WebView tabWv = new WebView(this);
        configureWebView(tabWv, true);
        tabWv.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        tabWv.setBackgroundColor(Color.WHITE);
        tabWv.setOnTouchListener((v, event) -> event.getPointerCount() > 1);

        tabWv.setWebViewClient(new WebViewClient() {
            private void injectNoZoomNoHighlight(WebView w) {
                w.evaluateJavascript(
                        "(function(){try{"
                                + "var s=document.getElementById('wb-saf-css')||document.createElement('style');"
                                + "s.id='wb-saf-css';s.textContent='*,*::before,*::after{-webkit-tap-highlight-color:transparent!important;-webkit-touch-callout:none!important;}html,body{touch-action:pan-x pan-y!important;}';"
                                + "(document.head||document.documentElement).appendChild(s);"
                                + "}catch(e){}})();",
                        null
                );
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String u = request.getUrl().toString();
                return !(u.startsWith("http://") || u.startsWith("https://"));
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                notifySafariTabState(tabId, view, url, view.getTitle());
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                injectNoZoomNoHighlight(view);
                notifySafariTabState(tabId, view, url, view.getTitle());
            }

            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                notifySafariTabState(tabId, view, url, view.getTitle());
            }
        });

        tabWv.setWebChromeClient(new MediaAwareWebChromeClient(false) {
            @Override
            public void onReceivedTitle(WebView view, String title) {
                notifySafariTabState(tabId, view, view.getUrl(), title);
            }

            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
                WebView.HitTestResult res = view.getHitTestResult();
                if (res != null && res.getExtra() != null) {
                    String extra = res.getExtra();
                    if (extra.startsWith("http://") || extra.startsWith("https://")) {
                        view.loadUrl(extra);
                    }
                }
                return false;
            }
        });

        safariTabs.put(tabId, tabWv);
        safariOverlayContainer.addView(tabWv, new FrameLayout.LayoutParams(1, 1));
        return tabWv;
    }

    private void notifySafariTabState(String tabId, WebView wv, String url, String title) {
        if (url == null || !(url.startsWith("http://") || url.startsWith("https://"))) return;
        final String jsCall = "window.__onAndroidSafariPageChange && window.__onAndroidSafariPageChange("
                + JSONObject.quote(tabId) + ","
                + JSONObject.quote(url) + ","
                + JSONObject.quote(title != null ? title : "") + ","
                + (wv.canGoBack() ? "true" : "false") + ","
                + (wv.canGoForward() ? "true" : "false")
                + ");";
        mainWebView.post(() -> mainWebView.evaluateJavascript(jsCall, null));
    }

    private class AndroidSafariBridge {
        @JavascriptInterface
        public void sync(final String payloadJson) {
            runOnUiThread(() -> {
                try {
                    JSONObject obj = new JSONObject(payloadJson);
                    boolean visible = obj.optBoolean("visible", false);
                    String activeId = obj.optString("activeTabId", "");
                    String url = obj.optString("url", "");
                    JSONArray tabIdsArr = obj.optJSONArray("tabIds");
                    JSONObject rect = obj.optJSONObject("rect");
                    JSONArray occludedArr = obj.optJSONArray("occluded");

                    Set<String> keepIds = new HashSet<>();
                    if (tabIdsArr != null) {
                        for (int i = 0; i < tabIdsArr.length(); i++) {
                            keepIds.add(tabIdsArr.getString(i));
                        }
                    }

                    Iterator<Map.Entry<String, WebView>> it = safariTabs.entrySet().iterator();
                    while (it.hasNext()) {
                        Map.Entry<String, WebView> entry = it.next();
                        if (!keepIds.contains(entry.getKey())) {
                            WebView dead = entry.getValue();
                            safariOverlayContainer.removeView(dead);
                            dead.destroy();
                            safariLastNavUrl.remove(entry.getKey());
                            it.remove();
                        }
                    }

                    activeSafariTabId = activeId;
                    safariVisible = visible;

                    if (!visible || activeId.isEmpty() || rect == null) {
                        safariOverlayContainer.setOccludedRects(new ArrayList<>());
                        safariOverlayContainer.setVisibility(View.GONE);
                        return;
                    }

                    int cw = rootLayout.getWidth();
                    int ch = rootLayout.getHeight();
                    if (cw <= 0 || ch <= 0) return;

                    int left = (int) Math.round(rect.optDouble("left", 0) * cw);
                    int top = (int) Math.round(rect.optDouble("top", 0) * ch);
                    int right = (int) Math.round(rect.optDouble("right", 0) * cw);
                    int bottom = (int) Math.round(rect.optDouble("bottom", 0) * ch);
                    int width = Math.max(1, right - left);
                    int height = Math.max(1, bottom - top);

                    List<RectF> occRects = new ArrayList<>();
                    if (occludedArr != null) {
                        for (int i = 0; i < occludedArr.length(); i++) {
                            JSONArray box = occludedArr.optJSONArray(i);
                            if (box != null && box.length() == 4) {
                                occRects.add(new RectF(
                                        (float) (box.optDouble(0, 0) * cw),
                                        (float) (box.optDouble(1, 0) * ch),
                                        (float) (box.optDouble(2, 0) * cw),
                                        (float) (box.optDouble(3, 0) * ch)
                                ));
                            }
                        }
                    }
                    safariOverlayContainer.setOccludedRects(occRects);

                    WebView activeWv = getOrCreateSafariTab(activeId);
                    if ((url.startsWith("http://") || url.startsWith("https://"))
                            && !url.equals(safariLastNavUrl.get(activeId))
                            && (activeWv.getUrl() == null || !activeWv.getUrl().equals(url))) {
                        safariLastNavUrl.put(activeId, url);
                        activeWv.loadUrl(url);
                    }

                    for (Map.Entry<String, WebView> entry : safariTabs.entrySet()) {
                        WebView w = entry.getValue();
                        if (entry.getKey().equals(activeId)) {
                            FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) w.getLayoutParams();
                            if (lp.leftMargin != left || lp.topMargin != top || lp.width != width || lp.height != height) {
                                lp.leftMargin = left;
                                lp.topMargin = top;
                                lp.width = width;
                                lp.height = height;
                                w.setLayoutParams(lp);
                            }
                            if (w.getVisibility() != View.VISIBLE) {
                                w.setVisibility(View.VISIBLE);
                            }
                        } else if (w.getVisibility() != View.GONE) {
                            w.setVisibility(View.GONE);
                        }
                    }

                    if (safariOverlayContainer.getVisibility() != View.VISIBLE) {
                        safariOverlayContainer.setVisibility(View.VISIBLE);
                    }
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public void navigate(final String tabId, final String url) {
            if (tabId == null || url == null) return;
            runOnUiThread(() -> {
                if (!(url.startsWith("http://") || url.startsWith("https://"))) return;
                WebView wv = getOrCreateSafariTab(tabId);
                String prev = safariLastNavUrl.get(tabId);
                if (!url.equals(prev) && (wv.getUrl() == null || !wv.getUrl().equals(url))) {
                    safariLastNavUrl.put(tabId, url);
                    wv.loadUrl(url);
                }
            });
        }

        @JavascriptInterface
        public void goBack(final String tabId) {
            runOnUiThread(() -> {
                WebView wv = safariTabs.get(tabId);
                if (wv != null && wv.canGoBack()) wv.goBack();
            });
        }

        @JavascriptInterface
        public void goForward(final String tabId) {
            runOnUiThread(() -> {
                WebView wv = safariTabs.get(tabId);
                if (wv != null && wv.canGoForward()) wv.goForward();
            });
        }

        @JavascriptInterface
        public void reload(final String tabId) {
            runOnUiThread(() -> {
                WebView wv = safariTabs.get(tabId);
                if (wv != null) wv.reload();
            });
        }

        @JavascriptInterface
        public void closeTab(final String tabId) {
            runOnUiThread(() -> {
                WebView dead = safariTabs.remove(tabId);
                safariLastNavUrl.remove(tabId);
                if (dead != null) {
                    safariOverlayContainer.removeView(dead);
                    dead.destroy();
                }
            });
        }

        @JavascriptInterface
        public void destroyAll() {
            runOnUiThread(() -> {
                for (WebView wv : safariTabs.values()) {
                    safariOverlayContainer.removeView(wv);
                    wv.destroy();
                }
                safariTabs.clear();
                safariLastNavUrl.clear();
                safariOverlayContainer.setOccludedRects(new ArrayList<>());
                safariOverlayContainer.setVisibility(View.GONE);
            });
        }
    }

    private void handleBackNavigation() {
        if (safariVisible && !activeSafariTabId.isEmpty()) {
            WebView active = safariTabs.get(activeSafariTabId);
            if (active != null && active.canGoBack()) {
                active.goBack();
                return;
            }
        }
        if (mainWebView != null && mainWebView.canGoBack()) {
            mainWebView.goBack();
            return;
        }
        finish();
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            handleBackNavigation();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && backInvokedCallback != null) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(backInvokedCallback);
        }
        if (pendingWebPermission != null) {
            try {
                pendingWebPermission.deny();
            } catch (Exception ignored) {
            }
            pendingWebPermission = null;
        }
        for (WebView wv : safariTabs.values()) {
            wv.destroy();
        }
        safariTabs.clear();
        if (mainWebView != null) {
            mainWebView.destroy();
        }
        super.onDestroy();
    }
}
