package com.fullselfbrowsing.phone.shell

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.act.AppCatalog
import com.fullselfbrowsing.phone.safety.AppAccess
import com.fullselfbrowsing.phone.safety.AppAccessStore
import com.fullselfbrowsing.phone.vault.CardInput
import com.fullselfbrowsing.phone.vault.EntryDraft
import com.fullselfbrowsing.phone.vault.FormCheck
import com.fullselfbrowsing.phone.vault.IndexGroup
import com.fullselfbrowsing.phone.vault.LoginInput
import com.fullselfbrowsing.phone.vault.VaultEntryRules
import com.fullselfbrowsing.phone.vault.VaultModel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.time.YearMonth

/**
 * FSB's login form (saveLoginModal at 83b9b3ba), inline in the Vault tab, with the phone's app picker first and a
 * group select: App, Title, Username / Email, Password, Group, Notes, then Cancel and Save. draft is null for a new
 * login. Save runs VaultEntryRules.loginForm; only an Ok reaches onSave, with the chosen group (null for FSB's save
 * group). Every field is plain remember state, never saved with the screen; the password is cleared after each
 * save and every field when the form closes. error is the last save's sentence from the tab.
 */
@Composable
internal fun LoginForm(
    draft: EntryDraft?,
    groups: List<IndexGroup>,
    busy: Boolean,
    error: String,
    onSave: (FormCheck.Ok<LoginInput>, String?) -> Unit,
    onCancel: () -> Unit,
) {
    val access = appAccess()
    var app by remember { mutableStateOf("") }
    var appLabel by remember { mutableStateOf("") }
    var title by remember { mutableStateOf(draft?.title.orEmpty()) }
    var username by remember { mutableStateOf(draft?.username.orEmpty()) }
    var password by remember { mutableStateOf("") }
    var notes by remember { mutableStateOf(draft?.notes.orEmpty()) }
    var groupId by remember { mutableStateOf(draft?.groupId ?: defaultGroup(groups)) }
    var problem by remember { mutableStateOf("") }
    val keptLabels = appLabels(draft?.apps.orEmpty())
    DisposableEffect(Unit) {
        onDispose {
            app = ""
            appLabel = ""
            title = ""
            username = ""
            password = ""
            notes = ""
            problem = ""
        }
    }
    Panel {
        Text(if (draft == null) VaultCopy.ADD_LOGIN else VaultCopy.EDIT_LOGIN, fontWeight = FontWeight.SemiBold)
        AppField(draft, access, app, appLabel, enabled = !busy) { pkg, label ->
            app = pkg
            appLabel = label
            problem = ""
        }
        PlainField(title, VaultCopy.TITLE_FIELD, !busy) { title = it }
        PlainField(username, VaultCopy.USERNAME_FIELD, !busy, placeholder = VaultCopy.USERNAME_PLACEHOLDER,
            keyboard = KeyboardType.Email) { username = it }
        SecretField(password, VaultCopy.PASSWORD_FIELD, VaultCopy.SHOW_PASSWORD, VaultCopy.HIDE_PASSWORD, VaultCopy.PASSWORD_SHOWN,
            kept = if (draft != null) VaultCopy.PASSWORD_KEPT else null, keyboard = KeyboardType.Password, enabled = !busy) {
            password = it
        }
        GroupSelect(groups, groupId, newEntry = draft == null, enabled = !busy) { groupId = it }
        PlainField(notes, VaultCopy.NOTES_FIELD, !busy, singleLine = false) { notes = it }
        FormEnd(problem.ifEmpty { error }, VaultCopy.SAVE, saveEnabled = !busy && access != null, cancelEnabled = !busy,
            onCancel = onCancel) {
            // A cleared title on edit takes an app's name: the picked app's, or the first one the entry keeps.
            val label = appLabel.ifEmpty { null } ?: draft?.apps?.firstNotNullOfOrNull { keptLabels[it] }
            when (val check = VaultEntryRules.loginForm(app, title, username, password, notes, label, draft)) {
                is FormCheck.Refused -> problem = check.message
                is FormCheck.Ok -> {
                    problem = ""
                    onSave(check, groupId)
                    // Typed secrets leave the form with every save, as FSB's do.
                    password = ""
                }
            }
        }
    }
}

