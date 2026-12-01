package app.family.teamsheet

import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

internal data class WidgetResponse(val status: Int, val json: JSONObject)
internal object WidgetApi {
    fun request(path: String, data: JSONObject? = null, token: String? = null): WidgetResponse {
        val conn = URL(BuildConfig.WEB_ORIGIN + "/api/widget/" + path).openConnection() as HttpURLConnection
        conn.connectTimeout = 12_000
        conn.readTimeout = 15_000
        conn.instanceFollowRedirects = false
        conn.useCaches = false
        conn.setRequestProperty("Accept", "application/json")
        if (token != null) conn.setRequestProperty("Authorization", "Bearer " + token)
        return try {
            if (data != null) {
                conn.requestMethod = "POST"
                conn.doOutput = true
                conn.setRequestProperty("Content-Type", "application/json")
                conn.outputStream.use { it.write(data.toString().toByteArray(Charsets.UTF_8)) }
            }
            val code = conn.responseCode
            if (code !in 200..299) return WidgetResponse(code, JSONObject())
            val body = conn.inputStream.bufferedReader().use { reader ->
                val out = StringBuilder()
                val buf = CharArray(2048)
                while (true) {
                    val count = reader.read(buf)
                    if (count < 0) break
                    if (out.length + count > 65536) throw IOException("Widget response too large")
                    out.append(buf, 0, count)
                }
                out.toString()
            }
            WidgetResponse(code, if (body.isBlank()) JSONObject() else JSONObject(body))
        } finally {
            conn.disconnect()
        }
    }
}
