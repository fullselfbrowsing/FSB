package com.fullselfbrowsing.phone.shell

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LocalTextStyle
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
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.act.AppCatalog
import com.fullselfbrowsing.phone.safety.AppAccess
import com.fullselfbrowsing.phone.safety.AppAccessStore
import com.fullselfbrowsing.phone.vault.CARD_DIGITS
import com.fullselfbrowsing.phone.vault.CardInput
import com.fullselfbrowsing.phone.vault.EntryDraft
import com.fullselfbrowsing.phone.vault.FormCheck
import com.fullselfbrowsing.phone.vault.LoginInput
import com.fullselfbrowsing.phone.vault.VaultEntryRules
import com.fullselfbrowsing.phone.vault.VaultModel
import com.fullselfbrowsing.phone.vault.brandAsTyped
import com.fullselfbrowsing.phone.vault.groupedNumber
import java.time.YearMonth
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * FSB's login form (saveLoginModal at 83b9b3ba), inline in the Vault tab, with the phone's app picker first: App,
 * Title, Username / Email, Password, Notes, then Cancel and Save. draft is null for a new login, which goes to FSB's
 * save group; an edited one stays in its own. Save runs VaultEntryRules.loginForm; only an Ok reaches onSave. Every
 * field is plain remember state, never saved with the screen; the password is cleared after each save and every field
 * when the form closes. error is the last save's sentence from the tab.
 */
@Composable
internal fun LoginForm(
    draft: EntryDraft?,
    busy: Boolean,
    error: String,
    onSave: (FormCheck.Ok<LoginInput>) -> Unit,
    onCancel: () -> Unit,
) {
    val access = appAccess()
    var app by remember { mutableStateOf("") }
    var appLabel by remember { mutableStateOf("") }
    var title by remember { mutableStateOf(draft?.title.orEmpty()) }
    var username by remember { mutableStateOf(draft?.username.orEmpty()) }
    var password by remember { mutableStateOf("") }
    var notes by remember { mutableStateOf(draft?.notes.orEmpty()) }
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
        PlainField(notes, VaultCopy.NOTES_FIELD, !busy, singleLine = false) { notes = it }
        FormEnd(problem.ifEmpty { error }, VaultCopy.SAVE, saveEnabled = !busy && access != null, cancelEnabled = !busy,
            onCancel = onCancel) {
            // A cleared title on edit takes an app's name: the picked app's, or the first one the entry keeps.
            val label = appLabel.ifEmpty { null } ?: draft?.apps?.firstNotNullOfOrNull { keptLabels[it] }
            when (val check = VaultEntryRules.loginForm(app, title, username, password, notes, label, draft)) {
                is FormCheck.Refused -> problem = check.message
                is FormCheck.Ok -> {
                    problem = ""
                    onSave(check)
                    // Typed secrets leave the form with every save, as FSB's do.
                    password = ""
                }
            }
        }
    }
}

/**
 * FSB's card form (saveCardModal at 83b9b3ba), inline in the Vault tab, in FSB's order with the phone's app picker
 * first: App, Nickname, Cardholder Name, Card Number with its brand as it is typed, Expiry Month and Year, Security
 * code, the billing fields, FSB's storage note, then Cancel and Save Card. A new card can be read with the camera
 * (CardScanScreen), which only fills the fields in. On edit the number and the code start blank, and blank keeps them. Save runs VaultEntryRules.cardForm; only an Ok reaches onSave. The number and
 * code are cleared after each save, and every field when the form closes.
 */