/**
 * FSB's card form (saveCardModal at 83b9b3ba), inline in the Vault tab, in FSB's order with the phone's app picker
 * first: App, Nickname, Cardholder Name, Card Number with its live brand badge, Expiry Month and Year, Security
 * code, the billing fields, Group, FSB's storage note, then Cancel and Save Card. On edit the number and the code
 * start blank, and blank keeps them. Save runs VaultEntryRules.cardForm; only an Ok reaches onSave. The number and
 * code are cleared after each save, and every field when the form closes.
 */
@Composable
internal fun CardForm(
    draft: EntryDraft?,
    groups: List<IndexGroup>,
    busy: Boolean,
    error: String,
    onSave: (FormCheck.Ok<CardInput>, String?) -> Unit,
    onCancel: () -> Unit,
) {
    val access = appAccess()
    var app by remember { mutableStateOf("") }
    var appLabel by remember { mutableStateOf("") }
    var nickname by remember { mutableStateOf(draft?.nickname.orEmpty()) }
    var holder by remember { mutableStateOf(draft?.holder.orEmpty()) }
    var number by remember { mutableStateOf("") }
    var month by remember { mutableStateOf(draft?.expiryMonth.orEmpty()) }
    var year by remember { mutableStateOf(draft?.expiryYear.orEmpty()) }
    var cvv by remember { mutableStateOf("") }
    var billingName by remember { mutableStateOf(draft?.billingName.orEmpty()) }
    var line1 by remember { mutableStateOf(draft?.addressLine1.orEmpty()) }
    var line2 by remember { mutableStateOf(draft?.addressLine2.orEmpty()) }
    var city by remember { mutableStateOf(draft?.city.orEmpty()) }
    var region by remember { mutableStateOf(draft?.stateRegion.orEmpty()) }
    var postal by remember { mutableStateOf(draft?.postalCode.orEmpty()) }
    var country by remember { mutableStateOf(draft?.country.orEmpty()) }
    var groupId by remember { mutableStateOf(draft?.groupId ?: defaultGroup(groups)) }
    var problem by remember { mutableStateOf("") }
    DisposableEffect(Unit) {
        onDispose {
            app = ""
            appLabel = ""
            nickname = ""
            holder = ""
            number = ""
            month = ""
            year = ""
            cvv = ""
            billingName = ""
            line1 = ""
            line2 = ""
            city = ""
            region = ""
            postal = ""
            country = ""
            problem = ""
        }
    }
    val open = !busy
    Panel {
        Text(if (draft == null) VaultCopy.ADD_CARD else VaultCopy.EDIT_CARD, fontWeight = FontWeight.SemiBold)
        AppField(draft, access, app, appLabel, enabled = open) { pkg, label ->
            app = pkg
            appLabel = label
            problem = ""
        }
        PlainField(nickname, VaultCopy.NICKNAME_FIELD, open, help = VaultCopy.NICKNAME_HELP) { nickname = it }
        PlainField(holder, VaultCopy.HOLDER_FIELD, open, placeholder = VaultCopy.HOLDER_PLACEHOLDER) { holder = it }
        // The badge follows the number as it is typed; on edit, until one is typed, the saved card's brand.
        val brand = if (number.isNotBlank()) brandAsTyped(number) else draft?.cardBrand ?: "unknown"
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(VaultCopy.NUMBER_FIELD, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = colors.onSurfaceVariant)
            BrandPill(brandLabel(brand))
        }
        SecretField(number, VaultCopy.NUMBER_FIELD, VaultCopy.SHOW_CARD_NUMBER, VaultCopy.HIDE_CARD_NUMBER, VaultCopy.CARD_NUMBER_SHOWN,
            kept = draft?.last4?.takeIf { it.isNotEmpty() }?.let(VaultCopy::numberKept),
            keyboard = KeyboardType.NumberPassword, placeholder = VaultCopy.NUMBER_PLACEHOLDER, enabled = open) {
            number = it
        }
        Text(VaultCopy.NUMBER_HELP, fontSize = 13.sp, color = colors.onSurfaceVariant)
        MonthSelect(month, open) { month = it }
        PlainField(year, VaultCopy.YEAR_FIELD, open, placeholder = VaultCopy.YEAR_PLACEHOLDER, keyboard = KeyboardType.Number) {
            year = it
        }
        SecretField(cvv, VaultCopy.CVV_FIELD, VaultCopy.SHOW_CODE, VaultCopy.HIDE_CODE, VaultCopy.CODE_SHOWN,
            kept = if (draft?.hasCvv == true) VaultCopy.CVV_KEPT else null, keyboard = KeyboardType.NumberPassword,
            placeholder = VaultCopy.CVV_PLACEHOLDER, enabled = open) { cvv = it }
        PlainField(billingName, VaultCopy.BILLING_NAME_FIELD, open, placeholder = VaultCopy.BILLING_NAME_PLACEHOLDER) {
            billingName = it
        }
        PlainField(line1, VaultCopy.LINE1_FIELD, open) { line1 = it }
        PlainField(line2, VaultCopy.LINE2_FIELD, open, placeholder = VaultCopy.LINE2_PLACEHOLDER) { line2 = it }
        PlainField(city, VaultCopy.CITY_FIELD, open) { city = it }
        PlainField(region, VaultCopy.STATE_FIELD, open) { region = it }
        PlainField(postal, VaultCopy.POSTAL_FIELD, open) { postal = it }
        PlainField(country, VaultCopy.COUNTRY_FIELD, open) { country = it }
        GroupSelect(groups, groupId, newEntry = draft == null, enabled = open) { groupId = it }
        Text(VaultCopy.CARD_NOTE, fontSize = 13.sp, color = colors.onSurfaceVariant)
        FormEnd(problem.ifEmpty { error }, VaultCopy.SAVE_CARD, saveEnabled = open && access != null, cancelEnabled = open,
            onCancel = onCancel) {
            val check = VaultEntryRules.cardForm(app, nickname, holder, number, month, year, cvv, billingName, line1, line2,
                city, region, postal, country, draft, YearMonth.now())
            when (check) {
                is FormCheck.Refused -> problem = check.message
                is FormCheck.Ok -> {
                    problem = ""
                    onSave(check, groupId)
                    number = ""
                    cvv = ""
                }
            }
        }
    }
}

