package com.fullselfbrowsing.phone.vault

import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.act.ResultWords
import com.fullselfbrowsing.phone.bridge.BridgeClient
import com.fullselfbrowsing.phone.bridge.HandleResult
import com.fullselfbrowsing.phone.bridge.TokenStore
import com.fullselfbrowsing.phone.project.DomProjector
import com.fullselfbrowsing.phone.project.Fixture
import com.fullselfbrowsing.phone.project.Projector
import com.fullselfbrowsing.phone.project.UiNode
import com.fullselfbrowsing.phone.project.VaultField
import com.fullselfbrowsing.phone.record.SessionRecorder
import com.fullselfbrowsing.phone.safety.DataMark
import com.fullselfbrowsing.phone.safety.SafetySupervisor
import com.fullselfbrowsing.phone.safety.TypedSecrets
import com.fullselfbrowsing.phone.shell.VaultAct
import com.fullselfbrowsing.phone.shell.VaultCopy
import com.fullselfbrowsing.phone.shell.VaultSurface
import com.fullselfbrowsing.phone.shell.words
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.file.Files

class VaultSafetyTest {
    @Test
    fun echoedSecretsAreRedactedInBothProjectionsAndLogs() {
        val secrets = TypedSecrets().apply {
            rememberVaultValue("vault-fixture-value")
            rememberVaultValue("4444333322221111", digits = true)
        }
        val app = "com.example.checkout"
        val echoed = "Values vault-fixture-value and 4444 3333-2222 1111"
        val nodes = listOf(UiNode(className = "TextView", text = echoed, contentDescription = echoed, packageName = app))
        val snapshot = Projector(secrets = secrets).project(Fixture(nodes, app, "Fixture", ".Screen")).snapshot
        val dom = DomProjector.project(nodes, 10, secrets)
        val recorder = SessionRecorder(secrets)
        recorder.record(app, echoed)
        for (output in listOf(snapshot, dom, recorder.logSink.toString())) {
            assertFalse(output.contains("vault-fixture-value"))
            assertFalse(output.contains("4444"))
            assertTrue(output.contains("••••"))
        }
        assertTrue(snapshot.startsWith(DataMark.PREFIX))
        assertTrue(dom.startsWith(DataMark.PREFIX))
    }

    @Test
    fun privateSurfaceBlocksReadWriteAndVaultRoutesUntilItCloses() {
        val files = Files.createTempDirectory("vault-surface").toFile()
        val client = BridgeClient(TokenStore(files), SafetySupervisor())
        var protected = true
        client.privateSurfaceVisible = { protected }
        client.phoneToolHandler = { HandleResult(false, "vault_empty") }
        client.snapshotProvider = { error("snapshot taken during private approval") }
        client.actionHandler = { _, _ -> error("action crossed private approval") }
        for (type in listOf("mcp:get-page-snapshot", "mcp:capture-screenshot", "mcp:execute-action", "mcp:list-credentials")) {
            assertEquals("confirmation_pending", client.handle(message(type)).errorCode)
        }
        assertTrue(client.handle(message("mcp:ping")).success)
        protected = false
        assertEquals("vault_empty", client.handle(message("mcp:list-credentials")).errorCode)
    }

    @Test
    fun listMetadataHasFsbsKeysOnlyAndTheCardNumberGuard() {
        val app = "com.example.checkout"
        val login = view(
            "11111111-2222-3333-4444-555555555555",
            mapOf("Title" to "Checkout", "UserName" to "ada", "Password" to "login-secret", "URL" to "androidapp://$app"),
        )
        // A title and a holder that hold the card's number are replaced, as FSB's model replaces them.
        val card = view(
            "66666666-7777-8888-9999-000000000000",
            mapOf(
                "Title" to "4111 1111 1111 1111", "CardNumber" to "4111111111111111", "CVV" to "737",
                "CardHolderName" to "Ada 4111111111111111", "Expiry" to "08/2029", "URL" to "androidapp://$app",
            ),
            mapOf("KPEX_LayoutType" to "CreditCard"),
        )
        val index = VaultIndex.build(listOf(login, card), "digest")
        val loginList = index.agentEntries(app, VaultKind.Login).map { it.metadata(app) }
        val cardList = index.agentEntries(app, VaultKind.Card).map { it.metadata(app) }
        assertEquals(listOf(listOf("id", "package", "title", "username", "group")), loginList.map { it.keys.toList() })
        assertEquals(
            listOf(listOf("id", "package", "title", "cardBrand", "last4", "cardholderName", "expiryMonth", "expiryYearLast2")),
            cardList.map { it.keys.toList() },
        )
        assertEquals(
            mapOf("id" to card.id, "package" to app, "title" to "Visa 1111", "cardBrand" to "visa", "last4" to "1111",
                "cardholderName" to "", "expiryMonth" to "08", "expiryYearLast2" to "29"),
            cardList.single(),
        )
        assertEquals(mapOf("id" to login.id, "package" to app, "title" to "Checkout", "username" to "ada", "group" to "FSB"),
            loginList.single())
        val listed = (loginList + cardList).flatMap { it.values }.joinToString("|")
        for (secret in listOf("login-secret", "4111111111111111", "4111 1111", "737")) assertFalse(secret, listed.contains(secret))
    }

    private fun message(type: String) = """{"id":"test","type":"$type","payload":{}}"""
    @Test
    fun nothingSavedIsAnEmptyListAndAFillStillFails() {
        val source = java.io.File(
            System.getProperty("fsb.repo.root"),
            "android/app/src/main/java/com/fullselfbrowsing/phone/vault/VaultController.kt",
        ).readText()
        val handle = source.substringAfter("fun handle(raw: String): HandleResult? {").substringBefore("\n    }\n")
        val list = handle.indexOf("if (type.startsWith(\"mcp:list-\"))")
        val empty = handle.indexOf("if (choices.isEmpty()) return HandleResult(true, null, mapOf(key to emptyList<Any>(), \"status\" to EMPTY_STATUS))")
        val fillFails = handle.indexOf("if (choices.isEmpty()) return failure(\"vault_empty\")")
        assertTrue(list in 0 until empty)
        // The fill path keeps its typed error, after the list has answered.
        assertTrue(empty < fillFails)
        val blocked = handle.indexOf("if (blocked(target)) return failure(\"vault_unavailable\")")
        assertTrue(blocked in 0 until list)
        // The owner's switches come after the block and before anything is listed, logins then cards.
        val logins = handle.indexOf("if (kind == VaultKind.Login && !switches.agentLogins) return failure(\"vault_logins_disabled\")")
        val cards = handle.indexOf("if (kind == VaultKind.Card && !switches.agentCards) return failure(\"vault_cards_disabled\")")
        assertTrue(blocked in 0 until logins)
        assertTrue(logins < cards)
        assertTrue(cards < list)
        // The list is read from the index, for the app in front, which leaves out the Recycle Bin and the lock screen PIN.
        val choices = handle.indexOf("val choices = VaultStore.index(service).agentEntries(target.app, kind)")
        assertTrue(cards < choices && choices < list)
        assertTrue(handle.contains("choices.map { it.metadata(target.app) }"))
    }

    // ---- The fill check against the opened file ------------------------------

    private val shop = "com.example.shop"
    private val mail = "com.example.mail"
    private val loginId = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
    private val cardId = "12345678-1234-1234-1234-123456789abc"

    private fun view(
        id: String,
        fields: Map<String, String>,
        customData: Map<String, String> = emptyMap(),
        binned: Boolean = false,
    ) = EntryView(id, fields, customData, null, "FSB", binned)

    private fun loginView(username: String = "ada", password: String = "pw", customData: Map<String, String> = emptyMap(),
        binned: Boolean = false) = view(
        loginId,
        mapOf("Title" to "Mail", "UserName" to username, "Password" to password, "URL" to "androidapp://$mail"),
        customData, binned,
    )

    private fun cardView(number: String? = "4111111111111111", extra: Map<String, String> = emptyMap()) = view(
        cardId,
        buildMap {
            put("Title", "Visa 1111")
            put("URL", "androidapp://$shop")
            put("CardHolderName", "Ada Lovelace")
            if (number != null) put("CardNumber", number)
            putAll(extra)
        },
        mapOf("KPEX_LayoutType" to "CreditCard"),
    )

