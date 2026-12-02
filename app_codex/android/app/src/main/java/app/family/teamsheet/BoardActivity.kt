package app.family.teamsheet

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.browser.customtabs.CustomTabColorSchemeParams
import androidx.browser.customtabs.CustomTabsIntent
import com.google.androidbrowserhelper.trusted.LauncherActivity

class BoardActivity : LauncherActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        val uri = intent.data
        if (intent.action == Intent.ACTION_VIEW && (uri == null || !isBoardUri(uri))) {
            intent = Intent(Intent.ACTION_MAIN)
        }
        super.onCreate(savedInstanceState)
        if (WidgetStore.state(this).token != null) AgendaWorker.refresh(this)
    }

    override fun launchTwa() {
        // Loopback has no public asset association. Open its real browser session directly.
        if (BuildConfig.LOCAL_EMULATORS &&
            (intent.action == Intent.ACTION_MAIN || intent.action == Intent.ACTION_VIEW)) {
            val origin = Uri.parse(BuildConfig.WEB_ORIGIN + "/")
            val target = intent.data?.takeIf(::isBoardUri) ?: origin
            fun bars(color: Int) = CustomTabColorSchemeParams.Builder()
                .setToolbarColor(color).setNavigationBarColor(color).build()
            CustomTabsIntent.Builder().setShowTitle(true)
                .setColorScheme(CustomTabsIntent.COLOR_SCHEME_SYSTEM)
                .setColorSchemeParams(CustomTabsIntent.COLOR_SCHEME_LIGHT, bars(getColor(R.color.browser_light)))
                .setColorSchemeParams(CustomTabsIntent.COLOR_SCHEME_DARK, bars(getColor(R.color.browser_dark)))
                .build().launchUrl(this, target)
            finish()
            return
        }
        super.launchTwa()
    }
}

internal fun isBoardUri(uri: Uri): Boolean {
    val origin = Uri.parse(BuildConfig.WEB_ORIGIN)
    return uri.scheme == origin.scheme && uri.encodedAuthority == origin.encodedAuthority
}

internal fun boardIntent(context: Context, path: String = "/"): Intent {
    val target = when {
        path.startsWith("/") && !path.startsWith("//") -> Uri.parse(BuildConfig.WEB_ORIGIN + path)
        else -> Uri.parse(path)
    }
    val destination = if (isBoardUri(target)) target else Uri.parse(BuildConfig.WEB_ORIGIN + "/")
    return Intent(context, BoardActivity::class.java).setAction(Intent.ACTION_VIEW).setData(destination)
}
