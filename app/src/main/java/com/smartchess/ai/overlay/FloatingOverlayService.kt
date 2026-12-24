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
    private lateinit var movesText: TextView
    private lateinit var highlightsBtn: Button

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var frameJob: Job? = null
    private var statusJob: Job? = null
    private var movesJob: Job? = null
    private var highlightToggleJob: Job? = null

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
        // Start docked compactly at top-right so it doesn't block the center chessboard
        val initW = (screenW * 0.56f).toInt().coerceIn(440, 700)
        val initH = (initW * 1.15f).toInt().coerceIn(480, 780)

        params = WindowManager.LayoutParams(
            initW,
            initH,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.END
            x = 18
            y = 110
        }

        val bg = GradientDrawable().apply {
            setColor(Color.parseColor("#EB0B1020"))
            cornerRadius = 28f
            setStroke(2, Color.parseColor("#773B82F6"))
        }

        overlayView = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = bg
            setPadding(16, 12, 16, 12)
        }

        // Top drag bar with Highlights, Stop & Close buttons
        val headerRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
        }

        val titleText = TextView(this).apply {
            text = "SmartChess"
            setTextColor(Color.WHITE)
            textSize = 12f
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }

        highlightsBtn = Button(this).apply {
            text = "FX"
            textSize = 10f
            setTextColor(Color.WHITE)
            setBackgroundColor(Color.parseColor("#7C3AED"))
            setPadding(12, 4, 12, 4)
            minimumHeight = 0
            minHeight = 0
            minimumWidth = 0
            minWidth = 0
            setOnClickListener {
                MediaProjectionService.toggleHighlights()
            }
        }

        val stopBtn = Button(this).apply {
            text = "Stop"
            textSize = 10f
            setTextColor(Color.WHITE)
            setBackgroundColor(Color.parseColor("#B91C1C"))
            setPadding(14, 4, 14, 4)
            minimumHeight = 0
            minHeight = 0
            minimumWidth = 0
            minWidth = 0
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply {
                leftMargin = 8
            }
            setOnClickListener {
                stopService(Intent(this@FloatingOverlayService, MediaProjectionService::class.java))
                stopSelf()
            }
        }

        val closeBtn = Button(this).apply {
            text = "✕"
            textSize = 11f
            setTextColor(Color.WHITE)
            setBackgroundColor(Color.parseColor("#334155"))
            setPadding(14, 4, 14, 4)
            minimumHeight = 0
            minHeight = 0
            minimumWidth = 0
            minWidth = 0
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply {
                leftMargin = 8
            }
            setOnClickListener {
                stopSelf()
            }
        }

        headerRow.addView(titleText)
        headerRow.addView(highlightsBtn)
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
                topMargin = 10
                bottomMargin = 8
            }
        }

        movesText = TextView(this).apply {
            text = "Move highlights appear on the board above"
            setTextColor(Color.parseColor("#34D399"))
            textSize = 11f
        }

        val footerRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }

        statusText = TextView(this).apply {
            text = MediaProjectionService.statusMessage.value
            setTextColor(Color.parseColor("#93C5FD"))
            textSize = 10f
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }

        val resizeHandle = TextView(this).apply {
            text = "◢"
            setTextColor(Color.parseColor("#94A3B8"))
            textSize = 16f
            setPadding(16, 2, 4, 2)
        }

        footerRow.addView(statusText)
        footerRow.addView(resizeHandle)

        overlayView.addView(headerRow)
        overlayView.addView(previewImage)
        overlayView.addView(movesText)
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
                    // Since gravity is TOP|END, dragging right decreases x
                    params.x = (startX - (event.rawX - touchX).toInt()).coerceAtLeast(0)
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
                    params.width = (startW + (event.rawX - rTouchX).toInt()).coerceIn(360, 1020)
                    params.height = (startH + (event.rawY - rTouchY).toInt()).coerceIn(360, 1280)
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

        movesJob = scope.launch {
            MediaProjectionService.highlightedMoves.collectLatest { moves ->
                movesText.text = if (moves.isNotEmpty()) {
                    "Highlighted: ${moves.joinToString("  ·  ")}"
                } else {
                    "Move highlights appear when board is detected"
                }
            }
        }

        highlightToggleJob = scope.launch {
            MediaProjectionService.showHighlights.collectLatest { on ->
                highlightsBtn.setBackgroundColor(
                    Color.parseColor(if (on) "#7C3AED" else "#475569")
                )
            }
        }
    }

    override fun onDestroy() {
        frameJob?.cancel()
        statusJob?.cancel()
        movesJob?.cancel()
        highlightToggleJob?.cancel()
        scope.cancel()
        _isShowing.value = false
        if (::overlayView.isInitialized) {
            runCatching { windowManager.removeView(overlayView) }
        }
        super.onDestroy()
    }
}
