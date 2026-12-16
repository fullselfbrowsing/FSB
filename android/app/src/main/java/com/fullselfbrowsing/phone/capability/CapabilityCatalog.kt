package com.fullselfbrowsing.phone.capability

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.LauncherApps
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Process
import android.provider.Settings
import com.fullselfbrowsing.phone.safety.AppAccess
import com.fullselfbrowsing.phone.safety.DataMark
import com.fullselfbrowsing.phone.safety.Effect
import org.json.JSONObject
import java.util.Locale
import java.util.UUID

internal enum class Backing(val wireName: String) {
    Intent("intent"),
    DeepLink("deep-link"),
    Shortcut("app-shortcut"),
    Reply("remote-input"),
}

internal data class Capability(
    val slug: String,
    val service: String,
    val description: String,
    val backing: Backing,
    val parameter: String? = null,
    val shortcutId: String? = null,
    val shortcutRevision: Long? = null,
    /** Other words a person might search with. Matched, never shown. */
    val keywords: String = "",
) {
    fun descriptor(): Map<String, Any> {
        val properties = parameter?.let { mapOf(it to mapOf("type" to "string")) } ?: emptyMap()
        return mapOf(
            "slug" to slug,
            "service" to service,
            "description" to DataMark.wrap(description),
            "sideEffectClass" to if (backing == Backing.Reply) "mutate" else "read",
            "status" to "ready",
            "backing" to backing.wireName,
            "params" to mapOf(
                "type" to "object",
                "properties" to properties,
                "required" to listOfNotNull(parameter),
                "additionalProperties" to false,
            ),
        )
    }

    fun parseParameter(params: JSONObject?): String? {
        if (parameter == null) return if (params == null || params.length() == 0) "" else null
        if (params?.length() != 1) return null
        val value = params.opt(parameter) as? String ?: return null
        return value.takeIf { visibleText(it, if (backing == Backing.Reply) 1_000 else 180) }
    }
}

internal data class ResolvedCapability(
    val capability: Capability,
    val identity: String,
    val effect: Effect,
    val details: String,
    val launch: () -> Unit,
)

internal class CapabilityCatalog(private val context: Context) {
    private val packages get() = context.packageManager
    private val launcher get() = context.getSystemService(LauncherApps::class.java)

    fun search(query: String, service: String?, foreground: String, reply: ReplyGrant?): List<Capability> {
        val available = staticCapabilities.filter { candidate ->
            (service == null || candidate.service == service) &&
                activity(candidate, "place") != null
        } + shortcuts(service ?: foreground) +
            listOfNotNull(reply?.takeIf { service == null || it.packageName == service }?.capability)
        // Only apps that answer Auto are offered, so an Off or Ask app's shortcuts never show up in a search.
        return rank(offered(available), query, foreground)
    }

    fun describe(slug: String, reply: ReplyGrant?): Capability? {
        staticCapabilities.firstOrNull { it.slug == slug }?.let { return it }
        if (reply?.capability?.slug == slug) return reply.capability
        if (!slug.startsWith("shortcut.")) return null
        val service = slug.removePrefix("shortcut.").substringBeforeLast('.', "")
        return shortcuts(service).firstOrNull { it.slug == slug }
    }

    fun resolve(capability: Capability, parameter: String, reply: ReplyGrant?): ResolvedCapability? {
        val service = capability.service
        // A backstop behind the controller's own check of the target.
        if (!packageNamePattern.matches(service) || AppAccess.answerTarget(service) != null) return null
        return when (capability.backing) {
            Backing.Intent, Backing.DeepLink -> {
                val intent = activity(capability, parameter) ?: return null
                val component = intent.component ?: return null
                val query = if (capability.parameter != null) "\n\nSearch: $parameter" else ""
                ResolvedCapability(
                    capability, component.flattenToString(), Effect.Unsure,
                    "${capability.description}\nApp: $service$query",
                    { context.startActivity(intent) },
                )
            }
            Backing.Shortcut -> {
                val source = launcher?.takeIf { it.hasShortcutHostPermission() } ?: return null
                val shortcutId = capability.shortcutId ?: return null
                if (capability !in shortcuts(service)) return null
                ResolvedCapability(
                    capability, "$service/$shortcutId/${capability.shortcutRevision}", Effect.Unsure,
                    "${capability.description}\nApp: $service",
                    { source.startShortcut(service, shortcutId, null, null, Process.myUserHandle()) },
                )
            }
            Backing.Reply -> {
                if (reply?.capability != capability || !reply.isValid(context)) return null
                ResolvedCapability(
                    capability, reply.id, Effect.Send,
                    "Send a reply using $service\nConversation selected in the app: ${reply.destination}\n\nMessage:\n$parameter",
                    { reply.send(context, parameter) },
                )
            }
        }
    }

