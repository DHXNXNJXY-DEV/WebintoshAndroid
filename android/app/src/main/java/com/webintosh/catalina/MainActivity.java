package com.webintosh.catalina;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.AssetManager;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Message;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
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

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.IOException;
import java.io.InputStream;
import java.net.URLDecoder;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

public class MainActivity extends Activity {

    private static final String APP_ORIGIN = "https://appassets.androidplatform.net";
    private static final String OFFICE_CDN_HOST = "office-editor.ziziyi.com";
    private static final String OFFICE_CDN_PREFIX = "/v9.3.0.24-1/";
    private static final String OFFICE_WASM_HOST = "office.ziziyi.com";
    private static final int REQ_FILE_CHOOSER = 4101;
    private static final int REQ_MEDIA_PERMS = 4102;

    private FrameLayout rootLayout;
    private WebView mainWebView;
    private FrameLayout safariOverlayContainer;

    private final Map<String, WebView> safariTabs = new HashMap<>();
    private final Map<String, String> safariLastNavUrl = new HashSetMapWrapper().map;
    private String activeSafariTabId = "";
    private boolean safariVisible = false;

    private ValueCallback<Uri[]> pendingFileCallback;
    private PermissionRequest pendingWebPermission;

    private static class HashSetMapWrapper {
        final Map<String, String> map = new HashMap<>();
    }

