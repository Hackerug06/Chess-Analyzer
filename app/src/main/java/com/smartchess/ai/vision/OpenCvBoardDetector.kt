package com.smartchess.ai.vision

import android.graphics.Bitmap
import org.opencv.android.Utils
import org.opencv.core.Core
import org.opencv.core.CvType
import org.opencv.core.Mat
import org.opencv.core.MatOfPoint
import org.opencv.core.MatOfPoint2f
import org.opencv.core.Rect
import org.opencv.core.Size
import org.opencv.imgproc.Imgproc
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

data class SquareObservation(
    val rank: Int,     // 1..8 (8 is top row)
    val file: Int,     // 0..7 (0 is left col / 'a')
    val occupied: Boolean,
    val isWhitePiece: Boolean?,
    val confidence: Float,
    val centerEdgeDensity: Float = 0f
)

data class BoardDetectionOutput(
    val found: Boolean,
    val bounds: Rect?,
    val overallConfidence: Float,
    val uncertainCount: Int,
    val squares: List<SquareObservation>,
    val method: String = "none"
)

/**
 * Multi-strategy on-device OpenCV chessboard detector designed for real Android
 * chess apps (Chess.com, Lichess, browser boards, full-width edge-to-edge layouts).
 *
 * Strategy 1: Edge-to-edge Sobel horizontal/vertical grid scan + 8x8 checkerboard
 *             alternating polarity verifier (works even when the board touches screen edges
 *             and has NO closed outer border contour).
 * Strategy 2: Relaxed contour quad detector validated by the same 8x8 checkerboard
 *             verifier so non-board dialogs/buttons are rejected.
 */
class OpenCvBoardDetector {

    fun detectBoard(bitmap: Bitmap): BoardDetectionOutput {
        val rgba = Mat()
        val gray = Mat()
        val smooth = Mat()
        try {
            Utils.bitmapToMat(bitmap, rgba)
            Imgproc.cvtColor(rgba, gray, Imgproc.COLOR_RGBA2GRAY)
            Imgproc.GaussianBlur(gray, smooth, Size(3.0, 3.0), 0.0)

            val w = smooth.cols()
            val h = smooth.rows()
            if (w < 120 || h < 120) {
                return BoardDetectionOutput(false, null, 0f, 64, emptyList())
            }

            // Copy grayscale values once for ultra-fast checkerboard scoring
            val grayBytes = ByteArray(w * h)
            smooth.get(0, 0, grayBytes)

            // Strategy 1: Sobel horizontal & vertical grid band scan (handles edge-to-edge mobile boards!)
            var bestRect: Rect? = null
            var bestScore = 0.0
            var bestMethod = "none"

            val sobelCandidate = findByGridScan(smooth, grayBytes, w, h)
            if (sobelCandidate != null && sobelCandidate.second > bestScore) {
                bestRect = sobelCandidate.first
                bestScore = sobelCandidate.second
                bestMethod = "sobel-grid"
            }

            // Strategy 2: Contour quad scan (handles framed/floating/inset boards)
            val contourCandidate = findByContours(smooth, grayBytes, w, h)
            if (contourCandidate != null && contourCandidate.second > bestScore) {
                bestRect = contourCandidate.first
                bestScore = contourCandidate.second
                bestMethod = "contour-quad"
            }

            // Strategy 3: Sliding square window sweep fallback for low-contrast themes
            if (bestRect == null || bestScore < 0.34) {
                val sweepCandidate = findByVerticalWindowSweep(grayBytes, w, h)
                if (sweepCandidate != null && sweepCandidate.second > bestScore) {
                    bestRect = sweepCandidate.first
                    bestScore = sweepCandidate.second
                    bestMethod = "checker-sweep"
                }
            }

            if (bestRect == null || bestScore < 0.28) {
                return BoardDetectionOutput(false, null, 0f, 64, emptyList())
            }

            val clamped = Rect(
                bestRect.x.coerceIn(0, w - 8),
                bestRect.y.coerceIn(0, h - 8),
                bestRect.width.coerceIn(8, w - bestRect.x.coerceIn(0, w - 8)),
                bestRect.height.coerceIn(8, h - bestRect.y.coerceIn(0, h - 8))
            )

            return classifySquares(smooth, grayBytes, w, clamped, bestScore.toFloat(), bestMethod)
        } finally {
            smooth.release()
            gray.release()
            rgba.release()
        }
    }