    private fun check(views: List<EntryView>, id: String = loginId, kind: VaultKind = VaultKind.Login, app: String = mail,
        switches: VaultSwitches = VaultSwitches(), wantUsername: Boolean = false,
        wanted: Set<CardField> = emptySet()) =
        fillCheck(views, id, kind, app, switches, wantUsername, wanted)

    private fun cardCheck(view: EntryView, wanted: Set<CardField>) =
        check(listOf(view), id = cardId, kind = VaultKind.Card, app = shop, wanted = wanted)

    @Test
    fun theFillCheckFindsOnlyTheEntryTheAgentMayUse() {
        val login = loginView()
        assertEquals(FillCheck.Missing, check(listOf(login), id = cardId))
        assertEquals(FillCheck.Missing, check(listOf(login), kind = VaultKind.Card))
        assertEquals(FillCheck.Missing, check(listOf(login), app = shop))
        assertEquals(FillCheck.Missing, check(listOf(loginView(binned = true))))
        // Phase 11, step 8, the owner's choice: an entry KeePassXC hides from browser extensions fills like any other.
        assertTrue(check(listOf(loginView(customData = mapOf("BrowserHideEntry" to "true")))) is FillCheck.Ready)
        // The phone's lock screen PIN never does, whatever else it says, hide flag or not (FSB_DevicePin alone).
        for (marks in listOf(mapOf("FSB_DevicePin" to "1"), mapOf("FSB_DevicePin" to "1", "BrowserHideEntry" to "true"))) {
            assertEquals(FillCheck.Missing, check(listOf(loginView(customData = marks))))
        }
        val noApp = view(loginId, mapOf("Title" to "Mail", "UserName" to "ada", "Password" to "pw"))
        assertEquals(FillCheck.Missing, check(listOf(noApp)))
        assertTrue(check(listOf(login)) is FillCheck.Ready)
    }

    @Test
    fun aSwitchedOffKindIsRefusedByItsOwnCode() {
        assertEquals(FillCheck.LoginsOff, check(listOf(loginView()), switches = VaultSwitches(agentLogins = false)))
        assertEquals(FillCheck.CardsOff,
            check(listOf(cardView()), id = cardId, kind = VaultKind.Card, app = shop, switches = VaultSwitches(agentCards = false)))
        assertTrue(check(listOf(loginView()), switches = VaultSwitches(agentCards = false)) is FillCheck.Ready)
    }

    @Test
    fun emptyFieldsAreNamedAndNeverFilled() {
        assertEquals(FillCheck.Empty(listOf("password")), check(listOf(loginView(password = ""))))
        assertEquals(FillCheck.Empty(listOf("username")), check(listOf(loginView(username = "")), wantUsername = true))
        assertEquals(FillCheck.Empty(listOf("username", "password")),
            check(listOf(loginView(username = "", password = "")), wantUsername = true))
        // An empty username matters only when the agent asked to fill it.
        assertTrue(check(listOf(loginView(username = ""))) is FillCheck.Ready)
        assertEquals(FillCheck.Empty(listOf("number")),
            check(listOf(cardView(number = null)), id = cardId, kind = VaultKind.Card, app = shop))
    }

    @Test
    fun aGoodEntryIsReadyWithItsValues() {
        val login = check(listOf(cardView(), loginView()), wantUsername = true) as FillCheck.Ready
        assertEquals("ada", login.values.username)
        assertEquals("pw", login.values.secret)
        val card = check(listOf(loginView(), cardView()), id = cardId, kind = VaultKind.Card, app = shop) as FillCheck.Ready
        assertEquals("", card.values.username)
        assertEquals("4111111111111111", card.values.secret)
        // Values never print.
        assertFalse(login.toString().contains("pw"))
        assertFalse(card.toString().contains("4111"))
    }

    @Test
    fun aMovedCardThatFailsTheLuhnCheckStillFills() {
        val ready = check(listOf(cardView(number = "4111111111111112")), id = cardId, kind = VaultKind.Card, app = shop)
        assertEquals("4111111111111112", (ready as FillCheck.Ready).values.secret)
    }

    @Test
    fun theEmptyFieldRefusalAlwaysCarriesItsFieldNames() {
        val source = mainSource("vault/VaultController.kt")
        // Every vault_field_empty send names its fields: the post-open check's finish with its list, or the
        // pre-sheet failure with unfilled. Nothing else sends the code.
        val sent = Regex("\"vault_field_empty\"").findAll(source).count()
        val afterOpen = Regex("finish\\(fill, \"vault_field_empty\", [a-z][A-Za-z.]*\\)").findAll(source).count()
        val beforeSheet = Regex("failure\\(\"vault_field_empty\", unfilled = [a-z][A-Za-z]*\\)").findAll(source).count()
        assertEquals(1, afterOpen)
        assertEquals(1, beforeSheet)
        assertEquals(sent, afterOpen + beforeSheet)
        assertTrue(source.contains("finish(fill, \"vault_field_empty\", check.unfilled)"))
        val failure = source.substringAfter("private fun failure(code: String, unfilled: List<String>? = null): HandleResult {")
            .substringBefore("\n    }\n")
        assertTrue(failure.contains("\"unfilled\" to unfilled"))
        val finish = source.substringAfter("private fun finish(fill: Fill, error: String?, unfilled: List<String>? = null) {")
            .substringBefore("\n    }\n")
        assertTrue(finish.contains("failure(error, unfilled)"))
        // A fill with no wrapped key is refused, never wrapped, and the key step is the vault thread's, with no prompt.
        assertTrue(source.contains("VaultStore.runUnprompted(service, write = false"))
        assertFalse(source.contains("write = true"))
        assertFalse(source.contains("operationCipher("))
    }

    @Test
    fun theUpdateAndScreenLockRefusalsEndWithTheOwnersStep() {
        // The server prints a vault code's reason and replaces its hint with its own next step, so the owner's step
        // has to end the reason, where the agent reads it.
        val update = ResultWords.wordsFor("vault_update_pending")
        val screenLock = ResultWords.wordsFor("vault_needs_screen_lock")
        assertTrue(update.why.endsWith("Ask the owner to open the Vault tab in the FSB app on the phone and follow what it shows."))
        assertTrue(screenLock.why.endsWith(
            "Ask the owner to set a screen lock, a PIN, pattern or password, in the phone's Android settings."))
        for (words in listOf(update, screenLock)) {
            assertTrue(words.why.contains("so nothing was filled"))
            assertTrue(words.next.endsWith("Never ask for a saved value in chat."))
        }
        assertTrue("vault_update_pending" in ResultWords.codes)
        assertTrue("vault_needs_screen_lock" in ResultWords.codes)
        // Review WR-02: a Class 2 face unlock opens the phone but not the vault's key, so vault_unavailable's reason
        // names the unlocks that do, and still ends with the owner's step.
        val unavailable = ResultWords.wordsFor("vault_unavailable")
        assertTrue(unavailable.why.contains("such as face unlock on some phones"))
        assertTrue(unavailable.why.endsWith("Ask the user to unlock the phone with its PIN, pattern, password or fingerprint."))
        assertTrue(unavailable.next.contains("PIN, pattern, password or fingerprint"))
        // Review 2 IN-04: the probe now sends these two for a vault the owner must act on, so their step ends the
        // reason too.
        val invalidated = ResultWords.wordsFor("vault_key_invalidated")
        assertTrue(invalidated.why.contains("A new fingerprint enrollment or a removed screen lock"))
        assertTrue(invalidated.why.endsWith("Tell the user that the owner can start a new vault in the FSB app on the phone, " +
            "which deletes its saved entries, and do not retry the fill."))
        val unreadable = ResultWords.wordsFor("vault_unreadable")
        assertTrue(unreadable.why.endsWith("Ask the owner to open the Vault tab in the FSB app on the phone, which says what " +
            "is wrong and what to do, and do not retry the fill."))
        for (words in listOf(invalidated, unreadable)) assertTrue(words.why.contains("so nothing was filled"))
    }

    @Test
    fun theWrapKeepsItsOwnAad() {
        // Both keys bind the same AAD, so a wrapped key can never pass for a legacy entry. The new key's spec, its
        // screen-lock gate and the AAD on every use are VaultRewrapTest's.
        val source = mainSource("vault/VaultKeyWrap.kt")
        assertTrue(source.contains("const val WRAP_AAD = \"fsb.phone.vault.key\\nv1\""))
        assertEquals("fsb.phone.vault.key\nv1", VaultKeyWrap.WRAP_AAD)
    }

