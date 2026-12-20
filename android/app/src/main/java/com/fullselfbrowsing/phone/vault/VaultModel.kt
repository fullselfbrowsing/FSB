package com.fullselfbrowsing.phone.vault

import app.keemobile.kotpass.cryptography.EncryptedValue
import app.keemobile.kotpass.database.KeePassDatabase
import app.keemobile.kotpass.database.modifiers.modifyContent
import app.keemobile.kotpass.models.CustomDataValue
import app.keemobile.kotpass.models.Entry
import app.keemobile.kotpass.models.EntryFields
import app.keemobile.kotpass.models.EntryValue
import app.keemobile.kotpass.models.Group
import app.keemobile.kotpass.models.TimeData
import java.time.Instant
import java.time.YearMonth
import java.time.ZoneOffset
import java.util.UUID

/**
 * One entry of the vault file as the model reads it. Field values are text, protected ones included, so a view
 * stays inside the vault's own code and is dropped with the database. toString names fields, never values.
 */
internal data class EntryView(
    /** The entry's UUID with dashes, kotpass's `uuid.toString()`. This is the id agents see. */
    val id: String,
    val fields: Map<String, String>,
    val customData: Map<String, String>,
    /** The entry's own expiry when it is set to expire (KeePassDX keeps a card's expiry here), else null. */
    val expiresAt: Instant?,
    /** Group path below the root, "Work/Mail". */
    val group: String,
    /** 32 lowercase hex digits of the parent group's UUID, FSB's hexId. */
    val groupId: String,
    /** The same ids from the root down to the parent group. */
    val groupIds: List<String>,
    val inRecycleBin: Boolean,
    /** When the entry last changed, in epoch milliseconds cut to whole seconds (VaultModel.modifiedOf); 0 for none. */
    val modified: Long = 0L,
) {
    override fun toString(): String = "EntryView(id=$id, fields=${fields.keys}, group=$group)"
}

/** The card values a fill may ask for by name, beside the number. FSB's browser tool has no field map. */
internal enum class CardField(val wire: String) {
    Expiry("expiry"),
    Cvv("cvv"),
    Holder("holder"),
    BillingName("billing_name"),
    BillingLine1("billing_line1"),
    BillingLine2("billing_line2"),
    BillingCity("billing_city"),
    BillingState("billing_state"),
    BillingPostalCode("billing_postal_code"),
    BillingCountry("billing_country"),
    ;

    companion object {
        fun ofWire(wire: String): CardField? = entries.firstOrNull { it.wire == wire }
    }
}

/**
 * What a login writer changes. Null leaves a value as it is; "" clears it, as in FSB. A title left out falls back
 * to the app's package when the entry has no title. A blank app changes nothing.
 */
internal data class LoginInput(
    val title: String? = null,
    val username: String? = null,
    val password: String? = null,
    val notes: String? = null,
    val app: String? = null,
    val legacyKey: String? = null,
) {
    override fun toString(): String = "LoginInput(app=$app)"
}

/** What a card writer changes, with FSB writeCard's input names plus the app. Null leaves a value as it is. */
internal data class CardInput(
    val nickname: String? = null,
    val cardholderName: String? = null,
    val cardNumber: String? = null,
    val expiryMonth: String? = null,
    val expiryYear: String? = null,
    val cvv: String? = null,
    val pin: String? = null,
    val billingName: String? = null,
    val addressLine1: String? = null,
    val addressLine2: String? = null,
    val city: String? = null,
    val stateRegion: String? = null,
    val postalCode: String? = null,
    val country: String? = null,
    val app: String? = null,
    val legacyKey: String? = null,
) {
    override fun toString(): String = "CardInput(app=$app)"
}

/** A database with one new entry in it, and that entry's dashed UUID. */
internal data class Created(val db: KeePassDatabase, val id: String)

/** FSB's invalid(message, field): an input the writers refuse. Nothing was changed. */
internal class VaultInvalid(val field: String) : IllegalArgumentException(field)

/** A card's expiry: month 1 to 12 and the full year. */
internal data class Expiry(val month: Int, val year: Int)

/** FSB's loginMetadata, without what has no phone meaning (domain, domains, hasOneTimeCode). */
internal data class LoginMetadata(val id: String, val title: String, val username: String, val group: String)

/** FSB's cardMetadata, with the same names. */
internal data class CardMetadata(
    val id: String,
    val title: String,
    val cardBrand: String,
    val last4: String,
    val cardholderName: String,
    val expiryMonth: String,
    val expiryYearLast2: String,
)

/**
 * A port of FSB's vault model (`extension/vault/vault-model.js`) and the parts of `site-match.js` it reads, at
 * upstream 83b9b3ba. Field names, aliases, the Luhn check, brands, expiry forms, kinds, agent visibility, denied
 * groups, the card-number guard and the login and card writers follow FSB line by line. What the phone adds:
 * apps (`androidapp://` in URL or KP2A_URL*, and KeePassDX's AndroidApp fields), the legacy card mode and the
 * CardField values. Pure Kotlin over kotpass models: no Android types.
 */
