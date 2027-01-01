package com.fullselfbrowsing.phone.autopilot

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import androidx.core.content.edit
import com.fullselfbrowsing.phone.vault.VaultKeyWrap
import java.security.KeyStore
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONObject

/** A model of OpenRouter's, with what the autopilot has to know of it. */
internal data class RouterModel(
    val id: String,
    val name: String,
    /** How much it can read at once, in tokens. 0 for one that only writes down speech. */
    val window: Int = 0,
    val images: Boolean = false,
) {
    companion object {
        /** The design's recommendations, and what is used until the owner chooses. */
        val CHAT = RouterModel("nvidia/nemotron-3.5-lightning", "Nemotron 3.5 Lightning", 262_144)
        val VOICE = RouterModel("openai/whisper-large-v3-turbo", "Whisper Large V3 Turbo")
    }
}

/** Keeps a short text so that it can be read again on this phone only. */
internal interface Seal {
    /** Null when this phone cannot. */
    fun close(text: String): String?
    /** Null when it cannot be opened now, as on a locked phone, or ever again. */
    fun open(sealed: String): String?
    /** What made [close] possible is gone, so nothing it closed opens again. */
    fun lost(): Boolean
    /** [sealed] was closed under less than this phone can do now: it has a screen lock, and had none then. */
    fun stale(sealed: String): Boolean
    fun forget()
}

/**
 * The owner's OpenRouter account on this phone (Phase 14): their key, the two models they chose, and whether continuous
 * voice is on. Without a key voice runs on the FSB free trial ([FsbTrial]). The key is sealed ([Seal]) and leaves the
 * phone only to OpenRouter. The file stays out of every backup.
 * No agent can read or change any of it: FSB's `settings` tool does not know it, and FSB's own screens are closed to them.
 */
internal class OpenRouterAccount(private val prefs: SharedPreferences, private val seal: Seal) {
    enum class By { KEY, SIGN_IN }

    /** What Settings shows. The key itself is not among it, only its last four characters. */
    data class State(
        val by: By? = null,
        val tail: String = "",
        val model: RouterModel = RouterModel.CHAT,
        val voiceModel: RouterModel = RouterModel.VOICE,
        /** The switch as it was set for the account. It does nothing while not [connected]. */
        val voiceOn: Boolean = false,
        /**
         * The switch as it was set for the trial. It stands apart: nobody's words go to FSB's server because a key they
         * once had is gone.
         */
        val trialOn: Boolean = false,
    ) {
        val connected: Boolean get() = by != null
        val voice: Boolean get() = if (connected) voiceOn else trialOn
        /** The two models voice runs on now: the owner's choices, or those of the trial. */
        val works: RouterModel get() = if (connected) model else FsbTrial.CHAT
        val hears: RouterModel get() = if (connected) voiceModel else FsbTrial.VOICE
    }

    private fun there(): Boolean = text(KEY).isNotEmpty() && !seal.lost()

    fun state(): State {
        val there = there()
        return State(
            by = if (there) By.entries.firstOrNull { it.name == text(BY) } ?: By.KEY else null,
            tail = if (there) text(TAIL) else "",
            model = model(MODEL) ?: RouterModel.CHAT,
            voiceModel = model(VOICE_MODEL) ?: RouterModel.VOICE,
            voiceOn = flag(VOICE),
            trialOn = flag(TRIAL_VOICE),
        )
    }

    /** False when this phone cannot keep it. A voice that was on for the trial goes on with the key. */
    fun connect(key: String, by: By): Boolean {
        val sealed = seal.close(key) ?: return false
        prefs.edit {
            putString(KEY, sealed).putString(TAIL, key.takeLast(TAIL_CHARS)).putString(BY, by.name)
            if (flag(TRIAL_VOICE)) putBoolean(VOICE, true).remove(TRIAL_VOICE)
        }
        return true
    }

    /** The key, for one talk. Null when there is none or it cannot be read now. */
    fun key(): String? {
        val sealed = text(KEY).ifEmpty { return null }
        val key = seal.open(sealed) ?: return null
        if (seal.stale(sealed)) connect(key, By.entries.firstOrNull { it.name == text(BY) } ?: By.KEY)
        return key
    }

    /** The key is gone from this phone. The models and the switch stay as they were set. */
    fun disconnect() {
        prefs.edit { remove(KEY).remove(TAIL).remove(BY) }
        seal.forget()
    }

