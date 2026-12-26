package com.webintosh.catalina;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.content.res.AssetManager;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.drawable.Drawable;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Message;
import android.os.SystemClock;
import android.provider.Settings;
import android.text.InputType;
import android.util.Base64;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.MimeTypeMap;
import android.webkit.PermissionRequest;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Date;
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
    private static final String ANDROID_FS_PREFIX = "/__android_fs__";
    private static final String OFFICE_CDN_HOST = "office-editor.ziziyi.com";
    private static final String OFFICE_CDN_PREFIX = "/v9.3.0.24-1/";
    private static final String OFFICE_WASM_HOST = "office.ziziyi.com";

    private static final int REQ_FILE_CHOOSER = 4101;
    private static final int REQ_MEDIA_PERMS = 4102;
    private static final int REQ_STORAGE_PERMS = 4103;
    private static final int REQ_MANAGE_STORAGE = 4104;

    private LockRootFrameLayout rootLayout;
    private LockedMainWebView mainWebView;
    private OccludingFrameLayout safariOverlayContainer;
    private FrameLayout fullscreenVideoContainer;
    private View customFullscreenView;
    private WebChromeClient.CustomViewCallback customViewCallback;

    private final Map<String, WebView> safariTabs = new HashMap<>();
    private final Map<String, String> safariLastNavUrl = new HashMap<>();
    private final Map<String, String> cachedAppIcons = new HashMap<>();
    private String activeSafariTabId = "";
    private boolean safariVisible = false;
    private boolean blockingMultiTouch = false;
    private boolean wasImeVisible = false;

    private ValueCallback<Uri[]> pendingFileCallback;
    private PermissionRequest pendingWebPermission;
    private OnBackInvokedCallback backInvokedCallback;

    @SuppressLint({"SetJavaScriptEnabled", "ClickableViewAccessibility"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_NOTHING);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }

        rootLayout = new LockRootFrameLayout(this);
        rootLayout.setBackgroundColor(Color.BLACK);
        rootLayout.setOnApplyWindowInsetsListener((v, insets) -> {
            v.setPadding(0, 0, 0, 0);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                boolean imeNow = insets.isVisible(WindowInsets.Type.ime());
                if (wasImeVisible && !imeNow) {
                    v.postDelayed(this::applyImmersiveFullscreen, 60);
                }
                wasImeVisible = imeNow;
                return WindowInsets.CONSUMED;
            }
            @SuppressWarnings("deprecation")
            WindowInsets consumed = insets.consumeSystemWindowInsets();
            return consumed;
        });
        setContentView(rootLayout);
        applyImmersiveFullscreen();

        mainWebView = new LockedMainWebView(this);
        configureWebView(mainWebView, false);
        mainWebView.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        // Allow long-press touch events to reach Chromium / JS contextmenu handlers,
        // while keeping native Android copy/callout popups disabled via CSS.
        mainWebView.setLongClickable(true);
        mainWebView.setHapticFeedbackEnabled(false);
        mainWebView.setWebViewClient(new OfflineOsWebViewClient());
        mainWebView.setWebChromeClient(new MediaAwareWebChromeClient(true));
        mainWebView.setDownloadListener(createDownloadListener(mainWebView));
        mainWebView.addJavascriptInterface(new AndroidSafariBridge(), "AndroidSafariBridge");
        mainWebView.addJavascriptInterface(new AndroidLauncherBridge(), "AndroidLauncherBridge");
        mainWebView.addJavascriptInterface(new AndroidFileBridge(), "AndroidFileBridge");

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

        fullscreenVideoContainer = new FrameLayout(this);
        fullscreenVideoContainer.setBackgroundColor(Color.BLACK);
        fullscreenVideoContainer.setVisibility(View.GONE);
        rootLayout.addView(fullscreenVideoContainer, new FrameLayout.LayoutParams(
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
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        applyImmersiveFullscreen();
        if (mainWebView != null && intent != null && intent.hasCategory(Intent.CATEGORY_HOME)) {
            mainWebView.post(() -> mainWebView.evaluateJavascript(
                    "window.__onAndroidHomePressed && window.__onAndroidHomePressed();",
                    null
            ));
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        applyImmersiveFullscreen();
        if (mainWebView != null) {
            mainWebView.onResume();
            mainWebView.post(() -> mainWebView.evaluateJavascript(
                    "window.__onAndroidStoragePermissionChanged && window.__onAndroidStoragePermissionChanged();",
                    null
            ));
        }
    }

    @Override
    protected void onPause() {
        if (mainWebView != null) {
            mainWebView.onPause();
        }
        super.onPause();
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
        int action = ev.getActionMasked();
        if (ev.getPointerCount() > 1) {
            if (!blockingMultiTouch) {
                blockingMultiTouch = true;
                MotionEvent cancel = MotionEvent.obtain(
                        ev.getDownTime(),
                        SystemClock.uptimeMillis(),
                        MotionEvent.ACTION_CANCEL,
                        ev.getX(0),
                        ev.getY(0),
                        0
                );
                super.dispatchTouchEvent(cancel);
                cancel.recycle();
            }
            if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
                blockingMultiTouch = false;
            }
            return true;
        }
        if (blockingMultiTouch) {
            if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
                blockingMultiTouch = false;
            }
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

    private static class LockRootFrameLayout extends FrameLayout {
        LockRootFrameLayout(Context context) {
            super(context);
        }

        @Override
        public boolean requestChildRectangleOnScreen(View child, Rect rectangle, boolean immediate) {
            // Prevent Android from panning/scrolling the desktop stage upward when the soft keyboard opens
            return false;
        }
    }

    private static class LockedMainWebView extends WebView {
        LockedMainWebView(Context context) {
            super(context);
        }

        @Override
        public void scrollTo(int x, int y) {
            super.scrollTo(0, 0);
        }

        @Override
        public void scrollBy(int x, int y) {
            // Keep Webintosh desktop viewport locked at (0,0) even when IME opens
        }

        @Override
        public boolean requestChildRectangleOnScreen(View child, Rect rect, boolean immediate) {
            return false;
        }

        @Override
        protected boolean overScrollBy(
                int deltaX, int deltaY, int scrollX, int scrollY,
                int scrollRangeX, int scrollRangeY, int maxOverScrollX, int maxOverScrollY,
                boolean isTouchEvent
        ) {
            return false;
        }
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

    private static class BoundedInputStream extends FilterInputStream {
        private long remaining;

        BoundedInputStream(InputStream in, long maxBytes) {
            super(in);
            this.remaining = maxBytes;
        }

        @Override
        public int read() throws IOException {
            if (remaining <= 0) return -1;
            int r = super.read();
            if (r != -1) remaining--;
            return r;
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            if (remaining <= 0) return -1;
            int toRead = (int) Math.min(len, remaining);
            int n = super.read(b, off, toRead);
            if (n > 0) remaining -= n;
            return n;
        }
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

            if (APP_HOST.equalsIgnoreCase(host) && path != null && path.startsWith(ANDROID_FS_PREFIX + "/")) {
                return serveAndroidFsResponse(path.substring(ANDROID_FS_PREFIX.length()), request.getRequestHeaders());
            }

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

    private WebResourceResponse serveAndroidFsResponse(String rawSubPath, Map<String, String> reqHeaders) {
        try {
            String decoded = URLDecoder.decode(rawSubPath, "UTF-8");
            File target = resolveSafeStorageFile(decoded);
            if (target == null || !target.exists() || target.isDirectory() || !target.canRead()) {
                return new WebResourceResponse(
                        "text/plain", "utf-8", 404, "Not Found",
                        Collections.singletonMap("Cache-Control", "no-store"),
                        new ByteArrayInputStream("Not Found".getBytes(StandardCharsets.UTF_8))
                );
            }

            long totalLen = target.length();
            String mime = guessMimeType(target.getName());
            Map<String, String> headers = new HashMap<>();
            headers.put("Access-Control-Allow-Origin", "*");
            headers.put("Accept-Ranges", "bytes");
            headers.put("Cache-Control", "no-store");

            String rangeHeader = null;
            if (reqHeaders != null) {
                for (Map.Entry<String, String> entry : reqHeaders.entrySet()) {
                    if ("range".equalsIgnoreCase(entry.getKey())) {
                        rangeHeader = entry.getValue();
                        break;
                    }
                }
            }

            if (rangeHeader != null && rangeHeader.startsWith("bytes=") && totalLen > 0) {
                String spec = rangeHeader.substring("bytes=".length()).split(",")[0].trim();
                String[] parts = spec.split("-", -1);
                long start = parts[0].isEmpty() ? 0 : Long.parseLong(parts[0]);
                long end = (parts.length > 1 && !parts[1].isEmpty()) ? Long.parseLong(parts[1]) : (totalLen - 1);
                if (start < 0) start = 0;
                if (end >= totalLen) end = totalLen - 1;
                if (start <= end) {
                    long contentLen = (end - start) + 1;
                    FileInputStream fis = new FileInputStream(target);
                    long skipped = 0;
                    while (skipped < start) {
                        long s = fis.skip(start - skipped);
                        if (s <= 0) break;
                        skipped += s;
                    }
                    headers.put("Content-Range", "bytes " + start + "-" + end + "/" + totalLen);
                    headers.put("Content-Length", String.valueOf(contentLen));
                    return new WebResourceResponse(
                            mime,
                            mime.startsWith("text/") ? "utf-8" : null,
                            206,
                            "Partial Content",
                            headers,
                            new BoundedInputStream(fis, contentLen)
                    );
                }
            }

            headers.put("Content-Length", String.valueOf(totalLen));
            return new WebResourceResponse(
                    mime,
                    mime.startsWith("text/") ? "utf-8" : null,
                    200,
                    "OK",
                    headers,
                    new FileInputStream(target)
            );
        } catch (Exception e) {
            return new WebResourceResponse(
                    "text/plain", "utf-8", 500, "Error",
                    Collections.singletonMap("Cache-Control", "no-store"),
                    new ByteArrayInputStream("Error".getBytes(StandardCharsets.UTF_8))
            );
        }
    }

    private DownloadListener createDownloadListener(final WebView targetWv) {
        return (url, userAgent, contentDisposition, mimeType, contentLength) -> {
            if (url == null) return;
            String fileName = URLUtil.guessFileName(url, contentDisposition, mimeType);
            if (url.startsWith("blob:") || url.startsWith("data:")) {
                String safeName = JSONObject.quote(fileName);
                String safeUrl = JSONObject.quote(url);
                String safeMime = JSONObject.quote(mimeType != null ? mimeType : "application/octet-stream");
                String js = "(function(){try{"
                        + "fetch(" + safeUrl + ").then(function(r){return r.blob();}).then(function(b){"
                        + "var fr=new FileReader();"
                        + "fr.onloadend=function(){"
                        + "if(window.AndroidFileBridge && typeof fr.result==='string'){"
                        + "window.AndroidFileBridge.saveBase64ToDownloads(" + safeName + "," + safeMime + ",fr.result);"
                        + "}"
                        + "};fr.readAsDataURL(b);"
                        + "});"
                        + "}catch(e){}})();";
                targetWv.post(() -> targetWv.evaluateJavascript(js, null));
                return;
            }
            if (!(url.startsWith("http://") || url.startsWith("https://"))) return;
            try {
                DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
                if (mimeType != null && !mimeType.isEmpty()) req.setMimeType(mimeType);
                String cookies = CookieManager.getInstance().getCookie(url);
                if (cookies != null) req.addRequestHeader("cookie", cookies);
                if (userAgent != null) req.addRequestHeader("User-Agent", userAgent);
                req.setTitle(fileName);
                req.setDescription("Downloading to Downloads");
                req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName);
                DownloadManager dm = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
                if (dm != null) {
                    dm.enqueue(req);
                    Toast.makeText(this, "Downloading " + fileName, Toast.LENGTH_SHORT).show();
                }
            } catch (Exception e) {
                Toast.makeText(this, "Download failed: " + e.getMessage(), Toast.LENGTH_SHORT).show();
            }
        };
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
        if (lower.endsWith(".pdf")) return "application/pdf";
        if (lower.endsWith(".mp4") || lower.endsWith(".m4v")) return "video/mp4";
        if (lower.endsWith(".webm")) return "video/webm";
        if (lower.endsWith(".mov")) return "video/quicktime";
        if (lower.endsWith(".mkv")) return "video/x-matroska";
        if (lower.endsWith(".mp3")) return "audio/mpeg";
        if (lower.endsWith(".wav")) return "audio/wav";
        if (lower.endsWith(".m4a")) return "audio/mp4";
        if (lower.endsWith(".ogg") || lower.endsWith(".oga")) return "audio/ogg";
        if (lower.endsWith(".flac")) return "audio/flac";
        if (lower.endsWith(".txt") || lower.endsWith(".md") || lower.endsWith(".log") || lower.endsWith(".ny")) return "text/plain";
        int dot = lower.lastIndexOf('.');
        if (dot > 0 && dot < lower.length() - 1) {
            String ext = lower.substring(dot + 1);
            String m = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
            if (m != null) return m;
        }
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
            if (fileChooserParams != null) {
                if (fileChooserParams.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                    intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                }
                String[] acceptTypes = fileChooserParams.getAcceptTypes();
                if (acceptTypes != null && acceptTypes.length > 0) {
                    List<String> validMimes = new ArrayList<>();
                    for (String t : acceptTypes) {
                        if (t != null && !t.trim().isEmpty()) {
                            for (String part : t.split(",")) {
                                String clean = part.trim();
                                if (clean.contains("/")) {
                                    validMimes.add(clean);
                                } else if (clean.startsWith(".") && clean.length() > 1) {
                                    String mapped = MimeTypeMap.getSingleton().getMimeTypeFromExtension(clean.substring(1).toLowerCase(Locale.ROOT));
                                    if (mapped != null) validMimes.add(mapped);
                                }
                            }
                        }
                    }
                    if (!validMimes.isEmpty()) {
                        intent.putExtra(Intent.EXTRA_MIME_TYPES, validMimes.toArray(new String[0]));
                    }
                }
            }
            try {
                startActivityForResult(Intent.createChooser(intent, "Choose File"), REQ_FILE_CHOOSER);
                return true;
            } catch (Exception e) {
                pendingFileCallback = null;
                try {
                    filePathCallback.onReceiveValue(null);
                } catch (Exception ignored) {
                }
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

        @Override
        public void onShowCustomView(View view, CustomViewCallback callback) {
            if (customFullscreenView != null) {
                hideCustomVideoView();
            }
            customFullscreenView = view;
            customViewCallback = callback;
            fullscreenVideoContainer.removeAllViews();
            fullscreenVideoContainer.addView(view, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
            ));
            fullscreenVideoContainer.setVisibility(View.VISIBLE);
            applyImmersiveFullscreen();
        }

        @Override
        public void onHideCustomView() {
            hideCustomVideoView();
        }

        @Override
        public boolean onJsAlert(WebView view, String url, String message, final JsResult result) {
            if (isMainOs) {
                result.confirm();
                return true;
            }
            new AlertDialog.Builder(MainActivity.this)
                    .setMessage(message)
                    .setPositiveButton(android.R.string.ok, (d, w) -> result.confirm())
                    .setOnCancelListener(d -> result.cancel())
                    .show();
            return true;
        }

        @Override
        public boolean onJsConfirm(WebView view, String url, String message, final JsResult result) {
            new AlertDialog.Builder(MainActivity.this)
                    .setMessage(message)
                    .setPositiveButton(android.R.string.ok, (d, w) -> result.confirm())
                    .setNegativeButton(android.R.string.cancel, (d, w) -> result.cancel())
                    .setOnCancelListener(d -> result.cancel())
                    .show();
            return true;
        }

        @Override
        public boolean onJsPrompt(WebView view, String url, String message, String defaultValue, final JsPromptResult result) {
            final EditText input = new EditText(MainActivity.this);
            input.setInputType(InputType.TYPE_CLASS_TEXT);
            if (defaultValue != null) input.setText(defaultValue);
            new AlertDialog.Builder(MainActivity.this)
                    .setMessage(message)
                    .setView(input)
                    .setPositiveButton(android.R.string.ok, (d, w) -> result.confirm(input.getText().toString()))
                    .setNegativeButton(android.R.string.cancel, (d, w) -> result.cancel())
                    .setOnCancelListener(d -> result.cancel())
                    .show();
            return true;
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_MEDIA_PERMS && pendingWebPermission != null) {
            PermissionRequest req = pendingWebPermission;
            pendingWebPermission = null;
            grantAllowedResources(req);
        } else if (requestCode == REQ_STORAGE_PERMS && mainWebView != null) {
            mainWebView.post(() -> mainWebView.evaluateJavascript(
                    "window.__onAndroidStoragePermissionChanged && window.__onAndroidStoragePermissionChanged();",
                    null
            ));
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_MANAGE_STORAGE && mainWebView != null) {
            mainWebView.post(() -> mainWebView.evaluateJavascript(
                    "window.__onAndroidStoragePermissionChanged && window.__onAndroidStoragePermissionChanged();",
                    null
            ));
            return;
        }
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
        tabWv.setDownloadListener(createDownloadListener(tabWv));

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

    private String drawableToPngDataUrl(Drawable drawable) {
        if (drawable == null) return "";
        int size = 96;
        Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bmp);
        drawable.setBounds(0, 0, size, size);
        drawable.draw(canvas);
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        bmp.compress(Bitmap.CompressFormat.PNG, 90, baos);
        bmp.recycle();
        return "data:image/png;base64," + Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
    }

    private class AndroidLauncherBridge {
        @JavascriptInterface
        @SuppressWarnings("deprecation")
        public String getInstalledAppsJson() {
            JSONArray arr = new JSONArray();
            try {
                PackageManager pm = getPackageManager();
                Intent mainIntent = new Intent(Intent.ACTION_MAIN, null);
                mainIntent.addCategory(Intent.CATEGORY_LAUNCHER);
                List<ResolveInfo> list = pm.queryIntentActivities(mainIntent, 0);
                String selfPkg = getPackageName();

                List<JSONObject> entries = new ArrayList<>();
                Set<String> seen = new HashSet<>();
                for (ResolveInfo ri : list) {
                    if (ri.activityInfo == null) continue;
                    String pkg = ri.activityInfo.packageName;
                    if (pkg == null || pkg.equals(selfPkg) || seen.contains(pkg)) continue;
                    seen.add(pkg);
                    String label = ri.loadLabel(pm) != null ? ri.loadLabel(pm).toString() : pkg;
                    String icon = cachedAppIcons.get(pkg);
                    if (icon == null) {
                        try {
                            icon = drawableToPngDataUrl(ri.loadIcon(pm));
                            cachedAppIcons.put(pkg, icon);
                        } catch (Exception ignored) {
                            icon = "";
                        }
                    }
                    JSONObject obj = new JSONObject();
                    obj.put("packageName", pkg);
                    obj.put("label", label);
                    obj.put("icon", icon);
                    entries.add(obj);
                }

                Collections.sort(entries, new Comparator<JSONObject>() {
                    @Override
                    public int compare(JSONObject a, JSONObject b) {
                        return a.optString("label").compareToIgnoreCase(b.optString("label"));
                    }
                });
                for (JSONObject item : entries) {
                    arr.put(item);
                }
            } catch (Exception ignored) {
            }
            return arr.toString();
        }

        @JavascriptInterface
        public boolean launchApp(String packageName) {
            if (packageName == null || packageName.isEmpty()) return false;
            try {
                Intent launch = getPackageManager().getLaunchIntentForPackage(packageName);
                if (launch == null) return false;
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(launch);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean openAppInfo(String packageName) {
            if (packageName == null || packageName.isEmpty()) return false;
            try {
                Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                i.setData(Uri.parse("package:" + packageName));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void openAndroidSettings() {
            try {
                Intent i = new Intent(Settings.ACTION_SETTINGS);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
            } catch (Exception ignored) {
            }
        }

        @JavascriptInterface
        @SuppressWarnings("deprecation")
        public boolean isDefaultLauncher() {
            try {
                Intent intent = new Intent(Intent.ACTION_MAIN);
                intent.addCategory(Intent.CATEGORY_HOME);
                ResolveInfo ri = getPackageManager().resolveActivity(intent, PackageManager.MATCH_DEFAULT_ONLY);
                return ri != null && ri.activityInfo != null && getPackageName().equals(ri.activityInfo.packageName);
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void openHomeSettings() {
            try {
                Intent i = new Intent(Settings.ACTION_HOME_SETTINGS);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
            } catch (Exception e) {
                openAndroidSettings();
            }
        }
    }

    private File getStorageRoot() {
        return Environment.getExternalStorageDirectory();
    }

    private File resolveSafeStorageFile(String absPath) {
        if (absPath == null || absPath.trim().isEmpty()) return null;
        try {
            File root = getStorageRoot().getCanonicalFile();
            File f = new File(absPath).getCanonicalFile();
            String rp = root.getPath();
            String fp = f.getPath();
            if (fp.equals(rp) || fp.startsWith(rp + File.separator)) {
                return f;
            }
        } catch (IOException ignored) {
        }
        return null;
    }

    private static String formatReadableSize(long bytes) {
        if (bytes < 1024) return bytes + " B";
        if (bytes < 1024 * 1024) return Math.round(bytes / 102.4) / 10.0 + " KB";
        if (bytes < 1024 * 1024 * 1024) return Math.round((bytes / (1024.0 * 1024.0)) * 10.0) / 10.0 + " MB";
        return Math.round((bytes / (1024.0 * 1024.0 * 1024.0)) * 100.0) / 100.0 + " GB";
    }

    private static String classifyFileKind(File f) {
        if (f.isDirectory()) return "folder";
        String n = f.getName().toLowerCase(Locale.ROOT);
        if (n.endsWith(".pdf")) return "pdf";
        if (n.matches(".*\\.(png|jpe?g|gif|webp|bmp|ico|avif|svg)$")) return "image";
        if (n.matches(".*\\.(mp4|m4v|webm|mov|mkv|avi|ogv|wmv|3gp)$")) return "video";
        if (n.matches(".*\\.(mp3|wav|m4a|ogg|oga|opus|flac|aac)$")) return "audio";
        if (n.matches(".*\\.(html?|css|scss|js|mjs|jsx|ts|tsx|json|py|java|c|cpp|h|sh|xml|ya?ml|sql)$")) return "code";
        if (n.matches(".*\\.(txt|md|markdown|log|csv|tsv)$")) return "text";
        return "other";
    }

    private String buildContentUrlForFile(File f) {
        try {
            String abs = f.getCanonicalPath();
            String encoded = URLEncoder.encode(abs, "UTF-8").replace("+", "%20").replace("%2F", "/");
            if (!encoded.startsWith("/")) encoded = "/" + encoded;
            return APP_ORIGIN + ANDROID_FS_PREFIX + encoded;
        } catch (Exception e) {
            return "";
        }
    }

    private JSONObject fileToJson(File f, String parentId, SimpleDateFormat sdf) {
        JSONObject o = new JSONObject();
        try {
            String path = f.getCanonicalPath();
            boolean isDir = f.isDirectory();
            long len = isDir ? 0 : f.length();
            o.put("path", path);
            o.put("name", f.getName());
            o.put("parentId", parentId);
            o.put("isDir", isDir);
            o.put("kind", classifyFileKind(f));
            o.put("sizeBytes", len);
            o.put("size", isDir ? "--" : formatReadableSize(len));
            o.put("modifiedMs", f.lastModified());
            o.put("modified", sdf.format(new Date(f.lastModified())));
            o.put("mimeType", isDir ? "" : guessMimeType(f.getName()));
            o.put("contentUrl", isDir ? "" : buildContentUrlForFile(f));
        } catch (Exception ignored) {
        }
        return o;
    }

    private void deleteRecursive(File target) {
        if (target == null || !target.exists()) return;
        if (target.isDirectory()) {
            File[] children = target.listFiles();
            if (children != null) {
                for (File c : children) deleteRecursive(c);
            }
        }
        target.delete();
    }

    private void copyRecursive(File src, File dst) throws IOException {
        if (src.isDirectory()) {
            if (!dst.exists() && !dst.mkdirs()) {
                throw new IOException("Could not create folder");
            }
            File[] children = src.listFiles();
            if (children != null) {
                for (File c : children) {
                    copyRecursive(c, new File(dst, c.getName()));
                }
            }
        } else {
            try (InputStream in = new FileInputStream(src);
                 FileOutputStream out = new FileOutputStream(dst)) {
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) != -1) {
                    out.write(buf, 0, n);
                }
            }
        }
    }

    private File getTrashDir() {
        File dir = new File(getStorageRoot(), ".WebintoshTrash");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    private JSONObject readTrashMeta() {
        File metaFile = new File(getTrashDir(), ".trash_meta.json");
        if (!metaFile.isFile()) return new JSONObject();
        try (FileInputStream fis = new FileInputStream(metaFile)) {
            byte[] data = new byte[(int) Math.min(metaFile.length(), 1024 * 1024)];
            int n = fis.read(data);
            if (n > 0) return new JSONObject(new String(data, 0, n, StandardCharsets.UTF_8));
        } catch (Exception ignored) {
        }
        return new JSONObject();
    }

    private void writeTrashMeta(JSONObject meta) {
        File metaFile = new File(getTrashDir(), ".trash_meta.json");
        try (FileOutputStream fos = new FileOutputStream(metaFile)) {
            fos.write(meta.toString().getBytes(StandardCharsets.UTF_8));
        } catch (Exception ignored) {
        }
    }

    private File uniqueDestFile(File dir, String name) {
        File candidate = new File(dir, name);
        if (!candidate.exists()) return candidate;
        int dot = name.lastIndexOf('.');
        String stem = dot > 0 ? name.substring(0, dot) : name;
        String ext = dot > 0 ? name.substring(dot) : "";
        int i = 2;
        while (candidate.exists() && i < 1000) {
            candidate = new File(dir, stem + " (" + i + ")" + ext);
            i++;
        }
        return candidate;
    }

    private class AndroidFileBridge {
        @JavascriptInterface
        public boolean hasStorageAccess() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                return Environment.isExternalStorageManager();
            }
            return checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
                    && checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
        }

        @JavascriptInterface
        public void requestStorageAccess() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    try {
                        Intent intent = new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION);
                        intent.setData(Uri.parse("package:" + getPackageName()));
                        startActivityForResult(intent, REQ_MANAGE_STORAGE);
                    } catch (Exception e) {
                        try {
                            Intent fallback = new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION);
                            startActivityForResult(fallback, REQ_MANAGE_STORAGE);
                        } catch (Exception ignored) {
                        }
                    }
                } else {
                    requestPermissions(
                            new String[]{
                                    Manifest.permission.READ_EXTERNAL_STORAGE,
                                    Manifest.permission.WRITE_EXTERNAL_STORAGE
                            },
                            REQ_STORAGE_PERMS
                    );
                }
            });
        }

        @JavascriptInterface
        public String getRootsJson() {
            JSONObject obj = new JSONObject();
            try {
                File ext = getStorageRoot().getCanonicalFile();
                File docs = new File(ext, "Documents");
                File dl = new File(ext, "Download");
                File pics = new File(ext, "Pictures");
                File mus = new File(ext, "Music");
                File trash = getTrashDir().getCanonicalFile();
                if (hasStorageAccess()) {
                    if (!docs.exists()) docs.mkdirs();
                    if (!dl.exists()) dl.mkdirs();
                    if (!pics.exists()) pics.mkdirs();
                    if (!mus.exists()) mus.mkdirs();
                }
                obj.put("storageRoot", ext.getCanonicalPath());
                obj.put("documents", docs.getCanonicalPath());
                obj.put("downloads", dl.getCanonicalPath());
                obj.put("pictures", pics.getCanonicalPath());
                obj.put("music", mus.getCanonicalPath());
                obj.put("trash", trash.getCanonicalPath());
            } catch (Exception ignored) {
            }
            return obj.toString();
        }

        @JavascriptInterface
        public String listDirectoryJson(String dirPath) {
            JSONArray arr = new JSONArray();
            File dir = resolveSafeStorageFile(dirPath);
            if (dir == null || !dir.isDirectory()) return arr.toString();
            File[] children = dir.listFiles();
            if (children == null) return arr.toString();
            SimpleDateFormat sdf = new SimpleDateFormat("MMM d, HH:mm", Locale.US);
            List<File> list = new ArrayList<>();
            for (File f : children) {
                String n = f.getName();
                if (".WebintoshTrash".equals(n) || ".trash_meta.json".equals(n)) continue;
                list.add(f);
            }
            Collections.sort(list, new Comparator<File>() {
                @Override
                public int compare(File a, File b) {
                    if (a.isDirectory() != b.isDirectory()) return a.isDirectory() ? -1 : 1;
                    return a.getName().compareToIgnoreCase(b.getName());
                }
            });
            String parentPath;
            try {
                parentPath = dir.getCanonicalPath();
            } catch (IOException e) {
                parentPath = dirPath;
            }
            for (File f : list) {
                arr.put(fileToJson(f, parentPath, sdf));
            }
            return arr.toString();
        }

        @JavascriptInterface
        public String listRecentsJson() {
            JSONArray arr = new JSONArray();
            if (!hasStorageAccess()) return arr.toString();
            List<File> collected = new ArrayList<>();
            File ext = getStorageRoot();
            File[] dirs = new File[]{
                    new File(ext, "Download"),
                    new File(ext, "Documents"),
                    new File(ext, "Pictures"),
                    new File(ext, "Music"),
                    new File(ext, "Movies"),
                    new File(ext, "DCIM")
            };
            for (File d : dirs) {
                if (!d.isDirectory()) continue;
                File[] files = d.listFiles();
                if (files == null) continue;
                for (File f : files) {
                    if (f.isFile() && !f.getName().startsWith(".")) {
                        collected.add(f);
                    }
                }
            }
            Collections.sort(collected, new Comparator<File>() {
                @Override
                public int compare(File a, File b) {
                    return Long.compare(b.lastModified(), a.lastModified());
                }
            });
            SimpleDateFormat sdf = new SimpleDateFormat("MMM d, HH:mm", Locale.US);
            int limit = Math.min(60, collected.size());
            for (int i = 0; i < limit; i++) {
                File f = collected.get(i);
                arr.put(fileToJson(f, f.getParent() != null ? f.getParent() : ext.getPath(), sdf));
            }
            return arr.toString();
        }

        @JavascriptInterface
        public String listTrashJson() {
            JSONArray arr = new JSONArray();
            File trashDir = getTrashDir();
            File[] children = trashDir.listFiles();
            if (children == null) return arr.toString();
            SimpleDateFormat sdf = new SimpleDateFormat("MMM d, HH:mm", Locale.US);
            for (File f : children) {
                if (".trash_meta.json".equals(f.getName())) continue;
                arr.put(fileToJson(f, "trash", sdf));
            }
            return arr.toString();
        }

        @JavascriptInterface
        public String readFileText(String path) {
            File f = resolveSafeStorageFile(path);
            if (f == null || !f.isFile()) return "";
            long maxRead = Math.min(f.length(), 2 * 1024 * 1024);
            try (FileInputStream fis = new FileInputStream(f);
                 ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
                byte[] buf = new byte[8192];
                long remaining = maxRead;
                while (remaining > 0) {
                    int n = fis.read(buf, 0, (int) Math.min(buf.length, remaining));
                    if (n <= 0) break;
                    baos.write(buf, 0, n);
                    remaining -= n;
                }
                return new String(baos.toByteArray(), StandardCharsets.UTF_8);
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public boolean writeFileText(String path, String text) {
            File f = resolveSafeStorageFile(path);
            if (f == null) return false;
            try (FileOutputStream fos = new FileOutputStream(f)) {
                fos.write((text != null ? text : "").getBytes(StandardCharsets.UTF_8));
                MediaScannerConnection.scanFile(MainActivity.this, new String[]{f.getAbsolutePath()}, null, null);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean createDirectory(String parentPath, String name) {
            File parent = resolveSafeStorageFile(parentPath);
            if (parent == null || name == null || name.trim().isEmpty()) return false;
            String cleanName = name.replace("/", "_").replace("\\", "_").trim();
            if (!parent.exists()) parent.mkdirs();
            File target = uniqueDestFile(parent, cleanName);
            return target.mkdirs();
        }

        @JavascriptInterface
        public boolean createTextFile(String parentPath, String name, String content) {
            File parent = resolveSafeStorageFile(parentPath);
            if (parent == null || name == null || name.trim().isEmpty()) return false;
            String cleanName = name.replace("/", "_").replace("\\", "_").trim();
            if (!parent.exists()) parent.mkdirs();
            File target = uniqueDestFile(parent, cleanName);
            try (FileOutputStream fos = new FileOutputStream(target)) {
                fos.write((content != null ? content : "").getBytes(StandardCharsets.UTF_8));
                MediaScannerConnection.scanFile(MainActivity.this, new String[]{target.getAbsolutePath()}, null, null);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean saveBase64File(String dirPath, String fileName, String base64DataUrl) {
            File dir = resolveSafeStorageFile(dirPath);
            if (dir == null || fileName == null || base64DataUrl == null) return false;
            try {
                if (!dir.exists()) dir.mkdirs();
                String cleanName = new File(fileName).getName();
                int comma = base64DataUrl.indexOf(',');
                String rawB64 = comma >= 0 ? base64DataUrl.substring(comma + 1) : base64DataUrl;
                byte[] bytes = Base64.decode(rawB64, Base64.DEFAULT);
                File target = uniqueDestFile(dir, cleanName);
                try (FileOutputStream fos = new FileOutputStream(target)) {
                    fos.write(bytes);
                }
                MediaScannerConnection.scanFile(MainActivity.this, new String[]{target.getAbsolutePath()}, null, null);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean saveBase64ToDownloads(final String fileName, String mimeType, String base64DataUrl) {
            File dl = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
            if (!dl.exists()) dl.mkdirs();
            final String safeName = new File(fileName != null && !fileName.isEmpty() ? fileName : "download.bin").getName();
            boolean ok = false;
            try {
                int comma = base64DataUrl.indexOf(',');
                String rawB64 = comma >= 0 ? base64DataUrl.substring(comma + 1) : base64DataUrl;
                byte[] bytes = Base64.decode(rawB64, Base64.DEFAULT);
                File target = uniqueDestFile(dl, safeName);
                try (FileOutputStream fos = new FileOutputStream(target)) {
                    fos.write(bytes);
                }
                MediaScannerConnection.scanFile(MainActivity.this, new String[]{target.getAbsolutePath()}, null, null);
                ok = true;
            } catch (Exception ignored) {
            }
            final boolean success = ok;
            runOnUiThread(() -> Toast.makeText(
                    MainActivity.this,
                    success ? ("Saved to Downloads/" + safeName) : "Could not save file",
                    Toast.LENGTH_SHORT
            ).show());
            return ok;
        }

        @JavascriptInterface
        public boolean renamePath(String path, String newName) {
            File src = resolveSafeStorageFile(path);
            if (src == null || !src.exists() || newName == null || newName.trim().isEmpty()) return false;
            String cleanName = newName.replace("/", "_").replace("\\", "_").trim();
            File dst = new File(src.getParentFile(), cleanName);
            if (dst.exists()) return false;
            boolean ok = src.renameTo(dst);
            if (ok) {
                MediaScannerConnection.scanFile(MainActivity.this, new String[]{dst.getAbsolutePath()}, null, null);
            }
            return ok;
        }

        @JavascriptInterface
        public boolean copyPath(String srcPath, String destDirPath) {
            File src = resolveSafeStorageFile(srcPath);
            File destDir = resolveSafeStorageFile(destDirPath);
            if (src == null || destDir == null || !src.exists()) return false;
            try {
                if (!destDir.exists()) destDir.mkdirs();
                File dst = uniqueDestFile(destDir, src.getName());
                if (dst.getCanonicalPath().startsWith(src.getCanonicalPath() + File.separator)) return false;
                copyRecursive(src, dst);
                MediaScannerConnection.scanFile(MainActivity.this, new String[]{dst.getAbsolutePath()}, null, null);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean movePath(String srcPath, String destDirPath) {
            File src = resolveSafeStorageFile(srcPath);
            File destDir = resolveSafeStorageFile(destDirPath);
            if (src == null || destDir == null || !src.exists()) return false;
            try {
                if (!destDir.exists()) destDir.mkdirs();
                File dst = uniqueDestFile(destDir, src.getName());
                if (dst.getCanonicalPath().startsWith(src.getCanonicalPath() + File.separator)) return false;
                if (src.renameTo(dst)) {
                    MediaScannerConnection.scanFile(MainActivity.this, new String[]{dst.getAbsolutePath()}, null, null);
                    return true;
                }
                copyRecursive(src, dst);
                deleteRecursive(src);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean moveToTrash(String path) {
            File src = resolveSafeStorageFile(path);
            if (src == null || !src.exists()) return false;
            File trashDir = getTrashDir();
            String trashName = System.currentTimeMillis() + "_" + src.getName();
            File dst = new File(trashDir, trashName);
            try {
                String orig = src.getCanonicalPath();
                boolean moved = src.renameTo(dst);
                if (!moved) {
                    copyRecursive(src, dst);
                    deleteRecursive(src);
                }
                JSONObject meta = readTrashMeta();
                meta.put(dst.getName(), orig);
                writeTrashMeta(meta);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean restoreFromTrash(String trashPath) {
            File src = resolveSafeStorageFile(trashPath);
            if (src == null || !src.exists()) return false;
            try {
                JSONObject meta = readTrashMeta();
                String origPath = meta.optString(src.getName(), "");
                File destFile;
                if (!origPath.isEmpty()) {
                    File orig = new File(origPath);
                    File parent = orig.getParentFile();
                    if (parent != null && !parent.exists()) parent.mkdirs();
                    destFile = uniqueDestFile(parent != null ? parent : getStorageRoot(), orig.getName());
                } else {
                    File docs = new File(getStorageRoot(), "Documents");
                    if (!docs.exists()) docs.mkdirs();
                    String cleaned = src.getName().replaceFirst("^\\d+_", "");
                    destFile = uniqueDestFile(docs, cleaned);
                }
                boolean moved = src.renameTo(destFile);
                if (!moved) {
                    copyRecursive(src, destFile);
                    deleteRecursive(src);
                }
                meta.remove(src.getName());
                writeTrashMeta(meta);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean emptyTrash() {
            File trashDir = getTrashDir();
            File[] children = trashDir.listFiles();
            if (children != null) {
                for (File c : children) deleteRecursive(c);
            }
            return true;
        }

        @JavascriptInterface
        public boolean openWithAndroid(String path, String mimeType) {
            File f = resolveSafeStorageFile(path);
            if (f == null || !f.isFile()) return false;
            try {
                Uri contentUri = AndroidFileProvider.buildUriForFile(f);
                String mime = (mimeType != null && !mimeType.isEmpty()) ? mimeType : guessMimeType(f.getName());
                Intent intent = new Intent(Intent.ACTION_VIEW);
                intent.setDataAndType(contentUri, mime);
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(Intent.createChooser(intent, f.getName()));
                return true;
            } catch (Exception e) {
                return false;
            }
        }
    }

    private void hideCustomVideoView() {
        if (customFullscreenView == null) return;
        fullscreenVideoContainer.setVisibility(View.GONE);
        fullscreenVideoContainer.removeAllViews();
        customFullscreenView = null;
        if (customViewCallback != null) {
            try {
                customViewCallback.onCustomViewHidden();
            } catch (Exception ignored) {
            }
            customViewCallback = null;
        }
        applyImmersiveFullscreen();
    }

    private void handleBackNavigation() {
        if (customFullscreenView != null) {
            runOnUiThread(this::hideCustomVideoView);
            return;
        }
        if (safariVisible && !activeSafariTabId.isEmpty()) {
            WebView active = safariTabs.get(activeSafariTabId);
            if (active != null && active.canGoBack()) {
                active.goBack();
                return;
            }
        }
        if (mainWebView != null) {
            mainWebView.evaluateJavascript(
                    "(function(){return window.__onAndroidBackPressed ? String(window.__onAndroidBackPressed()) : 'none';})();",
                    value -> {
                        if (value != null && value.contains("handled")) {
                            return;
                        }
                        if (mainWebView.canGoBack()) {
                            mainWebView.goBack();
                        }
                    }
            );
        }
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
