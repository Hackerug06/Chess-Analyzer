package com.smartchess.ai.capture

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.SystemClock
import com.smartchess.ai.MainActivity
import com.smartchess.ai.R
import com.smartchess.ai.overlay.FloatingOverlayService
import com.smartchess.ai.vision.BoardDetectionOutput
import com.smartchess.ai.vision.BoardMoveHighlighter
import com.smartchess.ai.vision.OpenCvBoardDetector
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import org.opencv.android.OpenCVLoader

class MediaProjectionService : Service() {

    private var mediaProjection: MediaProjection? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var imageReader: ImageReader? = null
    private var captureThread: HandlerThread? = null
    private var captureHandler: Handler? = null
    private var boardDetector: OpenCvBoardDetector? = null
    private val moveHighlighter = BoardMoveHighlighter()
    private var openCvAvailable = false

    @Volatile
    private var isPaused: Boolean = false

    @Volatile
    private var lastFramePushMs: Long = 0L

    @Volatile
    private var lastDetectMs: Long = 0L

    @Volatile
    private var lastBoardAlertMs: Long = 0L

    @Volatile
    private var boardWasDetected: Boolean = false

    companion object {
        const val CHANNEL_ID = "smartchess_running_channel"
        const val ALERT_CHANNEL_ID = "smartchess_board_alerts"
        const val NOTIFICATION_ID = 1042
        const val BOARD_ALERT_NOTIFICATION_ID = 1043
        const val EXTRA_RESULT_CODE = "result_code"
        const val EXTRA_DATA = "result_data"
        const val ACTION_PAUSE = "com.smartchess.ai.PAUSE"
        const val ACTION_RESUME = "com.smartchess.ai.RESUME"
        const val ACTION_STOP = "com.smartchess.ai.STOP"
        const val ACTION_TOGGLE_HIGHLIGHTS = "com.smartchess.ai.TOGGLE_HIGHLIGHTS"

        private val _latestFrame = MutableStateFlow<Bitmap?>(null)
        val latestFrame: StateFlow<Bitmap?> = _latestFrame

        private val _latestDetection = MutableStateFlow<BoardDetectionOutput?>(null)
        val latestDetection: StateFlow<BoardDetectionOutput?> = _latestDetection

        private val _isCapturing = MutableStateFlow(false)
        val isCapturing: StateFlow<Boolean> = _isCapturing

        private val _isPausedFlow = MutableStateFlow(false)
        val isPausedFlow: StateFlow<Boolean> = _isPausedFlow

        private val _showHighlights = MutableStateFlow(true)
        val showHighlights: StateFlow<Boolean> = _showHighlights

        private val _highlightedMoves = MutableStateFlow<List<String>>(emptyList())
        val highlightedMoves: StateFlow<List<String>> = _highlightedMoves

        private val _statusMessage = MutableStateFlow("Idle — tap Start Mirroring")
        val statusMessage: StateFlow<String> = _statusMessage

        fun toggleHighlights() {
            _showHighlights.value = !_showHighlights.value
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        createNotificationChannels()
        captureThread = HandlerThread("SmartChessCapture").apply { start() }
        captureHandler = Handler(captureThread!!.looper)
        openCvAvailable = runCatching { OpenCVLoader.initLocal() }.getOrDefault(false)
        if (openCvAvailable) {
            boardDetector = OpenCvBoardDetector()
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_PAUSE -> {
                isPaused = true
                _isPausedFlow.value = true
                _statusMessage.value = "Mirroring paused (still running in background)"
                updateRunningNotification("Mirroring paused — tap to resume")
                return START_NOT_STICKY
            }
            ACTION_RESUME -> {
                isPaused = false
                _isPausedFlow.value = false
                _statusMessage.value = "Mirroring live — scanning for chessboard"
                updateRunningNotification("Running in background — mirroring live")
                return START_NOT_STICKY
            }
            ACTION_TOGGLE_HIGHLIGHTS -> {
                toggleHighlights()
                return START_NOT_STICKY
            }
            ACTION_STOP -> {
                releaseCapture()
                stopService(Intent(this, FloatingOverlayService::class.java))
                stopForegroundCompat()
                stopSelf()
                return START_NOT_STICKY
            }
        }

        val notification = buildCaptureNotification("Running in background — scanning for chessboard")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }

        val code = intent?.getIntExtra(EXTRA_RESULT_CODE, -1) ?: -1
        val data = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent?.getParcelableExtra(EXTRA_DATA, Intent::class.java)
        } else {
            @Suppress("DEPRECATION")
            intent?.getParcelableExtra(EXTRA_DATA)
        }

