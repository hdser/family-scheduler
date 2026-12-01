package app.family.teamsheet

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import org.json.JSONObject
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal data class WidgetState(val data: JSONObject) {
    val token get() = data.optString("token").takeIf { it.isNotBlank() }
    val code get() = data.optString("code").takeIf { it.isNotBlank() }
    val secret get() = data.optString("deviceSecret")
    val agenda get() = data.optJSONObject("agenda")
    val pending get() = code != null && data.optLong("pairUntil") > System.currentTimeMillis()
}

// Both the capability and the small agenda snapshot are encrypted together. No backups.
internal object WidgetStore {
    private val savedRevision = MutableStateFlow(0L)
    val changes = savedRevision.asStateFlow()
    private const val KEY_ALIAS = "family.teamsheet.widget.v1"
    private const val CIPHER = "AES/GCM/NoPadding"
    private fun prefs(c: Context) = c.getSharedPreferences("private-widget", Context.MODE_PRIVATE)

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
            generateKey()
        }
    }

    private fun open(value: String): String {
        val (iv, body) = value.split(":", limit = 2)
        val cipher = Cipher.getInstance(CIPHER)
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)))
        return cipher.doFinal(Base64.decode(body, Base64.NO_WRAP)).toString(Charsets.UTF_8)
    }

    private fun seal(value: String): String {
        val cipher = Cipher.getInstance(CIPHER)
        cipher.init(Cipher.ENCRYPT_MODE, key())
        val sealed = cipher.doFinal(value.toByteArray(Charsets.UTF_8))
        return Base64.encodeToString(cipher.iv, Base64.NO_WRAP) + ":" + Base64.encodeToString(sealed, Base64.NO_WRAP)
    }

    @Synchronized fun state(c: Context): WidgetState {
        val stored = prefs(c).getString("payload", null) ?: return WidgetState(JSONObject())
        return try {
            WidgetState(JSONObject(open(stored)))
        } catch (_: Exception) {
            prefs(c).edit().remove("payload").commit()
            WidgetState(JSONObject())
        }
    }

    // A completed older network request must never revive an unlinked or switched account.
    @Synchronized fun replace(c: Context, expected: WidgetState, next: JSONObject): Boolean {
        val current = state(c)
        if (current.token != expected.token || current.code != expected.code ||
            current.data.optString("revision") != expected.data.optString("revision")) return false
        val edit = prefs(c).edit()
        if (next.length() == 0) {
            edit.remove("payload")
        } else {
            next.put("revision", java.util.UUID.randomUUID().toString())
            edit.putString("payload", seal(next.toString()))
        }
        val saved = edit.commit()
        if (saved) savedRevision.value++
        return saved
    }

    @Synchronized fun detach(c: Context) {
        val edit = prefs(c).edit().remove("payload")
        state(c).token?.let { edit.putString("revoke/" + java.util.UUID.randomUUID(), seal(it)) }
        if (edit.commit()) savedRevision.value++
    }

    @Synchronized fun revocations(c: Context): Map<String, String> =
        prefs(c).all.filterKeys { it.startsWith("revoke/") }.mapNotNull { (id, value) ->
            runCatching { id to open(value as String) }.getOrNull()
        }.toMap()

    @Synchronized fun forgetRevocation(c: Context, id: String) {
        prefs(c).edit().remove(id).commit()
    }
}