/**
 * The Lock screen PIN form (quick task 261216-tr0, plan 2), inline in a debug build's Vault tab: the phone's own PIN
 * in one secret field and again in a second, then Cancel and Save. changing says whether a saved entry is being
 * changed; either way the form opens blank, since the saved PIN is never read into it.
 *
 * Each field keeps exactly what was typed or pasted: nothing is filtered or cut, so the PIN saved is the PIN entered
 * (review 2A IN-07). While the owner types, VaultEntryRules.devicePinTyping says the rule ("Enter 4 to 16 digits.") for
 * anything but ASCII digits or more than 16 of them, and says so when the two entries differ. Save is enabled only
 * once both hold the same 4 to 16 ASCII digits (review 2A WR-03, 2B IN-05), and runs VaultEntryRules.devicePinForm
 * again; only an Ok reaches onSave, so a mismatch saves nothing. error is the last save's sentence from the tab.
 *
 * Known limit, carried from plan 1: a Compose text field keeps the typed String, and one more String per keystroke, in
 * heap state nothing can zero before garbage collection. The form drops both fields' state after each save and when
 * it closes, the state is plain remember state that is never saved with the screen, and the save hands the value
 * straight to kotpass's protected value.
 */
@Composable
internal fun DevicePinForm(
    changing: Boolean,
    busy: Boolean,
    error: String,
    onSave: (String) -> Unit,
    onCancel: () -> Unit,
) {
    var pin by remember { mutableStateOf("") }
    var again by remember { mutableStateOf("") }
    var problem by remember { mutableStateOf("") }
    DisposableEffect(Unit) {
        onDispose {
            pin = ""
            again = ""
            problem = ""
        }
    }
    // Read from what is typed, on every change: the rule or the mismatch, and whether Save may run at all.
    val typing = VaultEntryRules.devicePinTyping(pin, again)
    val ready = VaultEntryRules.devicePinForm(pin, again) is FormCheck.Ok
    Panel {
        Text(if (changing) VaultCopy.CHANGE_DEVICE_PIN else VaultCopy.ADD_DEVICE_PIN, fontWeight = FontWeight.SemiBold)
        SecretField(pin, VaultCopy.DEVICE_PIN_FIELD, VaultCopy.SHOW_DEVICE_PIN, VaultCopy.HIDE_DEVICE_PIN, VaultCopy.DEVICE_PIN_SHOWN,
            kept = null, keyboard = KeyboardType.NumberPassword, enabled = !busy) { typed ->
            pin = typed
            problem = ""
        }
        SecretField(again, VaultCopy.DEVICE_PIN_AGAIN, VaultCopy.SHOW_DEVICE_PIN, VaultCopy.HIDE_DEVICE_PIN, VaultCopy.DEVICE_PIN_SHOWN,
            kept = null, keyboard = KeyboardType.NumberPassword, enabled = !busy) { typed ->
            again = typed
            problem = ""
        }
        FormEnd(problem.ifEmpty { typing ?: error }, VaultCopy.SAVE, saveEnabled = !busy && ready, cancelEnabled = !busy,
            onCancel = onCancel) {
            when (val check = VaultEntryRules.devicePinForm(pin, again)) {
                is FormCheck.Refused -> problem = check.message
                is FormCheck.Ok -> {
                    problem = ""
                    onSave(check.value)
                    // Both typed values leave the form with every save.
                    pin = ""
                    again = ""
                }
            }
        }
    }
}