        if (code != -1 && data != null) {
            releaseCapture()
            val mgr = getSystemService(MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
            val projection = mgr.getMediaProjection(code, data)
            if (projection == null) {
                _statusMessage.value = "Capture permission was denied"
                stopForegroundCompat()
                stopSelf()
                return START_NOT_STICKY
            }
            // Android 14+ requires registering callback BEFORE createVirtualDisplay
            projection.registerCallback(object : MediaProjection.Callback() {
                override fun onStop() {
                    releaseCapture()
                    stopService(Intent(this@MediaProjectionService, FloatingOverlayService::class.java))
                    stopForegroundCompat()
                    stopSelf()
                }
            }, captureHandler)
            mediaProjection = projection
            isPaused = false
            _isPausedFlow.value = false
            moveHighlighter.reset()
            startVirtualDisplay()
            _isCapturing.value = true
            _statusMessage.value = if (openCvAvailable) {
                "Running live — scanning for chessboard"
            } else {
                "Mirroring live (OpenCV unavailable)"
            }
        } else {
            _statusMessage.value = "No screen capture token received"
            stopForegroundCompat()
            stopSelf()
        }

        return START_NOT_STICKY
    }

    private fun startVirtualDisplay() {
        val metrics = resources.displayMetrics
        val rawW = metrics.widthPixels
        val rawH = metrics.heightPixels
        val maxSide = maxOf(rawW, rawH)
        val scale = if (maxSide > 900) 900f / maxSide else 1f
        val width = (rawW * scale).toInt().coerceAtLeast(360) and 1.inv()
        val height = (rawH * scale).toInt().coerceAtLeast(480) and 1.inv()
        val dpi = metrics.densityDpi

        imageReader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 3).apply {
            setOnImageAvailableListener({ reader ->
                val image = runCatching { reader.acquireLatestImage() }.getOrNull()
                    ?: return@setOnImageAvailableListener
                try {
                    if (isPaused) return@setOnImageAvailableListener
                    val now = SystemClock.elapsedRealtime()
                    if (now - lastFramePushMs < 110L) return@setOnImageAvailableListener

                    val planes = image.planes
                    if (planes.isEmpty()) return@setOnImageAvailableListener
                    val plane = planes[0]
                    val buffer = plane.buffer
                    val pixelStride = plane.pixelStride
                    val rowStride = plane.rowStride
                    if (pixelStride <= 0 || rowStride <= 0) return@setOnImageAvailableListener

                    val rowPadding = rowStride - pixelStride * image.width
                    val paddedWidth = image.width + (rowPadding / pixelStride).coerceAtLeast(0)
                    val fullBmp = Bitmap.createBitmap(
                        paddedWidth,
                        image.height,
                        Bitmap.Config.ARGB_8888
                    )
                    buffer.rewind()
                    fullBmp.copyPixelsFromBuffer(buffer)
                    val frame = if (paddedWidth != image.width) {
                        val cropped = Bitmap.createBitmap(fullBmp, 0, 0, image.width, image.height)
                        fullBmp.recycle()
                        cropped
                    } else {
                        fullBmp
                    }

                    lastFramePushMs = now

                    // Run multi-strategy OpenCV chessboard detection (~650ms cadence)
                    var detection = _latestDetection.value
                    if (openCvAvailable && boardDetector != null && now - lastDetectMs >= 650L) {
                        lastDetectMs = now
                        detection = runCatching { boardDetector!!.detectBoard(frame) }.getOrNull()
                        _latestDetection.value = detection
                        if (detection?.found == true) {
                            val pct = (detection.overallConfidence * 100).toInt().coerceIn(0, 99)
                            _statusMessage.value = "Board detected ($pct% · ${detection.method})"
                            if (!boardWasDetected || now - lastBoardAlertMs > 25000L) {
                                lastBoardAlertMs = now
                                postBoardDetectedNotification(pct)
                                updateRunningNotification("Chessboard detected ($pct%) — highlighting moves")
                            }
                            boardWasDetected = true
                        } else {
                            if (boardWasDetected) {
                                updateRunningNotification("Running in background — scanning for chessboard")
                            }
                            boardWasDetected = false
                            _highlightedMoves.value = emptyList()
                            _statusMessage.value = "Mirroring live — scanning for chessboard"
                        }
                    }

                    val annotated = moveHighlighter.annotate(frame, detection, _showHighlights.value)
                    if (detection?.found == true) {
                        _highlightedMoves.value = moveHighlighter.getSuggestedArrows().map { it.label }
                    }
                    _latestFrame.value = annotated
                } catch (_: Throwable) {
                    // Ignore transient buffer glitches during orientation change
                } finally {
                    image.close()
                }
            }, captureHandler)
        }

