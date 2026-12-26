package com.fullselfbrowsing.phone.autopilot

import com.fullselfbrowsing.phone.safety.MemoryPrefs
import java.net.HttpURLConnection
import java.net.URI
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The owner's OpenRouter account on the phone, what Settings asks of OpenRouter, and the sign-in. Phase 14, D-09. */
class OpenRouterAccountTest {
    private class TestSeal : Seal {
        var gone = true
        var opens = true
        var weak = false
        override fun close(text: String): String { gone = false; return text.reversed() + if (weak) "~" else "" }
        override fun open(sealed: String) = if (gone || !opens) null else sealed.removeSuffix("~").reversed()
        override fun lost() = gone
        override fun stale(sealed: String) = sealed.endsWith("~") && !weak
        override fun forget() { gone = true }
    }

    private val seal = TestSeal()
    private val prefs = MemoryPrefs()
    private val account = OpenRouterAccount(prefs, seal)
    private val key = "sk-or-v1-0123456789abcdef4f2a"

    @Test
    fun aKeyIsKeptSealedAndOnlyItsEndIsShown() {
        assertEquals(OpenRouterAccount.State(), account.state())
        assertNull(account.key())
        assertTrue(account.connect(key, OpenRouterAccount.By.KEY))
        val state = account.state()
        assertTrue(state.connected)
        assertEquals("4f2a", state.tail)
        assertEquals(key, account.key())
        assertFalse("the key is nowhere in the file", prefs.all.values.any { key in it.toString() })
    }

    @Test
    fun voiceNeedsItsSwitch() {
        assertFalse("off until the owner turns it on, on the trial too", account.state().voice)
        account.connect(key, OpenRouterAccount.By.SIGN_IN)
        assertFalse(account.state().voice)
        account.voice(true)
        assertTrue(account.state().voice)
        assertEquals(OpenRouterAccount.By.SIGN_IN, account.state().by)
        account.disconnect()
        assertNull(account.key())
    }

    /** D-17: a switch turned on for one's own key says nothing of the way through FSB's server. */
    @Test
    fun noVoiceMovesToTheTrialByItself() {
        account.connect(key, OpenRouterAccount.By.KEY)
        account.voice(true)
        account.disconnect()
        assertFalse("the key is gone", account.state().voice)
        account.connect(key, OpenRouterAccount.By.KEY)
        assertTrue("and is back", account.state().voice)
        seal.gone = true
        assertFalse("the phone lost the key", account.state().voice)
    }

    @Test
    fun aVoiceThatWasOnForTheTrialGoesOnWithAKey() {
        account.voice(true)
        assertTrue("no account is needed", account.state().voice)
        assertFalse(account.state().connected)
        account.connect(key, OpenRouterAccount.By.KEY)
        assertTrue(account.state().voice)
        account.disconnect()
        assertFalse("but does not come back to it", account.state().voice)
        account.connect(key, OpenRouterAccount.By.KEY)
        account.voice(false)
        account.disconnect()
        account.voice(true)
        account.voice(false)
        account.connect(key, OpenRouterAccount.By.KEY)
        assertFalse(account.state().voice)
    }

    @Test
    fun voiceRunsOnTheTrialsModelsUntilAnAccountIsConnected() {
        account.choose(RouterModel("a/b", "B", 1_000_000, true))
        assertEquals(FsbTrial.CHAT to FsbTrial.VOICE, account.state().let { it.works to it.hears })
        account.connect(key, OpenRouterAccount.By.KEY)
        assertEquals("a/b" to RouterModel.VOICE.id, account.state().let { it.works.id to it.hears.id })
    }

    @Test
    fun theModelsStayWhenTheKeyGoes() {
        assertEquals("nvidia/nemotron-3.5-lightning", account.state().model.id)
        assertEquals("openai/whisper-large-v3-turbo", account.state().voiceModel.id)
        val model = RouterModel("a/b", "B", 1_000_000, true)
        account.connect(key, OpenRouterAccount.By.KEY)
        account.choose(model)
        account.chooseVoice(RouterModel("c/d", "D"))
        account.disconnect()
        assertEquals(model, account.state().model)
        assertEquals("c/d", account.state().voiceModel.id)
    }

    @Test
    fun aSealThatIsGoneIsNoAccountAndOneThatWillNotOpenNowStillIs() {
        account.connect(key, OpenRouterAccount.By.KEY)
        seal.opens = false
        assertTrue("a locked phone", account.state().connected)
        assertNull(account.key())
        seal.gone = true
        assertFalse(account.state().connected)
    }

    @Test
    fun aKeySealedOnAPhoneWithNoLockIsSealedAgainOnceItHasOne() {
        seal.weak = true
        account.connect(key, OpenRouterAccount.By.SIGN_IN)
        seal.weak = false
        assertEquals(key, account.key())
        assertFalse(prefs.getString("key", "")!!.endsWith("~"))
        assertEquals(OpenRouterAccount.By.SIGN_IN, account.state().by)
    }

