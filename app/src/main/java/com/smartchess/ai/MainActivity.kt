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
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import com.github.bhlangonijr.chesslib.Board
import com.github.bhlangonijr.chesslib.Piece
import com.github.bhlangonijr.chesslib.Square
import com.smartchess.ai.capture.MediaProjectionService
import com.smartchess.ai.engine.CoachCandidate
import com.smartchess.ai.engine.LocalChessCoach
import com.smartchess.ai.overlay.FloatingOverlayService
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin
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
                    }
                )
            }
        }
    }
}

private fun pieceGlyph(piece: Piece): String = when (piece) {
    Piece.WHITE_KING -> "♔"
    Piece.WHITE_QUEEN -> "♕"
    Piece.WHITE_ROOK -> "♖"
    Piece.WHITE_BISHOP -> "♗"
    Piece.WHITE_KNIGHT -> "♘"
    Piece.WHITE_PAWN -> "♙"
    Piece.BLACK_KING -> "♚"
    Piece.BLACK_QUEEN -> "♛"
    Piece.BLACK_ROOK -> "♜"
    Piece.BLACK_BISHOP -> "♝"
    Piece.BLACK_KNIGHT -> "♞"
    Piece.BLACK_PAWN -> "♟"
    else -> ""
}

private fun formatEval(cp: Int): String {
    if (kotlin.math.abs(cp) >= 9000) return if (cp > 0) "+M" else "-M"
    val p = cp / 100f
    return if (p > 0) "+%.2f".format(p) else "%.2f".format(p)
}

