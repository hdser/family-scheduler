package app.family.teamsheet.demo;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Set;

public final class DemoActivity extends Activity {
    private static final int PICK_IMAGES = 31;
    private WebView board;
    private ValueCallback<Uri[]> pendingFiles;
    private DocumentExports exports;

    @Override @SuppressLint("SetJavaScriptEnabled")
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        final BundledSite site = new BundledSite(getApplicationContext().getAssets(),
            "app.family.teamsheet.localai".equals(getPackageName()));
        exports = new DocumentExports(this, state);
        if ((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
        }
        board = new WebView(this);
        board.setBackgroundColor(getColor(R.color.paper));
        board.getSettings().setJavaScriptEnabled(true);
        board.getSettings().setDomStorageEnabled(true);
        board.getSettings().setAllowFileAccess(false);
        board.getSettings().setAllowContentAccess(false);
        board.getSettings().setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        board.setWebViewClient(new WebViewClient() {
            @Override public void onPageStarted(WebView view, String url, Bitmap favicon) {
                exports.pageChanged();
            }

            @Override public void onPageFinished(WebView view, String url) {
                if (BundledSite.owns(Uri.parse(url))) exports.connect(view);
            }

            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return site.intercept(request);
            }

            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri target = request.getUrl();
                if (BundledSite.owns(target)) return false;
                String scheme = target.getScheme();
                if (request.hasGesture() && ("https".equals(scheme) || "http".equals(scheme) ||
                        "webcal".equals(scheme) || "mailto".equals(scheme))) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, target));
                    } catch (ActivityNotFoundException ignored) {
                        // This phone has no application for that external link.
                    }
                }
                return true;
            }
        });
        ServiceWorkerController.getInstance().setServiceWorkerClient(new ServiceWorkerClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebResourceRequest request) {
                return site.intercept(request);
            }
        });
        board.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> result, FileChooserParams params) {
                if (pendingFiles != null) pendingFiles.onReceiveValue(null);
                pendingFiles = result;
                Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
                Set<String> types = new LinkedHashSet<>();
                for (String accepted : params.getAcceptTypes()) {
                    for (String value : accepted.toLowerCase(Locale.ROOT).split(",")) {
                        switch (value.trim()) {
                            case ".json": case "application/json": types.add("application/json"); break;
                            case ".eml": case "message/rfc822": types.add("message/rfc822"); break;
                            case ".jpg": case ".jpeg": case "image/jpeg": types.add("image/jpeg"); break;
                            case ".png": case "image/png": types.add("image/png"); break;
                            case ".webp": case "image/webp": types.add("image/webp"); break;
                            case "image/*":
                                types.add("image/jpeg"); types.add("image/png"); types.add("image/webp"); break;
                        }
                    }
                }
                pick.setType(types.size() == 1 ? types.iterator().next() :
                    types.contains("application/json") ? "*/*" : "image/*");
                if (!types.isEmpty()) pick.putExtra(Intent.EXTRA_MIME_TYPES, types.toArray(new String[0]));
                pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                try {
                    startActivityForResult(pick, PICK_IMAGES);
                } catch (ActivityNotFoundException unavailable) {
                    pendingFiles.onReceiveValue(null);
                    pendingFiles = null;
                }
                return true;
            }
        });
        // Inset the viewport itself so fixed headers, dialogs and bottom navigation stay reachable.
        FrameLayout viewport = new FrameLayout(this);
        viewport.setBackgroundColor(getColor(R.color.paper));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            viewport.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets edges = insets.getInsets(WindowInsets.Type.systemBars() |
                    WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(edges.left, edges.top, edges.right, edges.bottom);
                return WindowInsets.CONSUMED;
            });
        } else {
            viewport.setFitsSystemWindows(true);
        }
        viewport.addView(board);
        setContentView(viewport);
        if (state == null || board.restoreState(state) == null) board.loadUrl(BundledSite.ORIGIN + "/");
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == DocumentExports.CREATE_DOCUMENT) {
            exports.result(resultCode == RESULT_OK && data != null ? data.getData() : null);
            return;
        }
        if (requestCode != PICK_IMAGES || pendingFiles == null) return;
        Uri[] selected = null;
        if (resultCode == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                int count = Math.min(4, data.getClipData().getItemCount());
                selected = new Uri[count];
                for (int i = 0; i < count; i++) selected[i] = data.getClipData().getItemAt(i).getUri();
            } else if (data.getData() != null) {
                selected = new Uri[]{data.getData()};
            }
        }
        pendingFiles.onReceiveValue(selected);
        pendingFiles = null;
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        board.saveState(state);
        exports.saveState(state);
    }

    @Override protected void onDestroy() {
        exports.close();
        super.onDestroy();
    }

    @Override public void onBackPressed() {
        board.evaluateJavascript("(function(){const d=document.querySelector('dialog[open]');"
            + "if(!d)return false;const b=d.querySelector('[data-action=back]')||d.querySelector('[data-action=close]');"
            + "if(!b)return false;b.click();return true;})()", handled -> {
            if ("true".equals(handled)) return;
            if (board.canGoBack()) board.goBack(); else finish();
        });
    }
}