/**
 * The per-app access store, loaded off the main thread as the Safeguard tab loads it, so the save rule reads the owner's
 * own modes. Null until it is loaded; the forms do not save before then.
 */
@Composable
private fun appAccess(): AppAccessStore? {
    val context = LocalContext.current
    val loaded by produceState(AppAccess.current) { value = withContext(Dispatchers.IO) { AppAccess.install(context) } }
    return loaded
}

/** FSB's save group when the file has one; null otherwise, which makes it on the first save. */
private fun defaultGroup(groups: List<IndexGroup>): String? = groups.firstOrNull { it.save && !it.binned }?.id

@Composable
private fun PlainField(
    value: String,
    label: String,
    enabled: Boolean,
    placeholder: String? = null,
    help: String? = null,
    keyboard: KeyboardType = KeyboardType.Text,
    singleLine: Boolean = true,
    change: (String) -> Unit,
) {
    OutlinedTextField(
        value, change, Modifier.fillMaxWidth(), enabled = enabled, label = { Text(label) }, singleLine = singleLine,
        minLines = if (singleLine) 1 else 3, shape = shape,
        placeholder = placeholder?.let { { Text(it) } },
        supportingText = help?.let { { Text(it) } },
        keyboardOptions = KeyboardOptions(keyboardType = keyboard),
    )
}

/**
 * The card form's live badge: FSB's brandOf (vault-page.js), read from the leading digits as they are typed, so
 * "Card brand is detected automatically as you type" holds from the first digit. For the badge only: what is stored
 * is still VaultModel.detectBrand's, from the whole number.
 */
internal fun brandAsTyped(text: String): String {
    val digits = VaultModel.cardDigits(text)
    return when {
        digits.startsWith("4") -> "visa"
        Regex("^(5[1-5]|2[2-7])").containsMatchIn(digits) -> "mastercard"
        Regex("^3[47]").containsMatchIn(digits) -> "amex"
        Regex("^(6011|65|64[4-9])").containsMatchIn(digits) -> "discover"
        Regex("^3(0[0-5]|[689])").containsMatchIn(digits) -> "diners"
        digits.startsWith("35") -> "jcb"
        else -> "unknown"
    }
}

/**
 * A secret field, never offered to the keyboard's learning and held only in the form's plain state. kept is FSB's
 * "leave blank to keep" line on edit.
 *
 * The field itself is always a password field (B-WR-01): its semantics carry bullets, never the typed value, and
 * Compose offers no Copy or Cut on it. The eye does not unmask the field. It draws the typed value on a line under
 * it, whose semantics are only [heard], so the secret reaches no accessibility service and no uiautomator dump, and
 * the line cannot be selected or copied. TalkBack hears the label, not the value.
 */