    // ---- what Settings asks ----
    private val asked = mutableListOf<Request>()
    private fun api(status: Int = 200, answer: (Request) -> String = { "{}" }) = OpenRouterApi(OkHttpClient.Builder().addInterceptor { chain ->
        asked += chain.request()
        Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(status).message("")
            .body(answer(chain.request()).toResponseBody("application/json".toMediaType())).build()
    }.build())

    @Test
    fun aKeyIsAskedAboutBeforeItIsKept() {
        assertEquals(OpenRouterApi.Check.GOOD, api().check(key))
        assertEquals("Bearer $key", asked.single().header("Authorization"))
        assertEquals("/api/v1/key", asked.single().url.encodedPath)
        assertEquals(OpenRouterApi.Check.REFUSED, api(401).check(key))
        assertEquals(OpenRouterApi.Check.NO_ANSWER, api(502).check(key))
        val before = asked.size
        for (typo in listOf("", "sk or", "sk-ключ", "sk\n")) assertEquals(typo, OpenRouterApi.Check.REFUSED, api().check(typo))
        assertEquals("what can be no key is not sent", before, asked.size)
    }

    @Test
    fun onlyModelsThatCanDoTheWorkAreOffered() {
        val list = """{"data":[
            {"id":"nvidia/n","name":"NVIDIA: N","context_length":262144,"architecture":{"input_modalities":["text"],"output_modalities":["text"]},"supported_parameters":["tools"]},
            {"id":"x/sees","name":"X: Sees","context_length":9,"architecture":{"input_modalities":["text","image"],"output_modalities":["text"]},"supported_parameters":["tools"]},
            {"id":"x/no-tools","name":"X","architecture":{"output_modalities":["text"]},"supported_parameters":[]},
            {"id":"x/paints","name":"X","architecture":{"output_modalities":["image"]},"supported_parameters":["tools"]},
            {"id":"x/n:batch","name":"X","architecture":{"output_modalities":["text"]},"supported_parameters":["tools"]}]}"""
        assertEquals(listOf(RouterModel("nvidia/n", "N", 262144, false), RouterModel("x/sees", "Sees", 9, true)), api { list }.chatModels())
        val voice = """{"data":[{"id":"openai/whisper-large-v3-turbo","name":"OpenAI: Whisper Large V3 Turbo"},{"id":"m/v:batch","name":"M: V"}]}"""
        assertEquals(listOf("openai/whisper-large-v3-turbo"), api { voice }.voiceModels()!!.map { it.id })
        assertEquals("transcription", asked.last().url.queryParameter("output_modalities"))
        assertNull(api(500).chatModels())
        assertNull(api { "<html>" }.chatModels())
    }

    // ---- the sign-in ----
    private fun visit(url: String): Pair<Int, String> {
        val open = URI(url).toURL().openConnection() as HttpURLConnection
        open.connectTimeout = 2_000
        open.readTimeout = 5_000
        return open.responseCode to (if (open.responseCode == 200) open.inputStream.reader().readText() else "")
    }

    @Test
    fun theBrowserComesBackWithACodeThatOnlyThisSignInCanUse() {
        val signIn = OpenRouterSignIn.begin()!!
        val page = signIn.url.toHttpUrl()
        assertEquals("openrouter.ai", page.host)
        assertEquals("S256", page.queryParameter("code_challenge_method"))
        val back = page.queryParameter("callback_url")!!
        val port = back.toHttpUrl().port
        val api = api { """{"key":"$key"}""" }
        val waits = Executors.newSingleThreadExecutor()
        val kept = mutableListOf<String>()
        val got = waits.submit<Boolean> { signIn.wait(api, { kept.add(it) }) { if (it) "Go back <to> FSB" else "No" } }
        assertEquals("somebody else's page", 404, visit("http://localhost:$port/openrouter?code=evil&state=guess").first)
        assertEquals(404, visit("http://localhost:$port/favicon.ico").first)
        assertTrue("neither was sent on", asked.isEmpty())
        val (status, text) = visit("$back&code=abc")
        assertEquals(200, status)
        assertTrue(text, "Go back &lt;to> FSB" in text)
        assertTrue(got.get(5, TimeUnit.SECONDS))
        assertEquals(listOf(key), kept)
        val body = JSONObject(Buffer().also { asked.single().body!!.writeTo(it) }.readUtf8())
        assertEquals("abc", body.text("code"))
        assertEquals("the page was given the other half", page.queryParameter("code_challenge"), OpenRouterSignIn.challenge(body.text("code_verifier")))
        waits.shutdownNow()
    }

    @Test
    fun aSignInCanBeGivenUp() {
        val signIn = OpenRouterSignIn.begin()!!
        val waits = Executors.newSingleThreadExecutor()
        val got = waits.submit<Boolean> { signIn.wait(api(), { true }) { "" } }
        signIn.cancel()
        assertFalse(got.get(5, TimeUnit.SECONDS))
        waits.shutdownNow()
    }

    @Test
    fun theChallengeIsTheOneOfTheStandard() =
        // RFC 7636, appendix B.
        assertEquals("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM", OpenRouterSignIn.challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"))
}