@Composable
internal fun CardForm(
    draft: EntryDraft?,
    busy: Boolean,
    error: String,
    onSave: (FormCheck.Ok<CardInput>) -> Unit,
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
    var problem by remember { mutableStateOf("") }
    var scanning by remember { mutableStateOf(false) }
    var scanned by remember { mutableStateOf(false) }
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
    val context = LocalContext.current
    if (scanning) OverPanel {
        CardScanScreen(onRead = { card ->
            scanning = false
            scanned = true
            problem = ""
            // Another card's code and dates do not stay beside this number.
            if (card.number != number) cvv = ""
            number = card.number
            month = card.month
            year = card.year
            if (card.name.isNotEmpty()) holder = card.name
        }, onClose = { scanning = false })
    }
    Panel {
        Text(if (draft == null) VaultCopy.ADD_CARD else VaultCopy.EDIT_CARD, fontWeight = FontWeight.SemiBold)
        if (draft == null && hasCamera(context)) {
            Secondary(if (scanned) VaultCopy.SCAN_AGAIN else VaultCopy.SCAN_CARD, icon = R.drawable.ic_scan_card) { if (open) scanning = true }
            if (scanned) Text(VaultCopy.SCAN_FILLED, fontSize = 13.sp, color = colors.onSurfaceVariant)
        }
        AppField(draft, access, app, appLabel, enabled = open) { pkg, label ->
            app = pkg
            appLabel = label
            problem = ""
        }
        PlainField(nickname, VaultCopy.NICKNAME_FIELD, open, help = VaultCopy.NICKNAME_HELP) { nickname = it }
        PlainField(holder, VaultCopy.HOLDER_FIELD, open, placeholder = VaultCopy.HOLDER_PLACEHOLDER) { holder = it }
        // The badge and the spacing follow the number as it is typed. The field keeps its digits only.
        val brand = brandAsTyped(number)
        SecretField(number, VaultCopy.NUMBER_FIELD, VaultCopy.SHOW_CARD_NUMBER, VaultCopy.HIDE_CARD_NUMBER, VaultCopy.CARD_NUMBER_SHOWN,
            kept = draft?.last4?.takeIf { it.isNotEmpty() }?.let(VaultCopy::numberKept),
            keyboard = KeyboardType.NumberPassword, placeholder = VaultCopy.NUMBER_PLACEHOLDER, enabled = open,
            badge = brandLabel(brand).takeIf { brand != "unknown" }, shown = groupedNumber(number)) { typed ->
            number = typed.filter { it in '0'..'9' }.take(CARD_DIGITS)
        }
        MonthSelect(month, open) { month = it }
        PlainField(year, VaultCopy.YEAR_FIELD, open, placeholder = VaultCopy.YEAR_PLACEHOLDER, keyboard = KeyboardType.Number) {
            year = it
        }
        // On edit, until a number is typed, the saved card's brand names the code.
        val four = (if (number.isEmpty()) draft?.cardBrand else brand) == "amex"
        SecretField(cvv, if (four) VaultCopy.CVV_FIELD_FOUR else VaultCopy.CVV_FIELD, VaultCopy.SHOW_CODE, VaultCopy.HIDE_CODE, VaultCopy.CODE_SHOWN,
            kept = if (draft?.hasCvv == true) VaultCopy.CVV_KEPT else null, keyboard = KeyboardType.NumberPassword,
            placeholder = if (four) VaultCopy.CVV_PLACEHOLDER_FOUR else VaultCopy.CVV_PLACEHOLDER, enabled = open) { cvv = it }
        PlainField(billingName, VaultCopy.BILLING_NAME_FIELD, open, placeholder = VaultCopy.BILLING_NAME_PLACEHOLDER) {
            billingName = it
        }
        PlainField(line1, VaultCopy.LINE1_FIELD, open) { line1 = it }
        PlainField(line2, VaultCopy.LINE2_FIELD, open, placeholder = VaultCopy.LINE2_PLACEHOLDER) { line2 = it }
        PlainField(city, VaultCopy.CITY_FIELD, open) { city = it }
        PlainField(region, VaultCopy.STATE_FIELD, open) { region = it }
        PlainField(postal, VaultCopy.POSTAL_FIELD, open) { postal = it }
        PlainField(country, VaultCopy.COUNTRY_FIELD, open) { country = it }
        Text(VaultCopy.CARD_NOTE, fontSize = 13.sp, color = colors.onSurfaceVariant)
        FormEnd(problem.ifEmpty { error }, VaultCopy.SAVE_CARD, saveEnabled = open && access != null, cancelEnabled = open,
            onCancel = onCancel) {
            val check = VaultEntryRules.cardForm(app, nickname, holder, number, month, year, cvv, billingName, line1, line2,
                city, region, postal, country, draft, YearMonth.now())
            when (check) {
                is FormCheck.Refused -> problem = check.message
                is FormCheck.Ok -> {
                    problem = ""
                    onSave(check)
                    number = ""
                    cvv = ""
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
        placeholder = placeholder?.let { { Text(it, style = if (keyboard == KeyboardType.Text) LocalTextStyle.current else valueStyle()) } },
        textStyle = if (keyboard == KeyboardType.Text) LocalTextStyle.current else valueStyle(),
        supportingText = help?.let { { Text(it) } },
        keyboardOptions = KeyboardOptions(keyboardType = keyboard),
    )
}

/**
 * A secret field, never offered to the keyboard's learning and held only in the form's plain state. kept is FSB's
 * "leave blank to keep" line on edit.
 *
 * The field itself is always a password field (B-WR-01): its semantics carry bullets, never the typed value, and
 * Compose offers no Copy or Cut on it. The eye does not unmask the field. It draws the typed value on a line under
 * it, whose semantics are only [heard], so the secret reaches no accessibility service and no uiautomator dump, and
 * the line cannot be selected or copied. TalkBack hears the label, not the value.
 *
 * badge is a short word at the field's end, before the eye. shown is what the line draws, when it is not the value as
 * it was typed. error draws the field as refused: whoever uses it says why.
 */
@Composable
internal fun SecretField(
    value: String,
    label: String,
    show: String,
    hide: String,
    heard: String,
    kept: String?,
    keyboard: KeyboardType,
    enabled: Boolean,
    placeholder: String? = null,
    badge: String? = null,
    shown: String = value,
    error: Boolean = false,
    change: (String) -> Unit,
) {
    var visible by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        OutlinedTextField(
            value, change, Modifier.fillMaxWidth(), enabled = enabled, label = { Text(label) }, singleLine = true, shape = shape,
            placeholder = placeholder?.let { { Text(it, style = valueStyle()) } },
            textStyle = valueStyle(),
            supportingText = kept?.let { { Text(it) } },
            isError = error,
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = keyboard, autoCorrectEnabled = false),
            trailingIcon = {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (badge != null) Text(badge, Modifier.background(colors.secondaryContainer, RoundedCornerShape(13.dp))
                        .padding(horizontal = 10.dp), color = colors.onSecondaryContainer, fontSize = 12.sp, lineHeight = 26.sp,
                        fontWeight = FontWeight.SemiBold, letterSpacing = .2.sp, maxLines = 1)
                    IconButton({ visible = !visible }) {
                        Icon(painterResource(if (visible) R.drawable.ic_eye_off else R.drawable.ic_eye), if (visible) hide else show,
                            tint = colors.onSurfaceVariant)
                    }
                }
            },
        )
        if (visible && value.isNotEmpty()) {
            Text(shown, Modifier.padding(horizontal = 4.dp).clearAndSetSemantics { contentDescription = heard },
                fontFamily = mono, fontSize = 15.sp, style = valueStyle())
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