@Composable
private fun SecretField(
    value: String,
    label: String,
    show: String,
    hide: String,
    heard: String,
    kept: String?,
    keyboard: KeyboardType,
    enabled: Boolean,
    placeholder: String? = null,
    change: (String) -> Unit,
) {
    var visible by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        OutlinedTextField(
            value, change, Modifier.fillMaxWidth(), enabled = enabled, label = { Text(label) }, singleLine = true, shape = shape,
            placeholder = placeholder?.let { { Text(it) } },
            supportingText = kept?.let { { Text(it) } },
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = keyboard, autoCorrectEnabled = false),
            trailingIcon = {
                IconButton({ visible = !visible }) {
                    Icon(painterResource(if (visible) R.drawable.ic_eye_off else R.drawable.ic_eye), if (visible) hide else show,
                        tint = colors.onSurfaceVariant)
                }
            },
        )
        if (visible && value.isNotEmpty()) {
            Text(value, Modifier.padding(horizontal = 4.dp).clearAndSetSemantics { contentDescription = heard },
                fontFamily = mono, fontSize = 15.sp)
        }
    }
}

/** The form's error line, then Cancel and the save button side by side, as FSB's modal ends. */
@Composable
private fun FormEnd(
    problem: String,
    save: String,
    saveEnabled: Boolean,
    cancelEnabled: Boolean,
    onCancel: () -> Unit,
    onSave: () -> Unit,
) {
    if (problem.isNotEmpty()) Text(problem, color = dangerHue())
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.weight(1f)) {
            Secondary(VaultCopy.CANCEL, Modifier.fillMaxWidth()) { if (cancelEnabled) onCancel() }
        }
        Box(Modifier.weight(1f)) { Primary(save, enabled = saveEnabled, onClick = onSave) }
    }
}

/**
 * The phone's App field: the apps the entry already names (an edit keeps them), the app picked here, and the button
 * that opens the picker. A new entry picks its one app; an edit adds one.
 */
@Composable
private fun AppField(
    draft: EntryDraft?,
    access: AppAccessStore?,
    app: String,
    appLabel: String,
    enabled: Boolean,
    pick: (String, String) -> Unit,
) {
    val context = LocalContext.current
    val kept = draft?.apps.orEmpty()
    val labels = appLabels(kept)
    val icons = remember { mutableStateMapOf<String, ImageBitmap>() }
    val named = (kept + listOfNotNull(app.takeIf { it.isNotBlank() && it !in kept })).distinct()
    LaunchedEffect(named) { loadIcons(context, named, icons) }
    var picking by remember { mutableStateOf(false) }
    Text(VaultCopy.APP, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = colors.onSurfaceVariant)
    if (named.isEmpty() && draft != null) StatusBadge(VaultCopy.NO_APP, warningHue())
    for (pkg in named) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            AppIcon(icons[pkg])
            Text(if (pkg == app) appLabel.ifEmpty { pkg } else labels[pkg] ?: pkg, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
    }
    Secondary(if (draft == null) VaultCopy.CHOOSE_APP else VaultCopy.ADD_APP) { if (enabled) picking = true }
    if (picking) {
        AppPicker(access, onDismiss = { picking = false }) { pkg, label ->
            picking = false
            pick(pkg, label)
        }
    }
}

/**
 * The installed launcher apps the vault may save for (VaultEntryRules.appAllowed, read once the access store is
 * loaded), with their icons and a search box: the first APP_ROWS, then Show more. There is no "none" choice. A dialog
 * of the tab's own composition, so it keeps the tab's capture block.
 */
