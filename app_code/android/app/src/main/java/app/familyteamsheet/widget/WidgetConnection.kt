package app.familyteamsheet.widget

import android.content.Context
import android.os.Handler
import android.os.Looper
import kotlin.concurrent.thread

/** Swaps a one-time code for the widget's key, then fills the widget. */
object WidgetConnection {
    fun connect(context: Context, code: String, done: (Result<Unit>) -> Unit) {
        val app = context.applicationContext
        val main = Handler(Looper.getMainLooper())
        thread {
            val result = runCatching {
                val key = AgendaApi.exchange(code.trim())
                AgendaStore(app).key = key
                AgendaStore(app).save(AgendaApi.agenda(key))
            }
            if (result.isSuccess) {
                RefreshWorker.schedule(app)
                RefreshWorker.now(app) // also redraws every Team Sheet widget
            }
            main.post { done(result.map { }) }
        }
    }

    fun disconnect(context: Context) {
        val store = AgendaStore(context)
        store.key?.let { key -> thread { AgendaApi.disconnect(key) } }
        store.clear()
        RefreshWorker.now(context)
    }
}
