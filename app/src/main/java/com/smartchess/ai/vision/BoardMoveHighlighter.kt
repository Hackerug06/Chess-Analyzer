package com.smartchess.ai.vision

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin

data class MoveArrow(
    val fromFile: Int,
    val fromRank: Int, // 1..8
    val toFile: Int,
    val toRank: Int,   // 1..8
    val label: String,
    val isPrimary: Boolean
)

/**
 * Tracks board occupancy across mirrored frames and draws clean pro-style
 * grid, piece, last-move, and candidate move highlights directly onto the
 * mirrored screen bitmap.
 *
 * Note: Because arbitrary external chess apps render custom piece sprites,
 * this highlighter combines detected occupancy, side-color contrast, center
 * control geometry, and capture-line targets. Plugging a trained TFLite
 * piece-glyph classifier into this layer unlocks exact K/Q/R/B/N/P Stockfish FEN.
 */
class BoardMoveHighlighter {

    private var previousOccupancy: Map<Int, Boolean?>? = null
    private var lastMovePair: Pair<Int, Int>? = null
    private var cachedArrows: List<MoveArrow> = emptyList()

    fun reset() {
        previousOccupancy = null
        lastMovePair = null
        cachedArrows = emptyList()
    }

    fun getSuggestedArrows(): List<MoveArrow> = cachedArrows

    fun annotate(source: Bitmap, detection: BoardDetectionOutput?, showHighlights: Boolean): Bitmap {
        if (!showHighlights || detection == null || !detection.found || detection.bounds == null) {
            return source
        }

        val currentOcc = HashMap<Int, Boolean?>(64)
        for (sq in detection.squares) {
            if (sq.occupied) {
                currentOcc[sqKey(sq.file, sq.rank)] = sq.isWhitePiece
            }
        }

        // Detect live frame-to-frame move (vacated square -> newly occupied/replaced square)
        val prev = previousOccupancy
        if (prev != null) {
            val vacated = prev.keys.filter { !currentOcc.containsKey(it) }
            val arrived = currentOcc.keys.filter { !prev.containsKey(it) || prev[it] != currentOcc[it] }
            if (vacated.size == 1 && arrived.size == 1) {
                lastMovePair = vacated.first() to arrived.first()
            } else if (vacated.size == 2 && arrived.size == 2) {
                // Likely castling — highlight king's move
                lastMovePair = vacated.first() to arrived.first()
            }
        }
        if (currentOcc.size >= 2) {
            previousOccupancy = currentOcc
        }

        // Compute top 2 visual tactical candidate highlights directly on the detected board
        cachedArrows = computeVisualSuggestions(detection)

        val out = source.copy(Bitmap.Config.ARGB_8888, true)
        val canvas = Canvas(out)
        val b = detection.bounds

        val left = b.x.toFloat()
        val top = b.y.toFloat()
        val right = (b.x + b.width).toFloat()
        val bottom = (b.y + b.height).toFloat()
        val cellW = b.width / 8f
        val cellH = b.height / 8f

        // 1. Crisp outer detection frame
        val borderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#3B82F6")
            style = Paint.Style.STROKE
            strokeWidth = maxOf(4f, cellW * 0.06f)
        }
        canvas.drawRect(left, top, right, bottom, borderPaint)