internal object VaultModel {
    object Fields {
        const val TITLE = "Title"
        const val USERNAME = "UserName"
        const val PASSWORD = "Password"
        const val URL = "URL"
        const val NOTES = "Notes"
        const val OTP = "otp"
    }

    object CardFields {
        const val NUMBER = "CardNumber"
        const val HOLDER = "CardHolderName"
        const val EXPIRY = "Expiry"
        const val CVV = "CVV"
        const val PIN = "PIN"
        const val TYPE = "CardType"
        const val BILLING_NAME = "BillingName"
        const val BILLING_LINE1 = "BillingAddressLine1"
        const val BILLING_LINE2 = "BillingAddressLine2"
        const val BILLING_CITY = "BillingCity"
        const val BILLING_STATE = "BillingState"
        const val BILLING_POSTAL_CODE = "BillingPostalCode"
        const val BILLING_COUNTRY = "BillingCountry"
    }

    /** Names read for each card value, the canonical one first. */
    object CardAliases {
        val NUMBER = listOf("CardNumber", "card_number")
        const val KEEPASSDX_NUMBER = "Number"
        const val KEEPASSDX_HOLDER = "Holder"
        val HOLDER = listOf("CardHolderName", "CardholderName", "Holder", "card_cardholderName")
        val EXPIRY = listOf("Expiry", "ExpiryDate")
        const val EXPIRY_MONTH = "card_expMonth"
        const val EXPIRY_YEAR = "card_expYear"
        val CVV = listOf("CVV", "card_code")
        val PIN = listOf("PIN")
        val BRAND = listOf("CardType", "card_brand")
        val BILLING_NAME = listOf("BillingName")
        val BILLING_LINE1 = listOf("BillingAddressLine1")
        val BILLING_LINE2 = listOf("BillingAddressLine2")
        val BILLING_CITY = listOf("BillingCity")
        val BILLING_STATE = listOf("BillingState")
        val BILLING_POSTAL_CODE = listOf("BillingPostalCode", "BillingZIP")
        val BILLING_COUNTRY = listOf("BillingCountry")
    }

    object CustomData {
        const val LAYOUT = "KPEX_LayoutType"
        const val MATCH = "FSB_Match"
        const val LEGACY_KEY = "FSB_LegacyKey"
        const val SAVE_GROUP = "FSB_SaveGroup"
        const val FIELDS = "FSB_Fields"
        /** Marks the phone's Lock screen PIN entry, "1" as FSB_SaveGroup is (quick task 261216-tr0). */
        const val DEVICE_PIN = "FSB_DevicePin"
    }

    /** Names a login's extra field may never take (FSB's RESERVED_EXACT and RESERVED_PREFIXES). */
    val RESERVED_EXACT = listOf("title", "username", "password", "url", "notes", "otp")
    val RESERVED_PREFIXES = listOf("kp2a_url", "totp ", "timeotp-", "hmacotp-", "kpex_", "kpxc_")

    const val CARD_LAYOUT = "CreditCard"
    const val SAVE_GROUP_NAME = "FSB"
    const val HIDE_ENTRY_KEY = "BrowserHideEntry"
    const val EXTRA_URL_PREFIX = "KP2A_URL"
    const val ANDROID_APP_SCHEME = "androidapp://"

    val BRAND_LABELS = mapOf(
        "visa" to "Visa",
        "mastercard" to "Mastercard",
        "amex" to "American Express",
        "discover" to "Discover",
        "diners" to "Diners Club",
        "jcb" to "JCB",
        "unknown" to "Card",
    )

    const val MAX_TITLE_LENGTH = 200
    const val MAX_USERNAME_LENGTH = 320
    const val MAX_NAME_LENGTH = 200
    private const val MAX_SITE_URLS = 64

    /** An Android application id. Copied from PhoneVault.packageName. */
    val PACKAGE = Regex("[A-Za-z][A-Za-z0-9_]*(?:\\.[A-Za-z][A-Za-z0-9_]*){1,15}")

    /** KeePassDX's AndroidApp, AndroidApp_1, ... and Keepass2Android's AndroidApp1, ... Never "AndroidApp Signature". */
    private val ANDROID_APP_FIELD = Regex("AndroidApp(?:_?\\d+)?")

    // JavaScript's \s and String.prototype.trim treat these as space; Java's \s and Kotlin's trim differ.
    private const val JS_SPACE = "\\t\\n\\x0B\\f\\r \\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000\\uFEFF"
    private val TYPED_NUMBER = Regex("[\\d$JS_SPACE-]+")
    private val NUMBER_SEPARATORS = Regex("[$JS_SPACE-]")
    private val ALL_DIGITS = Regex("\\d+")
    private val CARD_LENGTH = Regex("\\d{12,19}")
    private val SLASH_EXPIRY = Regex("(\\d{1,2})[$JS_SPACE]*[/.-][$JS_SPACE]*(\\d{2}|\\d{4})")
    private val YEAR_FIRST_EXPIRY = Regex("(\\d{4})-(\\d{1,2})")
    private val FOUR_DIGITS = Regex("\\d{4}")
    private val TWO_DIGITS = Regex("\\d{2}")
    private val ONE_OR_TWO_DIGITS = Regex("\\d{1,2}")
    private val CVV_DIGITS = Regex("\\d{3,4}")
    private val PIN_DIGITS = Regex("\\d{4,12}")

