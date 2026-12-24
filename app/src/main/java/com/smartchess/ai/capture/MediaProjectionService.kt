package com.smartchess.ai.capture

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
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
import com.smartchess.ai.vision.BoardDetectionOutput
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
        const val CHANNEL_ID = "smartchess_capture_channel"
        const val ALERT_CHANNEL_ID = "smartchess_board_alerts"
        const val NOTIFICATION_ID = 1042
        const val BOARD_ALERT_NOTIFICATION_ID = 1043
        const val EXTRA_RESULT_CODE = "result_code"
        const val EXTRA_DATA = "result_data"
        const val ACTION_PAUSE = "com.smartchess.ai.PAUSE"
        const val ACTION_RESUME = "com.smartchess.ai.RESUME"
        const val ACTION_STOP = "com.smartchess.ai.STOP"

        private val _latestFrame = MutableStateFlow<Bitmap?>(null)
        val latestFrame: StateFlow<Bitmap?> = _latestFrame

        private val _latestDetection = MutableStateFlow<BoardDetectionOutput?>(null)
        val latestDetection: StateFlow<BoardDetectionOutput?> = _latestDetection

        private val _isCapturing = MutableStateFlow(false)
        val isCapturing: StateFlow<Boolean> = _isCapturing

        private val _isPausedFlow = MutableStateFlow(false)
        val isPausedFlow: StateFlow<Boolean> = _isPausedFlow

        private val _statusMessage = MutableStateFlow("Idle — tap Start Mirroring")
        val statusMessage: StateFlow<String> = _statusMessage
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
                _statusMessage.value = "Mirroring paused"
                return START_NOT_STICKY
            }
            ACTION_RESUME -> {
                isPaused = false
                _isPausedFlow.value = false
                _statusMessage.value = "Mirroring live screen"
                return START_NOT_STICKY
            }
            ACTION_STOP -> {
                releaseCapture()
                stopService(Intent(this, com.smartchess.ai.overlay.FloatingOverlayService::class.java))
                stopForegroundCompat()
                stopSelf()
                return START_NOT_STICKY
            }
        }

        val notification = buildCaptureNotification("SmartChess AI screen mirroring active")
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
                    stopForegroundCompat()
                    stopSelf()
                }
            }, captureHandler)
            mediaProjection = projection
            isPaused = false
            _isPausedFlow.value = false
            startVirtualDisplay()
            _isCapturing.value = true
            _statusMessage.value = "Mirroring live screen"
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
        val scale = if (maxOf(rawW, rawH) > 960) 960f / maxOf(rawW, rawH) else 1f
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

                    // Run throttled OpenCV chessboard detection on live mirrored screen
                    var detection = _latestDetection.value
                    if (openCvAvailable && boardDetector != null && now - lastDetectMs >= 1100L) {
                        lastDetectMs = now
                        detection = runCatching { boardDetector!!.detectBoard(frame) }.getOrNull()
                        _latestDetection.value = detection
                        if (detection?.found == true) {
                            val pct = (detection.overallConfidence * 100).toInt().coerceIn(0, 99)
                            _statusMessage.value = "Chessboard detected · $pct% grid confidence"
                            if (!boardWasDetected || now - lastBoardAlertMs > 25000L) {
                                lastBoardAlertMs = now
                                postBoardDetectedNotification(pct)
                            }
                            boardWasDetected = true
                        } else {
                            boardWasDetected = false
                            _statusMessage.value = "Mirroring live — scanning for chessboard"
                        }
                    }

                    val annotated = annotateFrame(frame, detection)
                    _latestFrame.value = annotated
                } catch (_: Throwable) {
                    // Ignore transient frame copy glitches during rotation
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

    private fun annotateFrame(source: Bitmap, detection: BoardDetectionOutput?): Bitmap {
        if (detection == null || !detection.found || detection.bounds == null) {
            return source
        }
        val out = source.copy(Bitmap.Config.ARGB_8888, true)
        val canvas = Canvas(out)
        val b = detection.bounds

        val borderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#3B82F6")
            style = Paint.Style.STROKE
            strokeWidth = 5f
        }
        val gridPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.argb(145, 139, 92, 246)
            style = Paint.Style.STROKE
            strokeWidth = 2f
        }
        val whitePiecePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.argb(150, 248, 250, 252)
            style = Paint.Style.STROKE
            strokeWidth = 2.5f
        }
        val blackPiecePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.argb(175, 59, 130, 246)
            style = Paint.Style.STROKE
            strokeWidth = 2.5f
        }
        val uncertainFill = Paint().apply {
            color = Color.argb(65, 245, 158, 11)
            style = Paint.Style.FILL
        }

        val left = b.x.toFloat()
        val top = b.y.toFloat()
        val right = (b.x + b.width).toFloat()
        val bottom = (b.y + b.height).toFloat()
        val cellW = b.width / 8f
        val cellH = b.height / 8f

        canvas.drawRect(left, top, right, bottom, borderPaint)
        for (i in 1 until 8) {
            canvas.drawLine(left + i * cellW, top, left + i * cellW, bottom, gridPaint)
            canvas.drawLine(left, top + i * cellH, right, top + i * cellH, gridPaint)
        }

        for (sq in detection.squares) {
            val r = 8 - sq.rank
            val c = sq.file
            val sx = left + c * cellW
            val sy = top + r * cellH
            if (sq.confidence < 0.62f) {
                canvas.drawRect(sx + 2f, sy + 2f, sx + cellW - 2f, sy + cellH - 2f, uncertainFill)
            } else if (sq.occupied) {
                val p = if (sq.isWhitePiece == true) whitePiecePaint else blackPiecePaint
                canvas.drawRect(sx + 4f, sy + 4f, sx + cellW - 4f, sy + cellH - 4f, p)
            }
        }
        return out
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
            .setContentText("Grid confidence $confidencePct% — tap to inspect highlights in SmartChess AI.")
            .setSmallIcon(android.R.drawable.ic_menu_view)
            .setAutoCancel(true)
            .setContentIntent(pending)
            .build()
        val mgr = getSystemService(NotificationManager::class.java)
        runCatching { mgr.notify(BOARD_ALERT_NOTIFICATION_ID, notification) }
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
        _isPausedFlow.value = false
        _isCapturing.value = false
        _latestFrame.value = null
        _latestDetection.value = null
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
            "Screen Mirroring",
            NotificationManager.IMPORTANCE_LOW
        )
        val alertChannel = NotificationChannel(
            ALERT_CHANNEL_ID,
            "Chessboard Alerts",
            NotificationManager.IMPORTANCE_DEFAULT
        )
        mgr.createNotificationChannel(captureChannel)
        mgr.createNotificationChannel(alertChannel)
    }

    private fun buildCaptureNotification(text: String): Notification {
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
            .setContentTitle("SmartChess AI")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.ic_menu_view)
            .setOngoing(true)
            .addAction(
                Notification.Action.Builder(
                    null,
                    "Stop",
                    stopPending
                ).build()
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