    @Test
    fun theVaultFileIsDecodedOnlyAfterItsHeaderIsChecked() {
        val source = mainSource("vault/VaultFile.kt")
        val decode = source.substringAfter("fun decode(").substringBefore("\n    }\n")
        val check = decode.indexOf("KdbxHeaderCheck.check(bytes, own, maxArgon2Bytes)")
        assertTrue(check >= 0)
        assertTrue(check < decode.indexOf("decoder(bytes, credentials)"))
        val open = source.substringAfter("fun open(bytes: ByteArray, key: ByteArray, copies: KeyCopies): KeePassDatabase {").substringBefore("\n    }\n")
        assertTrue(open.contains("decode(bytes, Credentials.from(copy), own = true)"))
        // The Argon2 allowance counts the file against half the heap, unless a caller names its own.
        assertTrue(decode.contains("maxArgon2Bytes: Long = KdbxHeaderCheck.argon2Allowance(bytes.size),"))
        // kotpass's decode is called in one place, the decoder that decode hands checked bytes to.
        val main = java.io.File(System.getProperty("fsb.repo.root"), "android/app/src/main/java")
        val callers = main.walkTopDown().filter { it.isFile && it.extension == "kt" }
            .filter { it.readText().contains("KeePassDatabase.decode(") }.map { it.name }.toList()
        assertEquals(listOf("VaultFile.kt"), callers)
        assertEquals(1, Regex("KeePassDatabase\\.decode\\(").findAll(source).count())
        assertTrue(source.contains("ByteArrayInputStream(bytes).use {\n            KeePassDatabase.decode(it, credentials, contentParser = guard.parser(), cipherProviders = guard.ciphers(info))"))
        // Every decode reads through the stream guard, the vault's own file included.
        assertTrue(decode.contains("decoder: (ByteArray, Credentials) -> KeePassDatabase = { b, c -> kotpassDecode(b, c, StreamGuard.standard()) }"))
        // That decoder cannot be called around the check: it is private to VaultFile, and nothing else names it.
        val decoders = VaultFile::class.java.declaredMethods.filter { it.name == "kotpassDecode" || it.name.startsWith("kotpassDecode$") }
        assertEquals(1, decoders.size)
        assertTrue(java.lang.reflect.Modifier.isPrivate(decoders.single().modifiers))
        val named = main.walkTopDown().filter { it.isFile && it.extension == "kt" && it.name != "VaultFile.kt" }
            .filter { it.readText().contains("kotpassDecode") }.map { it.name }.toList()
        assertEquals(emptyList<String>(), named)
        // Inside VaultFile it is named three times: its definition, decode's default decoder, and decodeGuarded's,
        // each of them a decoder that decode hands checked bytes to. A fourth name would be a way around the check.
        assertEquals(3, Regex("kotpassDecode\\(").findAll(source).count())
        assertEquals(1, Regex("private fun kotpassDecode\\(").findAll(source).count())
        assertTrue(source.contains(
            "fun decodeGuarded(bytes: ByteArray, credentials: Credentials, guard: StreamGuard): KeePassDatabase =\n" +
                "        decode(bytes, credentials, own = false) { b, c -> kotpassDecode(b, c, guard) }\n",
        ))
    }

    @Test
    fun aStructureNestedTooDeepIsARefusalOnEveryParseAndEncodePathNotACrash() {
        // The two threads that parse and write KeePass files have a stack sized for the guard's nesting cap.
        assertEquals(16L * 1024 * 1024, VAULT_THREAD_STACK_BYTES)
        assertTrue(mainSource("vault/VaultImport.kt").contains("Thread(null, task, \"fsb-vault-import\", VAULT_THREAD_STACK_BYTES)"))
        assertTrue(mainSource("vault/VaultStore.kt").contains("Thread(null, task, \"fsb-vault\", VAULT_THREAD_STACK_BYTES)"))
        // The import thread's check, open and key file; kotpass's decode; the vault's run and its unprompted twin; and
        // its open, op and write, and the Lock screen PIN copy's reconcile, write-ahead drop and owner's arm (quick task
        // 261216-tr0, plan 2 and review 2 fix pass 1).
        val catches = Regex("catch \\(_: StackOverflowError\\)")
        assertEquals(3, catches.findAll(mainSource("vault/VaultImport.kt")).count())
        assertEquals(1, catches.findAll(mainSource("vault/VaultFile.kt")).count())
        assertEquals(2, catches.findAll(mainSource("vault/VaultStore.kt")).count())
        for (name in listOf("    fun <T> run(", "    fun <T> runUnprompted(")) {
            assertTrue(name, catches.containsMatchIn(mainSource("vault/VaultStore.kt").substringAfter(name).substringBefore("\n    }\n")))
        }
        assertEquals(6, catches.findAll(mainSource("vault/VaultSequence.kt")).count())
        // checkXml, which the database's XML and every XML key file pass through, ends with the nesting scan.
        val check = mainSource("vault/VaultImport.kt").substringAfter("internal fun checkXml(").substringBefore("\n        }\n")
        assertTrue(check.trimEnd().endsWith("scanElements(bytes, reason, maxItems)"))
    }

    // ---- A card's other fields ---------------------------------------------

    private fun parse(json: String, kind: VaultKind = VaultKind.Card) = VaultFillInput.parse(JSONObject(json), kind)

    @Test
    fun aCardFillTakesAFieldsMapWithTheServersRules() {
        val input = parse("""{"payment_method_id":"$cardId","ref":"e9","fields":{"cvv":"e11","expiry":"e10","billing_postal_code":"e14"}}""")!!
        assertEquals(cardId, input.entryId)
        assertEquals("e9", input.ref)
        // In CardField order, whatever order the map came in.
        assertEquals(listOf(CardField.Expiry, CardField.Cvv, CardField.BillingPostalCode), input.fields.keys.toList())
        assertEquals(listOf("e10", "e11", "e14"), input.fields.values.toList())
        assertEquals(emptyMap<CardField, String>(), parse("""{"payment_method_id":"$cardId","ref":"e9"}""")!!.fields)
        val all = CardField.entries.mapIndexed { index, field -> "\"${field.wire}\":\"e${20 + index}\"" }.joinToString(",")
        assertEquals(CardField.entries, parse("""{"payment_method_id":"$cardId","ref":"e9","fields":{$all}}""")!!.fields.keys.toList())

        val refused = listOf(
            """{"cvv":"e11","pin":"e12"}""",            // an unknown key
            """{"cvv":"#cvv"}""",                       // a bad ref
            """{"cvv":11}""",                           // not a string
            """{"cvv":"e11","expiry":"e11"}""",         // a repeated ref
            """{"cvv":"e9"}""",                         // the number's own ref
            """{}""",                                   // empty
            """["e11"]""",                              // an array
            """null""",                                 // null
            """"{\"cvv\":\"e11\"}"""",                  // a JSON string
        )
        for (fields in refused) {
            assertNull(fields, parse("""{"payment_method_id":"$cardId","ref":"e9","fields":$fields}"""))
        }
        // A login takes no fields map.
        assertNull(parse("""{"credential_id":"$loginId","ref":"e4","fields":{"cvv":"e11"}}""", VaultKind.Login))
        assertTrue(parse("""{"credential_id":"$loginId","ref":"e4","username_ref":"e3"}""", VaultKind.Login) != null)
    }