    private fun activity(capability: Capability, value: String): Intent? {
        val intent = when (capability.slug) {
            "android.settings.wifi" -> Intent(Settings.ACTION_WIFI_SETTINGS)
            "android.settings.display" -> Intent(Settings.ACTION_DISPLAY_SETTINGS)
            "android.settings.bluetooth" -> Intent(Settings.ACTION_BLUETOOTH_SETTINGS)
            "android.settings.network" -> Intent(Settings.ACTION_WIRELESS_SETTINGS)
            "android.settings.airplane" -> Intent(Settings.ACTION_AIRPLANE_MODE_SETTINGS)
            "android.settings.nfc" -> Intent(Settings.ACTION_NFC_SETTINGS)
            "android.settings.sound" -> Intent(Settings.ACTION_SOUND_SETTINGS)
            "android.settings.battery_saver" -> Intent(Settings.ACTION_BATTERY_SAVER_SETTINGS)
            "android.settings.battery_usage" -> Intent(Intent.ACTION_POWER_USAGE_SUMMARY)
            "android.settings.storage" -> Intent(Settings.ACTION_INTERNAL_STORAGE_SETTINGS)
            "android.settings.date" -> Intent(Settings.ACTION_DATE_SETTINGS)
            "android.settings.language" -> Intent(Settings.ACTION_LOCALE_SETTINGS)
            "android.settings.about" -> Intent(Settings.ACTION_DEVICE_INFO_SETTINGS)
            "android.settings.cast" -> Intent(Settings.ACTION_CAST_SETTINGS)
            "android.maps.search" -> Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=${Uri.encode(value)}"))
            else -> return null
        }.setPackage(capability.service).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        val activity = packages.resolveActivity(intent, PackageManager.MATCH_DEFAULT_ONLY)?.activityInfo ?: return null
        if (activity.packageName != capability.service || !activity.exported || !activity.enabled) return null
        return intent.setComponent(ComponentName(activity.packageName, activity.name))
    }

    private fun shortcuts(service: String): List<Capability> {
        // An Off or Ask app's shortcut is still described, so its invoke answers app_off or app_ask with words.
        if (!packageNamePattern.matches(service) || AppAccess.answerTarget(service) == AppAccess.NO_GO ||
            service == context.packageName
        ) {
            return emptyList()
        }
        val source = launcher?.takeIf { it.hasShortcutHostPermission() } ?: return emptyList()
        val query = LauncherApps.ShortcutQuery().setPackage(service)
            .setQueryFlags(LauncherApps.ShortcutQuery.FLAG_MATCH_MANIFEST or LauncherApps.ShortcutQuery.FLAG_MATCH_DYNAMIC)
        val found = runCatching { source.getShortcuts(query, Process.myUserHandle()) }.getOrNull().orEmpty()
        return found.asSequence().filter { it.isEnabled && it.getPackage() == service }.take(20).map {
            val label = it.shortLabel?.toString()?.takeIf { value -> visibleText(value, 100) }
                ?: "Open an app shortcut"
            val id = UUID.nameUUIDFromBytes(it.id.toByteArray(Charsets.UTF_8))
            Capability(
                "shortcut.$service.$id", service, label, Backing.Shortcut,
                shortcutId = it.id, shortcutRevision = it.lastChangedTimestamp,
            )
        }.toList()
    }