    // Nine or more digits with at most three non-letters between each, so "4242 4242 ...", "4242.4242..." and
    // "4242 / 4242 ..." all count.
    private val SPLIT_LONG_NUMBER = Regex("\\d(?:[^\\p{L}\\d]{0,3}\\d){8,}")

    // Digits of the card's own number that a title may not hold in a row.
    private const val OWN_NUMBER_RUN = 8

    private val BRANDS = listOf(
        "visa" to Regex("4\\d{12}(?:\\d{3}){0,2}"),
        "mastercard" to Regex("5[1-5]\\d{14}|(?:222[1-9]|22[3-9]\\d|2[3-6]\\d\\d|27[01]\\d|2720)\\d{12}"),
        "amex" to Regex("3[47]\\d{13}"),
        "discover" to Regex("6011\\d{12}|65\\d{14}|64[4-9]\\d{13}"),
        "diners" to Regex("30[0-5]\\d{11}|36\\d{12}|38\\d{12}|39\\d{12}"),
        "jcb" to Regex("(?:2131|1800|35\\d{3})\\d{11}"),
    )

    // ---- Fields -------------------------------------------------------------

    /** JavaScript's String.prototype.trim. */
    fun jsTrim(text: String): String = text.trim(::isJsSpace)

    private fun isJsSpace(c: Char): Boolean = when (c) {
        '\t', '\n', '\u000B', '\u000C', '\r', ' ', '\u00A0', '\u1680', '\u2028', '\u2029', '\u202F', '\u205F',
        '\u3000', '\uFEFF',
        -> true
        else -> c in '\u2000'..'\u200A'
    }

    /** A field's text, trimmed; "" when absent. */
    fun fieldText(fields: Map<String, String>, name: String): String = jsTrim(fields[name].orEmpty())

    fun firstText(fields: Map<String, String>, names: List<String>): String {
        for (name in names) {
            val text = fieldText(fields, name)
            if (text.isNotEmpty()) return text
        }
        return ""
    }

    /** site-match.js customDataValue: the value, trimmed; "" when absent. */
    fun customDataValue(customData: Map<String, String>, key: String): String = jsTrim(customData[key].orEmpty())

    fun clip(text: String, max: Int): String = if (text.length > max) text.substring(0, max) else text

    /** Every field as text, protected ones decrypted. Stays inside the vault's code. */
    fun textOf(fields: EntryFields): Map<String, String> = fields.entries.associate { it.key to it.value.content }

    // ---- Card numbers -------------------------------------------------------

    /** Digits of a card number typed with spaces or hyphens; "" otherwise. */
    fun cardDigits(text: String): String {
        val value = jsTrim(text)
        if (!TYPED_NUMBER.matches(value)) return ""
        return value.replace(NUMBER_SEPARATORS, "")
    }

    fun luhnValid(digits: String): Boolean {
        if (!ALL_DIGITS.matches(digits)) return false
        var sum = 0
        var double = false
        for (i in digits.length - 1 downTo 0) {
            var digit = digits[i] - '0'
            if (double) {
                digit *= 2
                if (digit > 9) digit -= 9
            }
            sum += digit
            double = !double
        }
        return sum % 10 == 0
    }

    /** 12 to 19 digits that pass the Luhn check. */
    fun isCardNumber(text: String): Boolean {
        val digits = cardDigits(text)
        return CARD_LENGTH.matches(digits) && luhnValid(digits)
    }

    /** The brand of a card number, with the names FSB's earlier vault used; "unknown" otherwise. */
    fun detectBrand(text: String): String {
        val digits = cardDigits(text)
        if (digits.isEmpty()) return "unknown"
        return BRANDS.firstOrNull { (_, pattern) -> pattern.matches(digits) }?.first ?: "unknown"
    }

    /** A brand from a stored CardType or card_brand value. */
    fun brandFromLabel(text: String): String {
        val value = text.lowercase().filter { it in 'a'..'z' }
        return when {
            value.isEmpty() -> "unknown"
            value.startsWith("visa") -> "visa"
            value == "mc" || value.startsWith("mastercard") -> "mastercard"
            value == "amex" || value.startsWith("americanexpress") -> "amex"
            value.startsWith("discover") -> "discover"
            value.startsWith("diners") -> "diners"
            value == "jcb" -> "jcb"
            else -> "unknown"
        }
    }

    /**
     * The card number an entry holds, as digits, or "". marked: the entry is a card by its layout, so any digits
     * count, Luhn or not. A KeePassDX Number counts unmarked only beside a Holder and with a valid number.
     */
    fun cardNumberOf(fields: Map<String, String>, marked: Boolean): String {
        for (name in CardAliases.NUMBER) {
            val digits = cardDigits(fieldText(fields, name))
            if (digits.isNotEmpty() && (marked || isCardNumber(digits))) return digits
        }
        val dx = cardDigits(fieldText(fields, CardAliases.KEEPASSDX_NUMBER))
        if (dx.isNotEmpty() &&
            (marked || (fieldText(fields, CardAliases.KEEPASSDX_HOLDER).isNotEmpty() && isCardNumber(dx)))
        ) return dx
        return ""
    }

