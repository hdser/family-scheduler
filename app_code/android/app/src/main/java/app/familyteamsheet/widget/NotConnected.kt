package app.familyteamsheet.widget

import java.io.IOException

/** The widget's household link was revoked or the household removed: connect again. */
class NotConnected : IOException("The widget is no longer connected.")
