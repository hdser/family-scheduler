package app.familyteamsheet.widget

import android.content.Context
import android.content.Intent
import android.net.Uri
import app.familyteamsheet.BuildConfig
import com.google.androidbrowserhelper.trusted.LauncherActivity
import kotlin.concurrent.thread
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** The connected app: the widget is paired with the household and asks the server for the agenda. */
object Flavor {
    const val CAN_REFRESH = true
    const val NEEDS_NETWORK = true
    const val NOT_READY_TEXT = "Tap to connect your household and see what's next here."
    const val WAITING_TEXT = "Getting your plans…"

    fun ready(context: Context) = AgendaStore(context).key != null

    fun connectIntent(context: Context): Intent = Intent(context, ConnectActivity::class.java)

    /** The web app full screen in Chrome, at a link inside it ("#event=…") or at the start. */
    fun appIntent(context: Context, link: String): Intent =
        Intent(Intent.ACTION_VIEW, Uri.parse("${BuildConfig.ORIGIN}/$link"))
            .setClass(context, LauncherActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

    suspend fun fetch(context: Context) {
        val store = AgendaStore(context)
        val key = store.key ?: return
        store.save(withContext(Dispatchers.IO) { AgendaApi.agenda(key) })
    }

    /** The last widget was removed: revoke its key on the server and forget it here. */
    fun widgetsRemoved(context: Context) {
        val store = AgendaStore(context)
        store.key?.let { key -> thread { AgendaApi.disconnect(key) } }
        store.clear()
    }
}
