package com.smartchess.ai

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import com.smartchess.ai.capture.MediaProjectionService
import com.smartchess.ai.overlay.FloatingOverlayService
import org.opencv.android.OpenCVLoader

class MainActivity : ComponentActivity() {

    private var openCvReady = false

    private val notificationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { /* proceed regardless */ }

    private val captureLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == RESULT_OK && result.data != null) {
            val svc = Intent(this, MediaProjectionService::class.java).apply {
                putExtra(MediaProjectionService.EXTRA_RESULT_CODE, result.resultCode)
                putExtra(MediaProjectionService.EXTRA_DATA, result.data)
            }
            startForegroundService(svc)
            // Auto-open floating mirror window so user immediately sees mirrored screen + highlights over other apps
            if (Settings.canDrawOverlays(this)) {
                startService(Intent(this, FloatingOverlayService::class.java))
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        openCvReady = runCatching { OpenCVLoader.initLocal() }.getOrDefault(false)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }

        setContent {
            MaterialTheme {
                SmartChessApp(
                    openCvReady = openCvReady,
                    onStartMirroring = {
                        val mgr = getSystemService(MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
                        captureLauncher.launch(mgr.createScreenCaptureIntent())
                    },
                    onStopMirroring = {
                        stopService(Intent(this, MediaProjectionService::class.java))
                        stopService(Intent(this, FloatingOverlayService::class.java))
                    },
                    onToggleOverlay = { isShowing ->
                        if (isShowing) {
                            stopService(Intent(this, FloatingOverlayService::class.java))
                        } else if (!Settings.canDrawOverlays(this)) {
                            startActivity(
                                Intent(
                                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                                    Uri.parse("package:$packageName")
                                )
                            )
                        } else {
                            startService(Intent(this, FloatingOverlayService::class.java))
                        }
                    },
                    onRunInBackground = {
                        if (Settings.canDrawOverlays(this) && !FloatingOverlayService.isShowing.value) {
                            startService(Intent(this, FloatingOverlayService::class.java))
                        }
                        moveTaskToBack(true)
                    }
                )
            }
        }
    }
}

