package app.family.teamsheet

import java.time.*
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

internal fun eventTime(value: String, zone: ZoneId): ZonedDateTime? = runCatching {
    OffsetDateTime.parse(value).atZoneSameInstant(zone)
}.getOrElse {
    runCatching { LocalDateTime.parse(value).atZone(zone) }.getOrNull()
}

internal fun isUpcoming(start: String, end: String, now: ZonedDateTime): Boolean {
    if (start.length == 10) return runCatching { !LocalDate.parse(start).isBefore(now.toLocalDate()) }.getOrDefault(false)
    return (eventTime(end, now.zone) ?: eventTime(start, now.zone))?.isAfter(now) == true
}

internal fun practicalLabel(start: String, practical: String, zone: ZoneId,
                           clock: DateTimeFormatter = DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT)): String {
    if (start.length == 10) return "All day"
    val show = practical.ifBlank { start }
    val time = eventTime(show, zone) ?: return ""
    val formatted = time.format(clock)
    return if (show != start) "Meet " + formatted else formatted
}
