package app.familyteamsheet.widget

import android.os.Build
import app.familyteamsheet.BuildConfig
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONObject

/** The widget's calls to the web app's /api (functions/src/api.js). */
object AgendaApi {
    class NotConnected : IOException("The widget is no longer connected.")

    /** Swaps the one-time code from the web page for the widget's own read-only key. */
    fun exchange(code: String): String {
        val body = JSONObject().put("code", code).put("device", "${Build.MANUFACTURER} ${Build.MODEL}").toString()
        val (status, text) = request("POST", "/api/widget/token", body = body)
        val json = JSONObject(text.ifBlank { "{}" })
        if (status != 200) throw IOException(json.optString("error", "Couldn't connect ($status)."))
        return json.getString("key")
    }

    /** The household's next commitments, as JSON (see widgetAgenda in functions/src/widget.js). */
    fun agenda(key: String, days: Int = 7): String {
        val (status, text) = request("GET", "/api/widget/agenda?days=$days", key = key)
        if (status == 401 || status == 410) throw NotConnected()
        if (status != 200) throw IOException("Agenda request failed ($status).")
        return text
    }

    fun disconnect(key: String) {
        runCatching { request("DELETE", "/api/widget/token", key = key) }
    }

    private fun request(method: String, path: String, key: String? = null, body: String? = null): Pair<Int, String> {
        val conn = URL(BuildConfig.ORIGIN + path).openConnection() as HttpURLConnection
        try {
            conn.requestMethod = method
            conn.connectTimeout = 15_000
            conn.readTimeout = 20_000
            conn.setRequestProperty("Accept", "application/json")
            key?.let { conn.setRequestProperty("Authorization", "Bearer $it") }
            if (body != null) {
                conn.doOutput = true
                conn.setRequestProperty("Content-Type", "application/json")
                conn.outputStream.use { it.write(body.toByteArray()) }
            }
            val status = conn.responseCode
            val stream = if (status in 200..299) conn.inputStream else conn.errorStream
            return status to (stream?.bufferedReader()?.use { it.readText() } ?: "")
        } finally {
            conn.disconnect()
        }
    }
}