@Composable
private fun SmartChessApp(
    openCvReady: Boolean,
    onStartMirroring: () -> Unit,
    onStopMirroring: () -> Unit,
    onToggleOverlay: (Boolean) -> Unit,
    onRunInBackground: () -> Unit
) {
    var selectedTab by remember { mutableStateOf("Mirroring") }
    val tabs = listOf("Dashboard", "Mirroring", "Settings")

    val latestFrame by MediaProjectionService.latestFrame.collectAsState()
    val latestDetection by MediaProjectionService.latestDetection.collectAsState()
    val highlightedMoves by MediaProjectionService.highlightedMoves.collectAsState()
    val showHighlights by MediaProjectionService.showHighlights.collectAsState()
    val isCapturing by MediaProjectionService.isCapturing.collectAsState()
    val statusMessage by MediaProjectionService.statusMessage.collectAsState()
    val overlayShowing by FloatingOverlayService.isShowing.collectAsState()

    Scaffold(
        containerColor = Color(0xFF060913),
        bottomBar = {
            NavigationBar(containerColor = Color(0xFF0B1020)) {
                tabs.forEach { tab ->
                    NavigationBarItem(
                        selected = selectedTab == tab,
                        onClick = { selectedTab = tab },
                        icon = {
                            Text(
                                tab.take(1),
                                color = if (selectedTab == tab) Color(0xFF60A5FA) else Color(0xFF94A3B8),
                                fontWeight = FontWeight.Bold
                            )
                        },
                        label = { Text(tab, fontSize = 11.sp) }
                    )
                }
            }
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(Color(0xFF060913))
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "SmartChess AI",
                    color = Color.White,
                    style = MaterialTheme.typography.headlineSmall,
                    fontWeight = FontWeight.Bold
                )
                Text(
                    text = if (isCapturing) "RUNNING" else "IDLE",
                    color = if (isCapturing) Color(0xFF34D399) else Color(0xFF94A3B8),
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold
                )
            }

            // Primary Mirror Controls
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Button(
                    onClick = if (isCapturing) onStopMirroring else onStartMirroring,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = if (isCapturing) Color(0xFFDC2626) else Color(0xFF2563EB)
                    ),
                    modifier = Modifier.weight(1f)
                ) {
                    Text(if (isCapturing) "Stop Mirroring" else "Start Mirroring")
                }

                Button(
                    onClick = { onToggleOverlay(overlayShowing) },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = if (overlayShowing) Color(0xFF475569) else Color(0xFF7C3AED)
                    ),
                    modifier = Modifier.weight(1f)
                ) {
                    Text(if (overlayShowing) "Close Float" else "Float Mirror")
                }
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Button(
                    onClick = { MediaProjectionService.toggleHighlights() },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = if (showHighlights) Color(0xFF059669) else Color(0xFF334155)
                    ),
                    modifier = Modifier.weight(1f)
                ) {
                    Text(if (showHighlights) "Highlights: On" else "Highlights: Off", fontSize = 13.sp)
                }

                Button(
                    onClick = onRunInBackground,
                    enabled = isCapturing,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = Color(0xFF1E3A8A)
                    ),
                    modifier = Modifier.weight(1f)
                ) {
                    Text("Run in Background", fontSize = 13.sp)
                }
            }

            Surface(
                color = Color(0xFF10172A),
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(
                        text = statusMessage,
                        color = Color(0xFF93C5FD),
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Medium
                    )
                    if (highlightedMoves.isNotEmpty()) {
                        Text(
                            text = "Highlighted moves on board: ${highlightedMoves.joinToString("  ·  ")}",
                            color = Color(0xFF34D399),
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                }
            }

            when (selectedTab) {
                "Dashboard", "Mirroring" -> {
                    Surface(
                        color = Color(0xFF0B1020),
                        shape = RoundedCornerShape(16.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .border(1.dp, Color(0xFF1F2B47), RoundedCornerShape(16.dp))
                    ) {
                        Column(
                            modifier = Modifier.padding(12.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Text(
                                text = "Live Mirrored Screen & Move Highlights",
                                color = Color.White,
                                fontWeight = FontWeight.SemiBold,
                                fontSize = 14.sp
                            )

                            val bmp = latestFrame
                            if (bmp != null && !bmp.isRecycled) {
                                Image(
                                    bitmap = bmp.asImageBitmap(),
                                    contentDescription = "Live mirrored screen with chessboard detection and move highlights",
                                    contentScale = ContentScale.Fit,
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .aspectRatio(0.68f)
                                        .clip(RoundedCornerShape(12.dp))
                                        .background(Color(0xFF060913))
                                )
                            } else {
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(280.dp)
                                        .clip(RoundedCornerShape(12.dp))
                                        .background(Color(0xFF060913)),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Text(
                                        text = "Tap Start Mirroring to capture your screen.\nSmartChess AI stays running in the background with a persistent notification, opens the floating mirror, detects any chessboard, and draws move highlights directly on the mirrored screen.",
                                        color = Color(0xFF94A3B8),
                                        fontSize = 13.sp,
                                        textAlign = TextAlign.Center,
                                        modifier = Modifier.padding(20.dp)
                                    )
                                }
                            }
                        }
                    }

                    // Live Detection Telemetry Card
                    val det = latestDetection
                    Surface(
                        color = Color(0xFF10172A),
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(14.dp),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Column {
                                Text("Board status", color = Color(0xFF94A3B8), fontSize = 11.sp)
                                Text(
                                    text = if (det?.found == true) "Detected" else "Scanning",
                                    color = if (det?.found == true) Color(0xFF34D399) else Color(0xFFFBBF24),
                                    fontWeight = FontWeight.SemiBold,
                                    fontSize = 14.sp
                                )
                            }
                            Column {
                                Text("Confidence", color = Color(0xFF94A3B8), fontSize = 11.sp)
                                Text(
                                    text = if (det?.found == true) "${(det.overallConfidence * 100).toInt()}%" else "—",
                                    color = Color.White,
                                    fontWeight = FontWeight.SemiBold,
                                    fontSize = 14.sp
                                )
                            }
                            Column {
                                Text("Pieces seen", color = Color(0xFF94A3B8), fontSize = 11.sp)
                                Text(
                                    text = if (det?.found == true) "${det.squares.count { it.occupied }} / 64" else "—",
                                    color = Color.White,
                                    fontWeight = FontWeight.SemiBold,
                                    fontSize = 14.sp
                                )
                            }
                        }
                    }
                }

                "Settings" -> {
                    Surface(
                        color = Color(0xFF10172A),
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(
                            modifier = Modifier.padding(16.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Text("System Status", color = Color.White, fontWeight = FontWeight.SemiBold)
                            Text(
                                "On-device OpenCV AI: ${if (openCvReady) "Installed & Ready" else "Unavailable"}",
                                color = Color(0xFFCBD5E1),
                                fontSize = 13.sp
                            )
                            Text(
                                "Screen mirroring: ${if (isCapturing) "Running in background" else "Stopped"}",
                                color = Color(0xFFCBD5E1),
                                fontSize = 13.sp
                            )
                            Text(
                                "Floating mirror box: ${if (overlayShowing) "Open" else "Closed"}",
                                color = Color(0xFFCBD5E1),
                                fontSize = 13.sp
                            )
                            Text(
                                "Move highlights: ${if (showHighlights) "Enabled" else "Off"}",
                                color = Color(0xFFCBD5E1),
                                fontSize = 13.sp
                            )
                            Spacer(modifier = Modifier.height(6.dp))
                            Text(
                                "Note: On-device OpenCV uses multi-strategy grid & checkerboard vision to detect boards across apps, track live moves, and highlight candidate arrows directly on the mirrored screen. Exact piece-type classification (K/Q/R/B/N/P) from custom app themes requires bundling a trained TFLite piece-classifier model. Intended for practice, coaching, and post-game review.",
                                color = Color(0xFF94A3B8),
                                fontSize = 12.sp
                            )
                        }
                    }
                }
            }
        }
    }
}
