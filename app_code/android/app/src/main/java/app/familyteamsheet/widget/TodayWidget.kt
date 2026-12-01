package app.familyteamsheet.widget

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.GlanceTheme
import androidx.glance.LocalContext
import androidx.glance.LocalSize
import androidx.glance.action.ActionParameters
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import app.familyteamsheet.BuildConfig
import com.google.androidbrowserhelper.trusted.LauncherActivity
import java.text.DateFormat
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Date
import java.util.Locale
import kotlin.concurrent.thread

/**
 * "Team Sheet · Today": the household's next commitment, when to be there, and what follows.
 * Reads the agenda the RefreshWorker saved, so it shows the last known plan when offline.
 * Tapping an item opens it in the app; tapping the header opens the app.
 */
class TodayWidget : GlanceAppWidget() {
    override val sizeMode = SizeMode.Exact

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val store = AgendaStore(context)
        val connected = store.key != null
        val agenda = store.read()
        provideContent {
            GlanceTheme {
                when {
                    !connected -> NotConnected()
                    agenda == null -> Message("Getting your plans…")
                    else -> AgendaView(agenda)
                }
            }
        }
    }
}

class TodayWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = TodayWidget()

    override fun onEnabled(context: Context) {
        super.onEnabled(context)
        RefreshWorker.schedule(context)
        RefreshWorker.now(context)
    }

    /** The last widget was removed: stop refreshing and revoke the widget's key. */
    override fun onDisabled(context: Context) {
        super.onDisabled(context)
        RefreshWorker.cancel(context)
        val store = AgendaStore(context)
        store.key?.let { key -> thread { AgendaApi.disconnect(key) } }
        store.clear()
    }
}

class RefreshAction : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        RefreshWorker.now(context)
    }
}

/** Opens the web app full screen, at a link inside it ("#event=…") or at the start. */
fun openApp(context: Context, link: String = ""): Intent =
    Intent(Intent.ACTION_VIEW, Uri.parse("${BuildConfig.ORIGIN}/$link"))
        .setClass(context, LauncherActivity::class.java)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

private val pad = 14.dp

@Composable
private fun Card(content: @Composable () -> Unit) {
    Column(
        modifier = GlanceModifier.fillMaxSize().background(GlanceTheme.colors.widgetBackground).cornerRadius(20.dp).padding(pad),
    ) { content() }
}

@Composable
private fun NotConnected() {
    val context = LocalContext.current
    Card {
        Column(modifier = GlanceModifier.fillMaxSize().clickable(actionStartActivity(Intent(context, ConnectActivity::class.java)))) {
            Text("Team Sheet", style = TextStyle(fontWeight = FontWeight.Bold, fontSize = 16.sp, color = GlanceTheme.colors.onSurface))
            Spacer(GlanceModifier.height(6.dp))
            Text(
                "Tap to connect your household and see what's next here.",
                style = TextStyle(fontSize = 13.sp, color = GlanceTheme.colors.onSurfaceVariant),
            )
        }
    }
}

@Composable
private fun Message(text: String) {
    val context = LocalContext.current
    Card {
        Column(modifier = GlanceModifier.fillMaxSize().clickable(actionStartActivity(openApp(context)))) {
            Text("Team Sheet", style = TextStyle(fontWeight = FontWeight.Bold, fontSize = 16.sp, color = GlanceTheme.colors.onSurface))
            Spacer(GlanceModifier.height(6.dp))
            Text(text, style = TextStyle(fontSize = 13.sp, color = GlanceTheme.colors.onSurfaceVariant))
        }
    }
}

