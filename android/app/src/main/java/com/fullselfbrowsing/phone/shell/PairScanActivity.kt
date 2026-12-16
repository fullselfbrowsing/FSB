package com.fullselfbrowsing.phone.shell

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import android.os.Bundle
import android.util.Log
import android.util.Size
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.AspectRatioStrategy
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.animation.core.*
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.material3.Text
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.fullselfbrowsing.phone.bridge.PairingPayload
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import java.util.concurrent.Executors

class PairScanActivity : ComponentActivity() {
    private val analyzerExecutor = Executors.newSingleThreadExecutor()
    // The pairing code is the only symbol this screen reads.
    private val scannerDelegate = lazy {
        BarcodeScanning.getClient(BarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build())
    }
    private val scanner by scannerDelegate
    private var cameraProvider: ProcessCameraProvider? = null
    private var cameraGranted by mutableStateOf(false)
    private var scanStatus by mutableStateOf("")
    private var finishedScan = false
    /** Frames ML Kit failed on in a row. Touched only on the main thread, where its listeners run. */
    private var failedFrames = 0
    private var permissionResultReceived by mutableStateOf(false)
    private val cameraPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) {
        permissionResultReceived = true
        if (hasWindowFocus()) awaitingCameraPermission = false
        cameraGranted = it
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        cameraGranted = checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
        awaitingCameraPermission = savedInstanceState?.getBoolean(CAMERA_REQUEST) == true
        permissionResultReceived = savedInstanceState?.getBoolean(CAMERA_RESULT) == true
        enableEdgeToEdge()
        setContent {
            FsbProductTheme {
                Page {
                    Hero("Scan pairing ", "QR")
                    Text("The camera reads the pairing code from your computer.", color = colors.onSurfaceVariant)
                    Box(Modifier.fillMaxWidth().aspectRatio(1f).clip(shape).background(Color.Black)) {
                        if (cameraGranted) AndroidView(factory = {
                            PreviewView(this@PairScanActivity).apply { implementationMode = PreviewView.ImplementationMode.COMPATIBLE }.also(::bindCamera)
                        }, modifier = Modifier.fillMaxSize())
                        val position = if (cameraGranted && android.animation.ValueAnimator.areAnimatorsEnabled()) {
                            rememberInfiniteTransition().animateFloat(.19f, .81f,
                                infiniteRepeatable(tween(1800), RepeatMode.Reverse)).value
                        } else .5f
                        Canvas(Modifier.fillMaxSize()) {
                            val a = size.width * .16f
                            val b = size.width - a
                            val len = size.width * .11f
                            for (x in listOf(a, b)) for (y in listOf(a, b)) {
                                drawLine(Color.White, Offset(x,y), Offset(x + if (x == a) len else -len,y), 3.dp.toPx())
                                drawLine(Color.White, Offset(x,y), Offset(x,y + if (y == a) len else -len), 3.dp.toPx())
                            }
                            drawLine(orange, Offset(a, size.height * position), Offset(b, size.height * position), 2.dp.toPx())
                        }
                    }
                    if (scanStatus.isNotEmpty()) Text(scanStatus)
                    if (!cameraGranted) {
                        val needsSettings = permissionResultReceived && !shouldShowRequestPermissionRationale(Manifest.permission.CAMERA)
                        Primary(if (needsSettings) "Open camera permission settings" else "Allow camera") {
                            if (needsSettings) openCameraSettings() else requestCamera()
                        }
                    }
                    Panel { Text("IN YOUR TERMINAL", fontFamily = mono); Text("fsb-mcp-server pair --phone", fontFamily = mono)
                        Text("Or ask your agent to pair a phone.")
                        Text("The code expires in about 60 seconds.") }
                    Secondary("Cancel") { finish() }
                }
            }
        }
        if (!cameraGranted && savedInstanceState == null) requestCamera()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus && permissionResultReceived) awaitingCameraPermission = false
    }

    private fun requestCamera() {
        permissionResultReceived = false
        awaitingCameraPermission = true
        try {
            cameraPermission.launch(Manifest.permission.CAMERA)
        } catch (error: RuntimeException) {
            awaitingCameraPermission = false
            throw error
        }
    }

    /**
     * App info leads to its Permissions page, which belongs to the permission controller. The flag covers that
     * page as it covers the system prompt, and clears the same way: when this screen has focus again.
     */
    private fun openCameraSettings() {
        awaitingCameraPermission = true
        try {
            startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
        } catch (error: RuntimeException) {
            awaitingCameraPermission = false
            throw error
        }
    }

    @androidx.annotation.OptIn(androidx.camera.core.ExperimentalGetImage::class)
    private fun bindCamera(view: PreviewView) {
        val provider = ProcessCameraProvider.getInstance(this)
        provider.addListener({
            if (isFinishing || isDestroyed) return@addListener
            runCatching {
                val camera = provider.get()
                cameraProvider = camera
                val preview = Preview.Builder().build().apply { surfaceProvider = view.surfaceProvider }
                // The Wi-Fi code is a version 10 QR, 57 modules wide, read off a computer screen. CameraX's
                // default 640 x 480 leaves too few pixels per module unless the phone is closer than its
                // camera can focus, so the analyzer asks for 1080p.
                val analysis = ImageAnalysis.Builder().setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                    .setResolutionSelector(ResolutionSelector.Builder()
                        .setAspectRatioStrategy(AspectRatioStrategy.RATIO_16_9_FALLBACK_AUTO_STRATEGY)
                        .setResolutionStrategy(ResolutionStrategy(ANALYSIS_SIZE,
                            ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER))
                        .build())
                    .build()
                analysis.setAnalyzer(analyzerExecutor) { image ->
                    val media = image.image
                    if (media == null) {
                        image.close()
                    } else {
                        scanner.process(InputImage.fromMediaImage(media, image.imageInfo.rotationDegrees))
                            .addOnSuccessListener { codes ->
                                frameRead()
                                codes.firstNotNullOfOrNull { it.rawValue }?.let(::accept)
                            }
                            .addOnFailureListener(::frameFailed)
                            .addOnCompleteListener { image.close() }
                    }
                }
                camera.bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis)
            }.onFailure { scanStatus = "Could not start the camera." }
        }, mainExecutor)
    }

    override fun onResume() {
        super.onResume()
        cameraGranted = checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
    }

    override fun onStart() {
        super.onStart()
        showing = true
    }

    override fun onStop() {
        showing = false
        super.onStop()
    }

    private fun frameRead() {
        failedFrames = 0
        if (scanStatus == CAMERA_UNREADABLE) scanStatus = ""
    }

    /** A scanner that fails on every frame says so, instead of looking like it is still searching. */
    private fun frameFailed(error: Exception) {
        failedFrames++
        if (failedFrames == 1 || failedFrames == FAILED_FRAMES_SHOWN) Log.w(TAG, "Frame not read: ${error.javaClass.simpleName}")
        if (failedFrames >= FAILED_FRAMES_SHOWN && !finishedScan) scanStatus = CAMERA_UNREADABLE
    }

    private fun accept(raw: String) {
        if (finishedScan) return
        if (!PairingPayload.parse(raw, System.currentTimeMillis()).ok) {
            scanStatus = "This pairing code is invalid or expired."
            return
        }
        finishedScan = true
        setResult(RESULT_OK, Intent().putExtra(RESULT_QR, raw))
        finish()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putBoolean(CAMERA_REQUEST, awaitingCameraPermission)
        outState.putBoolean(CAMERA_RESULT, permissionResultReceived)
    }

    override fun onDestroy() {
        if (!isChangingConfigurations) awaitingCameraPermission = false
        cameraProvider?.unbindAll()
        if (scannerDelegate.isInitialized()) scanner.close()
        analyzerExecutor.shutdown()
        super.onDestroy()
    }

    companion object {
        private const val TAG = "FsbPairScan"
        private val ANALYSIS_SIZE = Size(1920, 1080)
        private const val FAILED_FRAMES_SHOWN = 30
        private const val CAMERA_UNREADABLE = "The scanner could not read the camera. Close this screen and try again."
        private const val CAMERA_RESULT = "camera-permission-result"
        private const val CAMERA_REQUEST = "requesting-camera"
        const val RESULT_QR = "fsb-pairing-code"
        /**
         * The camera permission is being asked for, in the system prompt or on the Permissions page in Settings.
         * While set, the permission controller may come to the front without stopping the agent, and agent
         * requests are refused because a device screen counts as visible.
         */
        @Volatile internal var awaitingCameraPermission = false
            private set
        @Volatile internal var showing = false
            private set
    }
}