    /**
     * Computes absolute horizontal & vertical Sobel energy projections to detect
     * the dominant square region containing regular 8x8 grid transitions.
     */
    private fun findByGridScan(
        gray: Mat,
        grayBytes: ByteArray,
        w: Int,
        h: Int
    ): Pair<Rect, Double>? {
        val gradY = Mat()
        val absGradY = Mat()
        try {
            Imgproc.Sobel(gray, gradY, CvType.CV_16S, 0, 1, 3)
            Core.convertScaleAbs(gradY, absGradY)
            val edgeBytes = ByteArray(w * h)
            absGradY.get(0, 0, edgeBytes)

            // Horizontal edge energy per row across the middle 85% width (avoids rounded screen corners)
            val xStart = (w * 0.06f).toInt()
            val xEnd = (w * 0.94f).toInt()
            val rowSpan = (xEnd - xStart).coerceAtLeast(1)
            val rowEnergy = FloatArray(h)
            for (y in 0 until h) {
                var sum = 0
                val offset = y * w
                for (x in xStart until xEnd step 2) {
                    sum += edgeBytes[offset + x].toInt() and 0xFF
                }
                rowEnergy[y] = sum.toFloat() / (rowSpan / 2f).coerceAtLeast(1f)
            }

            // Typical portrait mobile board spans ~80%–100% of screen width; also test 55%–98%
            val sizes = listOf(
                (min(w, h) * 0.98f).toInt(),
                (min(w, h) * 0.92f).toInt(),
                (min(w, h) * 0.84f).toInt(),
                (min(w, h) * 0.72f).toInt(),
                (min(w, h) * 0.58f).toInt()
            ).filter { it >= 120 }

            var bestRect: Rect? = null
            var bestScore = 0.0

            // Compute prefix sum for fast range energy queries
            val prefix = FloatArray(h + 1)
            for (y in 0 until h) prefix[y + 1] = prefix[y] + rowEnergy[y]

            for (size in sizes) {
                val maxX = (w - size).coerceAtLeast(0)
                val xPositions = if (maxX <= 12) {
                    listOf(maxX / 2)
                } else {
                    listOf(0, maxX / 4, maxX / 2, (maxX * 3) / 4, maxX)
                }
                val yStep = max(6, size / 28)
                val maxY = (h - size).coerceAtLeast(0)

                // Track top vertical positions by horizontal-grid energy
                val topY = ArrayList<Pair<Int, Float>>()
                var y = 0
                while (y <= maxY) {
                    val rangeMean = (prefix[y + size] - prefix[y]) / size.toFloat()
                    // Bonus if energy peaks near 1/8 multiples
                    var peakBonus = 0f
                    val step = size / 8f
                    for (k in 1 until 8) {
                        val py = (y + k * step).toInt().coerceIn(2, h - 3)
                        val local = (rowEnergy[py - 1] + rowEnergy[py] + rowEnergy[py + 1]) / 3f
                        peakBonus += local
                    }
                    topY.add(y to (rangeMean * 0.4f + (peakBonus / 7f) * 0.6f))
                    y += yStep
                }

                val candidateYs = topY.sortedByDescending { it.second }.take(8).map { it.first }
                for (cy in candidateYs) {
                    for (cx in xPositions) {
                        val r = Rect(cx, cy, size, size)
                        val checkScore = checkerboardScore(grayBytes, w, h, r)
                        if (checkScore > bestScore) {
                            bestScore = checkScore
                            bestRect = r
                        }
                    }
                }
            }

            return if (bestRect != null) bestRect to bestScore else null
        } finally {
            absGradY.release()
            gradY.release()
        }
    }

    private fun findByContours(
        gray: Mat,
        grayBytes: ByteArray,
        w: Int,
        h: Int
    ): Pair<Rect, Double>? {
        val edges = Mat()
        val hierarchy = Mat()
        val contours = ArrayList<MatOfPoint>()
        try {
            Imgproc.Canny(gray, edges, 35.0, 115.0)
            Imgproc.findContours(
                edges,
                contours,
                hierarchy,
                Imgproc.RETR_LIST,
                Imgproc.CHAIN_APPROX_SIMPLE
            )

            val totalArea = w.toDouble() * h.toDouble()
            val minArea = totalArea * 0.08
            val maxArea = totalArea * 0.96
            var bestRect: Rect? = null
            var bestScore = 0.0

            for (contour in contours) {
                val pts = MatOfPoint2f(*contour.toArray())
                val approx = MatOfPoint2f()
                try {
                    val peri = Imgproc.arcLength(pts, true)
                    Imgproc.approxPolyDP(pts, approx, 0.03 * peri, true)
                    if (approx.total() in 4L..6L) {
                        val r = Imgproc.boundingRect(contour)
                        val aspect = r.width.toDouble() / r.height.coerceAtLeast(1)
                        val area = r.width.toDouble() * r.height.toDouble()
                        if (aspect in 0.78..1.28 && area in minArea..maxArea) {
                            // Normalize to square if slightly tall/wide
                            val sqSize = min(r.width, r.height)
                            val cx = r.x + (r.width - sqSize) / 2
                            val cy = r.y + (r.height - sqSize) / 2
                            val sqRect = Rect(
                                cx.coerceIn(0, w - 8),
                                cy.coerceIn(0, h - 8),
                                sqSize.coerceIn(8, w - cx.coerceIn(0, w - 8)),
                                sqSize.coerceIn(8, h - cy.coerceIn(0, h - 8))
                            )
                            val sc = checkerboardScore(grayBytes, w, h, sqRect)
                            if (sc > bestScore) {
                                bestScore = sc
                                bestRect = sqRect
                            }
                        }
                    }
                } finally {
                    pts.release()
                    approx.release()
                }
            }

            return if (bestRect != null) bestRect to bestScore else null
        } finally {
            contours.forEach { it.release() }
            hierarchy.release()
            edges.release()
        }
    }

