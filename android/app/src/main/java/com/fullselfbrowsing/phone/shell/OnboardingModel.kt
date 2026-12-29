package com.fullselfbrowsing.phone.shell

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.ImageBitmap
import androidx.lifecycle.ViewModel
import com.fullselfbrowsing.phone.bridge.PairingPayload
import com.fullselfbrowsing.phone.bridge.ParsedQr

/**
 * What Android answered when the onboarding asked for the camera: [granted], or refused, and [forGood] when Android will
 * not ask again, so only App info can turn it on (D-15, P5 and P6).
 */
internal class CameraAnswer(val granted: Boolean, val forGood: Boolean)

/**
 * The onboarding's memory, kept across a configuration change in place of the pairing review's model (Pattern 10):
 * - the code Pair read, with its token, in [scanned];
 * - the frozen camera frame the finder shows after a read, in [frozen];
 * - the camera's answer, applied once ([takeCameraAnswer]);
 * - the onboarding as it stood, in [flow], so a rebuilt stage resumes where it was;
 * - and the pairing request Allow sends ([allow], [paired]).
 *
 * The token lives here and nowhere else (UI-SPEC "What the screen may show"). It is never saved with the activity's
 * state, never put in an Intent and never written to the system log, and nothing here logs. [forget] and [reset] drop it,
 * and so does the activity finishing, so after the process ends Pair starts with nothing read.
 */
internal class OnboardingModel : ViewModel() {
    /** The code read on Pair, its token included, or null. Only [read] sets it. */
    var scanned: ParsedQr? by mutableStateOf(null)
        private set

    /** The camera's picture frozen at a read, a bad code or a step away from Pair. In memory only. */
    var frozen: ImageBitmap? by mutableStateOf(null)
        private set

    /** Android's answer to the camera question, until Pair takes it. */
    var cameraAnswer: CameraAnswer? by mutableStateOf(null)
        private set

    /** The onboarding as it stood when the stage was last drawn, for a stage rebuilt after a configuration change. */
    var flow: Onboarding? = null

    /** The binding version when Allow sent its pairing, or -1 before one was sent (Pattern 10). */
    private var sent = -1L

    /**
     * Reads [raw], a decoded QR, at [now] through [PairingPayload.parse]: a known purpose, a token of the allowed letters,
     * an allowed dial, not expired, and a fingerprint for Wi-Fi (T-12-16). A code that passes is kept, the last Wi-Fi
     * failure and the last refusal are forgotten, and the answer is true. Anything else leaves the kept code as it was
     * and answers false.
     */
    fun read(raw: String, now: Long): Boolean {
        val qr = PairingPayload.parse(raw, now)
        if (!qr.ok) return false
        scanned = qr
        HandsetState.pairFailed.value = false
        HandsetState.pairRefused.value = false
        return true
    }

    /** Holds [frame] as the finder's picture. */
    fun freeze(frame: ImageBitmap?) {
        frozen = frame
    }

    /** Lets the frozen picture go: it shows the code, so it is not kept past Pair (T-12-18). */
    fun releaseFrame() {
        frozen = null
    }

    /** Android answered the camera question. */
    fun cameraAnswered(granted: Boolean, forGood: Boolean) {
        cameraAnswer = CameraAnswer(granted, forGood)
    }

    /** The camera's answer, once: it is cleared as it is taken. */
    fun takeCameraAnswer(): CameraAnswer? = cameraAnswer.also { cameraAnswer = null }

    /**
     * Allow pairing at [now], in the order the pairing review kept (D-16), without opening any settings: the stage asks
     * only while FSB is on (review WR-51), so a service that is not running yet is one about to start (Pattern 10).
     * - With no code, or a code that ran out, it is [PairState.Expired] and nothing is called.
     * - Otherwise the binding version is recorded first, so the binding the request leads to is the one [paired] sees.
     * - With no running service ([begin] is null), the code is kept for it through [savePending]: [PairState.Busy].
     *   When it could not be kept, nothing was sent: [PairState.Idle], so Allow can be tapped again (review IN-57).
     * - Otherwise [begin] sends it: [PairState.Busy], or [PairState.Expired] when the service refused a token already
     *   used.
     */
    fun allow(now: Long, begin: ((ParsedQr) -> Boolean)?, savePending: (ParsedQr) -> Boolean): PairState {
        val qr = scanned ?: return PairState.Expired
        if (now > qr.exp) return PairState.Expired
        sent = HandsetState.bindingVersion.value
        if (begin == null) {
            if (savePending(qr)) return PairState.Busy
            sent = -1L
            return PairState.Idle
        }
        return if (begin(qr)) PairState.Busy else PairState.Expired
    }

    /**
     * Whether the pairing Allow sent is done: bound, with a binding stored after it was sent. With nothing sent it is
     * not, even on a phone already bound, since every version is past -1.
     */
    fun paired(bound: Boolean, version: Long): Boolean = sent >= 0L && OnboardingFlow.paired(bound, version, sent)

    /**
     * Drops the code and its frame, and the memory of the pairing sent with it, as leaving a paired Allow for Pair does.
     * A pairing sent and not done is [withdraw]n instead.
     */
    fun forget() {
        scanned = null
        frozen = null
        sent = -1L
        HandsetState.pairFailed.value = false
        HandsetState.pairRefused.value = false
    }

    /**
     * Don't pair, and every other way from Allow back to Pair while its pairing is not done: in flight, or its code
     * expired, refused or lost (review CR-51 and X-01, D-24). [cancel] withdraws the pairing sent at its binding version,
     * then the code is forgotten. With nothing sent, it only forgets.
     */
    fun withdraw(cancel: (sentVersion: Long) -> Unit) {
        if (sent >= 0L) cancel(sent)
        forget()
    }

    /** Everything the onboarding held: the code, the frame, the camera's answer and the state. */
    fun reset() {
        forget()
        cameraAnswer = null
        flow = null
    }

    /** The activity finished: the token goes with it. */
    override fun onCleared() = reset()
}
