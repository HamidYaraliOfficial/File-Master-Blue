package com.hamidyarali.filemasterblue;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.pdf.PdfRenderer;
import android.media.ExifInterface;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import android.util.LruCache;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.FileInputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Single Activity hosting the WebView. The UI lives in assets/www and is served from the virtual
 * origin https://appassets.androidplatform.net/ (secure context, no network traffic at all).
 */
public class MainActivity extends Activity {
    static final String HOST = "appassets.androidplatform.net";
    private WebView web;
    private Bridge bridge;
    private final LruCache<String, byte[]> thumbs = new LruCache<String, byte[]>(8 * 1024 * 1024) {
        @Override protected int sizeOf(String k, byte[] v) { return v.length; }
    };

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        Window w = getWindow();
        w.setStatusBarColor(0xFF092B55);
        w.setNavigationBarColor(0xFF092B55);
        web = new WebView(this);
        web.setBackgroundColor(0xFFF4F8FF);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setTextZoom(100);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
        bridge = new Bridge(this, web);
        web.addJavascriptInterface(bridge, "FMB");
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return serve(r);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return true; // never navigate away from the app
            }
        });
        web.loadUrl("https://" + HOST + "/index.html");
    }

    // ------------------------------------------------------------------ serving

    private static WebResourceResponse empty(int code, String reason) {
        return new WebResourceResponse("text/plain", "utf-8", code, reason, new HashMap<String, String>(), new ByteArrayInputStream(new byte[0]));
    }

    private static String mimeOf(String path) {
        String p = path.toLowerCase(Locale.ROOT);
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js")) return "application/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".json")) return "application/json";
        return "application/octet-stream";
    }

    private WebResourceResponse serve(WebResourceRequest r) {
        Uri u = r.getUrl();
        if (!HOST.equals(u.getHost())) return empty(403, "Blocked");      // zero external requests
        String p = u.getPath();
        if (p == null || p.equals("/")) p = "/index.html";
        try {
            if (p.startsWith("/__c/")) return content(u, r.getRequestHeaders());
            if (p.startsWith("/__t/")) return thumb(u);
            if (p.startsWith("/__p/")) return pdf(u);
            if (p.startsWith("/__v/")) return vaultStream(u);
            if (p.contains("..")) return empty(403, "Forbidden");
            InputStream in = getAssets().open("www" + p);
            Map<String, String> h = new HashMap<String, String>();
            h.put("Cache-Control", "no-cache");
            return new WebResourceResponse(mimeOf(p), mimeOf(p).startsWith("text") || p.endsWith(".js") || p.endsWith(".json") ? "utf-8" : null, 200, "OK", h, in);
        } catch (Exception e) {
            return empty(404, "Not Found");
        }
    }

    private static final class Limited extends FilterInputStream {
        private long left;
        Limited(InputStream in, long n) { super(in); left = n; }
        @Override public int read() throws IOException { if (left <= 0) return -1; int b = super.read(); if (b >= 0) left--; return b; }
        @Override public int read(byte[] b, int o, int l) throws IOException {
            if (left <= 0) return -1;
            int n = super.read(b, o, (int) Math.min(l, left));
            if (n > 0) left -= n;
            return n;
        }
    }

    /** Streams a document (images, audio, video) with HTTP Range support so media can seek. */
    private WebResourceResponse content(Uri req, Map<String, String> hdr) throws Exception {
        Uri src = Saf.parse(req.getQueryParameter("u"));
        String mime = getContentResolver().getType(src);
        if (mime == null || mime.equals("application/octet-stream")) {
            String n = String.valueOf(src.getLastPathSegment());
            mime = Saf.mimeFor(n);
        }
        Map<String, String> h = new HashMap<String, String>();
        h.put("Accept-Ranges", "bytes");
        ParcelFileDescriptor pfd = null;
        try { pfd = getContentResolver().openFileDescriptor(src, "r"); } catch (Exception ignored) { }
        if (pfd == null) {
            InputStream in = getContentResolver().openInputStream(src);
            return new WebResourceResponse(mime, null, 200, "OK", h, in);
        }
        long len = pfd.getStatSize();
        FileInputStream in = new ParcelFileDescriptor.AutoCloseInputStream(pfd);
        String range = hdr == null ? null : hdr.get("Range");
        if (range != null && len > 0 && range.startsWith("bytes=")) {
            String[] parts = range.substring(6).split("-", -1);
            long start = parts[0].length() == 0 ? Math.max(0, len - Long.parseLong(parts[1])) : Long.parseLong(parts[0]);
            long end = parts.length < 2 || parts[1].length() == 0 || parts[0].length() == 0 ? len - 1 : Math.min(len - 1, Long.parseLong(parts[1]));
            if (start >= len || end < start) return empty(416, "Range Not Satisfiable");
            in.getChannel().position(start);
            h.put("Content-Range", "bytes " + start + "-" + end + "/" + len);
            h.put("Content-Length", String.valueOf(end - start + 1));
            return new WebResourceResponse(mime, null, 206, "Partial Content", h, new Limited(in, end - start + 1));
        }
        if (len > 0) h.put("Content-Length", String.valueOf(len));
        return new WebResourceResponse(mime, null, 200, "OK", h, in);
    }

    private WebResourceResponse thumb(Uri req) throws Exception {
        String key = req.getQueryParameter("u") + "|" + req.getQueryParameter("s");
        byte[] cached = thumbs.get(key);
        if (cached == null) {
            Uri src = Saf.parse(req.getQueryParameter("u"));
            int size = Math.max(48, Math.min(640, Integer.parseInt(req.getQueryParameter("s"))));
            Bitmap bm = isVideo(src) ? videoFrame(src) : decodeScaled(src, size);
            if (bm == null) return empty(404, "No thumbnail");
            bm = fit(bm, size);
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            bm.compress(Bitmap.CompressFormat.JPEG, 80, o);
            bm.recycle();
            cached = o.toByteArray();
            thumbs.put(key, cached);
        }
        Map<String, String> h = new HashMap<String, String>();
        h.put("Cache-Control", "max-age=3600");
        return new WebResourceResponse("image/jpeg", null, 200, "OK", h, new ByteArrayInputStream(cached));
    }

    private boolean isVideo(Uri u) {
        String m = getContentResolver().getType(u);
        if (m == null) m = Saf.mimeFor(String.valueOf(u.getLastPathSegment()));
        return m != null && m.startsWith("video/");
    }

    private Bitmap videoFrame(Uri u) {
        MediaMetadataRetriever r = new MediaMetadataRetriever();
        try {
            r.setDataSource(this, u);
            return r.getFrameAtTime();
        } catch (Exception e) {
            return null;
        } finally {
            try { r.release(); } catch (Exception ignored) { }
        }
    }

    private Bitmap decodeScaled(Uri u, int size) throws Exception {
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        InputStream in = getContentResolver().openInputStream(u);
        try { BitmapFactory.decodeStream(in, null, o); } finally { Hashing.closeQuiet(in); }
        if (o.outWidth <= 0) return null;
        int s = 1;
        while (o.outWidth / (s * 2) >= size && o.outHeight / (s * 2) >= size) s *= 2;
        o.inJustDecodeBounds = false;
        o.inSampleSize = s;
        in = getContentResolver().openInputStream(u);
        Bitmap b;
        try { b = BitmapFactory.decodeStream(in, null, o); } finally { Hashing.closeQuiet(in); }
        if (b == null) return null;
        int rot = 0;
        try {
            in = getContentResolver().openInputStream(u);
            try {
                int ori = new ExifInterface(in).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1);
                rot = ori == 6 ? 90 : ori == 3 ? 180 : ori == 8 ? 270 : 0;
            } finally { Hashing.closeQuiet(in); }
        } catch (Exception ignored) { }
        if (rot != 0) {
            Matrix m = new Matrix();
            m.postRotate(rot);
            b = Bitmap.createBitmap(b, 0, 0, b.getWidth(), b.getHeight(), m, true);
        }
        return b;
    }

    private static Bitmap fit(Bitmap b, int size) {
        int w = b.getWidth(), h = b.getHeight();
        if (Math.max(w, h) <= size) return b;
        float k = size / (float) Math.max(w, h);
        return Bitmap.createScaledBitmap(b, Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)), true);
    }

    private WebResourceResponse pdf(Uri req) throws Exception {
        Uri src = Saf.parse(req.getQueryParameter("u"));
        int page = Integer.parseInt(req.getQueryParameter("n"));
        int w = Math.max(200, Math.min(1400, Integer.parseInt(req.getQueryParameter("w"))));
        ParcelFileDescriptor pfd = getContentResolver().openFileDescriptor(src, "r");
        if (pfd == null) return empty(404, "No file");
        PdfRenderer r = new PdfRenderer(pfd);
        try {
            PdfRenderer.Page pg = r.openPage(Math.max(0, Math.min(page, r.getPageCount() - 1)));
            int h = Math.max(1, w * pg.getHeight() / Math.max(1, pg.getWidth()));
            Bitmap bm = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
            new Canvas(bm).drawColor(Color.WHITE);
            pg.render(bm, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
            pg.close();
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            bm.compress(Bitmap.CompressFormat.PNG, 100, o);
            bm.recycle();
            return new WebResourceResponse("image/png", null, 200, "OK", new HashMap<String, String>(), new ByteArrayInputStream(o.toByteArray()));
        } finally {
            r.close();
            pfd.close();
        }
    }

    private WebResourceResponse vaultStream(Uri req) throws Exception {
        String[] mime = new String[1];
        InputStream in = bridge.vault.open(req.getQueryParameter("id"), mime);
        Map<String, String> h = new HashMap<String, String>();
        h.put("Cache-Control", "no-store");
        return new WebResourceResponse(mime[0], null, 200, "OK", h, in);
    }

    // ------------------------------------------------------------------ lifecycle

    void setSecure(final boolean on) {
        runOnUiThread(new Runnable() {
            public void run() {
                if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
            }
        });
    }

    @Override
    protected void onActivityResult(int rc, int res, Intent data) {
        super.onActivityResult(rc, res, data);
        bridge.onResult(rc, res, data);
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("(window.__ic&&window.__ic.back)?window.__ic.back():'exit'", new ValueCallback<String>() {
            public void onReceiveValue(String v) {
                if (v == null || v.contains("exit") || v.equals("null")) finish();
            }
        });
    }

    @Override
    protected void onPause() {
        web.evaluateJavascript("try{window.dispatchEvent(new Event('pagehide'))}catch(e){}", null);
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        web.evaluateJavascript("try{window.dispatchEvent(new Event('fmb-resume'))}catch(e){}", null);
    }

    @Override
    protected void onStop() {
        bridge.onStop();
        super.onStop();
    }

    @Override
    protected void onDestroy() {
        web.removeJavascriptInterface("FMB");
        web.destroy();
        super.onDestroy();
    }
}