    @Test
    fun anEmptyNamedFieldIsRefusedBeforeTheSheet() {
        val source = mainSource("vault/VaultController.kt")
        val handle = source.substringAfter("fun handle(raw: String): HandleResult? {").substringBefore("\n    }\n")
        val entry = handle.indexOf("?: return failure(\"vault_entry_unavailable\")")
        val refusal = handle.indexOf("return failure(\"vault_field_empty\", unfilled = missing)")
        val pending = handle.indexOf("pending = fill")
        assertTrue(entry >= 0)
        assertTrue(entry < refusal && refusal < pending)
        // D-10, A-07 and review WR-02: once the fill is held its deadline runs, and the vault thread probes the vault
        // first. begin, which opens a card's sheet or starts a login's fill, runs only when the probe answers nothing;
        // any code it answers ends the fill there, so no sheet opens on a vault that cannot fill.
        val timer = handle.indexOf("main.postDelayed({ finish(fill, \"vault_timed_out\") }")
        val probe = handle.indexOf("VaultStore.probeFill(service) { code ->\n" +
            "            if (code == null) begin(fill) else finish(fill, if (!live(fill)) \"vault_unavailable\" else code)\n        }")
        assertTrue(pending in 0 until timer)
        assertTrue(timer < probe)
        assertTrue(probe < handle.indexOf("return HandleResult(false, null, hold = true)"))
        assertEquals(1, source.split("begin(fill)").size - 1)
        // The old checks on the bridge's thread are gone: an invalidated or lost key needs the vault thread's answer.
        assertFalse(source.contains("return failure(\"vault_needs_screen_lock\")"))
        assertFalse(source.contains("return failure(\"vault_update_pending\")"))
        assertFalse(source.contains("VaultStore.wrapKind("))
        assertFalse(source.contains("VaultStore.screenLock("))
        // begin no longer starts the deadline: one timer per fill, from handle.
        val begin = source.substringAfter("private fun begin(fill: Fill) {").substringBefore("\n    }\n")
        assertFalse(begin.contains("vault_timed_out"))
        assertEquals(1, source.split("finish(fill, \"vault_timed_out\")").size - 1)
        // It reads the names-only set in the index, in CardField order.
        assertTrue(handle.contains("CardField.entries.filter { it in input.fields && it.wire !in entry.has }.map { it.wire }"))
        // The post-open check is handed the same fields.
        assertTrue(source.contains("val wanted = fill.input.fields.keys"))
    }

    @Test
    fun theOpenedCardIsCheckedForEveryNamedField() {
        val full = cardView(extra = mapOf("CVV" to "737", "Expiry" to "08/2029", "BillingCity" to "Springfield"))
        assertEquals(FillCheck.Empty(listOf("cvv")), cardCheck(cardView(), setOf(CardField.Cvv)))
        assertEquals(FillCheck.Empty(listOf("expiry", "cvv")), cardCheck(cardView(), setOf(CardField.Cvv, CardField.Expiry)))
        assertEquals(FillCheck.Empty(listOf("number", "cvv")), cardCheck(cardView(number = null), setOf(CardField.Cvv)))
        // A field present on the card is not named.
        assertEquals(FillCheck.Empty(listOf("billing_state")),
            cardCheck(full, setOf(CardField.BillingCity, CardField.BillingState, CardField.Cvv)))

        val ready = cardCheck(full, setOf(CardField.BillingCity, CardField.Cvv, CardField.Expiry, CardField.Holder))
        val values = (ready as FillCheck.Ready).values
        assertEquals("4111111111111111", values.secret)
        assertEquals(listOf(CardField.Expiry, CardField.Cvv, CardField.Holder, CardField.BillingCity), values.extras.keys.toList())
        assertEquals("08/29", values.extras[CardField.Expiry])
        assertEquals("737", values.extras[CardField.Cvv])
        assertEquals("Ada Lovelace", values.extras[CardField.Holder])
        assertEquals("Springfield", values.extras[CardField.BillingCity])
        assertFalse(values.toString().contains("737"))
        // With nothing named, a card fills its number alone.
        assertEquals(emptyMap<CardField, String>(), (cardCheck(full, emptySet()) as FillCheck.Ready).values.extras)
    }

    @Test
    fun aHolderThatCouldHoldTheNumberIsNeverTyped() {
        // FSB's agent guard: a long run of digits however it is split, or eight digits of the card's own number.
        for (holder in listOf("Ivy 4111111111111111", "Ivy 4111 1111 1111 1111", "Ivy 11111111")) {
            val card = cardView(extra = mapOf("CardHolderName" to holder, "CVV" to "737"))
            // After the open: the holder reads as empty, so the fill is refused with its name.
            assertEquals(holder, FillCheck.Empty(listOf("holder")), cardCheck(card, setOf(CardField.Holder, CardField.Cvv)))
            assertEquals("", VaultModel.cardValue(card, CardField.Holder))
            // Before the fingerprint: the index does not mark it present, and the controller refuses a field
            // the index lacks (anEmptyNamedFieldIsRefusedBeforeTheSheetAndTheFingerprint).
            val entry = VaultIndex.build(listOf(card), "d").entries.single()
            assertFalse(holder, "holder" in entry.has)
            assertTrue("cvv" in entry.has)
            assertEquals("", entry.holder)
            // A fill that does not name the holder still types the rest.
            val ready = cardCheck(card, setOf(CardField.Cvv)) as FillCheck.Ready
            assertEquals(mapOf(CardField.Cvv to "737"), ready.values.extras)
        }
        // A holder name with a few digits of its own is typed.
        val plain = cardView(extra = mapOf("CardHolderName" to "Ivy Fixture 2nd"))
        assertEquals("Ivy Fixture 2nd", ((cardCheck(plain, setOf(CardField.Holder)) as FillCheck.Ready).values.extras[CardField.Holder]))
        assertTrue("holder" in VaultIndex.build(listOf(plain), "d").entries.single().has)
    }

    @Test
    fun eachCardFieldIsCheckedAsItsOwnKindAndTheSheetNamesIt() {
        assertEquals(VaultField.CardExpiry, fieldKind(CardField.Expiry))
        assertEquals(VaultField.CardCvv, fieldKind(CardField.Cvv))
        assertEquals(VaultField.CardHolder, fieldKind(CardField.Holder))
        assertEquals(VaultField.BillingPostalCode, fieldKind(CardField.BillingPostalCode))
        assertEquals(CardField.entries.size, CardField.entries.map(::fieldKind).toSet().size)
    }

    private fun indexed(title: String?, number: String?, extra: Map<String, String> = emptyMap()): IndexEntry {
        val fields = buildMap {
            title?.let { put("Title", it) }
            put("URL", "androidapp://$shop")
            number?.let { put("CardNumber", it) }
            putAll(extra)
        }
        return VaultIndex.build(listOf(view(cardId, fields, mapOf("KPEX_LayoutType" to "CreditCard"))), "d").entries.single()
    }

    @Test
    fun theSheetNamesTheCardAsFsbsApprovalDoes() {
        // A title of the owner's own, as KeePassXC or Bitwarden would import it, keeps the brand and last four.
        val work = indexed("Work card", "4242 4242 4242 4242")
        assertEquals("Work card, Visa 4242", cardName(work))
        assertEquals("Work card, Visa 4242", cardApprovalDetails(work, emptySet()))
        assertEquals("Work card, Visa 4242. Also fills expiry, security code.", cardApprovalDetails(work, setOf(CardField.Cvv, CardField.Expiry)))
        // FSB's default title is the brand and last four already, and is said once.
        assertEquals("Visa 4242", cardName(indexed(null, "4242424242424242")))
        assertEquals("Visa 4242", cardName(indexed("Visa 4242", "4242424242424242")))
        assertEquals("Amex Gold, American Express 0005", cardName(indexed("Amex Gold", "378282246310005")))
        // A brand the number does not tell, and a card with no number.
        assertEquals("Store card, Card", cardName(indexed("Store card", null)))
        // A title that holds the number is replaced by the guard, and no digit past the last four shows.
        val leaky = indexed("Main 4242 4242 4242 4242", "4242424242424242", mapOf("CardHolderName" to "Ivy 4242424242424242"))
        for (text in listOf(cardName(leaky), cardApprovalDetails(leaky, setOf(CardField.Holder, CardField.Cvv)))) {
            assertEquals(text, "4242", Regex("\\d+").findAll(text).map { it.value }.toList().single())
        }
    }

    @Test
    fun theControllerNamesTheCardWithTheseHelpers() {
        val source = mainSource("vault/VaultController.kt")
        assertTrue(source.contains("cardApprovalDetails(fill.entry, fill.input.fields.keys)"))
        assertFalse(source.contains("fill.entry.title"))
    }

