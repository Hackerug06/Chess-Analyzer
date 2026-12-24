package com.smartchess.ai.overlay

import android.annotation.SuppressLint
import android.app.Service
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.IBinder
import android.view.Gravity
import android.view.MotionEvent
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.Button
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import com.smartchess.ai.capture.MediaProjectionService
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch

class FloatingOverlayService : Service() {

    private lateinit var windowManager: WindowManager
    private lateinit var overlayView: LinearLayout
    private lateinit var params: WindowManager.LayoutParams
    private lateinit var previewImage: ImageView
    private lateinit var statusText: TextView

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var frameJob: Job? = null
    private var statusJob: Job? = null

    companion object {
        private val _isShowing = MutableStateFlow(false)
        val isShowing: StateFlow<Boolean> = _isShowing
    }

    override fun onBind(intent: Intent?): IBinder? = null

    @SuppressLint("ClickableViewAccessibility", "SetTextI18n")
    override fun onCreate() {
        super.onCreate()
        windowManager = getSystemService(WINDOW_SERVICE) as WindowManager

        val screenW = resources.displayMetrics.widthPixels
        val initW = (screenW * 0.72f).toInt().coerceIn(520, 820)
        val initH = (initW * 0.92f).toInt().coerceIn(480, 760)

        params = WindowManager.LayoutParams(
            initW,
            initH,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = 32
            y = 160
        }

        val bg = GradientDrawable().apply {
            setColor(Color.parseColor("#E60B1020"))
            cornerRadius = 28f
            setStroke(2, Color.parseColor("#553B82F6"))
        }

        overlayView = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = bg
            setPadding(20, 14, 20, 14)
        }

        // Top drag bar with Stop & Close buttons
        val headerRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
        }

        val titleText = TextView(this).apply {
            text = "SmartChess Mirror"
            setTextColor(Color.WHITE)
            textSize = 13f
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }

        val stopBtn = Button(this).apply {
            text = "Stop"
            textSize = 11f
            setTextColor(Color.WHITE)
            setBackgroundColor(Color.parseColor("#B91C1C"))
            setPadding(18, 4, 18, 4)
            minimumHeight = 0
            minHeight = 0
            setOnClickListener {
                stopService(Intent(this@FloatingOverlayService, MediaProjectionService::class.java))
            }
        }

        val closeBtn = Button(this).apply {
            text = "Close"
            textSize = 11f
            setTextColor(Color.WHITE)
            setBackgroundColor(Color.parseColor("#334155"))
            setPadding(18, 4, 18, 4)
            minimumHeight = 0
            minHeight = 0
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply {
                leftMargin = 10
            }
            setOnClickListener {
                stopSelf()
            }
        }

        headerRow.addView(titleText)
        headerRow.addView(stopBtn)
        headerRow.addView(closeBtn)

        previewImage = ImageView(this).apply {
            scaleType = ImageView.ScaleType.FIT_CENTER
            setBackgroundColor(Color.parseColor("#FF060913"))
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                1f
            ).apply {
                topMargin = 12
                bottomMargin = 10
            }
        }

        val footerRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }

        statusText = TextView(this).apply {
            text = MediaProjectionService.statusMessage.value
            setTextColor(Color.parseColor("#93C5FD"))
            textSize = 11f
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }

        val resizeHandle = TextView(this).apply {
            text = "◢"
            setTextColor(Color.parseColor("#94A3B8"))
            textSize = 16f
            setPadding(18, 4, 6, 4)
        }

        footerRow.addView(statusText)
        footerRow.addView(resizeHandle)

        overlayView.addView(headerRow)
        overlayView.addView(previewImage)
        overlayView.addView(footerRow)

        var startX = 0
        var startY = 0
        var touchX = 0f
        var touchY = 0f

        headerRow.setOnTouchListener { _, event ->
            when (event.action) {
                MotionEvent.ACTION_DOWN -> {
                    startX = params.x
                    startY = params.y
                    touchX = event.rawX
                    touchY = event.rawY
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    params.x = (startX + (event.rawX - touchX).toInt()).coerceAtLeast(0)
                    params.y = (startY + (event.rawY - touchY).toInt()).coerceAtLeast(0)
                    runCatching { windowManager.updateViewLayout(overlayView, params) }
                    true
                }
                else -> false
            }
        }

        var startW = initW
        var startH = initH
        var rTouchX = 0f
        var rTouchY = 0f

        resizeHandle.setOnTouchListener { _, event ->
            when (event.action) {
                MotionEvent.ACTION_DOWN -> {
                    startW = params.width
                    startH = params.height
                    rTouchX = event.rawX
                    rTouchY = event.rawY
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    params.width = (startW + (event.rawX - rTouchX).toInt()).coerceIn(420, 1080)
                    params.height = (startH + (event.rawY - rTouchY).toInt()).coerceIn(360, 1200)
                    runCatching { windowManager.updateViewLayout(overlayView, params) }
                    true
                }
                else -> false
            }
        }

        windowManager.addView(overlayView, params)
        _isShowing.value = true

        frameJob = scope.launch {
            MediaProjectionService.latestFrame.collectLatest { bitmap ->
                if (bitmap != null && !bitmap.isRecycled) {
                    previewImage.setImageBitmap(bitmap)
                } else {
                    previewImage.setImageDrawable(null)
                }
            }
        }

        statusJob = scope.launch {
            MediaProjectionService.statusMessage.collectLatest { msg ->
                statusText.text = msg
            }
        }
    }

    override fun onDestroy() {
        frameJob?.cancel()
        statusJob?.cancel()
        scope.cancel()
        _isShowing.value = false
        if (::overlayView.isInitialized) {
            runCatching { windowManager.removeView(overlayView) }
        }
        super.onDestroy()
    }
}