    internal companion object {
        private const val SETTINGS = "com.android.settings"

        /** The code a capability that cannot be reached answers, by how it is backed. */
        fun unavailableCode(definition: Capability): String = when (definition.backing) {
            Backing.Reply -> "remote_input_unavailable"
            Backing.Shortcut -> "app_shortcut_unavailable"
            else -> "capability_unavailable"
        }

        /** The capabilities whose app answers Auto. A capability follows its target app's mode. */
        fun offered(available: List<Capability>): List<Capability> =
            available.filter { AppAccess.answerTarget(it.service) == null }

        /**
         * Why the agent may not reach [definition]'s app, or null when it may. A no-go app keeps the code it
         * answered before the owner could switch apps; an Off or Ask app answers app_off or app_ask.
         */
        fun targetRefusal(definition: Capability): String? {
            val code = AppAccess.answerTarget(definition.service) ?: return null
            return if (code == AppAccess.NO_GO) unavailableCode(definition) else code
        }

        /**
         * Settings pages a person asks for by name. The pages that grant a permission, add an account or
         * change who may act on the phone (accessibility, security, privacy, app permission, account,
         * keyboard and battery optimisation) are left out on purpose (TS-NOGO). Some pages listed here are a
         * tap away from a grant: Bluetooth's "Pair new device", VPN under network, the payment app under NFC
         * on One UI, and each app's background use under battery usage. Opening any of them is approved on
         * the phone first (TS-GATES), and a tap on "Pair", "Allow" or "Install" inside asks again.
         */
        val staticCapabilities = listOf(
            Capability("android.settings.wifi", SETTINGS, "Open Wi-Fi settings", Backing.Intent, keywords = "wifi wireless internet network hotspot"),
            Capability(
                "android.settings.display", SETTINGS, "Open display and brightness settings", Backing.Intent,
                keywords = "screen brightness dark mode theme font size timeout",
            ),
            Capability("android.settings.bluetooth", SETTINGS, "Open Bluetooth settings", Backing.Intent, keywords = "headphones earbuds pair speaker watch"),
            Capability(
                "android.settings.network", SETTINGS, "Open network and internet settings", Backing.Intent,
                keywords = "mobile data cellular sim internet connections",
            ),
            Capability("android.settings.airplane", SETTINGS, "Open airplane mode settings", Backing.Intent, keywords = "flight aeroplane offline"),
            Capability("android.settings.nfc", SETTINGS, "Open NFC settings", Backing.Intent, keywords = "contactless tap near field"),
            Capability(
                "android.settings.sound", SETTINGS, "Open sound and vibration settings", Backing.Intent,
                keywords = "volume ringtone vibrate silent mute notification sounds",
            ),
            Capability("android.settings.battery_saver", SETTINGS, "Open battery saver settings", Backing.Intent, keywords = "power saving mode"),
            Capability("android.settings.battery_usage", SETTINGS, "Open battery usage", Backing.Intent, keywords = "power drain charge"),
            Capability("android.settings.storage", SETTINGS, "Open storage settings", Backing.Intent, keywords = "space disk memory files free"),
            Capability("android.settings.date", SETTINGS, "Open date and time settings", Backing.Intent, keywords = "clock timezone zone"),
            Capability("android.settings.language", SETTINGS, "Open language settings", Backing.Intent, keywords = "locale languages region"),
            Capability("android.settings.about", SETTINGS, "Open about phone", Backing.Intent, keywords = "model version build device information android"),
            Capability("android.settings.cast", SETTINGS, "Open cast settings", Backing.Intent, keywords = "chromecast mirror screen tv"),
            Capability("android.maps.search", "com.google.android.apps.maps", "Find a place in Google Maps", Backing.DeepLink, "query", keywords = "map directions navigate address"),
        )

        /** Words that say nothing about which capability is wanted, including the filler of package names. */
        private val stopWords = setOf(
            "a", "an", "and", "app", "android", "apps", "com", "for", "go", "google", "in", "me", "my", "net",
            "of", "on", "open", "org", "page", "phone", "please", "setting", "settings", "show", "the", "to",
            "turn", "with",
        )

        /**
         * Orders [items] for [query]. Each query word counts when it matches a whole word of the description,
         * the keywords or the app's package (so "spotify" finds a Spotify shortcut), or when it has five
         * letters or more and starts one of them. A plural matches its singular. The app in front breaks
         * ties. A query with no meaningful words lists everything, the app in front first.
         */
        fun rank(items: List<Capability>, query: String, foreground: String): List<Capability> {
            val wanted = words(query).filter { it !in stopWords }.map(::stem).toSet()
            val scored = items.map { item ->
                val own = words("${item.description} ${item.keywords} ${item.service.replace('.', ' ')}")
                    .filter { it !in stopWords }.map(::stem).toSet()
                val hits = wanted.count { word -> word in own || (word.length >= 5 && own.any { it.startsWith(word) }) }
                Triple(item, hits, if (item.service == foreground) 1 else 0)
            }
            return scored.filter { (_, hits, _) -> wanted.isEmpty() || hits > 0 }
                .sortedWith(compareByDescending<Triple<Capability, Int, Int>> { it.second }.thenByDescending { it.third })
                .map { it.first }
        }

        private fun words(text: String): List<String> =
            text.lowercase(Locale.ROOT).replace("wi-fi", "wifi").replace("wi fi", "wifi")
                .split(Regex("[^\\p{L}\\p{N}]+")).filter { it.isNotBlank() }

        /** A plural's singular, so "speakers" finds "speaker" and "batteries" finds "battery". */
        private fun stem(word: String): String = when {
            word.length > 4 && word.endsWith("ies") -> word.dropLast(3) + "y"
            word.length > 3 && word.endsWith("s") && !word.endsWith("ss") -> word.dropLast(1)
            else -> word
        }
    }
}

internal val packageNamePattern = Regex("[a-zA-Z][a-zA-Z0-9_]*(\\.[a-zA-Z][a-zA-Z0-9_]*)+")

internal fun visibleText(value: String, maxLength: Int): Boolean =
    value.isNotBlank() && value.length <= maxLength && value.none {
        it != '\n' && (Character.isISOControl(it) || Character.getType(it) == Character.FORMAT.toInt())
    }