    fun choose(model: RouterModel) = prefs.edit { putString(MODEL, write(model)) }
    fun chooseVoice(model: RouterModel) = prefs.edit { putString(VOICE_MODEL, write(model)) }
    /** The switch, for what voice runs on now. */
    fun voice(on: Boolean) = prefs.edit { putBoolean(if (there()) VOICE else TRIAL_VOICE, on) }

    private fun flag(name: String): Boolean = runCatching { prefs.getBoolean(name, false) }.getOrDefault(false)
    private fun text(name: String): String = runCatching { prefs.getString(name, null) }.getOrNull().orEmpty()

    private fun write(model: RouterModel): String =
        JSONObject().put("id", model.id).put("name", model.name).put("window", model.window).put("images", model.images).toString()

    private fun model(name: String): RouterModel? = runCatching { JSONObject(text(name)) }.getOrNull()?.let {
        RouterModel(it.text("id"), it.text("name"), it.optInt("window"), it.optBoolean("images"))
    }?.takeIf { it.id.isNotEmpty() }

    companion object {
        const val PREFS = "openrouter"
        private const val KEY = "key"
        private const val TAIL = "tail"
        private const val BY = "by"
        private const val MODEL = "model"
        private const val VOICE_MODEL = "voiceModel"
        private const val VOICE = "voice"
        private const val TRIAL_VOICE = "trialVoice"
        const val TAIL_CHARS = 4

        fun prefs(context: Context): SharedPreferences = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

        fun of(context: Context) = OpenRouterAccount(prefs(context), KeystoreSeal(context.applicationContext, "fsb.phone.openrouter.key", "fsb.phone.openrouter\nv1"))
    }
}

/**
 * The seal over the key: AES-GCM with a Keystore key of its own, which never leaves this phone and works only while the
 * phone is unlocked, as the vault's does ([VaultKeyWrap]). On a phone with no screen lock that condition cannot be had,
 * and the key is made without it, until the phone has one ([stale]).
 *
 * Each thing that is kept has an [alias] of its own, as [forget] lets go of the key, and is [boundTo] a name of its own.
 */
internal class KeystoreSeal(private val context: Context, private val alias: String, boundTo: String) : Seal {
    private val boundTo = boundTo.encodeToByteArray()

    override fun close(text: String): String? = runCatching {
        forget() // one text at a time, and the condition follows the phone's lock as it is now
        val locks = VaultKeyWrap.secure(context)
        val cipher = Cipher.getInstance(TRANSFORMATION).apply { init(Cipher.ENCRYPT_MODE, made(locks)) }
        cipher.updateAAD(boundTo)
        val data = cipher.doFinal(text.encodeToByteArray())
        val encoder = Base64.getEncoder()
        JSONObject().put("v", 1).put("locks", locks).put("iv", encoder.encodeToString(cipher.iv)).put("data", encoder.encodeToString(data)).toString()
    }.getOrNull()

    override fun stale(sealed: String): Boolean =
        runCatching { !JSONObject(sealed).getBoolean("locks") }.getOrDefault(false) && VaultKeyWrap.secure(context)

    override fun open(sealed: String): String? = runCatching {
        val json = JSONObject(sealed)
        val decoder = Base64.getDecoder()
        val cipher = Cipher.getInstance(TRANSFORMATION).apply {
            init(Cipher.DECRYPT_MODE, stored()!!, GCMParameterSpec(TAG_BITS, decoder.decode(json.getString("iv"))))
        }
        cipher.updateAAD(boundTo)
        cipher.doFinal(decoder.decode(json.getString("data"))).decodeToString()
    }.getOrNull()

    /** A Keystore that fails to answer is no loss: only one that has no such key any more is. */
    override fun lost(): Boolean = runCatching { stored() == null }.getOrDefault(false)

    override fun forget() {
        runCatching { store().deleteEntry(alias) }
    }

    private fun made(locks: Boolean): SecretKey = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE).run {
        init(
            KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .setUnlockedDeviceRequired(locks)
                .build(),
        )
        generateKey()
    }

    private fun stored(): SecretKey? = store().getKey(alias, null) as? SecretKey

    private fun store(): KeyStore = KeyStore.getInstance(STORE).apply { load(null) }

    private companion object {
        const val STORE = "AndroidKeyStore"
        const val TRANSFORMATION = "AES/GCM/NoPadding"
        const val TAG_BITS = 128
    }
}
