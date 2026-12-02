package app.family.teamsheet

import android.content.Context
import android.content.Intent
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.LocalSize
import androidx.glance.GlanceModifier
import androidx.glance.action.ActionParameters
import androidx.glance.action.clickable
import androidx.glance.appwidget.*
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.background
import androidx.glance.color.ColorProvider
import androidx.glance.layout.*
import androidx.glance.text.*
import java.time.*
import java.time.format.DateTimeFormatter

private val ink = ColorProvider(day = Color(0xff12161d), night = Color(0xffe8ecf1))
private val muted = ColorProvider(day = Color(0xff5b6370), night = Color(0xff98a2b3))
private val accent = ColorProvider(day = Color(0xff1f4fd8), night = Color(0xff7c9bff))
private val panel = ColorProvider(day = Color.White, night = Color(0xff151a22))

internal class AgendaWidget : GlanceAppWidget() {
    override val sizeMode = SizeMode.Responsive(setOf(DpSize(180.dp, 110.dp), DpSize(245.dp, 185.dp), DpSize(245.dp, 245.dp)))

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        provideContent {
            val revision by WidgetStore.changes.collectAsState()
            val state = remember(revision) { WidgetStore.state(context) }
            val snapshot = state.agenda
            val zone = runCatching { ZoneId.of(snapshot?.optString("timezone")) }.getOrDefault(ZoneId.systemDefault())
            val items = snapshot?.optJSONArray("items")
            val now = ZonedDateTime.now(zone)
            val clock = DateTimeFormatter.ofPattern(if (android.text.format.DateFormat.is24HourFormat(context)) "HH:mm" else "h:mm a")
            val snapshotDay = snapshot?.optString("date").orEmpty()
            val sameDay = snapshotDay.isBlank() || snapshotDay == now.toLocalDate().toString()
            val recent = sameDay && System.currentTimeMillis() - state.data.optLong("fetchedAt") < Duration.ofHours(12).toMillis()
            val large = LocalSize.current.height >= 185.dp
            val rows = if (recent && items != null) (0 until items.length()).mapNotNull { items.optJSONObject(it) }
                .filter { isUpcoming(it.optString("start"), it.optString("end"), now) } else emptyList()
            val first = rows.firstOrNull()
            val settings = actionStartActivity(Intent(context, WidgetSettingsActivity::class.java))
            Column(GlanceModifier.fillMaxSize().background(panel).padding(12.dp)) {
                Row(GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text("Family agenda", GlanceModifier.defaultWeight().clickable(settings),
                        style = TextStyle(color = muted, fontSize = 13.sp, fontWeight = FontWeight.Bold))
                    Text("Refresh", GlanceModifier.clickable(actionRunCallback<RefreshAgenda>()).padding(4.dp),
                        style = TextStyle(color = accent, fontSize = 12.sp))
                }
                Spacer(GlanceModifier.height(4.dp))
                if (state.token == null) {
                    Text(if (state.pending) "Finish linking" else "Link your household",
                        GlanceModifier.fillMaxWidth().clickable(settings).padding(vertical = 8.dp),
                        style = TextStyle(color = ink, fontSize = 18.sp, fontWeight = FontWeight.Bold))
                } else {
                    val open = actionStartActivity(boardIntent(context, first?.optString("href").orEmpty()))
                    Text(first?.optString("title") ?: when {
                        state.data.optBoolean("refreshError") && snapshot == null -> "Can’t refresh. Tap Refresh to retry."
                        snapshot == null -> "Getting your schedule…"
                        !recent -> "Refresh for the latest schedule"
                        else -> "No more commitments today"
                    }, GlanceModifier.fillMaxWidth().clickable(open),
                        style = TextStyle(color = ink, fontSize = 18.sp, fontWeight = FontWeight.Bold), maxLines = 2)
                    if (first != null) {
                        val detail = listOf(practicalLabel(first.optString("start"), first.optString("practical"), zone, clock),
                            first.optString("person").ifBlank { "Family" }).filter { it.isNotBlank() }.joinToString(" · ")
                        Text(detail, GlanceModifier.clickable(open), style = TextStyle(color = muted, fontSize = 14.sp), maxLines = 1)
                        if (large && first.optString("place").isNotBlank()) {
                            Text(first.optString("place"), GlanceModifier.clickable(open), style = TextStyle(color = muted, fontSize = 13.sp), maxLines = 1)
                        }
                        if (large) for (other in rows.drop(1).take(if (LocalSize.current.height >= 245.dp) 2 else 1)) {
                            val summary = listOf(practicalLabel(other.optString("start"), other.optString("practical"), zone, clock),
                                other.optString("person"), other.optString("title")).filter { it.isNotBlank() }.joinToString(" · ")
                            Text(summary, GlanceModifier.fillMaxWidth().clickable(actionStartActivity(boardIntent(context, other.optString("href")))).padding(top = 5.dp),
                                style = TextStyle(color = ink, fontSize = 13.sp), maxLines = 2)
                        }
                    }
                    val asOf = state.data.optLong("fetchedAt")
                    if (asOf > 0) {
                        val fetched = Instant.ofEpochMilli(asOf).atZone(zone)
                        val checked = fetched.format(DateTimeFormatter.ofPattern("EEE")) + " " + fetched.format(clock)
                        Text((if (state.data.optBoolean("refreshError")) "Offline · Checked " else "Checked ") + checked, style = TextStyle(color = muted, fontSize = 11.sp))
                    }
                }
            }
        }
    }
}

class RefreshAgenda : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        AgendaWorker.refresh(context)
    }
}

class AgendaReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = AgendaWidget()
    override fun onEnabled(context: Context) {
        super.onEnabled(context)
        AgendaWorker.schedule(context)
        AgendaWorker.refresh(context)
    }
    override fun onDisabled(context: Context) {
        super.onDisabled(context)
        AgendaWorker.stop(context)
        RevokeWorker.unlink(context)
    }
}
