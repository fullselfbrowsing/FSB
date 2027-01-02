package com.fullselfbrowsing.phone.voice

import android.content.Context
import android.content.SharedPreferences
import com.fullselfbrowsing.phone.autopilot.KeystoreSeal
import com.fullselfbrowsing.phone.autopilot.Seal
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Base64
import org.json.JSONObject

/** How it stands with the owner's voice. */
internal enum class SavedVoice {
    NONE,
    /** It is kept, but gives nothing to compare with: the Keystore gave no answer just now, or another model made it. */
    UNREADABLE,
    READY;

    /** There is something to delete. */
    val kept: Boolean get() = this != NONE
}

/**
 * Whom the user wants voice to listen to, and their own voice, if they had it learnt. It has a file of its own, away from
 * the other settings: an agent can read and change some of those, and who may speak to this phone is no agent's business.
 * The file stays out of every backup.
 *
 * Nothing is written until the user chooses, so whoever never did follows [ListenTo.DEFAULT].
 *
 * Of the voice only its signature is kept, 192 numbers and no sound, sealed ([Seal]). Only the model that made it can
 * compare it, so its name is kept with it, and after a change of the model the voice has to be learnt again.
 */
internal class VoiceLockStore(private val prefs: SharedPreferences, private val seal: Seal) {
    var listenTo: ListenTo
        get() = ListenTo.entries.firstOrNull { it.code == prefs.getString(LISTEN_TO, null) } ?: ListenTo.DEFAULT
        set(value) = prefs.edit().putString(LISTEN_TO, value.code).apply()

    /** Whether listening to [to] from now on lets in whom the saved voice keeps out. Only the owner may do that. */
    fun loosens(to: ListenTo): Boolean = listenTo == ListenTo.ME && to != ListenTo.ME

    /** Whether a voice is kept, one that cannot be read included. */
    val kept: Boolean get() = prefs.contains(VOICE)

    /** Asks the Keystore, as [voice] does. */
    fun saved(): SavedVoice = when {
        !kept -> SavedVoice.NONE
        voice() == null -> SavedVoice.UNREADABLE
        else -> SavedVoice.READY
    }

    /** The saved voice, or null when there is none or it cannot be read now. It asks the Keystore, so not on the main thread. */
    fun voice(): Known? {
        val sealed = prefs.getString(VOICE, null) ?: return null
        val kept = seal.open(sealed) ?: return null
        val print = runCatching {
            val json = JSONObject(kept)
            if (json.getString("model") != SpeakerModel.ASSET) return null
            val bytes = ByteBuffer.wrap(Base64.getDecoder().decode(json.getString("print"))).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer()
            FloatArray(bytes.remaining()).also(bytes::get)
        }.getOrNull()
        return print?.takeIf { it.size == SpeakerModel.SIZE }?.let(::unit)?.let { Known(it, VoiceLearner.SAVED_MS, saved = true) }
    }

    /** Keeps [print] in place of what there was, and listens to it alone. False when this phone cannot keep it, and then none is left. */
    fun save(print: FloatArray): Boolean {
        val bytes = ByteBuffer.allocate(print.size * Float.SIZE_BYTES).order(ByteOrder.LITTLE_ENDIAN)
        bytes.asFloatBuffer().put(print)
        val kept = JSONObject().put("model", SpeakerModel.ASSET).put("print", Base64.getEncoder().encodeToString(bytes.array())).toString()
        val sealed = seal.close(kept)
        if (sealed == null) {
            prefs.edit().remove(VOICE).apply()
            return false
        }
        prefs.edit().putString(VOICE, sealed).putString(LISTEN_TO, ListenTo.ME.code).apply()
        return true
    }

    /** The voice is gone from this phone, and with it the choice to listen to it alone. */
    fun delete() {
        prefs.edit().apply {
            remove(VOICE)
            if (listenTo == ListenTo.ME) remove(LISTEN_TO)
        }.apply()
        seal.forget()
    }

    companion object {
        const val PREFS = "voice-lock"
        private const val LISTEN_TO = "listen_to"
        private const val VOICE = "voice"

        fun of(context: Context): VoiceLockStore = context.applicationContext.let {
            VoiceLockStore(it.getSharedPreferences(PREFS, Context.MODE_PRIVATE), KeystoreSeal(it, "fsb.phone.voice.key", "fsb.phone.voice\nv1"))
        }
    }
}
