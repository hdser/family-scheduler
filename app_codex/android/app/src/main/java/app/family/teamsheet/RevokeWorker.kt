package app.family.teamsheet

import android.content.Context
import androidx.work.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject

internal class RevokeWorker(c: Context, params: WorkerParameters) : CoroutineWorker(c, params) {
    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val c = applicationContext
        try {
            for ((id, token) in WidgetStore.revocations(c)) {
                val status = WidgetApi.request("revoke", JSONObject(), token).status
                if (status !in 200..299 && status != 401 && status != 403) return@withContext Result.retry()
                WidgetStore.forgetRevocation(c, id)
            }
            Result.success()
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            Result.retry()
        }
    }
    companion object {
        fun unlink(c: Context) {
            WidgetStore.detach(c)
            val work = OneTimeWorkRequestBuilder<RevokeWorker>().setConstraints(schedulerNetwork).build()
            WorkManager.getInstance(c).enqueueUniqueWork("widget-revocations", ExistingWorkPolicy.APPEND_OR_REPLACE, work)
        }
    }
}