    fun isCardLayout(customData: Map<String, String>): Boolean =
        customDataValue(customData, CustomData.LAYOUT).lowercase() == CARD_LAYOUT.lowercase()

    // ---- Expiry -------------------------------------------------------------

    private fun fullYear(text: String): Int? {
        val value = jsTrim(text)
        if (FOUR_DIGITS.matches(value)) return value.toInt()
        if (TWO_DIGITS.matches(value)) return 2000 + value.toInt()
        return null
    }

    private fun monthOf(text: String): Int? {
        val value = jsTrim(text)
        if (!ONE_OR_TWO_DIGITS.matches(value)) return null
        return value.toInt().takeIf { it in 1..12 }
    }

    /** "MM/YYYY", "MM/YY", "MM / yy" (Strongbox), "MM.YY", "MM-YYYY" or "YYYY-MM"; null for anything else. */
    fun parseExpiry(text: String): Expiry? {
        val value = jsTrim(text)
        SLASH_EXPIRY.matchEntire(value)?.let { match ->
            val month = monthOf(match.groupValues[1])
            val year = fullYear(match.groupValues[2])
            return if (month != null && year != null) Expiry(month, year) else null
        }
        YEAR_FIRST_EXPIRY.matchEntire(value)?.let { match ->
            val month = monthOf(match.groupValues[2]) ?: return null
            return Expiry(month, match.groupValues[1].toInt())
        }
        return null
    }

    fun pad2(number: Int): String = number.toString().padStart(2, '0')

    /** The last second of a card's expiry month, in UTC. */
    fun endOfMonth(month: Int, year: Int): Instant =
        YearMonth.of(year, month).atEndOfMonth().atTime(23, 59, 59).toInstant(ZoneOffset.UTC)

    fun expiryOf(fields: Map<String, String>, expiresAt: Instant?): Expiry? {
        parseExpiry(firstText(fields, CardAliases.EXPIRY))?.let { return it }
        val month = monthOf(fieldText(fields, CardAliases.EXPIRY_MONTH))
        val year = fullYear(fieldText(fields, CardAliases.EXPIRY_YEAR))
        if (month != null && year != null) return Expiry(month, year)
        // KeePassDX keeps a card's expiry as the entry's own.
        if (expiresAt != null) {
            val utc = expiresAt.atOffset(ZoneOffset.UTC)
            return Expiry(utc.monthValue, utc.year)
        }
        return null
    }

    fun expiryOf(view: EntryView): Expiry? = expiryOf(view.fields, view.expiresAt)

    /** MM/YYYY, the form the writer stores and the index keeps. */
    fun expiryText(expiry: Expiry): String = pad2(expiry.month) + "/" + expiry.year

    // ---- Sites and apps -----------------------------------------------------

    private val extraUrlOrder = compareBy<String>({ it.length }, { it })

    /** URL, then the KP2A_URL* fields in order: every address the entry names, androidapp:// ones included. */
    fun siteUrls(fields: Map<String, String>): List<String> {
        val names = listOf(Fields.URL) + fields.keys.filter { it.startsWith(EXTRA_URL_PREFIX) }.sortedWith(extraUrlOrder)
        val urls = ArrayList<String>()
        for (name in names) {
            val value = fieldText(fields, name)
            if (value.isNotEmpty() && value !in urls) urls += value
            if (urls.size >= MAX_SITE_URLS) break
        }
        return urls
    }

    private fun packageOf(text: String): String? = jsTrim(text).takeIf { PACKAGE.matches(it) }

    private fun withoutScheme(value: String): String? =
        if (value.startsWith(ANDROID_APP_SCHEME, ignoreCase = true)) value.substring(ANDROID_APP_SCHEME.length) else null

    /**
     * The apps an entry fills, validated and without repeats: androidapp:// in URL and the KP2A_URL* fields
     * (Keepass2Android, and this phone's writer), then KeePassDX's AndroidApp, AndroidApp_1, ... fields, which hold
     * a bare package (Keepass2Android's AndroidApp1, ... hold androidapp://). Empty when the entry names no app.
     */
    fun appsOf(fields: Map<String, String>): List<String> {
        val apps = LinkedHashSet<String>()
        for (url in siteUrls(fields)) withoutScheme(url)?.let(::packageOf)?.let(apps::add)
        for (name in fields.keys.filter { ANDROID_APP_FIELD.matches(it) }.sortedWith(extraUrlOrder)) {
            val value = fieldText(fields, name)
            packageOf(withoutScheme(value) ?: value)?.let(apps::add)
        }
        return apps.toList()
    }

    /**
     * The write rule for an app: androidapp://<package> in URL when URL is empty, otherwise in the next free
     * KP2A_URL, KP2A_URL_1, ... An app the entry already names changes nothing. Never writes AndroidApp fields.
     */
    fun withApp(fields: EntryFields, app: String): EntryFields {
        val pkg = packageOf(app) ?: throw VaultInvalid("app")
        val text = textOf(fields)
        if (pkg in appsOf(text)) return fields
        val value = EntryValue.Plain(ANDROID_APP_SCHEME + pkg)
        if (fieldText(text, Fields.URL).isEmpty()) return fields + (Fields.URL to value)
        var index = 0
        while (true) {
            val name = if (index == 0) EXTRA_URL_PREFIX else EXTRA_URL_PREFIX + "_" + index
            if (fieldText(text, name).isEmpty()) return fields + (name to value)
            index += 1
        }
    }

