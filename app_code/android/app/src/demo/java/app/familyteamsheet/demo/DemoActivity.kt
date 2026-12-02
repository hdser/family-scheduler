package app.familyteamsheet.demo

import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.glance.appwidget.updateAll
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewClientCompat
import app.familyteamsheet.widget.AgendaStore
import app.familyteamsheet.widget.RefreshWorker
import app.familyteamsheet.widget.TodayWidget
import java.io.ByteArrayInputStream
import java.io.IOException
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

/**
 * The demo app: Team Sheet's web app, bundled in the APK (the files in web/dist), with the
 * sample family. It runs at https://appassets.androidplatform.net, served from the app's own
 * files, so it works without an account or a connection, and keeps edits on the phone.
 *   - window.TeamSheetNative.saveAgenda(json): the page hands the Today widget its agenda
 *   - "Share → Team Sheet Demo": shared text and images go to the page's add sheet
 *   - a widget tap opens the app at that event (#event=…)
 */
class DemoActivity : ComponentActivity() {
    companion object {
        const val HOST = "appassets.androidplatform.net"
        const val ORIGIN = "https://$HOST"
        private const val MAX_BYTES = 10 * 1024 * 1024
    }

    private lateinit var web: WebView
    private var loaded = false
    private var pendingShare: String? = null
    private val shared = ConcurrentHashMap<String, Pair<String, ByteArray>>()

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        web = WebView(this)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.addJavascriptInterface(Bridge(), "TeamSheetNative")

        val loader = WebViewAssetLoader.Builder()
            .setDomain(HOST)
            .addPathHandler("/__share/") { path -> shared[path]?.let { (type, bytes) -> WebResourceResponse(type, null, ByteArrayInputStream(bytes)) } }
            .addPathHandler("/") { path -> site(path) }
            .build()
        web.webViewClient = object : WebViewClientCompat() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                loader.shouldInterceptRequest(request.url)

            // Directions, club pages and the like open in their own apps.
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (request.url.host == HOST) return false
                runCatching { startActivity(Intent(Intent.ACTION_VIEW, request.url)) }
                return true
            }

            override fun onPageFinished(view: WebView, url: String) {
                loaded = true
                pendingShare?.let { deliver(it) }
                pendingShare = null
            }
        }

        // Keep the page clear of the status bar, navigation bar and keyboard.
        ViewCompat.setOnApplyWindowInsetsListener(web) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime())
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }
        setContentView(web)

        // Back (button or gesture, every Android version) closes an open sheet or goes to the
        // previous view; the page keeps a history step for both.
        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    if (web.canGoBack()) {
                        web.goBack()
                    } else {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                    }
                }
            },
        )

        if (savedInstanceState == null || web.restoreState(savedInstanceState) == null) {
            web.loadUrl("$ORIGIN/${linkOf(intent)}")
        }
        handleShare(intent)
        RefreshWorker.schedule(this) // redraws the widget every 30 minutes
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val link = linkOf(intent)
        if (link.startsWith("#")) web.evaluateJavascript("location.hash=${JSONObject.quote(link)}", null)
        handleShare(intent)
    }

    /** "#event=…" from a widget tap (teamsheet-demo://open/<link>), or "" for the start. */
    private fun linkOf(intent: Intent?): String {
        val data = intent?.data ?: return ""
        if (data.scheme != "teamsheet-demo") return ""
        return Uri.decode(data.path.orEmpty().removePrefix("/"))
    }

    /** The bundled web app; any path that isn't a file gets the app's page. */
    private fun site(path: String): WebResourceResponse? {
        val file = path.ifEmpty { "index.html" }
        return open(file) ?: if (!file.substringAfterLast('/').contains('.')) open("index.html") else null
    }

    private fun open(file: String): WebResourceResponse? = try {
        WebResourceResponse(mimeOf(file), null, assets.open(file))
    } catch (e: IOException) {
        if (file == "index.html") {
            val html = "<p style='font:16px sans-serif;padding:24px'>${getString(app.familyteamsheet.R.string.demo_missing)}</p>"
            WebResourceResponse("text/html", "utf-8", ByteArrayInputStream(html.toByteArray()))
        } else {
            null
        }
    }

    private fun mimeOf(file: String) = when (file.substringAfterLast('.', "").lowercase()) {
        "html" -> "text/html"
        "js", "mjs" -> "text/javascript"
        "css" -> "text/css"
        "json", "map" -> "application/json"
        "webmanifest" -> "application/manifest+json"
        "png" -> "image/png"
        "svg" -> "image/svg+xml"
        "ico" -> "image/x-icon"
        "woff2" -> "font/woff2"
        else -> "application/octet-stream"
    }

    /* ---------- Share → Team Sheet Demo ---------- */

    private fun handleShare(intent: Intent?) {
        val action = intent?.action ?: return
        if (action != Intent.ACTION_SEND && action != Intent.ACTION_SEND_MULTIPLE) return
        val uris = mutableListOf<Uri>()
        if (action == Intent.ACTION_SEND) streamOf(intent)?.let { uris.add(it) } else uris.addAll(streamsOf(intent))
        val files = JSONArray()
        for (uri in uris.take(4)) {
            val type = contentResolver.getType(uri) ?: "image/jpeg"
            if (!type.startsWith("image/")) continue
            val bytes = runCatching { contentResolver.openInputStream(uri)?.use { it.readBytes() } }.getOrNull() ?: continue
            if (bytes.size > MAX_BYTES) continue
            val path = "${UUID.randomUUID()}"
            shared[path] = type to bytes
            files.put(JSONObject().put("url", "$ORIGIN/__share/$path").put("name", "Shared image ${files.length() + 1}").put("type", type))
        }
        val payload = JSONObject()
            .put("title", intent.getStringExtra(Intent.EXTRA_SUBJECT) ?: "")
            .put("text", intent.getStringExtra(Intent.EXTRA_TEXT) ?: "")
            .put("files", files)
            .toString()
        setIntent(Intent(this, DemoActivity::class.java)) // don't share it again after a rotation
        if (loaded) deliver(payload) else pendingShare = payload
    }

    @Suppress("DEPRECATION")
    private fun streamOf(intent: Intent): Uri? =
        if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java) else intent.getParcelableExtra(Intent.EXTRA_STREAM)

    @Suppress("DEPRECATION")
    private fun streamsOf(intent: Intent): List<Uri> =
        (if (Build.VERSION.SDK_INT >= 33) intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java) else intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM))
            ?: emptyList()

    // The page takes it now, or picks it up when it has started (window.__pendingShare).
    private fun deliver(payload: String) {
        web.evaluateJavascript("window.__teamsheetShare ? window.__teamsheetShare($payload) : (window.__pendingShare = $payload)", null)
    }

    /* ---------- what the page can ask of the app ---------- */

    private inner class Bridge {
        @JavascriptInterface
        fun saveAgenda(json: String) {
            AgendaStore(applicationContext).save(json)
            CoroutineScope(Dispatchers.Default).launch { TodayWidget().updateAll(applicationContext) }
        }
    }
}