    /**
     * Sweeps candidate full-width squares vertically across the screen using pure
     * alternating 8x8 checkerboard polarity correlation. Extremely reliable for
     * flat low-contrast boards (Lichess, Chess.com dark/wood/blue themes).
     */
    private fun findByVerticalWindowSweep(
        grayBytes: ByteArray,
        w: Int,
        h: Int
    ): Pair<Rect, Double>? {
        val sizes = listOf(
            (min(w, h) * 0.99f).toInt(),
            (min(w, h) * 0.94f).toInt(),
            (min(w, h) * 0.88f).toInt()
        ).filter { it >= 120 }

        var bestRect: Rect? = null
        var bestScore = 0.0
        for (size in sizes) {
            val cx = ((w - size) / 2).coerceAtLeast(0)
            val maxY = (h - size).coerceAtLeast(0)
            val step = max(8, size / 20)
            var y = 0
            while (y <= maxY) {
                val r = Rect(cx, y, size, size)
                val sc = checkerboardScore(grayBytes, w, h, r)
                if (sc > bestScore) {
                    bestScore = sc
                    bestRect = r
                }
                y += step
            }
        }
        return if (bestRect != null) bestRect to bestScore else null
    }

    /**
     * Samples the corners of every cell (where pieces rarely occlude the square color)
     * and checks whether light/dark squares alternate consistently like an 8x8 chessboard.
     * Returns 0.0 (not a chessboard) .. 1.0 (textbook checkerboard).
     */
    private fun checkerboardScore(
        grayBytes: ByteArray,
        w: Int,
        h: Int,
        rect: Rect
    ): Double {
        val cellW = rect.width / 8.0
        val cellH = rect.height / 8.0
        if (cellW < 8.0 || cellH < 8.0) return 0.0

        val parity0 = DoubleArray(32)
        val parity1 = DoubleArray(32)
        var i0 = 0
        var i1 = 0

        val cellLuma = Array(8) { DoubleArray(8) }
        for (r in 0 until 8) {
            for (c in 0 until 8) {
                // Sample 4 corners of the square (avoid piece center!)
                val x0 = (rect.x + (c + 0.14) * cellW).toInt().coerceIn(0, w - 1)
                val x1 = (rect.x + (c + 0.86) * cellW).toInt().coerceIn(0, w - 1)
                val y0 = (rect.y + (r + 0.14) * cellH).toInt().coerceIn(0, h - 1)
                val y1 = (rect.y + (r + 0.86) * cellH).toInt().coerceIn(0, h - 1)
                val s = (
                    (grayBytes[y0 * w + x0].toInt() and 0xFF) +
                    (grayBytes[y0 * w + x1].toInt() and 0xFF) +
                    (grayBytes[y1 * w + x0].toInt() and 0xFF) +
                    (grayBytes[y1 * w + x1].toInt() and 0xFF)
                ) / 4.0
                cellLuma[r][c] = s
                if ((r + c) % 2 == 0) parity0[i0++] = s else parity1[i1++] = s
            }
        }

        val mean0 = parity0.average()
        val mean1 = parity1.average()
        val contrast = abs(mean0 - mean1)
        if (contrast < 14.0) return 0.0

        // Count adjacent pairs that flip polarity correctly (out of 112 horizontal + vertical adjacencies)
        var correctTransitions = 0
        var totalTransitions = 0
        val p0Lighter = mean0 > mean1
        val mid = (mean0 + mean1) * 0.5

        for (r in 0 until 8) {
            for (c in 0 until 8) {
                if (c < 7) {
                    val diff = abs(cellLuma[r][c] - cellLuma[r][c + 1])
                    val expectedLight = ((r + c) % 2 == 0) == p0Lighter
                    val actualLight = cellLuma[r][c] > mid
                    val neighborActualLight = cellLuma[r][c + 1] > mid
                    if (diff > contrast * 0.35 && actualLight == expectedLight && neighborActualLight != expectedLight) {
                        correctTransitions++
                    }
                    totalTransitions++
                }
                if (r < 7) {
                    val diff = abs(cellLuma[r][c] - cellLuma[r + 1][c])
                    val expectedLight = ((r + c) % 2 == 0) == p0Lighter
                    val actualLight = cellLuma[r][c] > mid
                    val neighborActualLight = cellLuma[r + 1][c] > mid
                    if (diff > contrast * 0.35 && actualLight == expectedLight && neighborActualLight != expectedLight) {
                        correctTransitions++
                    }
                    totalTransitions++
                }
            }
        }

        val consistency = correctTransitions.toDouble() / totalTransitions.coerceAtLeast(1)
        val contrastBonus = (contrast / 70.0).coerceIn(0.0, 1.0)
        return (consistency * 0.80 + contrastBonus * 0.20).coerceIn(0.0, 1.0)
    }