    /**
     * D-05, D-06 and D-10: a login fills with no prompt, and a card fills after its sheet with no prompt, or at once
     * while Bypass permissions is on (quick task 261228-03e). The controller opens no screen and no prompt of its own; the
     * vault thread computes the key with none.
     */
    @Test
    fun aLoginFillsAndACardFillsAfterItsSheetWithNoPrompt() {
        val source = mainSource("vault/VaultController.kt")
        for (gone in listOf("authenticateVault", "BiometricPrompt", "VaultActivity", "startActivity", "showBiometrics",
            "fun authenticate(", "activityClosed", "CancellationSignal", "startedBiometrics")) {
            assertFalse(gone, source.contains(gone))
        }
        val begin = source.substringAfter("private fun begin(fill: Fill) {").substringBefore("\n    }\n")
        // Only a card is ever bypassed, and only once the supervisor let the fill through and its fields were checked.
        val bypass = begin.indexOf("fill.bypassed = fill.entry.kind == VaultKind.Card && service.supervisor.bypassing")
        assertTrue(bypass > begin.indexOf("if (!decision.success) return finish(fill, decision.code)"))
        assertTrue(bypass > begin.indexOf("if (!checkFields(fill)) return finish(fill, \"manual_entry_required\")"))
        assertTrue(begin.contains("if (!decision.success) return finish(fill, decision.code)"))
        assertTrue(begin.contains("if (!checkFields(fill)) return finish(fill, \"manual_entry_required\")"))
        assertEquals(1, source.split("fill.bypassed = ").size - 1)
        val card = begin.substringAfter("if (fill.entry.kind == VaultKind.Card && !fill.bypassed) {").substringBefore("} else {")
        assertTrue(card.contains("gate.open(\"use_payment_method\""))
        assertFalse(card.contains("open(fill)"))
        val login = begin.substringAfter("} else {")
        assertTrue(login.contains("open(fill)"))
        assertFalse(login.contains("gate.open("))
        val resolve = source.substringAfter("fun resolvePayment(approved: Boolean): Boolean {").substringBefore("\n    }\n")
        val approval = resolve.indexOf("gate.consumeApproval(\"use_payment_method\"")
        assertTrue(approval >= 0)
        assertTrue(approval < resolve.indexOf("fill.approved = true"))
        assertTrue(resolve.indexOf("fill.approved = true") < resolve.indexOf("open(fill)"))
        // The card's else branch, a decline, a timeout or an approval the fill can no longer use, never opens.
        assertFalse(resolve.substringAfter("} else {").contains("open(fill)"))
        assertEquals(2, source.split("open(fill)").size - 1)
        val open = source.substringAfter("private fun open(fill: Fill) {").substringBefore("\n    }\n")
        assertTrue(open.contains("VaultStore.runUnprompted(service, write = false"))
        // Review IN-07: a fill no longer live, a lock among the reasons, answers vault_unavailable whatever the failure.
        assertTrue(open.contains("is Outcome.Failed ->\n                    return@runUnprompted finish(fill, if (!live(fill)) \"vault_unavailable\" else fillCode(outcome.failure))"))
        val live = source.substringAfter("private fun live(fill: Fill): Boolean =").substringBefore("\n\n")
        assertTrue(live.contains("!locked()"))
        // Turned off, Bypass permissions stops the card it let through, which each value it types asks about.
        assertTrue(live.contains("(!fill.bypassed || service.supervisor.bypassing) &&"))
        assertTrue(source.substringAfter("private fun write(").substringBefore("\n\n").contains("live(fill) &&"))
        assertFalse(open.contains("VaultStore.run("))
    }

    /** Review WR-02, IN-08 and slice A IN-02 and IN-06: probeCode's arms, each Keystore question asked only in its own. */
    @Test
    fun theProbeAnswersEveryVaultThatCannotFillBeforeAnySheet() {
        val asked = mutableListOf<String>()
        fun probe(kind: WrapKind, secure: Boolean = true, invalidated: Boolean = false, step: VaultFailure? = null) =
            probeCode(kind, secure, { asked += "invalidated"; invalidated }, { asked += "step"; step })
        // A stored key this version cannot read, or none: unreadable, and no screen lock changes that.
        for (secure in listOf(true, false)) {
            assertEquals("vault_unreadable", probe(WrapKind.Unknown, secure))
            assertEquals("vault_unreadable", probe(WrapKind.None, secure))
        }
        assertTrue(asked.isEmpty())
        // A vault not yet updated: a key that is gone or a new enrollment invalidated first, whatever the lock, since no
        // update can ever run over it (review 2 WR-01); then no screen lock; then the update.
        for (secure in listOf(true, false)) {
            assertEquals("vault_key_invalidated", probe(WrapKind.Biometric, secure = secure, invalidated = true))
        }
        assertEquals("vault_needs_screen_lock", probe(WrapKind.Biometric, secure = false))
        assertEquals("vault_update_pending", probe(WrapKind.Biometric))
        assertEquals(List(4) { "invalidated" }, asked)
        asked.clear()
        // An updated vault: the fill's own key step decides, through fillCode, whatever the lock says here.
        assertNull(probe(WrapKind.Unlocked))
        assertEquals("vault_unavailable", probe(WrapKind.Unlocked, step = VaultFailure.DeviceLocked))
        assertEquals("vault_unreadable", probe(WrapKind.Unlocked, step = VaultFailure.Unreadable))
        assertEquals("vault_unreadable", probe(WrapKind.Unlocked, step = VaultFailure.NoKey))
        assertEquals("vault_needs_screen_lock", probe(WrapKind.Unlocked, secure = false, step = VaultFailure.NoScreenLock))
        // On Android 12 to 14 the key went with the screen lock: lost, not a lock to set and retry.
        assertEquals("vault_unreadable", probe(WrapKind.Unlocked, secure = false, step = VaultFailure.KeyLost))
        assertEquals(List(6) { "step" }, asked)
        for (kind in WrapKind.entries) for (failure in VaultFailure.entries + listOf(null)) for (secure in listOf(true, false)) {
            for (invalidated in listOf(true, false)) {
                val code = probeCode(kind, secure, { invalidated }) { failure } ?: continue
                assertTrue("$kind $failure answers $code, which has no words", code in ResultWords.codes)
            }
        }

        // On the vault thread, through a fill's own key step with no prompt, and no secret is read: the step only
        // initializes the key's cipher, and the version-1 check only asks whether its key still initializes one.
        val store = mainSource("vault/VaultStore.kt")
        val run = store.substringAfter("fun probeFill(context: Context, done: (String?) -> Unit) {").substringBefore("\n    }\n")
        assertTrue(run.indexOf("executor.execute {") in 0 until run.indexOf("probeCode("))
        assertTrue(run.contains("probeCode(wrapKind(app), screenLock(app), VaultKeyWrap::biometricLost) {"))
        assertTrue(run.contains("when (val step = operationCipher(app, write = false, allowPrompt = false)) {"))
        // Review 2 IN-03: a ready key also needs its file there and within the size limit, read by its length only.
        assertTrue(run.contains("is KeyStep.Ready -> File(app.filesDir, VaultFile.NAME).let { file ->"))
        assertTrue(run.contains("if (fileCanFill(file.isFile, file.length())) null else VaultFailure.Unreadable"))
        assertFalse(run.contains("readBytes"))
        assertTrue(fileCanFill(exists = true, length = 1))
        assertTrue(fileCanFill(exists = true, length = KdbxHeaderCheck.Limits.MAX_FILE_BYTES))
        assertFalse(fileCanFill(exists = false, length = 0))
        assertFalse(fileCanFill(exists = false, length = 4096))
        assertFalse(fileCanFill(exists = true, length = 0))
        assertFalse(fileCanFill(exists = true, length = KdbxHeaderCheck.Limits.MAX_FILE_BYTES + 1))
        assertEquals("vault_unreadable", fillCode(VaultFailure.Unreadable))
        assertTrue(run.indexOf("probeCode(") < run.indexOf("main.post { done(code) }"))
        for (never in listOf("doFinal", "VaultSequence.run", "ports(", "authenticateVault", "prompt = true")) {
            assertFalse(never, run.contains(never))
        }
        val wrap = mainSource("vault/VaultKeyWrap.kt")
        for (name in listOf("fun unwrapOperation(", "fun biometricInvalidated(", "fun biometricKeyGone(")) {
            assertFalse(name, wrap.substringAfter(name).substringBefore("\n    }\n").contains("doFinal"))
        }
    }

