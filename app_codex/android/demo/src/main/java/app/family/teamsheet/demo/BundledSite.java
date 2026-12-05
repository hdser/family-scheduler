package app.family.teamsheet.demo;

import android.content.res.AssetManager;
import android.net.Uri;
import android.webkit.MimeTypeMap;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Collections;
import java.util.Locale;

final class BundledSite {
    static final String ORIGIN = "https://appassets.androidplatform.net";
    private final AssetManager assets;

    private final boolean allowPersonalAi;

    BundledSite(AssetManager assets, boolean allowPersonalAi) {
        this.allowPersonalAi = allowPersonalAi;
        this.assets = assets;
    }

    static boolean owns(Uri uri) {
        return "https".equals(uri.getScheme()) && "appassets.androidplatform.net".equals(uri.getEncodedAuthority());
    }

    WebResourceResponse intercept(WebResourceRequest request) {
        Uri uri = request.getUrl();
        if (allowPersonalAi && !request.isForMainFrame() &&
            ("POST".equals(request.getMethod()) || "OPTIONS".equals(request.getMethod())) &&
            ("https://api.openai.com/v1/responses".equals(uri.toString()) ||
             "https://api.anthropic.com/v1/messages".equals(uri.toString()))) return null;
        if (!owns(uri) || !"GET".equals(request.getMethod())) return missing();
        String path = uri.getPath();
        if (path == null || path.equals("/") || path.isEmpty()) path = "/index.html";
        if (path.equals("/privacy")) path = "/privacy.html";
        if (path.equals("/delete-account")) path = "/delete-account.html";
        if (!path.startsWith("/") || path.contains("..") || path.contains("\\") || path.indexOf(0) >= 0) return missing();
        String ext = path.substring(path.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        String mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        if (ext.equals("js")) mime = "text/javascript";
        if (ext.equals("webmanifest")) mime = "application/manifest+json";
        if (mime == null) mime = "application/octet-stream";
        try {
            return new WebResourceResponse(mime, mime.startsWith("image/") ? null : "utf-8", 200, "OK",
                Collections.singletonMap("Cache-Control", "no-cache"), assets.open("board" + path));
        } catch (IOException absent) {
            return missing();
        }
    }

    private static WebResourceResponse missing() {
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
            Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }
}