        virtualDisplay = mediaProjection?.createVirtualDisplay(
            "SmartChessMirror",
            width,
            height,
            dpi,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
            imageReader!!.surface,
            null,
            captureHandler
        )
    }

    private fun postBoardDetectedNotification(confidencePct: Int) {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pending = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val notification = Notification.Builder(this, ALERT_CHANNEL_ID)
            .setContentTitle("Chessboard detected")
            .setContentText("Confidence $confidencePct% — move highlights shown on the mirrored screen.")
            .setSmallIcon(R.drawable.ic_stat_chess)
            .setAutoCancel(true)
            .setContentIntent(pending)
            .build()
        val mgr = getSystemService(NotificationManager::class.java)
        runCatching { mgr.notify(BOARD_ALERT_NOTIFICATION_ID, notification) }
    }

    private fun updateRunningNotification(text: String) {
        val mgr = getSystemService(NotificationManager::class.java)
        runCatching { mgr.notify(NOTIFICATION_ID, buildCaptureNotification(text)) }
    }

    private fun releaseCapture() {
        val vd = virtualDisplay
        virtualDisplay = null
        runCatching { vd?.release() }

        val ir = imageReader
        imageReader = null
        runCatching {
            ir?.setOnImageAvailableListener(null, null)
            ir?.close()
        }

        val mp = mediaProjection
        mediaProjection = null
        runCatching { mp?.stop() }

        isPaused = false
        boardWasDetected = false
        moveHighlighter.reset()
        _isPausedFlow.value = false
        _isCapturing.value = false
        _latestFrame.value = null
        _latestDetection.value = null
        _highlightedMoves.value = emptyList()
        _statusMessage.value = "Mirroring stopped"
    }

    private fun stopForegroundCompat() {
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE)
            } else {
                @Suppress("DEPRECATION")
                stopForeground(true)
            }
        }
    }

    private fun createNotificationChannels() {
        val mgr = getSystemService(NotificationManager::class.java)
        val captureChannel = NotificationChannel(
            CHANNEL_ID,
            "SmartChess Running Status",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "Shows that SmartChess AI is running in the background while mirroring."
        }
        val alertChannel = NotificationChannel(
            ALERT_CHANNEL_ID,
            "Chessboard Detection Alerts",
            NotificationManager.IMPORTANCE_DEFAULT
        ).apply {
            description = "Alerts when SmartChess AI detects a chessboard on screen."
        }
        mgr.createNotificationChannel(captureChannel)
        mgr.createNotificationChannel(alertChannel)
    }

    private fun buildCaptureNotification(text: String): Notification {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val openPending = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val stopIntent = Intent(this, MediaProjectionService::class.java).apply {
            action = ACTION_STOP
        }
        val stopPending = PendingIntent.getService(
            this,
            1,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return Notification.Builder(this, CHANNEL_ID)
            .setContentTitle("SmartChess AI is running")
            .setContentText(text)
            .setSmallIcon(R.drawable.ic_stat_chess)
            .setOngoing(true)
            .setContentIntent(openPending)
            .addAction(
                Notification.Action.Builder(null, "Open", openPending).build()
            )
            .addAction(
                Notification.Action.Builder(null, "Stop", stopPending).build()
            )
            .build()
    }

    override fun onDestroy() {
        releaseCapture()
        stopForegroundCompat()
        captureThread?.quitSafely()
        super.onDestroy()
    }
}