    // ---- Kinds and visibility -----------------------------------------------

    /** Card, Login, or null for FSB's "other". */
    fun classify(fields: Map<String, String>, customData: Map<String, String>): VaultKind? {
        if (isCardLayout(customData) || cardNumberOf(fields, false).isNotEmpty()) return VaultKind.Card
        if (siteUrls(fields).isNotEmpty() ||
            fieldText(fields, Fields.USERNAME).isNotEmpty() ||
            fields[Fields.PASSWORD].orEmpty().isNotEmpty()
        ) return VaultKind.Login
        return null
    }

    /** KeePassXC's BrowserHideEntry: kept out of agent lists and fills. */
    fun isHiddenFromAgents(customData: Map<String, String>): Boolean =
        customDataValue(customData, HIDE_ENTRY_KEY).lowercase() == "true"

    /** Agents may list and fill an entry unless it is binned or hidden. */
    fun isAgentVisible(view: EntryView): Boolean = !view.inRecycleBin && !isHiddenFromAgents(view.customData)

    /**
     * Whether an entry sits in a group agents may not use (denied, 32-hex group ids): a group that is turned off,
     * or any group inside one. The root's own setting covers only the entries directly in it.
     */
    fun inDeniedGroup(groupIds: List<String>, denied: Set<String>): Boolean {
        if (denied.isEmpty()) return false
        if (groupIds.size == 1) return groupIds[0] in denied
        for (i in 1 until groupIds.size) {
            if (groupIds[i] in denied) return true
        }
        return false
    }

    // ---- Views --------------------------------------------------------------

    /** FSB's hexId: 32 lowercase hex digits. */
    fun hexId(uuid: UUID): String = uuid.toString().replace("-", "")

    /**
     * A view of every entry in the database, Recycle Bin included, in FSB's order: a group's entries, then its
     * groups, root first. Iterative, so a deeply nested file cannot exhaust the stack.
     */
    fun viewsOf(db: KeePassDatabase): List<EntryView> {
        val bin = db.content.meta.recycleBinUuid?.takeUnless { it.mostSignificantBits == 0L && it.leastSignificantBits == 0L }
        val views = ArrayList<EntryView>()
        val stack = ArrayDeque<List<Group>>()
        stack.addLast(listOf(db.content.group))
        while (stack.isNotEmpty()) {
            val chain = stack.removeLast()
            val group = chain.last()
            val groupIds = chain.map { hexId(it.uuid) }
            val path = chain.drop(1).joinToString("/") { it.name }
            val binned = bin != null && chain.any { it.uuid == bin }
            for (entry in group.entries) views += viewOf(entry, chain, groupIds, path, binned)
            for (child in group.groups.asReversed()) stack.addLast(chain + child)
        }
        return views
    }

    /** The Recycle Bin's UUID, or null when the file has none. */
    fun recycleBinOf(db: KeePassDatabase): UUID? =
        db.content.meta.recycleBinUuid?.takeUnless { it.mostSignificantBits == 0L && it.leastSignificantBits == 0L }

    /** The view of one entry whose groups, from the root down to its parent, are chain. */
    fun viewOf(
        entry: Entry,
        chain: List<Group>,
        groupIds: List<String> = chain.map { hexId(it.uuid) },
        path: String = chain.drop(1).joinToString("/") { it.name },
        binned: Boolean,
    ): EntryView = EntryView(
        id = entry.uuid.toString(),
        fields = textOf(entry.fields),
        customData = entry.customData.mapValues { it.value.value },
        expiresAt = entry.times?.takeIf { it.expires }?.expiryTime,
        group = path,
        groupId = groupIds.last(),
        groupIds = groupIds,
        inRecycleBin = binned,
        modified = modifiedOf(entry),
    )

    /**
     * When an entry last changed, in epoch milliseconds cut to whole seconds, as KDBX stores it (FSB's secondsOf),
     * so a copy still in memory and the same copy read back from the file compare equal. 0 when it has no time.
     */
    fun modifiedOf(entry: Entry): Long = entry.times?.lastModificationTime?.epochSecond?.let { it * 1000L } ?: 0L

    // ---- What agents see ----------------------------------------------------

    fun loginMetadata(view: EntryView): LoginMetadata = LoginMetadata(
        id = view.id,
        title = clip(fieldText(view.fields, Fields.TITLE), MAX_TITLE_LENGTH),
        username = clip(fieldText(view.fields, Fields.USERNAME), MAX_USERNAME_LENGTH),
        group = clip(view.group, MAX_TITLE_LENGTH),
    )

    fun brandOf(fields: Map<String, String>, number: String): String {
        val fromNumber = detectBrand(number)
        return if (fromNumber != "unknown") fromNumber else brandFromLabel(firstText(fields, CardAliases.BRAND))
    }

