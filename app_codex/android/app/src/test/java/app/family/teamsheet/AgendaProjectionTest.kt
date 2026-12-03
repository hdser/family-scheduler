package app.family.teamsheet

import java.time.format.DateTimeFormatter
import java.util.Locale
import java.time.ZoneId
import java.time.ZonedDateTime
import org.junit.Assert.*
import org.junit.Test

class AgendaProjectionTest {
    private val zone = ZoneId.of("Europe/Stockholm")
    private val midday = ZonedDateTime.parse("2026-10-25T13:00:00+01:00[Europe/Stockholm]")

    @Test fun preservesSharedCalendarDayAcrossClockChange() {
        assertTrue(isUpcoming("2026-10-25", "", midday))
        assertFalse(isUpcoming("2026-10-24", "", midday))
        assertTrue(isUpcoming("2026-10-23", "2026-10-26", midday))
        assertFalse(isUpcoming("2026-10-23", "2026-10-25", midday))
        assertEquals("All day", practicalLabel("2026-10-25", "", zone))
        assertEquals(13, eventTime("2026-10-25T12:00Z", zone)?.hour)
    }

    @Test fun keepsOngoingAndDropsEndedCommitments() {
        assertTrue(isUpcoming("2026-10-25T12:30", "2026-10-25T13:30", midday))
        assertFalse(isUpcoming("2026-10-25T12:30", "2026-10-25T13:00", midday))
        assertFalse(isUpcoming("bad", "", midday))
    }

    @Test fun showsMeetingTimeWhenEarlierThanStart() {
        assertTrue(practicalLabel("2026-10-25T14:00", "2026-10-25T13:30", zone).startsWith("Meet "))
        assertFalse(practicalLabel("2026-10-25T14:00", "", zone).startsWith("Meet "))
        val clock = DateTimeFormatter.ofPattern("h:mm a", Locale.US)
        assertEquals("Meet 1:30 PM", practicalLabel("2026-10-25T14:00", "2026-10-25T13:30", zone, clock))
    }
}