@Composable
private fun AgendaView(agenda: Agenda) {
    val context = LocalContext.current
    val items = agenda.upcoming()
    val height = LocalSize.current.height
    val more = when {
        height < 150.dp -> 0
        height < 230.dp -> 2
        else -> 4
    }
    val today = runCatching { LocalDateTime.now(ZoneId.of(agenda.timezone)) }.getOrElse { LocalDateTime.now() }.toLocalDate()
    val updated = DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(agenda.fetchedAt))

    Card {
        Row(modifier = GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(
                agenda.household.ifBlank { "Team Sheet" },
                modifier = GlanceModifier.defaultWeight().clickable(actionStartActivity(openApp(context))),
                style = TextStyle(fontWeight = FontWeight.Bold, fontSize = 13.sp, color = GlanceTheme.colors.onSurface),
                maxLines = 1,
            )
            Text(
                "Updated $updated ↻",
                modifier = GlanceModifier.clickable(actionRunCallback<RefreshAction>()),
                style = TextStyle(fontSize = 11.sp, color = GlanceTheme.colors.onSurfaceVariant),
            )
        }
        Spacer(GlanceModifier.height(10.dp))
        if (items.isEmpty()) {
            Text("Nothing planned for the next 7 days.", style = TextStyle(fontSize = 14.sp, color = GlanceTheme.colors.onSurfaceVariant))
            return@Card
        }
        Next(items.first(), today)
        items.drop(1).take(more).forEach { Later(it, today) }
    }
}

/** The next commitment: "Alva · Meet 08:30 · Autumn Cup 09:00", its day and where. */
@Composable
private fun Next(item: AgendaItem, today: LocalDate) {
    val context = LocalContext.current
    val time = if (item.timed) item.start.drop(11).take(5) else "All day"
    val line = listOfNotNull(item.who.ifBlank { null }, item.meet?.let { "Meet $it" }, "${item.title} $time".trim()).joinToString(" · ")
    Row(modifier = GlanceModifier.fillMaxWidth().clickable(actionStartActivity(openApp(context, item.link)))) {
        Box(modifier = GlanceModifier.width(4.dp).height(52.dp).background(colour(item.colour)).cornerRadius(2.dp)) {}
        Spacer(GlanceModifier.width(10.dp))
        Column {
            Text(dayLabel(item.start, today).uppercase(Locale.getDefault()), style = TextStyle(fontSize = 11.sp, fontWeight = FontWeight.Medium, color = GlanceTheme.colors.onSurfaceVariant))
            Text(line, style = TextStyle(fontSize = 16.sp, fontWeight = FontWeight.Bold, color = GlanceTheme.colors.onSurface), maxLines = 2)
            if (item.place.isNotBlank()) {
                Text(item.place, style = TextStyle(fontSize = 12.sp, color = GlanceTheme.colors.onSurfaceVariant), maxLines = 1)
            }
        }
    }
    Spacer(GlanceModifier.height(8.dp))
}

@Composable
private fun Later(item: AgendaItem, today: LocalDate) {
    val context = LocalContext.current
    val day = dayLabel(item.start, today)
    val time = if (item.timed) item.start.drop(11).take(5) else ""
    Row(
        modifier = GlanceModifier.fillMaxWidth().padding(vertical = 3.dp).clickable(actionStartActivity(openApp(context, item.link))),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(modifier = GlanceModifier.size(8.dp).background(colour(item.colour)).cornerRadius(4.dp)) {}
        Spacer(GlanceModifier.width(8.dp))
        Text(
            "$day $time".trim(),
            modifier = GlanceModifier.width(92.dp),
            style = TextStyle(fontSize = 12.sp, color = GlanceTheme.colors.onSurfaceVariant),
            maxLines = 1,
        )
        Text(
            listOf(item.who, item.title).filter { it.isNotBlank() }.joinToString(" · "),
            style = TextStyle(fontSize = 13.sp, color = GlanceTheme.colors.onSurface),
            maxLines = 1,
        )
    }
}

private fun dayLabel(start: String, today: LocalDate): String {
    val day = runCatching { LocalDate.parse(start.take(10)) }.getOrNull() ?: return ""
    return when (day) {
        today -> "Today"
        today.plusDays(1) -> "Tomorrow"
        else -> day.format(DateTimeFormatter.ofPattern("EEE d MMM", Locale.getDefault()))
    }
}

private fun colour(hex: String): ColorProvider =
    ColorProvider(runCatching { Color(android.graphics.Color.parseColor(hex)) }.getOrElse { Color(0xFF475467) })
