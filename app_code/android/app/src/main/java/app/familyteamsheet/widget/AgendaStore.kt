package app.familyteamsheet.widget

import android.content.Context
import java.time.LocalDateTime
import java.time.ZoneId
import org.json.JSONObject

/** One thing on the agenda, as the server sends it. Times are the household's wall clock. */
data class AgendaItem(
    val title: String,
    val who: String,
    val colour: String,
    val start: String, // "YYYY-MM-DDTHH:MM", or "YYYY-MM-DD" when all day
    val end: String?,
    val timed: Boolean,
    val meet: String?, // "HH:MM" when earlier than the start
    val place: String,
    val link: String, // "#event=…" or "#routine=…@date"
)

data class Agenda(
    val household: String,
    val timezone: String,
    val fetchedAt: Long,
    val items: List<AgendaItem>,
) {
    /** What hasn't ended yet, judged now rather than when the agenda was fetched. */
    fun upcoming(): List<AgendaItem> {
        val now = runCatching { LocalDateTime.now(ZoneId.of(timezone)) }.getOrElse { LocalDateTime.now() }
        val nowStr = now.toString().take(16)
        val today = nowStr.take(10)
        return items.filter { i -> if (i.timed) (i.end ?: i.start) >= nowStr else (i.end ?: i.start).take(10) >= today }
    }
}

/**
 * The widget's key and its last agenda, kept in this app's private storage. The key can
 * only read one household's agenda and is revoked on the server when disconnecting.
 */
class AgendaStore(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("widget", Context.MODE_PRIVATE)

    var key: String?
        get() = prefs.getString("key", null)
        set(value) = prefs.edit().putString("key", value).apply()

    fun save(json: String) = prefs.edit().putString("agenda", json).putLong("fetchedAt", System.currentTimeMillis()).apply()

    fun clear() = prefs.edit().clear().apply()

    fun read(): Agenda? {
        val raw = prefs.getString("agenda", null) ?: return null
        return runCatching {
            val json = JSONObject(raw)
            val arr = json.getJSONArray("items")
            Agenda(
                household = json.optString("household"),
                timezone = json.optString("timezone", "Europe/Stockholm"),
                fetchedAt = prefs.getLong("fetchedAt", 0),
                items = List(arr.length()) { n ->
                    val o = arr.getJSONObject(n)
                    AgendaItem(
                        title = o.optString("title"),
                        who = o.optString("who"),
                        colour = o.optString("colour", "#475467"),
                        start = o.optString("start"),
                        end = o.optString("end").ifBlank { null }.takeUnless { o.isNull("end") },
                        timed = o.optBoolean("timed", true),
                        meet = o.optString("meet").ifBlank { null }.takeUnless { o.isNull("meet") },
                        place = o.optString("place"),
                        link = o.optString("link"),
                    )
                },
            )
        }.getOrNull()
    }
}
