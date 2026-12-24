package com.smartchess.ai

import android.content.Intent
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.smartchess.ai.capture.MediaProjectionService
import com.smartchess.ai.overlay.FloatingOverlayService
import org.opencv.android.OpenCVLoader

class MainActivity : ComponentActivity() {

    private var openCvReady = false

    private val captureLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == RESULT_OK && result.data != null) {
            val svc = Intent(this, MediaProjectionService::class.java).apply {
                putExtra(MediaProjectionService.EXTRA_RESULT_CODE, result.resultCode)
                putExtra(MediaProjectionService.EXTRA_DATA, result.data)
            }
            startForegroundService(svc)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        openCvReady = runCatching { OpenCVLoader.initLocal() }.getOrDefault(false)

        setContent {
            MaterialTheme {
                SmartChessApp(
                    openCvReady = openCvReady,
                    onStartMirroring = {
                        val mgr = getSystemService(MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
                        captureLauncher.launch(mgr.createScreenCaptureIntent())
                    },
                    onStopMirroring = {
                        startService(
                            Intent(this, MediaProjectionService::class.java).apply {
                                action = MediaProjectionService.ACTION_STOP
                            }
                        )
                    },
                    onToggleOverlay = {
                        if (!Settings.canDrawOverlays(this)) {
                            startActivity(
                                Intent(
                                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                                    Uri.parse("package:$packageName")
                                )
                            )
                        } else {
                            startService(Intent(this, FloatingOverlayService::class.java))
                        }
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
    onToggleOverlay: () -> Unit
) {
    var selectedTab by remember { mutableStateOf("Dashboard") }
    val tabs = listOf("Dashboard", "Mirroring", "Analyzer", "Settings")

    Scaffold(
        containerColor = Color(0xFF060913),
        bottomBar = {
            NavigationBar(containerColor = Color(0xFF0B1020)) {
                tabs.forEach { tab ->
                    NavigationBarItem(
                        selected = selectedTab == tab,
                        onClick = { selectedTab = tab },
                        icon = { Text(tab.take(1), color = Color.White) },
                        label = { Text(tab) }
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
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            Text(
                text = "SmartChess AI",
                color = Color.White,
                style = MaterialTheme.typography.headlineMedium,
                fontWeight = FontWeight.Bold
            )

            Surface(
                color = Color(0xFF10172A),
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(18.dp)) {
                    Text(
                        text = selectedTab,
                        color = Color(0xFF93C5FD),
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold
                    )
                    Spacer(modifier = Modifier.height(8.dp))
                    Text(
                        text = when (selectedTab) {
                            "Mirroring" -> "Start Android MediaProjection capture and float the mirror panel over your practice board."
                            "Analyzer" -> "Review detected boards and legal move recommendations for practice, coaching, or post-game analysis."
                            "Settings" -> "OpenCV initialized: ${if (openCvReady) "Yes" else "Pending"}. Uses local Room storage and optional libstockfish.so."
                            else -> "Native screen mirroring, OpenCV chessboard detection, and local Stockfish bridge."
                        },
                        color = Color(0xFFCBD5E1),
                        style = MaterialTheme.typography.bodyMedium
                    )
                }
            }

            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Button(
                    onClick = onStartMirroring,
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF2563EB))
                ) {
                    Text("Start Mirroring")
                }
                Button(
                    onClick = onStopMirroring,
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF334155))
                ) {
                    Text("Stop")
                }
            }

            Button(
                onClick = onToggleOverlay,
                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF7C3AED)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Text("Open Floating Screen Mirror")
            }
        }
    }
}