    private fun classifySquares(
        gray: Mat,
        grayBytes: ByteArray,
        imgW: Int,
        boardRect: Rect,
        boardScore: Float,
        method: String
    ): BoardDetectionOutput {
        val warped = Mat(gray, boardRect)
        try {
            val cellW = (warped.cols() / 8).coerceAtLeast(4)
            val cellH = (warped.rows() / 8).coerceAtLeast(4)

            // Calibrate true light & dark background luminance from board corner samples
            val lightSamples = ArrayList<Double>()
            val darkSamples = ArrayList<Double>()
            for (r in 0 until 8) {
                for (c in 0 until 8) {
                    val x = (boardRect.x + (c + 0.14) * cellW).toInt().coerceIn(0, imgW - 1)
                    val y = (boardRect.y + (r + 0.14) * cellH).toInt().coerceIn(0, gray.rows() - 1)
                    val v = (grayBytes[y * imgW + x].toInt() and 0xFF).toDouble()
                    if ((r + c) % 2 == 0) lightSamples.add(v) else darkSamples.add(v)
                }
            }
            val bgEven = lightSamples.sorted().let { it[it.size / 2] }
            val bgOdd = darkSamples.sorted().let { it[it.size / 2] }

            val squares = ArrayList<SquareObservation>(64)
            var uncertain = 0
            var confSum = 0f

            for (r in 0 until 8) {
                for (c in 0 until 8) {
                    val padX = (cellW * 0.18).toInt().coerceAtLeast(1)
                    val padY = (cellH * 0.18).toInt().coerceAtLeast(1)
                    val sx = (c * cellW + padX).coerceIn(0, warped.cols() - 2)
                    val sy = (r * cellH + padY).coerceIn(0, warped.rows() - 2)
                    val sw = (cellW - padX * 2).coerceIn(2, warped.cols() - sx)
                    val sh = (cellH - padY * 2).coerceIn(2, warped.rows() - sy)

                    val cell = Mat(warped, Rect(sx, sy, sw, sh))
                    val cellEdges = Mat()
                    try {
                        Imgproc.Canny(cell, cellEdges, 35.0, 110.0)
                        val density = Core.countNonZero(cellEdges).toFloat() / (sw * sh).coerceAtLeast(1)
                        val mean = Core.mean(cell).`val`[0]
                        val bg = if ((r + c) % 2 == 0) bgEven else bgOdd
                        val bgDiff = abs(mean - bg)

                        val occupied = density > 0.055f || bgDiff > 24.0
                        val conf = if (occupied) {
                            (0.62f + density * 1.4f).coerceAtMost(0.97f)
                        } else {
                            (0.92f - density * 1.2f).coerceAtLeast(0.55f)
                        }

                        // Relative brightness vs background reveals White vs Black piece reliably across ALL themes!
                        val isWhite = if (occupied) {
                            val delta = mean - bg
                            if (abs(delta) > 8.0) delta > 0.0 else mean > (bgEven + bgOdd) * 0.5
                        } else null

                        if (abs(density - 0.055f) < 0.012f && bgDiff < 28.0) uncertain++
                        confSum += conf
                        squares.add(
                            SquareObservation(
                                rank = 8 - r,
                                file = c,
                                occupied = occupied,
                                isWhitePiece = isWhite,
                                confidence = conf,
                                centerEdgeDensity = density
                            )
                        )
                    } finally {
                        cell.release()
                        cellEdges.release()
                    }
                }
            }

            val combinedConf = ((boardScore * 0.65f) + (if (squares.isNotEmpty()) (confSum / squares.size) * 0.35f else 0f))
                .coerceIn(0f, 0.99f)
            return BoardDetectionOutput(
                found = true,
                bounds = boardRect,
                overallConfidence = combinedConf,
                uncertainCount = uncertain,
                squares = squares,
                method = method
            )
        } finally {
            warped.release()
        }
    }
}
