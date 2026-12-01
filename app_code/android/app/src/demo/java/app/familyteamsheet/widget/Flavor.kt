package app.familyteamsheet.widget

import android.content.Context
import android.content.Intent
import android.net.Uri
import app.familyteamsheet.demo.DemoActivity

/** The demo app: the page inside the app hands the widget the sample family's agenda. */
object Flavor {
    const val CAN_REFRESH = false
    const val NEEDS_NETWORK = false
    const val NOT_READY_TEXT = "Open Team Sheet Demo to load the sample family."
    const val WAITING_TEXT = "Open Team Sheet Demo once to load the sample family."

    fun ready(context: Context) = true

    fun connectIntent(context: Context): Intent = appIntent(context, "")

    // Each link gets its own address, so each widget item opens its own event.
    fun appIntent(context: Context, link: String): Intent =
        Intent(Intent.ACTION_VIEW, Uri.parse("teamsheet-demo://open/${Uri.encode(link)}"), context, DemoActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

    /** Nothing to fetch: the app saves the agenda whenever the board changes. */
    suspend fun fetch(context: Context) {}

    fun widgetsRemoved(context: Context) {}
}
