package app.family.teamsheet

import android.content.Context
import androidx.glance.appwidget.updateAll
import androidx.work.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

// A USB-reversed localhost connection is available without a validated Wi-Fi or mobile network.
internal val schedulerNetwork = if (BuildConfig.LOCAL_EMULATORS) Constraints.NONE
    else Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

internal class AgendaWorker(c: Context, params: WorkerParameters) : CoroutineWorker(c, params) {
    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val c = applicationContext
        try {
            val prior = WidgetStore.state(c)
            if (prior.token == null && prior.code != null) {
                if (!prior.pending) {
                    WidgetStore.replace(c, prior, JSONObject())
                    AgendaWidget().updateAll(c)
                    return@withContext Result.success()
                }
                val result = WidgetApi.request("exchange", JSONObject().put("code", prior.code).put("deviceSecret", prior.secret))
                when {
                    result.status == 202 || result.json.optBoolean("pending") -> return@withContext Result.retry()
                    result.status == 200 && result.json.optString("token").isNotBlank() ->
                        WidgetStore.replace(c, prior, JSONObject().put("token", result.json.getString("token")))
                    shouldRetry(result.status) -> return@withContext Result.retry()
                    else -> WidgetStore.replace(c, prior, JSONObject())
                }
            }
            val active = WidgetStore.state(c)
            active.token?.let { token ->
                val result = try {
                    WidgetApi.request("agenda", token = token)
                } catch (failure: java.io.IOException) {
                    markUnavailable(c, active)
                    throw failure
                }
                when {
                    result.status == 401 || result.status == 403 -> WidgetStore.replace(c, active, JSONObject())
                    shouldRetry(result.status) -> {
                        markUnavailable(c, active)
                        return@withContext Result.retry()
                    }
                    result.status == 200 -> {
                        val items = result.json.getJSONArray("items")
                        val compact = JSONArray()
                        for (i in 0 until minOf(items.length(), 4)) {
                            val row = items.getJSONObject(i)
                            val next = JSONObject()
                            for (name in listOf("title", "practical", "start", "end", "allDay", "place", "href", "people", "person", "meet")) {
                                if (row.has(name) && !row.isNull(name)) next.put(name, row.get(name))
                            }
                            if (next.optString("person").isBlank()) {
                                val people = next.optJSONArray("people")
                                if (people != null) {
                                    val names = (0 until people.length()).map { people.optString(it) }.filter { it.isNotBlank() }
                                    next.put("person", names.joinToString(", "))
                                }
                            }
                            next.remove("people")
                            compact.put(next)
                        }
                        val agenda = JSONObject().put("items", compact)
                            .put("updatedAt", result.json.optString("updatedAt"))
                            .put("date", result.json.optString("date"))
                            .put("timezone", result.json.optString("timezone", "UTC"))
                        WidgetStore.replace(c, active, JSONObject().put("token", token).put("agenda", agenda)
                            .put("fetchedAt", System.currentTimeMillis()))
                    }
                    else -> markUnavailable(c, active)
                }
            }
            AgendaWidget().updateAll(c)
            Result.success()
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            Result.retry()
        }
    }

    private suspend fun markUnavailable(c: Context, active: WidgetState) {
        if (WidgetStore.replace(c, active, JSONObject(active.data.toString()).put("refreshError", true))) {
            AgendaWidget().updateAll(c)
        }
    }

    private fun shouldRetry(code: Int) = code == 408 || code == 429 || code >= 500

    companion object {
        private const val PERIODIC = "agenda-periodic"
        private const val REFRESH = "agenda-refresh"
        fun schedule(c: Context) {
            val job = PeriodicWorkRequestBuilder<AgendaWorker>(30, TimeUnit.MINUTES).setConstraints(schedulerNetwork).build()
            WorkManager.getInstance(c).enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.KEEP, job)
        }
        fun refresh(c: Context) {
            val job = OneTimeWorkRequestBuilder<AgendaWorker>().setConstraints(schedulerNetwork)
                .setBackoffCriteria(BackoffPolicy.LINEAR, 10, TimeUnit.SECONDS).build()
            WorkManager.getInstance(c).enqueueUniqueWork(REFRESH, ExistingWorkPolicy.KEEP, job)
        }
        fun stop(c: Context) {
            WorkManager.getInstance(c).cancelUniqueWork(PERIODIC)
            WorkManager.getInstance(c).cancelUniqueWork(REFRESH)
        }
    }
}