@Composable
private fun AppPicker(access: AppAccessStore?, onDismiss: () -> Unit, pick: (String, String) -> Unit) {
    val context = LocalContext.current
    val rows by produceState<List<RulesCopy.AppRow>?>(null) {
        value = withContext(Dispatchers.IO) {
            runCatching { RulesCopy.appRows(AppCatalog().query(context.packageManager), context.packageName) }
                .getOrDefault(emptyList())
        }
    }
    val allowed = remember(rows, access) {
        if (access == null) null else rows?.filter { VaultEntryRules.appAllowed(it.pkg) }
    }
    var query by remember { mutableStateOf("") }
    var shown by remember { mutableIntStateOf(APP_ROWS) }
    val matches = remember(allowed, query) { RulesCopy.search(allowed.orEmpty(), query) }
    val visible = matches.take(shown)
    val icons = remember { mutableStateMapOf<String, ImageBitmap>() }
    LaunchedEffect(visible) { loadIcons(context, visible.map { it.pkg }, icons) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(VaultCopy.CHOOSE_APP) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                OutlinedTextField(query, { query = it; shown = APP_ROWS }, Modifier.fillMaxWidth(),
                    label = { Text(VaultCopy.SEARCH_APPS) }, singleLine = true, shape = shape)
                if (allowed == null) Text(VaultCopy.LOADING_APPS, color = colors.onSurfaceVariant)
                for (row in visible) {
                    HorizontalDivider(color = colors.outlineVariant)
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable { pick(row.pkg, row.label) }.padding(vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        AppIcon(icons[row.pkg])
                        Text(row.label, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    }
                }
                if (allowed != null && query.isNotBlank() && matches.isEmpty()) Text(VaultCopy.NO_MATCH, color = colors.onSurfaceVariant)
                if (matches.size > shown) Secondary(VaultCopy.SHOW_MORE) { shown += APP_ROWS }
            }
        },
        confirmButton = { TextButton(onDismiss) { Text(VaultCopy.CANCEL) } },
    )
}

/**
 * The group select: every group outside the Recycle Bin, indented by depth, the root as FSB's "Not in a group" and a
 * group with no name as "Unnamed group". A new entry starts in FSB's save group, offered as "FSB" until the file has
 * one. Hidden while the index has no group tree yet: the entry then goes to the save group, or stays where it is.
 */
@Composable
private fun GroupSelect(groups: List<IndexGroup>, selected: String?, newEntry: Boolean, enabled: Boolean, select: (String?) -> Unit) {
    val listed = remember(groups) { groups.filterNot { it.binned } }
    if (listed.isEmpty()) return
    val root = groups.first().id
    val offerSave = newEntry && listed.none { it.save }
    var open by remember { mutableStateOf(false) }
    val current = groupSelectLabel(listed, root, selected, offerSave)
    Text(VaultCopy.GROUP, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = colors.onSurfaceVariant)
    Box {
        Secondary(current) { if (enabled) open = true }
        DropdownMenu(open, { open = false }) {
            if (offerSave) {
                DropdownMenuItem(text = { Text(VaultModel.SAVE_GROUP_NAME) }, onClick = { open = false; select(null) })
            }
            for (group in listed) {
                DropdownMenuItem(
                    text = {
                        Text(groupName(group, group.id == root), Modifier.padding(start = (minOf(group.depth, MAX_INDENT) * 12).dp),
                            maxLines = 1, overflow = TextOverflow.Ellipsis)
                    },
                    onClick = { open = false; select(group.id) },
                )
            }
        }
    }
}

/**
 * The group select's button: the selected group's name, FSB's save group when a new entry will make it, and "Not in
 * a group" with nothing selected. A group the index does not list (a stale index) reads "Unnamed group", never "Not
 * in a group": the entry sits in a group, and saving leaves it there.
 */
internal fun groupSelectLabel(listed: List<IndexGroup>, root: String, selected: String?, offerSave: Boolean): String =
    listed.firstOrNull { it.id == selected }?.let { groupName(it, it.id == root) } ?: when {
        selected == null && offerSave -> VaultModel.SAVE_GROUP_NAME
        selected == null -> VaultCopy.TOP_LEVEL
        else -> VaultCopy.UNNAMED_GROUP
    }

/** FSB's month select: 01 to 12, "Month" until one is chosen. */
@Composable
private fun MonthSelect(month: String, enabled: Boolean, select: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Text(VaultCopy.MONTH_FIELD, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = colors.onSurfaceVariant)
    Box {
        Secondary(month.ifEmpty { VaultCopy.MONTH_PLACEHOLDER }) { if (enabled) open = true }
        DropdownMenu(open, { open = false }) {
            // FSB's <option value="">Month</option>: a stray pick on a card with no expiry can be taken back.
            DropdownMenuItem(text = { Text(VaultCopy.MONTH_PLACEHOLDER) }, onClick = { open = false; select("") })
            for (number in 1..12) {
                val text = VaultModel.pad2(number)
                DropdownMenuItem(text = { Text(text, fontFamily = mono) }, onClick = { open = false; select(text) })
            }
        }
    }
}

/** How far the group select and the groups screen indent a deep group, in steps. */
internal const val MAX_INDENT = 6