    @Test
    fun everyFillFailureAnswersAWordedCode() {
        val expected = mapOf(
            VaultFailure.UpdatePending to "vault_update_pending",
            VaultFailure.NoScreenLock to "vault_needs_screen_lock",
            VaultFailure.DeviceLocked to "vault_unavailable",
            VaultFailure.NoKey to "vault_unreadable",
            VaultFailure.KeyLost to "vault_unreadable",
            VaultFailure.KeyRefused to "vault_unreadable",
            VaultFailure.Unreadable to "vault_unreadable",
            VaultFailure.KeyRace to "vault_unreadable",
            VaultFailure.OpError to "vault_unreadable",
            VaultFailure.UnknownVersion to "vault_unreadable",
        )
        assertEquals(VaultFailure.entries.toSet(), expected.keys)
        for (failure in VaultFailure.entries) {
            val code = fillCode(failure)
            assertEquals(failure.name, expected.getValue(failure), code)
            assertTrue("$failure answers $code, which has no words", code in ResultWords.codes)
        }
        // A locked phone is never read as a lost key, and no failure after the open answers vault_key_invalidated:
        // only the probe does, before any sheet, for a version-1 key a new enrollment invalidated.
        assertFalse(VaultFailure.entries.any { fillCode(it) == "vault_key_invalidated" })
        assertFalse(mainSource("vault/VaultFillCheck.kt").contains("fillPromptDetail"))
    }

    @Test
    fun aCardFillHidesItsValuesWithoutGarblingPrices() {
        val secrets = TypedSecrets()
        rememberCard(secrets, FillValues("", "4111111111111111", linkedMapOf(
            CardField.Expiry to "08/29", CardField.Cvv to "737", CardField.Holder to "Ivy Fixture",
            CardField.BillingCity to "Rome", CardField.BillingLine1 to "1 Fixture Way",
        )))
        // The CVV stands alone only.
        assertEquals("$1,737.00", secrets.redactVault("$1,737.00"))
        assertEquals("Order 7370", secrets.redactVault("Order 7370"))
        assertEquals("••••", secrets.redactVault("737"))
        assertEquals("••••", secrets.redactVault(" 737 "))
        // A long holder or billing value is hidden wherever it appears.
        assertEquals("Ship to ••••", secrets.redactVault("Ship to Ivy Fixture"))
        assertEquals("••••, Rome", secrets.redactVault("1 Fixture Way, Rome"))
        // A short one is not remembered, and the expiry is not a secret.
        assertEquals("Rome", secrets.redactVault("Rome"))
        assertEquals("Expires 08/29", secrets.redactVault("Expires 08/29"))
        // The number is hidden however it is spaced.
        assertEquals("Card ••••", secrets.redactVault("Card 4111 1111-1111 1111"))

        val short = TypedSecrets()
        rememberCard(short, FillValues("", "4111111111111111", mapOf(CardField.Holder to "Al")))
        assertEquals("Al", short.redactVault("Al"))
        assertEquals("Sal paid", short.redactVault("Sal paid"))
    }

    @Test
    fun theMoveStartsEachPromptOnlyAfterTheLastOneHasClosed() {
        // The system prompt still has the focus: wait, up to the longest wait.
        assertFalse(PromptGap.ready(hasFocus = false, sinceSuccessMs = 0))
        assertFalse(PromptGap.ready(hasFocus = false, sinceSuccessMs = PromptGap.MAX_MS - 1))
        assertTrue(PromptGap.ready(hasFocus = false, sinceSuccessMs = PromptGap.MAX_MS))
        // The focus is back: the prompt has gone, once the shortest gap has passed too.
        assertFalse(PromptGap.ready(hasFocus = true, sinceSuccessMs = 0))
        assertFalse(PromptGap.ready(hasFocus = true, sinceSuccessMs = PromptGap.MIN_MS - 1))
        assertTrue(PromptGap.ready(hasFocus = true, sinceSuccessMs = PromptGap.MIN_MS))
        assertTrue(PromptGap.POLL_MS in 1 until PromptGap.MIN_MS && PromptGap.MIN_MS < PromptGap.MAX_MS)

        val screen = mainSource("shell/VaultScreenOps.kt")
        // The move runs as LegacyMove, which reads the earlier vault off the main thread and prompts on it.
        assertTrue(screen.substringAfter("fun moveLegacy(").substringBefore("\n    }\n").contains("LegacyMove(done).start()"))
        val move = screen.substringAfter("private inner class LegacyMove(").substringBefore("\n    }\n")
        // The success callback never starts the next prompt on the next looper turn.
        assertFalse(move.contains("main.post { next("))
        assertFalse(move.contains("onMain { next(index + 1)"))
        assertTrue(move.contains("afterPromptCloses { next(index + 1) }"))
        assertTrue(screen.substringAfter("fun afterPromptCloses(").substringBefore("\n    }\n").contains("whenGapAllows(succeeded) { next() }"))
        val wait = screen.substringAfter("private fun whenGapAllows(").substringBefore("\n    }\n")
        assertTrue(wait.contains("PromptGap.ready(activity.hasWindowFocus(), since)"))
        // A tab that locked, or a closing screen, stops the move rather than waiting on it.
        assertTrue(wait.contains("stale() || activity.isFinishing || activity.isDestroyed"))
        assertTrue(move.contains("stale() || activity.isFinishing || activity.isDestroyed"))
        assertTrue(move.contains("return finish(VaultCopy.stopped(R.string.vault_stop_closed, VaultAct.Move))"))
        // Closed operations start no prompt at all.
        val operate = screen.substringAfter("fun <T : Any> operate(").substringBefore("\n    }\n")
        assertTrue(operate.substringAfter(") {\n").trimStart().startsWith("if (stale()) return done("))
        assertTrue(operate.indexOf("if (stale()) return done(") < operate.indexOf("VaultStore.operationCipher(activity, write, allowPrompt = true)"))
        // The cipher reads the prefs and the file and asks the Keystore, so it is made off the main thread, and the
        // prompt opens back on main only while the screen is still open.
        assertTrue(operate.indexOf("offMain {") in 0 until operate.indexOf("VaultStore.operationCipher(activity, write, allowPrompt = true)"))
        val prompted = screen.substringAfter("private fun <T : Any> prompted(").substringBefore("\n    }\n")
        assertTrue(prompted.indexOf("stale() || activity.isFinishing || activity.isDestroyed") in 0 until prompted.indexOf("authenticateVault("))
        assertTrue(screen.contains("Thread(task, \"fsb-vault-screen\")"))
        // The earlier vault's reads and the app labels are made on that thread too.
        for (call in listOf("decryptOperation(entry)", "vault.use(entry, authenticated)", "associateWith(::appLabel)")) {
            assertTrue(call, move.substringBefore(call).substringAfterLast("onMain {").contains("offMain {"))
        }
        // One clock for every prompt the tab opens: each operation's prompt, each move prompt and the update's wait
        // for the gap after the last one closed, whoever opened it, and each callback, like the tab key's, records
        // when its prompt closed. An operation that opens no prompt has no gap to wait for.
        assertTrue(operate.substringAfter("onMain {").contains("else whenGapAllows(promptClosedAt) { prompted("))
        assertTrue(move.contains("onMain { whenGapAllows(promptClosedAt) { promptFor("))
        val update = screen.substringAfter("fun updateKey(done: (String) -> Unit) {").substringBefore("\n    }\n")
        assertTrue(update.contains("onMain { whenGapAllows(promptClosedAt) { promptUpdate("))
        val callbacks = Regex("\\{ authenticated ->\\s+shown\\(\\)\\s+promptClosedAt = SystemClock.uptimeMillis\\(\\)").findAll(screen).count()
        assertEquals(3, callbacks)
        assertEquals(3, screen.split("{ authenticated ->").size - 1)
        // A second operation while one is in flight is refused before it touches busy or the cancel signal.
        assertTrue(operate.indexOf("if (busy) return done(") in 0 until operate.indexOf("busy = true"))
        val moveStart = screen.substringAfter("fun moveLegacy(").substringBefore("\n    }\n")
        assertTrue(moveStart.indexOf("if (busy) return done(") in 0 until moveStart.indexOf("busy = true"))
        // A success that lands after close() reads and writes nothing.
        // Checked before a cancel too, so a prompt the lock cancelled says the screen closed (review IN-09).
        val answered = prompted.substringAfter("{ authenticated ->")
        assertTrue(answered.indexOf("if (stale()) return@authenticateVault finish(null, closed(act))") in
            0 until answered.indexOf("if (authenticated == null)"))
        assertTrue(answered.indexOf("if (authenticated == null)") in 0 until answered.indexOf("VaultStore.run("))
        assertTrue(move.indexOf("if (gone()) {", move.indexOf("authenticateVault(")) in 0 until move.indexOf("vault.use(entry, authenticated)"))
        // The card handlers read busy when tapped, not the value captured when the row was drawn.
        val cards = mainSource("shell/VaultCards.kt")
        for (handler in listOf("fun reveal(id: String, prompt: String, title: String, read: (KeePassDatabase) -> OpResult<Found<String>>) {", "fun edit(entry: IndexEntry) {")) {
            assertTrue(handler, cards.substringAfter(handler).trimStart().startsWith("if (ops.busy || cooling) return"))
        }
        val close = screen.substringAfter("fun close() {").substringBefore("\n    }\n")
        assertTrue(close.contains("closed = true"))
        assertTrue(close.contains("cancel?.cancel()"))
    }