    fun defaultCardTitle(brand: String, last4: String): String =
        (BRAND_LABELS[brand] ?: BRAND_LABELS.getValue("unknown")) + (if (last4.isNotEmpty()) " $last4" else "")

    /**
     * Whether text could hold a card number: a long run of digits however it is split, or, with every other
     * character removed, eight digits in a row of this card's own number.
     */
    fun holdsCardNumber(text: String, number: String): Boolean {
        if (SPLIT_LONG_NUMBER.containsMatchIn(text)) return true
        val digits = text.filter { it in '0'..'9' }
        if (number.length < 12 || digits.length < OWN_NUMBER_RUN) return false
        for (start in 0..number.length - OWN_NUMBER_RUN) {
            if (digits.contains(number.substring(start, start + OWN_NUMBER_RUN))) return true
        }
        return false
    }

    fun cardMetadata(view: EntryView): CardMetadata {
        val fields = view.fields
        val number = cardNumberOf(fields, true)
        val brand = brandOf(fields, number)
        val last4 = if (number.length >= 12) number.takeLast(4) else ""
        val stored = fieldText(fields, Fields.TITLE)
        val expiry = expiryOf(view)
        val holder = firstText(fields, CardAliases.HOLDER)
        return CardMetadata(
            id = view.id,
            title = clip(
                if (stored.isNotEmpty() && !holdsCardNumber(stored, number)) stored else defaultCardTitle(brand, last4),
                MAX_TITLE_LENGTH,
            ),
            cardBrand = brand,
            last4 = last4,
            cardholderName = clip(if (holdsCardNumber(holder, number)) "" else holder, MAX_NAME_LENGTH),
            expiryMonth = expiry?.let { pad2(it.month) }.orEmpty(),
            expiryYearLast2 = expiry?.let { pad2(it.year % 100) }.orEmpty(),
        )
    }

    // ---- What a fill types --------------------------------------------------

    /** FSB cardDetails' number: a layout-marked card gives its digits even when the Luhn check fails. */
    fun cardNumber(view: EntryView): String = cardNumberOf(view.fields, marked = true)

    /**
     * A card value as it is filled, "" when the card has none. The expiry is MM/YY. A holder that FSB's agent guard
     * refuses, because it could hold a card number, is never typed: it reads as empty, so the index leaves it out
     * of the card's fields and a fill that names it is refused as vault_field_empty.
     */
    fun cardValue(view: EntryView, field: CardField): String {
        val fields = view.fields
        return when (field) {
            CardField.Expiry -> expiryOf(view)?.let { pad2(it.month) + "/" + pad2(it.year % 100) }.orEmpty()
            CardField.Cvv -> firstText(fields, CardAliases.CVV)
            CardField.Holder -> firstText(fields, CardAliases.HOLDER).takeUnless { holdsCardNumber(it, cardNumber(view)) }.orEmpty()
            CardField.BillingName -> firstText(fields, CardAliases.BILLING_NAME)
            CardField.BillingLine1 -> firstText(fields, CardAliases.BILLING_LINE1)
            CardField.BillingLine2 -> firstText(fields, CardAliases.BILLING_LINE2)
            CardField.BillingCity -> firstText(fields, CardAliases.BILLING_CITY)
            CardField.BillingState -> firstText(fields, CardAliases.BILLING_STATE)
            CardField.BillingPostalCode -> firstText(fields, CardAliases.BILLING_POSTAL_CODE)
            CardField.BillingCountry -> firstText(fields, CardAliases.BILLING_COUNTRY)
        }
    }

    // ---- Writing ------------------------------------------------------------

    private fun protect(text: String): EntryValue = EntryValue.Encrypted(EncryptedValue.fromString(text))

    private fun setOrDelete(fields: EntryFields, name: String, value: String, secret: Boolean): EntryFields {
        val text = jsTrim(value)
        if (text.isEmpty()) return fields - name
        return fields + (name to (if (secret) protect(text) else EntryValue.Plain(text)))
    }

    private fun setCustomData(customData: Map<String, CustomDataValue>, key: String, value: String?): Map<String, CustomDataValue> =
        if (value.isNullOrEmpty()) customData - key else customData + (key to CustomDataValue(value))

    private fun touch(entry: Entry): Entry {
        val now = Instant.now()
        val times = entry.times ?: TimeData.create(now)
        return entry.copy(times = times.copy(lastModificationTime = now, lastAccessTime = now))
    }

    /**
     * FSB writeLogin's username, password, notes, title and legacyKey branches, with the app written by the app
     * rule where FSB writes its url. Every other field, OTP keys, extra fields and custom data stay as they are.
     */
    fun writeLogin(entry: Entry, input: LoginInput): Entry {
        var fields = entry.fields
        input.app?.takeIf { it.isNotBlank() }?.let { fields = withApp(fields, it) }
        input.username?.let { fields = fields + (Fields.USERNAME to EntryValue.Plain(it)) }
        input.password?.let { fields = fields + (Fields.PASSWORD to protect(it)) }
        input.notes?.let { fields = fields + (Fields.NOTES to EntryValue.Plain(it)) }
        val title = input.title?.let(::jsTrim).orEmpty()
        if (input.title != null || fieldText(textOf(fields), Fields.TITLE).isEmpty()) {
            val fallback = appsOf(textOf(fields)).firstOrNull().orEmpty()
            fields = fields + (Fields.TITLE to EntryValue.Plain(title.ifEmpty { fallback }))
        }
        var customData = entry.customData
        input.legacyKey?.let { customData = setCustomData(customData, CustomData.LEGACY_KEY, it) }
        return touch(entry.copy(fields = fields, customData = customData))
    }

