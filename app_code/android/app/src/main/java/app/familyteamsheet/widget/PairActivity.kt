package app.familyteamsheet.widget

import android.app.Activity
import android.os.Bundle
import android.widget.Toast

/** Receives teamsheet://widget-pair?code=… from the /widget/link page and connects the widget. */
class PairActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val code = intent?.data?.getQueryParameter("code")
        if (code.isNullOrBlank()) {
            finish()
            return
        }
        WidgetConnection.connect(this, code) { result ->
            val message = result.fold({ "Widget connected" }, { it.message ?: "Couldn't connect the widget." })
            Toast.makeText(applicationContext, message, Toast.LENGTH_LONG).show()
            finish()
        }
    }
}