        // 2. Subtle 8x8 violet grid
        val gridPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.argb(120, 139, 92, 246)
            style = Paint.Style.STROKE
            strokeWidth = 2f
        }
        for (i in 1 until 8) {
            canvas.drawLine(left + i * cellW, top, left + i * cellW, bottom, gridPaint)
            canvas.drawLine(left, top + i * cellH, right, top + i * cellH, gridPaint)
        }

        // 3. Last detected move highlight (amber tint)
        lastMovePair?.let { (fromKey, toKey) ->
            val lastPaint = Paint().apply {
                color = Color.argb(95, 245, 158, 11)
                style = Paint.Style.FILL
            }
            for (k in listOf(fromKey, toKey)) {
                val f = k % 8
                val r = k / 8
                val sx = left + f * cellW
                val sy = top + (8 - r) * cellH
                canvas.drawRect(sx + 1f, sy + 1f, sx + cellW - 1f, sy + cellH - 1f, lastPaint)
            }
        }

        // 4. Occupied piece ring markers (white vs blue)
        val whiteDot = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.argb(175, 248, 250, 252)
            style = Paint.Style.STROKE
            strokeWidth = maxOf(2f, cellW * 0.04f)
        }
        val blackDot = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.argb(185, 59, 130, 246)
            style = Paint.Style.STROKE
            strokeWidth = maxOf(2f, cellW * 0.04f)
        }
        for (sq in detection.squares) {
            if (!sq.occupied) continue
            val sx = left + sq.file * cellW
            val sy = top + (8 - sq.rank) * cellH
            val p = if (sq.isWhitePiece == true) whiteDot else blackDot
            canvas.drawCircle(sx + cellW / 2f, sy + cellH / 2f, cellW * 0.34f, p)
        }

        // 5. Highlight source/target squares & draw directional pro-style move arrows
        for (arrow in cachedArrows.reversed()) {
            val fromX = left + arrow.fromFile * cellW
            val fromY = top + (8 - arrow.fromRank) * cellH
            val toX = left + arrow.toFile * cellW
            val toY = top + (8 - arrow.toRank) * cellH

            val srcFill = Paint().apply {
                color = if (arrow.isPrimary) Color.argb(95, 37, 99, 235) else Color.argb(65, 139, 92, 246)
                style = Paint.Style.FILL
            }
            val dstFill = Paint().apply {
                color = if (arrow.isPrimary) Color.argb(110, 16, 185, 129) else Color.argb(75, 124, 58, 237)
                style = Paint.Style.FILL
            }
            canvas.drawRect(fromX + 2f, fromY + 2f, fromX + cellW - 2f, fromY + cellH - 2f, srcFill)
            canvas.drawRect(toX + 2f, toY + 2f, toX + cellW - 2f, toY + cellH - 2f, dstFill)

            drawArrow(
                canvas = canvas,
                startX = fromX + cellW / 2f,
                startY = fromY + cellH / 2f,
                endX = toX + cellW / 2f,
                endY = toY + cellH / 2f,
                color = if (arrow.isPrimary) Color.argb(235, 16, 185, 129) else Color.argb(190, 139, 92, 246),
                strokeWidth = if (arrow.isPrimary) maxOf(6f, cellW * 0.14f) else maxOf(4f, cellW * 0.09f),
                headLen = cellW * 0.34f
            )
        }

        return out
    }

    private fun computeVisualSuggestions(detection: BoardDetectionOutput): List<MoveArrow> {
        val byCoord = HashMap<Int, SquareObservation>(64)
        val whitePieces = ArrayList<SquareObservation>()
        val blackPieces = ArrayList<SquareObservation>()

        for (sq in detection.squares) {
            byCoord[sqKey(sq.file, sq.rank)] = sq
            if (sq.occupied) {
                if (sq.isWhitePiece == true) whitePieces.add(sq) else blackPieces.add(sq)
            }
        }

        if (whitePieces.isEmpty() && blackPieces.isEmpty()) return emptyList()
        val moverPieces = if (whitePieces.isNotEmpty()) whitePieces else blackPieces

        val scored = ArrayList<Pair<MoveArrow, Int>>()
        val centerTargets = setOf(sqKey(3, 4), sqKey(4, 4), sqKey(3, 5), sqKey(4, 5))

        for (src in moverPieces) {
            // Evaluate natural forward & central development targets (ranks advancing upward from bottom)
            val candidateOffsets = listOf(
                0 to 2, 0 to 1,
                -1 to 1, 1 to 1,
                -1 to 2, 1 to 2,
                -2 to 1, 2 to 1
            )
            for ((df, dr) in candidateOffsets) {
                val nf = src.file + df
                val nr = src.rank + dr
                if (nf !in 0..7 || nr !in 1..8) continue
                val dst = byCoord[sqKey(nf, nr)] ?: continue
                // Skip squares occupied by same color
                if (dst.occupied && dst.isWhitePiece == src.isWhitePiece) continue

                var score = 0
                val isCapture = dst.occupied && dst.isWhitePiece != src.isWhitePiece
                if (isCapture) score += 75
                if (sqKey(nf, nr) in centerTargets) score += 55
                if (src.rank == 2 && df == 0 && dr == 2 && !dst.occupied) score += 35
                if (src.rank == 1 && abs(df) == 1 && dr == 2 && !dst.occupied) score += 38
                if (nr in 3..6) score += 12
                // Slight preference for advancing central files (c..f)
                if (nf in 2..5) score += 10

                if (score >= 40) {
                    val label = "${coordName(src.file, src.rank)}→${coordName(nf, nr)}"
                    scored.add(MoveArrow(src.file, src.rank, nf, nr, label, false) to score)
                }
            }
        }

        val picked = ArrayList<MoveArrow>()
        val usedSources = HashSet<Int>()
        for ((arrow, _) in scored.sortedByDescending { it.second }) {
            val sk = sqKey(arrow.fromFile, arrow.fromRank)
            if (usedSources.contains(sk)) continue
            usedSources.add(sk)
            picked.add(arrow.copy(isPrimary = picked.isEmpty()))
            if (picked.size == 2) break
        }
        return picked
    }

    private fun drawArrow(
        canvas: Canvas,
        startX: Float,
        startY: Float,
        endX: Float,
        endY: Float,
        color: Int,
        strokeWidth: Float,
        headLen: Float
    ) {
        val angle = atan2((endY - startY).toDouble(), (endX - startX).toDouble())
        val tipX = endX - cos(angle).toFloat() * (headLen * 0.45f)
        val tipY = endY - sin(angle).toFloat() * (headLen * 0.45f)

        val linePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            this.color = color
            style = Paint.Style.STROKE
            this.strokeWidth = strokeWidth
            strokeCap = Paint.Cap.ROUND
        }
        canvas.drawLine(startX, startY, tipX, tipY, linePaint)

        val headAngle = Math.toRadians(28.0)
        val p1x = endX - headLen * cos(angle - headAngle).toFloat()
        val p1y = endY - headLen * sin(angle - headAngle).toFloat()
        val p2x = endX - headLen * cos(angle + headAngle).toFloat()
        val p2y = endY - headLen * sin(angle + headAngle).toFloat()

        val headPath = Path().apply {
            moveTo(endX, endY)
            lineTo(p1x, p1y)
            lineTo(p2x, p2y)
            close()
        }
        val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            this.color = color
            style = Paint.Style.FILL
        }
        canvas.drawPath(headPath, fillPaint)
    }

    private fun sqKey(file: Int, rank: Int): Int = rank * 8 + file

    private fun coordName(file: Int, rank: Int): String {
        val f = ('a' + file)
        return "$f$rank"
    }
}
