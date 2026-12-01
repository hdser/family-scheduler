package app.familyteamsheet.widget

import android.app.Activity
import android.net.Uri
import android.os.Bundle
import android.text.InputType
import android.view.Gravity
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.browser.customtabs.CustomTabsIntent
import app.familyteamsheet.BuildConfig

/**
 * Connecting the widget: opens Team Sheet's /widget/link page in Chrome (where the person
 * is already signed in), which sends a one-time code back to PairActivity. A typed code
 * works too, in case the hand-back doesn't.
 */
class ConnectActivity : Activity() {
    override fun onResume() {
        super.onResume()
        render()
    }

    private fun render() {
        val store = AgendaStore(this)
        val dp = resources.displayMetrics.density
        val col = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding((24 * dp).toInt(), (32 * dp).toInt(), (24 * dp).toInt(), (24 * dp).toInt())
        }
        fun text(s: String, size: Float = 16f) = TextView(this).apply {
            this.text = s
            textSize = size
            setPadding(0, 0, 0, (12 * dp).toInt())
        }
        fun button(label: String, onClick: () -> Unit) = Button(this).apply {
            text = label
            minHeight = (48 * dp).toInt()
            setOnClickListener { onClick() }
        }

        if (store.key != null) {
            val household = store.read()?.household.orEmpty()
            col.addView(text("The widget is connected" + if (household.isNotBlank()) " to $household." else ".", 20f))
            col.addView(text("It can only read your household's schedule."))
            col.addView(button("Disconnect") {
                WidgetConnection.disconnect(this)
                render()
            })
        } else {
            col.addView(text("Connect the widget", 22f))
            col.addView(
                text("The widget shows your household's next match, training or party, and when to be there. It can only read the schedule, and you can disconnect it at any time."),
            )
            col.addView(button("Connect") {
                CustomTabsIntent.Builder().build().launchUrl(this, Uri.parse("${BuildConfig.ORIGIN}/widget/link"))
            })
            col.addView(text("\nOr type the code shown on the page:", 14f))
            val input = EditText(this).apply {
                inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS
                hint = "ABCD2345"
                gravity = Gravity.CENTER
            }
            col.addView(input, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
            col.addView(button("Use code") {
                WidgetConnection.connect(this, input.text.toString()) { result ->
                    result.fold(
                        onSuccess = { Toast.makeText(this, "Widget connected", Toast.LENGTH_SHORT).show(); finish() },
                        onFailure = { Toast.makeText(this, it.message ?: "Couldn't connect.", Toast.LENGTH_LONG).show() },
                    )
                }
            })
        }
        setContentView(ScrollView(this).apply { addView(col) })
    }
}