    /**
     * Review 2 WR-03: a lock in onStop or at screen-off moves the lock generation at once, but close() runs only at the
     * first recomposition after ON_START, since Compose does not recompose a stopped activity. So every gate on a
     * prompt's answer or a run's start reads the generation the operations opened in, as FingerprintUnlock and the
     * reveal path do, and none reads closed alone; the old closed-only gates fail here.
     */
    @Test
    fun theOperationsStopOnTheLockGenerationNotOnlyOnClose() {
        val screen = mainSource("shell/VaultScreenOps.kt")
        assertTrue(screen.contains("internal class VaultScreenOps(private val activity: ComponentActivity, private val openedIn: Int) {"))
        assertTrue(screen.contains("private fun stale(): Boolean = closed || VaultLock.generation != openedIn"))
        // closed is read in stale() only: never as a gate of its own.
        assertEquals(1, Regex("""(?<![A-Za-z_.])closed(?! = )(?=\s*(\)|\|\||$))""", RegexOption.MULTILINE).findAll(screen).count())
        assertFalse(screen.contains("if (closed"))
        assertEquals(1, screen.split("= closed ||").size - 1)
        // Every gate the review names reads stale(): each prompt's answer, each run's start, the gap and the move.
        val prompted = screen.substringAfter("private fun <T : Any> prompted(").substringBefore("\n    }\n")
        val update = screen.substringAfter("private fun promptUpdate(").substringBefore("\n    }\n")
        val unprompted = screen.substringAfter("private fun <T : Any> unprompted(").substringBefore("\n    }\n")
        val gap = screen.substringAfter("private fun whenGapAllows(").substringBefore("\n    }\n")
        for ((name, body) in listOf("prompted" to prompted, "promptUpdate" to update, "unprompted" to unprompted, "whenGapAllows" to gap)) {
            assertTrue(name, body.contains("stale()"))
        }
        assertTrue(prompted.substringAfter("{ authenticated ->").contains("if (stale()) return@authenticateVault"))
        assertTrue(update.substringAfter("{ authenticated ->").contains("if (stale()) return@authenticateVault"))
        assertTrue(screen.contains("private fun gone(): Boolean = stale() || activity.isFinishing || activity.isDestroyed"))
        for (start in listOf("fun updateKey(done: (String) -> Unit) {", "fun moveLegacy(done: (String) -> Unit) {")) {
            assertTrue(start, screen.substringAfter(start).trimStart().startsWith("if (stale()) return done("))
        }
        // The tab opens each set of operations at the generation current then.
        val tab = mainSource("shell/VaultTab.kt")
        assertTrue(tab.contains("val ops = remember(activity, unlocked) { VaultScreenOps(activity, VaultLock.generation) }"))
    }

    @Test
    fun everyVaultFailureHasATabSentence() {
        val screen = mainSource("shell/VaultScreenOps.kt")
        val stopped = screen.substringAfter("private fun stopped(failure: VaultFailure, act: VaultAct): String = when (failure) {")
            .substringBefore("\n    }\n")
        for (failure in VaultFailure.entries) assertTrue(failure.name, stopped.contains("VaultFailure.${failure.name} ->"))
        assertEquals(VaultFailure.entries.size, Regex("VaultFailure\\.[A-Za-z]+ ->").findAll(stopped).count())
        // A refused or blocked key step says why in the tab, and opens no prompt.
        val prompted = screen.substringAfter("private fun <T : Any> prompted(").substringBefore("\n    }\n")
        val refused = prompted.indexOf("KeyStep.Refused -> return finish(null, stopped(VaultFailure.NoKey, act))")
        val blocked = prompted.indexOf("is KeyStep.Blocked -> return finish(null, stopped(step.failure, act))")
        assertTrue(refused in 0 until prompted.indexOf("authenticateVault("))
        assertTrue(blocked in 0 until prompted.indexOf("authenticateVault("))
        // A locked phone is never offered a new vault; only a lost key is.
        assertFalse(stopped.substringAfter("VaultFailure.DeviceLocked ->").substringBefore("VaultFailure.").contains("vault_stop_start_new"))
        assertTrue(stopped.substringAfter("VaultFailure.KeyLost ->").substringBefore("VaultFailure.").contains("vault_stop_start_new"))
        assertEquals("You can start a new vault on this screen.", words(R.string.vault_stop_start_new))
    }

    /**
     * D-02: inside the unlocked tab an updated vault (version 2) asks for no fingerprint. Its ready cipher goes
     * straight to the operation, with no prompt and no gap to wait for; a vault not yet updated keeps its prompt.
     */
    @Test
    fun anUpdatedVaultsTabOperationsOpenNoPrompt() {
        val screen = mainSource("shell/VaultScreenOps.kt")
        val operate = screen.substringAfter("fun <T : Any> operate(").substringBefore("\n    }\n")
        val onMain = operate.substringAfter("onMain {")
        val ready = onMain.indexOf("if (step is KeyStep.Ready && !step.prompt) unprompted(step, act, op, finish)")
        assertTrue(ready >= 0)
        // The unprompted branch comes first, and only the prompt branch waits for the gap.
        assertTrue(ready < onMain.indexOf("else whenGapAllows(promptClosedAt) { prompted("))
        assertEquals(1, operate.split("whenGapAllows(").size - 1)
        assertTrue(operate.indexOf("VaultStore.operationCipher(activity, write, allowPrompt = true)") < operate.indexOf("onMain {"))
        val unprompted = screen.substringAfter("private fun <T : Any> unprompted(").substringBefore("\n    }\n")
        assertFalse(unprompted.contains("authenticateVault"))
        assertFalse(unprompted.contains("whenGapAllows"))
        assertFalse(unprompted.contains("promptOpened"))
        val run = unprompted.indexOf("VaultStore.run(activity, step, step.cipher, op)")
        assertTrue(run >= 0)
        // A tab that locked while the cipher was made runs nothing.
        assertTrue(unprompted.indexOf("if (stale() || activity.isFinishing || activity.isDestroyed) return finish(null, closed(act))") in 0 until run)
        assertTrue(unprompted.contains("is Outcome.Failed -> finish(null, stopped(outcome.failure, act))"))
        // The prompted path still holds the one prompt of a vault not yet updated (A-06).
        val prompted = screen.substringAfter("private fun <T : Any> prompted(").substringBefore("\n    }\n")
        assertTrue(prompted.contains("authenticateVault(activity, prompt, detail, step.cipher, signal)"))
        // No screen lock says, in the tab's one sentence, to set one (A-03).
        val stopped = screen.substringAfter("private fun stopped(failure: VaultFailure, act: VaultAct): String = when (failure) {")
            .substringBefore("\n    }\n")
        val noLock = stopped.substringAfter("VaultFailure.NoScreenLock ->").substringBefore("\n")
        assertTrue(noLock, noLock.contains("VaultCopy.NO_SCREEN_LOCK"))
        assertTrue(noLock, noLock.contains("VaultCopy.stopped(R.string.vault_stop_no_screen_lock, act)"))
        assertEquals("This phone has no screen lock. Nothing was saved.", VaultCopy.stopped(R.string.vault_stop_no_screen_lock, VaultAct.Save))
        assertEquals("Set a screen lock (a PIN, pattern or password) in Android settings to use the vault.",
            com.fullselfbrowsing.phone.shell.VaultCopy.NO_SCREEN_LOCK)
    }