@Composable
private fun SmartChessApp(
    openCvReady: Boolean,
    onStartMirroring: () -> Unit,
    onStopMirroring: () -> Unit,
    onToggleOverlay: (Boolean) -> Unit
) {
    var selectedTab by remember { mutableStateOf("Mirroring") }
    val tabs = listOf("Dashboard", "Mirroring", "Analyzer", "Settings")

    val latestFrame by MediaProjectionService.latestFrame.collectAsState()
    val isCapturing by MediaProjectionService.isCapturing.collectAsState()
    val statusMessage by MediaProjectionService.statusMessage.collectAsState()
    val overlayShowing by FloatingOverlayService.isShowing.collectAsState()

    var boardFen by remember {
        mutableStateOf("r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQK2R w KQkq - 4 5")
    }
    var selectedSquare by remember { mutableStateOf<Square?>(null) }

    val candidates = remember(boardFen) { LocalChessCoach.recommendMoves(boardFen, 3) }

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
            verticalArrangement = Arrangement.spacedBy(14.dp)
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
                    text = if (isCapturing) "LIVE" else "IDLE",
                    color = if (isCapturing) Color(0xFF34D399) else Color(0xFF94A3B8),
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold
                )
            }

            // Always show Mirror Controls cleanly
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
                    Text(if (overlayShowing) "Close Mirror Box" else "Float Mirror")
                }
            }

            Surface(
                color = Color(0xFF10172A),
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(
                    text = statusMessage,
                    color = Color(0xFF93C5FD),
                    fontSize = 13.sp,
                    modifier = Modifier.padding(14.dp)
                )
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
                                text = "Live Mirrored Screen & Board Highlights",
                                color = Color.White,
                                fontWeight = FontWeight.SemiBold,
                                fontSize = 14.sp
                            )

                            val bmp = latestFrame
                            if (bmp != null && !bmp.isRecycled) {
                                Image(
                                    bitmap = bmp.asImageBitmap(),
                                    contentDescription = "Live mirrored screen with chessboard grid highlights",
                                    contentScale = ContentScale.Fit,
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .aspectRatio(0.75f)
                                        .clip(RoundedCornerShape(12.dp))
                                        .background(Color(0xFF060913))
                                )
                            } else {
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(260.dp)
                                        .clip(RoundedCornerShape(12.dp))
                                        .background(Color(0xFF060913)),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Text(
                                        text = "Tap Start Mirroring to stream your screen here.\nSmartChess will highlight any chessboard it detects and send a notification.",
                                        color = Color(0xFF94A3B8),
                                        fontSize = 13.sp,
                                        textAlign = TextAlign.Center,
                                        modifier = Modifier.padding(20.dp)
                                    )
                                }
                            }
                        }
                    }

                    // Honest note on piece recognition vs live board highlights
                    Surface(
                        color = Color(0xFF10172A),
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = "OpenCV highlights detected chessboard bounds, 64-square grid lines, and occupied squares in real time and sends a phone notification. Use the Analyzer tab for full legal move arrows and coaching (practice & post-game review).",
                            color = Color(0xFFCBD5E1),
                            fontSize = 12.sp,
                            modifier = Modifier.padding(14.dp)
                        )
                    }
                }

                "Analyzer" -> {
                    InteractiveChessBoard(
                        fen = boardFen,
                        candidates = candidates,
                        selectedSquare = selectedSquare,
                        onSquareTap = { tapped ->
                            val board = Board().apply { loadFromFen(boardFen) }
                            val sel = selectedSquare
                            if (sel != null) {
                                val matching = board.legalMoves().firstOrNull {
                                    it.from == sel && it.to == tapped
                                }
                                if (matching != null && board.doMove(matching)) {
                                    boardFen = board.fen
                                    selectedSquare = null
                                    return@InteractiveChessBoard
                                }
                            }
                            val p = board.getPiece(tapped)
                            selectedSquare = if (p != Piece.NONE && p.pieceSide == board.sideToMove) {
                                if (sel == tapped) null else tapped
                            } else {
                                null
                            }
                        }
                    )

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Button(
                            onClick = {
                                boardFen = Board().fen
                                selectedSquare = null
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF334155)),
                            modifier = Modifier.weight(1f)
                        ) {
                            Text("Reset Board")
                        }
                        Button(
                            onClick = {
                                boardFen = "r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQK2R w KQkq - 4 5"
                                selectedSquare = null
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF1E293B)),
                            modifier = Modifier.weight(1f)
                        ) {
                            Text("Practice Setup")
                        }
                    }

                    Text(
                        text = "Highlighted Pro Candidate Moves",
                        color = Color.White,
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 14.sp
                    )

                    candidates.forEach { cand ->
                        val isBest = cand.rank == 1
                        Surface(
                            color = if (isBest) Color(0xFF1E3A8A) else Color(0xFF10172A),
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable {
                                    val board = Board().apply { loadFromFen(boardFen) }
                                    if (board.doMove(cand.move)) {
                                        boardFen = board.fen
                                        selectedSquare = null
                                    }
                                }
                        ) {
                            Row(
                                modifier = Modifier.padding(14.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column {
                                    Text(
                                        text = "${cand.rank}. ${cand.label}",
                                        color = Color.White,
                                        fontWeight = FontWeight.Bold,
                                        fontSize = 14.sp
                                    )
                                    Text(
                                        text = cand.reason,
                                        color = Color(0xFFCBD5E1),
                                        fontSize = 12.sp
                                    )
                                }
                                Text(
                                    text = formatEval(cand.scoreCp),
                                    color = if (isBest) Color(0xFF60A5FA) else Color(0xFFA78BFA),
                                    fontWeight = FontWeight.Bold,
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
                                "OpenCV initialized: ${if (openCvReady) "Ready" else "Unavailable"}",
                                color = Color(0xFFCBD5E1),
                                fontSize = 13.sp
                            )
                            Text(
                                "Screen mirroring: ${if (isCapturing) "Active" else "Stopped"}",
                                color = Color(0xFFCBD5E1),
                                fontSize = 13.sp
                            )
                            Text(
                                "Floating window: ${if (overlayShowing) "Open" else "Closed"}",
                                color = Color(0xFFCBD5E1),
                                fontSize = 13.sp
                            )
                            Spacer(modifier = Modifier.height(6.dp))
                            Text(
                                "Fair-play note: Use highlights and candidate move arrows for study, coaching, and post-game review. Automatic glyph recognition (K/Q/R/B/N/P) from external website screenshots requires bundling a trained TFLite piece classifier.",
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

@Composable
private fun InteractiveChessBoard(
    fen: String,
    candidates: List<CoachCandidate>,
    selectedSquare: Square?,
    onSquareTap: (Square) -> Unit
) {
    val board = remember(fen) { Board().apply { loadFromFen(fen) } }
    val top = candidates.firstOrNull()
    val second = candidates.getOrNull(1)

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .aspectRatio(1f)
            .clip(RoundedCornerShape(12.dp))
            .border(1.dp, Color(0xFF334155), RoundedCornerShape(12.dp))
    ) {
        Column(modifier = Modifier.fillMaxSize()) {
            for (row in 0 until 8) {
                Row(modifier = Modifier.weight(1f).fillMaxWidth()) {
                    for (col in 0 until 8) {
                        val fileChar = ('a' + col).uppercaseChar()
                        val rankNum = 8 - row
                        val sq = Square.valueOf("$fileChar$rankNum")
                        val isLight = (row + col) % 2 == 0
                        val piece = board.getPiece(sq)

                        val bgColor = when {
                            selectedSquare == sq -> Color(0xFFF59E0B)
                            top?.from == sq -> Color(0xFF2563EB)
                            top?.to == sq -> Color(0xFF7C3AED)
                            second?.from == sq -> Color(0xFF1D4ED8).copy(alpha = 0.72f)
                            second?.to == sq -> Color(0xFF6D28D9).copy(alpha = 0.72f)
                            isLight -> Color(0xFFD8E4F0)
                            else -> Color(0xFF4D7399)
                        }

                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .fillMaxSize()
                                .background(bgColor)
                                .clickable { onSquareTap(sq) },
                            contentAlignment = Alignment.Center
                        ) {
                            if (piece != Piece.NONE) {
                                Text(
                                    text = pieceGlyph(piece),
                                    fontSize = 26.sp,
                                    color = if (piece.pieceSide.name == "WHITE") Color(0xFFF8FAFC) else Color(0xFF0F172A)
                                )
                            }
                        }
                    }
                }
            }
        }

        // Pro-style directional move arrows
        Canvas(modifier = Modifier.fillMaxSize()) {
            val cellW = size.width / 8f
            val cellH = size.height / 8f

            fun centerOf(sq: Square): Offset {
                val c = sq.file.ordinal
                val r = 7 - sq.rank.ordinal
                return Offset((c + 0.5f) * cellW, (r + 0.5f) * cellH)
            }

            fun drawArrow(from: Square, to: Square, color: Color, stroke: Float) {
                val start = centerOf(from)
                val end = centerOf(to)
                val angle = atan2((end.y - start.y).toDouble(), (end.x - start.x).toDouble())
                val tipX = end.x - cos(angle).toFloat() * (cellW * 0.16f)
                val tipY = end.y - sin(angle).toFloat() * (cellH * 0.16f)
                val headLen = cellW * 0.34f
                val headAngle = Math.toRadians(28.0)

                drawLine(
                    color = color,
                    start = start,
                    end = Offset(tipX, tipY),
                    strokeWidth = stroke,
                    cap = StrokeCap.Round
                )

                val p1 = Offset(
                    tipX - headLen * cos(angle - headAngle).toFloat(),
                    tipY - headLen * sin(angle - headAngle).toFloat()
                )
                val p2 = Offset(
                    tipX - headLen * cos(angle + headAngle).toFloat(),
                    tipY - headLen * sin(angle + headAngle).toFloat()
                )
                val path = Path().apply {
                    moveTo(tipX, tipY)
                    lineTo(p1.x, p1.y)
                    lineTo(p2.x, p2.y)
                    close()
                }
                drawPath(path, color = color)
            }

            second?.let {
                drawArrow(it.from, it.to, Color(0xAA8B5CF6), stroke = cellW * 0.11f)
            }
            top?.let {
                drawArrow(it.from, it.to, Color(0xE63B82F6), stroke = cellW * 0.16f)
            }
        }
    }
}
