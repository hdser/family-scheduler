package app.family.teamsheet

import android.os.Bundle
import android.view.Gravity
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.glance.appwidget.updateAll
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.*
import org.json.JSONObject
import java.time.Instant

class WidgetSettingsActivity : ComponentActivity() {
    private lateinit var message: TextView
    private lateinit var link: Button
    private var watch: Job? = null
    private var busy = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val d = resources.displayMetrics.density
        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_VERTICAL
            val pad = (24 * d).toInt()
            setPadding(pad, pad, pad, pad)
            setBackgroundColor(getColor(R.color.paper))
        }
        layout.addView(TextView(this).apply {
            text = "Family agenda widget"
            textSize = 26f
            setTextColor(getColor(R.color.ink))
        })
        message = TextView(this).apply {
            textSize = 17f
            setTextColor(getColor(R.color.muted))
            setPadding(0, (16*d).toInt(), 0, (16*d).toInt())
        }
        layout.addView(message)
        link = Button(this).apply { setOnClickListener { handleAction() } }
        layout.addView(link)
        layout.addView(Button(this).apply { text = "Done"; setOnClickListener { finish() } })
        setContentView(layout)
        render()
    }

    override fun onStart() {
        super.onStart()
        watch = lifecycleScope.launch {
            while (isActive) {
                val state = WidgetStore.state(this@WidgetSettingsActivity)
                if (state.pending) AgendaWorker.refresh(this@WidgetSettingsActivity)
                render()
                delay(3000)
            }
        }
    }
    override fun onStop() { watch?.cancel(); super.onStop() }

    private var failure: String? = null
    private fun render() {
        val state = WidgetStore.state(this)
        message.text = failure ?: when {
            busy -> "Contacting your household…"
            state.token != null -> "This phone can show the linked household’s next commitment."
            state.pending -> "Approve access in the app. The widget will update after you approve."
            else -> "Sign in and choose the household to show on your home screen. Anyone using this phone can see the widget."
        }
        link.isEnabled = !busy
        link.text = when {
            state.token != null -> "Unlink this phone’s widget"
            state.pending -> "Open approval"
            else -> "Connect household"
        }
    }

    private fun handleAction() {
        if (busy) return
        val state = WidgetStore.state(this)
        if (state.token != null) {
            RevokeWorker.unlink(this)
            lifecycleScope.launch { AgendaWidget().updateAll(this@WidgetSettingsActivity) }
            failure = null
            render()
            return
        }
        if (state.pending) { openApproval(state.code!!); return }
        busy = true
        failure = null
        render()
        lifecycleScope.launch {
            try {
                val result = withContext(Dispatchers.IO) { WidgetApi.request("pair", JSONObject()) }
                check(result.status in 200..299)
                val code = result.json.getString("code")
                check(code.isNotBlank() && result.json.getString("deviceSecret").isNotBlank())
                val rawExpiry = result.json.optString("expiresAt")
                val numericExpiry = rawExpiry.toLongOrNull()
                val until = numericExpiry?.let { if (it < 10_000_000_000L) it * 1000 else it }
                    ?: runCatching { Instant.parse(rawExpiry).toEpochMilli() }.getOrDefault(System.currentTimeMillis() + 300_000)
                val pending = JSONObject().put("code", code).put("deviceSecret", result.json.getString("deviceSecret"))
                    .put("pairUntil", until)
                if (WidgetStore.replace(this@WidgetSettingsActivity, state, pending)) {
                    AgendaWorker.schedule(this@WidgetSettingsActivity)
                    AgendaWorker.refresh(this@WidgetSettingsActivity)
                    AgendaWidget().updateAll(this@WidgetSettingsActivity)
                    openApproval(code)
                }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                failure = "Couldn’t reach the scheduler. Check your connection and try again."
            } finally { busy = false; render() }
        }
    }
    private fun openApproval(code: String) {
        startActivity(boardIntent(this, "/?pair=" + android.net.Uri.encode(code)))
    }
}