    private fun cardExpiryFrom(input: CardInput): Expiry {
        val month = monthOf(input.expiryMonth.orEmpty())
        val year = fullYear(input.expiryYear.orEmpty())
        if (month == null || year == null) throw VaultInvalid("expiry")
        return Expiry(month, year)
    }

    /**
     * FSB writeCard. The number must pass the Luhn check; with legacy (the migration writer only) any 12 to 19
     * digits count, as the phone's earlier vault stored them. A brand the number names is written as CardType.
     */
    fun writeCard(entry: Entry, input: CardInput, legacy: Boolean = false): Entry {
        var fields = entry.fields
        var customData = entry.customData + (CustomData.LAYOUT to CustomDataValue(CARD_LAYOUT))
        var times = entry.times ?: TimeData.create()

        input.app?.takeIf { it.isNotBlank() }?.let { fields = withApp(fields, it) }
        input.cardNumber?.let { typed ->
            val digits = cardDigits(typed)
            val accepted = if (legacy) CARD_LENGTH.matches(digits) else isCardNumber(digits)
            if (!accepted) throw VaultInvalid("cardNumber")
            fields = fields + (CardFields.NUMBER to protect(digits))
            // A brand FSB cannot tell from the number keeps any CardType stored.
            val brand = detectBrand(digits)
            if (brand != "unknown") fields = fields + (CardFields.TYPE to EntryValue.Plain(BRAND_LABELS.getValue(brand)))
        }
        if (input.expiryMonth != null || input.expiryYear != null) {
            val expiry = cardExpiryFrom(input)
            fields = fields + (CardFields.EXPIRY to EntryValue.Plain(expiryText(expiry)))
            times = times.copy(expires = true, expiryTime = endOfMonth(expiry.month, expiry.year))
        }
        input.cvv?.let {
            val cvv = jsTrim(it)
            if (cvv.isNotEmpty() && !CVV_DIGITS.matches(cvv)) throw VaultInvalid("cvv")
            fields = setOrDelete(fields, CardFields.CVV, cvv, true)
        }
        input.pin?.let {
            val pin = jsTrim(it)
            if (pin.isNotEmpty() && !PIN_DIGITS.matches(pin)) throw VaultInvalid("pin")
            fields = setOrDelete(fields, CardFields.PIN, pin, true)
        }
        // Each value under its canonical name, the first of its aliases.
        val plain = listOf(
            input.cardholderName to CardAliases.HOLDER,
            input.billingName to CardAliases.BILLING_NAME,
            input.addressLine1 to CardAliases.BILLING_LINE1,
            input.addressLine2 to CardAliases.BILLING_LINE2,
            input.city to CardAliases.BILLING_CITY,
            input.stateRegion to CardAliases.BILLING_STATE,
            input.postalCode to CardAliases.BILLING_POSTAL_CODE,
            input.country to CardAliases.BILLING_COUNTRY,
        )
        for ((value, names) in plain) {
            if (value == null) continue
            // A blanked field is cleared under every name it is read by: a postal code an older FSB stored as
            // BillingZIP would otherwise come back in the next draft, and a fill would keep typing it.
            fields = if (jsTrim(value).isEmpty()) names.fold(fields) { kept, name -> kept - name }
                else setOrDelete(fields, names.first(), value, false)
        }
        if (input.nickname != null || fieldText(textOf(fields), Fields.TITLE).isEmpty()) {
            val text = textOf(fields)
            val number = cardNumberOf(text, true)
            val title = input.nickname?.let(::jsTrim).orEmpty()
            fields = fields + (Fields.TITLE to EntryValue.Plain(title.ifEmpty { defaultCardTitle(brandOf(text, number), number.takeLast(4)) }))
        }
        input.legacyKey?.let { customData = setCustomData(customData, CustomData.LEGACY_KEY, it) }
        return touch(entry.copy(fields = fields, customData = customData, times = times))
    }

    /** The group marked FSB_SaveGroup outside the Recycle Bin, or null. */
    fun findSaveGroup(db: KeePassDatabase): Group? {
        val bin = db.content.meta.recycleBinUuid?.takeUnless { it.mostSignificantBits == 0L && it.leastSignificantBits == 0L }
        val stack = ArrayDeque<List<Group>>()
        stack.addLast(listOf(db.content.group))
        while (stack.isNotEmpty()) {
            val chain = stack.removeLast()
            val group = chain.last()
            val marked = jsTrim(group.customData[CustomData.SAVE_GROUP]?.value.orEmpty()) == "1"
            if (marked && (bin == null || chain.none { it.uuid == bin })) return group
            for (child in group.groups.asReversed()) stack.addLast(chain + child)
        }
        return null
    }