    @SuppressLint({"SetJavaScriptEnabled", "ClickableViewAccessibility"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        applyImmersiveFullscreen();

        rootLayout = new FrameLayout(this);
        rootLayout.setBackgroundColor(Color.BLACK);
        setContentView(rootLayout);

        mainWebView = new WebView(this);
        configureCommonWebView(mainWebView, false);
        mainWebView.setLongClickable(false);
        mainWebView.setHapticFeedbackEnabled(false);
        mainWebView.setOnLongClickListener(v -> true);

        // Disable multi-finger zoom gestures at native View level
        mainWebView.setOnTouchListener((v, event) -> event.getPointerCount() > 1);

        mainWebView.setWebViewClient(new OfflineOsWebViewClient());
        mainWebView.setWebChromeClient(new OsWebChromeClient());
        mainWebView.addJavascriptInterface(new AndroidSafariBridge(), "AndroidSafariBridge");

        rootLayout.addView(mainWebView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        safariOverlayContainer = new FrameLayout(this);
        safariOverlayContainer.setBackgroundColor(Color.TRANSPARENT);
        safariOverlayContainer.setVisibility(View.GONE);
        rootLayout.addView(safariOverlayContainer, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        mainWebView.loadUrl(APP_ORIGIN + "/index.html");
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applyImmersiveFullscreen();
        }
    }

    private void applyImmersiveFullscreen() {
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

    @Override
    public boolean dispatchTouchEvent(MotionEvent ev) {
        // Enforce "No zoom gestures in android version" across the app
        if (ev.getPointerCount() > 1 && ev.getActionMasked() != MotionEvent.ACTION_CANCEL) {
            return true;
        }
        return super.dispatchTouchEvent(ev);
    }

    @SuppressLint({"SetJavaScriptEnabled", "ClickableViewAccessibility"})
    private void configureCommonWebView(WebView wv, boolean isSafariNativeBrowser) {
        wv.setOverScrollMode(View.OVER_SCROLL_NEVER);
        wv.setVerticalScrollBarEnabled(isSafariNativeBrowser);
        wv.setHorizontalScrollBarEnabled(false);

        WebSettings s = wv.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        s.setSupportMultipleWindows(isSafariNativeBrowser);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);

        // Strictly disable zoom controls & pinch zoom
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);

        if (isSafariNativeBrowser) {
            s.setCacheMode(WebSettings.LOAD_DEFAULT);
            // Authentic desktop macOS Chrome UA so websites render desktop versions cleanly inside Safari
            s.setUserAgentString(
                    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
                            + "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
            );
        } else {
            s.setCacheMode(WebSettings.LOAD_DEFAULT);
        }

        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(wv, true);
    }

    // Injects: (1) zero Android tap highlights, (2) zero zoom gestures, (3) touch->mouse drag select & window drag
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
                + "\n"
                + "// Block browser-level zoom gestures\n"
                + "['gesturestart','gesturechange','gestureend'].forEach(function(evt){\n"
                + "  window.addEventListener(evt, function(e){ e.preventDefault(); }, {passive:false, capture:true});\n"
                + "});\n"
                + "\n"
                + "function dispatchMouse(target, type, cx, cy, detail){\n"
                + "  if(!target) return;\n"
                + "  var ev = new MouseEvent(type, {\n"
                + "    bubbles: true, cancelable: true, view: window,\n"
                + "    button: 0, buttons: (type === 'mouseup' || type === 'click' || type === 'dblclick') ? 0 : 1,\n"
                + "    clientX: cx, clientY: cy, detail: detail || 1\n"
                + "  });\n"
                + "  target.dispatchEvent(ev);\n"
                + "}\n"
                + "\n"
                + "var active = null;\n"
                + "var lastTapTime = 0, lastTapTarget = null, lastTapX = 0, lastTapY = 0;\n"
                + "\n"
                + "function classifyTouchTarget(el){\n"
                + "  if(!el || !(el instanceof Element)) return null;\n"
                + "  if(el.closest('input, textarea, select, [contenteditable=\"true\"]')) return null;\n"
                + "  // Resize handles\n"
                + "  if(el.closest('.cursor-ew-resize, .cursor-ns-resize, .cursor-nwse-resize, .cursor-nesw-resize')) return 'resize';\n"
                + "  // Window drag titlebars & overlay drag handles (but not buttons inside them)\n"
                + "  if(!el.closest('button, a, label')) {\n"
                + "    if(el.closest('.mac-titlebar-active, .mac-titlebar-inactive, [data-window-drag-handle]')) return 'window-drag';\n"
                + "  }\n"
                + "  // Desktop icons: drag or tap/double-tap\n"
                + "  if(el.closest('[data-desktop-icon-id]')) return 'desktop-icon';\n"
                + "  // Empty desktop canvas -> drag select marquee\n"
                + "  if(el.closest('main') && !el.closest('.desktop-icon, .mac-window-frame, .mac-dock, .mac-menubar, .downloads-stack-popover, [role=\"dialog\"]')) {\n"
                + "    return 'desktop-marquee';\n"
                + "  }\n"
                + "  // Finder empty canvas -> drag select marquee\n"
                + "  var win = el.closest('.mac-window-frame');\n"
                + "  if(win && !el.closest('[data-finder-item-id], button, a, label, canvas, video, pre, code')) {\n"
                + "    var sc = el.closest('.mac-scrollbar');\n"
                + "    if(sc && win.querySelector('[data-finder-item-id]')) return 'finder-marquee';\n"
                + "  }\n"
                + "  return null;\n"
                + "}\n"
                + "\n"
                + "document.addEventListener('touchstart', function(e){\n"
                + "  if(e.touches.length > 1){ active = null; e.preventDefault(); return; }\n"
                + "  var t = e.touches[0];\n"
                + "  var rawTarget = e.target;\n"
                + "  var kind = classifyTouchTarget(rawTarget);\n"
                + "  if(!kind) { active = null; return; }\n"
                + "  active = {\n"
                + "    id: t.identifier, kind: kind, target: rawTarget,\n"
                + "    startX: t.clientX, startY: t.clientY, lastX: t.clientX, lastY: t.clientY,\n"
                + "    moved: false, startedMouseDown: false\n"
                + "  };\n"
                + "  if(kind !== 'finder-marquee') {\n"
                + "    e.preventDefault();\n"
                + "    active.startedMouseDown = true;\n"
                + "    dispatchMouse(rawTarget, 'mousedown', t.clientX, t.clientY, 1);\n"
                + "  }\n"
                + "}, {passive:false, capture:true});\n"
                + "\n"
                + "document.addEventListener('touchmove', function(e){\n"
                + "  if(e.touches.length > 1){ e.preventDefault(); return; }\n"
                + "  if(!active) return;\n"
                + "  var t = null;\n"
                + "  for(var i=0;i<e.touches.length;i++){ if(e.touches[i].identifier === active.id){ t = e.touches[i]; break; } }\n"
                + "  if(!t) return;\n"
                + "  var dx = t.clientX - active.startX;\n"
                + "  var dy = t.clientY - active.startY;\n"
                + "  if(!active.moved && Math.hypot(dx, dy) > 4) {\n"
                + "    if(active.kind === 'finder-marquee') {\n"
                + "      var sc = active.target.closest('.mac-scrollbar');\n"
                + "      var canScroll = sc && sc.scrollHeight > sc.clientHeight + 4;\n"
                + "      if(canScroll && Math.abs(dy) > Math.abs(dx) * 1.35) {\n"
                + "        active = null; return;\n"
                + "      }\n"
                + "      active.startedMouseDown = true;\n"
                + "      dispatchMouse(active.target, 'mousedown', active.startX, active.startY, 1);\n"
                + "    }\n"
                + "    active.moved = true;\n"
                + "  }\n"
                + "  if(active.startedMouseDown) {\n"
                + "    e.preventDefault();\n"
                + "    active.lastX = t.clientX;\n"
                + "    active.lastY = t.clientY;\n"
                + "    dispatchMouse(window, 'mousemove', t.clientX, t.clientY, 1);\n"
                + "  }\n"
                + "}, {passive:false, capture:true});\n"
                + "\n"
                + "function finishTouch(e){\n"
                + "  if(!active) return;\n"
                + "  var cur = active;\n"
                + "  active = null;\n"
                + "  if(!cur.startedMouseDown) return;\n"
                + "  dispatchMouse(window, 'mouseup', cur.lastX, cur.lastY, 1);\n"
                + "  if(!cur.moved) {\n"
                + "    var now = Date.now();\n"
                + "    var sameTarget = (lastTapTarget === cur.target) || (lastTapTarget && cur.target.closest('[data-desktop-icon-id]') && lastTapTarget.closest('[data-desktop-icon-id]') === cur.target.closest('[data-desktop-icon-id]'));\n"
                + "    var isDbl = sameTarget && (now - lastTapTime < 340) && Math.hypot(cur.lastX - lastTapX, cur.lastY - lastTapY) < 28;\n"
                + "    dispatchMouse(cur.target, 'click', cur.lastX, cur.lastY, isDbl ? 2 : 1);\n"
                + "    if(isDbl) {\n"
                + "      dispatchMouse(cur.target, 'dblclick', cur.lastX, cur.lastY, 2);\n"
                + "      lastTapTime = 0; lastTapTarget = null;\n"
                + "    } else {\n"
                + "      lastTapTime = now; lastTapTarget = cur.target; lastTapX = cur.lastX; lastTapY = cur.lastY;\n"
                + "    }\n"
                + "  }\n"
                + "}\n"
                + "document.addEventListener('touchend', finishTouch, {passive:true, capture:true});\n"
                + "document.addEventListener('touchcancel', finishTouch, {passive:true, capture:true});\n"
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
            return false;
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String host = uri.getHost();
            String path = uri.getPath();
            if (host == null) return null;

            String assetRel = null;
            boolean isBrotliWasm = false;

            if ("appassets.androidplatform.net".equalsIgnoreCase(host)) {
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
                headers.put("Cache-Control", "public, max-age=31536000, immutable");
                if (isBrotliWasm) {
                    mime = "application/wasm";
                    headers.put("Content-Encoding", "br");
                }
                return new WebResourceResponse(mime, "utf-8", 200, "OK", headers, is);
            } catch (IOException ignored) {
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

    private class OsWebChromeClient extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> filePathCallback, FileChooserParams fileChooserParams) {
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
            runOnUiThread(() -> {
                String[] resources = request.getResources();
                boolean needCam = false;
                boolean needMic = false;
                for (String r : resources) {
                    if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) needCam = true;
                    if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) needMic = true;
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    Set<String> missing = new HashSet<>();
                    if (needCam && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                        missing.add(Manifest.permission.CAMERA);
                    }
                    if (needMic && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                        missing.add(Manifest.permission.RECORD_AUDIO);
                    }
                    if (!missing.isEmpty()) {
                        pendingWebPermission = request;
                        requestPermissions(missing.toArray(new String[0]), REQ_MEDIA_PERMS);
                        return;
                    }
                }
                request.grant(resources);
            });
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_MEDIA_PERMS && pendingWebPermission != null) {
            PermissionRequest req = pendingWebPermission;
            pendingWebPermission = null;
            try {
                req.grant(req.getResources());
            } catch (Exception ignored) {
            }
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

    // Native Chromium WebView manager for macOS Safari (no iframe in Android!)
    private WebView getOrCreateSafariTab(final String tabId) {
        WebView existing = safariTabs.get(tabId);
        if (existing != null) return existing;

        final WebView tabWv = new WebView(this);
        configureCommonWebView(tabWv, true);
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

        tabWv.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onReceivedTitle(WebView view, String title) {
                notifySafariTabState(tabId, view, view.getUrl(), title);
            }

            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
                WebView.HitTestResult res = view.getHitTestResult();
                if (res != null && res.getExtra() != null) {
                    view.loadUrl(res.getExtra());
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
                        } else {
                            if (w.getVisibility() != View.GONE) {
                                w.setVisibility(View.GONE);
                            }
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
                safariOverlayContainer.setVisibility(View.GONE);
            });
        }
    }

    @Override
    public void onBackPressed() {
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
        super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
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