    @Test
    fun theServiceTreatsTheVaultTabAndAnOpenPickerAsAPrivateSurface() {
        val service = mainSource("PhoneAccessibilityService.kt")
        // The touch on a biometric prompt over a vault screen does not count as the owner taking over.
        assertTrue(service.contains("VaultSurface.visible && app == \"com.android.systemui\""))
        // The tab's own prompts too, and only systemui while one is open over a visible vault screen.
        assertTrue(service.contains("val tabPrompt = VaultSurface.prompting && VaultSurface.visible && app == \"com.android.systemui\""))
        assertTrue(service.contains("if (!tabPrompt && !localApproval && !onPill) {"))
        // A fill opens no prompt, so a touch in FSB's own app during a fill counts as the owner taking over.
        assertFalse(service.contains("vaultApproval"))
        // Review WR-01: except on the approval sheet, from when it opens until its window is gone, so a tap on Fill card
        // while the sheet leaves neither pauses the agent nor drops the card the owner approved.
        val touch = service.substringAfter("if (type == AccessibilityEvent.TYPE_TOUCH_INTERACTION_START) {")
            .substringBefore("if (type == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {")
        assertTrue(touch.contains("val localApproval = app == packageName &&\n" +
            "                (gateVisible || ConfirmationActivity.isShowing() || ReplyGrantActivity.isShowing() ||\n" +
            "                    ConsentActivity.showing)"))
        assertTrue(touch.indexOf("val localApproval") < touch.indexOf("PhoneEventWiring.onAccessibilityEvent("))
        // Every prompt the tab opens, an operation's on a vault not yet updated, a move's and the update's, is
        // counted while it shows, and ends in its callback and when it fails to open.
        val ops = mainSource("shell/VaultScreenOps.kt")
        assertEquals(3, ops.split("authenticateVault(activity").size - 1)
        assertEquals(3, ops.split("val shown = VaultSurface.promptOpened()").size - 1)
        assertEquals(3, Regex("\\{ authenticated ->\\s+shown\\(\\)").findAll(ops).count())
        assertEquals(3, Regex("catch \\(_: Exception\\) \\{\\s+shown\\(\\)").findAll(ops).count())
        val tabPrompt = mainSource("shell/VaultTab.kt").substringAfter("private suspend fun prompt(").substringBefore("\n\n")
        assertTrue(tabPrompt.indexOf("val shown = VaultSurface.promptOpened()") in 0 until tabPrompt.indexOf("authenticateVault("))
        assertEquals(2, tabPrompt.split("shown()").size - 1)
        assertTrue(service.contains("private fun vaultSurfaceProtected(): Boolean = vault.busy || VaultSurface.visible"))
        assertFalse(service.contains("VaultActivity.visible"))
        val visible = service.substringAfter("private fun deviceUiVisible(): Boolean =").substringBefore("\n\n")
        assertTrue(visible.contains("vaultSurfaceProtected()"))
        val bridge = service.substringAfter("client.privateSurfaceVisible = {").substringBefore("}")
        assertTrue(bridge.contains("deviceUiVisible()"))
        // Review IN-06: a vault fill alone, with no FSB screen in front, gets its own words, not the FSB screen's.
        assertTrue(service.contains("client.privateSurfaceWords = { privateSurfaceWords() }"))
        val words = service.substringAfter("private fun privateSurfaceWords(): ResultWords.Words {").substringBefore("\n    }\n")
        assertTrue(words.contains("val fillAlone = vault.busy && !VaultSurface.visible && !capabilities.busy && approvedAction == null &&"))
        for (screen in listOf("!ReplyGrantActivity.isShowing()", "!ConsentActivity.showing",
            "!ConsentActivity.awaitingCameraPermission", "!ConsentActivity.awaitingNotificationPermission")) {
            assertTrue(screen, words.contains(screen))
        }
        assertTrue(words.contains("fillAlone -> ResultWords.VAULT_FILL"))
        assertTrue(words.contains("else -> ResultWords.OWN_SCREEN"))
        // Quick task 261221-5vr: the agent may leave the control panel, never an open Vault tab, its picker or prompt.
        val own = service.substringAfter("private fun ownScreen(sent: Boolean = false): OwnScreen {").substringBefore("\n    }\n")
        assertTrue(own.contains("val vaultHolds = vault.busy || VaultSurface.prompting ||\n            (VaultSurface.visible && VaultLock.state.value != LockState.Locked)"))
        assertTrue(own.contains("val held = vaultHolds || "))
        for (screen in listOf("gateVisible", "ConfirmationActivity.isShowing()", "approvedAction != null", "capabilities.busy",
            "ReplyGrantActivity.isShowing()", "ConsentActivity.awaitingCameraPermission",
            "ConsentActivity.awaitingNotificationPermission", "protectedSession.ownScreenShowing")) {
            assertTrue(screen, own.contains(screen))
        }
        // Whoever asks the voice autopilot for a task over the panel has left it by asking. Only the wait falls away.
        assertTrue(own.contains("val quietMs = if (bridge.localOpen || sent) Long.MAX_VALUE else ConsentActivity.quietMs"))
        // Quick task 261228-prh: an address the owner has just approved leaves the panel at once, past nothing but that
        // approval and the tap that gave it. No other call is told so.
        assertTrue(own.contains("approvedAction != null && !sent ||"))
        assertEquals(2, Regex("\\bsent\\b").findAll(own).count())
        assertTrue(service.contains("client.ownScreen = { ownScreen() }"))
        assertTrue(service.contains("ownScreen(sent = approvedAction?.let { HeldStart.opens(it.raw) } == true) != OwnScreen.LEAVABLE"))
        assertEquals(1, Regex("ownScreen\\(sent = ").findAll(service).count())
        assertTrue(own.contains("OwnScreen.of(ConsentActivity.showing && ConsentActivity.panelShown, held, quietMs)"))
        val surface = mainSource("shell/VaultSurface.kt")
        assertTrue(surface.contains("val visible: Boolean get() = count.get() > 0 || pickerOpen(clock())"))
        assertTrue(surface.contains("internal var pickerOpen: (Long) -> Boolean = VaultLock::pickerOpen"))
    }

    @Test
    fun theBridgeRefusesWhileTheVaultTabShowsAndWhileAVaultPickerIsOpen() {
        val defaultClock = VaultSurface.clock
        val defaultPicker = VaultSurface.pickerOpen
        try {
            VaultSurface.pickerOpen = { false }
            val files = Files.createTempDirectory("vault-tab-surface").toFile()
            val client = BridgeClient(TokenStore(files), SafetySupervisor())
            client.privateSurfaceVisible = { VaultSurface.visible }
            client.phoneToolHandler = { HandleResult(false, "vault_empty") }
            client.snapshotProvider = { error("snapshot taken while the vault tab showed") }
            client.actionHandler = { _, _ -> error("action crossed the vault tab") }
            val guarded = listOf("mcp:get-page-snapshot", "mcp:capture-screenshot", "mcp:execute-action", "mcp:list-credentials")
            VaultSurface.enter()
            for (type in guarded) assertEquals(type, "confirmation_pending", client.handle(message(type)).errorCode)
            assertTrue(client.handle(message("mcp:ping")).success)
            VaultSurface.leave()
            assertEquals("vault_empty", client.handle(message("mcp:list-credentials")).errorCode)
            // A vault file picker the tab opened counts as the tab.
            VaultSurface.pickerOpen = { true }
            for (type in guarded) assertEquals(type, "confirmation_pending", client.handle(message(type)).errorCode)
            assertTrue(client.handle(message("mcp:ping")).success)
        } finally {
            repeat(4) { VaultSurface.leave() }
            VaultSurface.clock = defaultClock
            VaultSurface.pickerOpen = defaultPicker
        }
    }

    private fun mainSource(name: String): String =
        java.io.File(System.getProperty("fsb.repo.root"), "android/app/src/main/java/com/fullselfbrowsing/phone/$name").readText()

    private companion object {
    }
}