    /**
     * The group FSB saves new logins and cards in: the one marked FSB_SaveGroup outside the Recycle Bin, or a new
     * "FSB" group under the root. Returns the database (changed only when the group is new) and the group's UUID.
     */
    fun saveGroup(db: KeePassDatabase): Pair<KeePassDatabase, UUID> {
        findSaveGroup(db)?.let { return db to it.uuid }
        val group = Group(
            uuid = UUID.randomUUID(),
            name = SAVE_GROUP_NAME,
            customData = mapOf(CustomData.SAVE_GROUP to CustomDataValue("1")),
        )
        // Appended without restamping the root (GroupTree).
        return GroupTree.rewrite(db, db.content.group.uuid) { it.copy(groups = it.groups + group) } to group.uuid
    }

    private fun containsGroup(db: KeePassDatabase, uuid: UUID): Boolean {
        val stack = ArrayDeque<Group>()
        stack.addLast(db.content.group)
        while (stack.isNotEmpty()) {
            val group = stack.removeLast()
            if (group.uuid == uuid) return true
            group.groups.forEach(stack::addLast)
        }
        return false
    }

    /**
     * Adds a new entry written by write to group (FSB's save group when null). The entry is written before
     * anything is added, so a refused write leaves the database as it was.
     */
    private fun createWith(db: KeePassDatabase, group: UUID?, write: (Entry) -> Entry): Created {
        if (group != null && !containsGroup(db, group)) throw VaultInvalid("group")
        val entry = write(Entry(uuid = UUID.randomUUID()))
        val (withGroup, parent) = if (group != null) db to group else saveGroup(db)
        // Added without restamping the group (GroupTree), as FSB adds an entry.
        val next = GroupTree.rewrite(withGroup, parent) { it.copy(entries = it.entries + entry) }
        return Created(next, entry.uuid.toString())
    }

    /** A new login in group (FSB's save group when null), written by writeLogin. */
    fun createLogin(db: KeePassDatabase, input: LoginInput, group: UUID? = null): Created =
        createWith(db, group) { writeLogin(it, input) }

    /**
     * A new card in group (FSB's save group when null), written by writeCard. It needs a number, and, unless it is
     * a legacy card moved from the phone's earlier vault, an expiry.
     */
    fun createCard(db: KeePassDatabase, input: CardInput, legacy: Boolean = false, group: UUID? = null): Created {
        if (input.cardNumber == null) throw VaultInvalid("cardNumber")
        if (!legacy && (input.expiryMonth == null || input.expiryYear == null)) throw VaultInvalid("expiry")
        return createWith(db, group) { writeCard(it, input, legacy) }
    }
}

/**
 * Tree edits that leave every group's times as they are (B-WR-03). kotpass's modifyGroup, modifyParentGroup and
 * moveEntry stamp each group they rewrite with the time now. KeePassXC's merge, and ImportMerge here, take a group's
 * name, notes and icon from whichever side has the newer group time, so a stamp from an entry edit would revert a
 * rename made in KeePassXC since the last export. FSB (kdbxweb) touches no group's time when it adds, edits or moves
 * an entry. modifyContent stamps nothing; these rebuild only the groups on the path to the one that changes.
 */
internal object GroupTree {
    /** db with the group uuid replaced by change(it), and every other group as it was; db when there is none. */
    fun rewrite(db: KeePassDatabase, uuid: UUID, change: (Group) -> Group): KeePassDatabase {
        val chain = pathTo(db.content.group, uuid) ?: return db
        var rebuilt = change(chain.last())
        for (index in chain.size - 2 downTo 0) {
            val parent = chain[index]
            val child = chain[index + 1].uuid
            val inner = rebuilt
            rebuilt = parent.copy(groups = parent.groups.map { if (it.uuid == child) inner else it })
        }
        val root = rebuilt
        return db.modifyContent { copy(group = root) }
    }

    /**
     * Moves entry from the group from to the group to, as kotpass's moveEntry marks it (locationChanged now, and
     * previousParentGroup from, which KeePassXC's merge reads), with neither group's times touched. db when the
     * entry is not in from.
     */
    fun moveEntry(db: KeePassDatabase, from: UUID, entry: UUID, to: UUID): KeePassDatabase {
        val source = pathTo(db.content.group, from)?.last() ?: return db
        val moving = source.entries.firstOrNull { it.uuid == entry } ?: return db
        val times = moving.times?.copy(locationChanged = Instant.now()) ?: TimeData.create()
        val moved = moving.copy(times = times, previousParentGroup = from)
        val removed = rewrite(db, from) { group -> group.copy(entries = group.entries.filterNot { it.uuid == entry }) }
        return rewrite(removed, to) { it.copy(entries = it.entries + moved) }
    }

    /** The groups from the root down to uuid, found without recursion; null when no group has it. */
    private fun pathTo(root: Group, uuid: UUID): List<Group>? {
        val stack = ArrayDeque<List<Group>>()
        stack.addLast(listOf(root))
        while (stack.isNotEmpty()) {
            val chain = stack.removeLast()
            val last = chain.last()
            if (last.uuid == uuid) return chain
            for (child in last.groups) stack.addLast(chain + child)
        }
        return null
    }
}
