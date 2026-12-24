package com.smartchess.ai.vision

import android.graphics.Bitmap
import org.opencv.android.Utils
import org.opencv.core.Core
import org.opencv.core.Mat
import org.opencv.core.MatOfPoint
import org.opencv.core.MatOfPoint2f
import org.opencv.core.Rect
import org.opencv.core.Size
import org.opencv.imgproc.Imgproc
import kotlin.math.abs

data class SquareObservation(
    val rank: Int,
    val file: Int,
    val occupied: Boolean,
    val isWhitePiece: Boolean?,
    val confidence: Float
)

data class BoardDetectionOutput(
    val found: Boolean,
    val bounds: Rect?,
    val overallConfidence: Float,
    val uncertainCount: Int,
    val squares: List<SquareObservation>
)

class OpenCvBoardDetector {

    fun detectBoard(bitmap: Bitmap): BoardDetectionOutput {
        val rgba = Mat()
        val gray = Mat()
        val edges = Mat()
        val hierarchy = Mat()
        val contours = ArrayList<MatOfPoint>()
        var warped: Mat? = null

        try {
            Utils.bitmapToMat(bitmap, rgba)
            Imgproc.cvtColor(rgba, gray, Imgproc.COLOR_RGBA2GRAY)
            Imgproc.GaussianBlur(gray, gray, Size(5.0, 5.0), 0.0)
            Imgproc.Canny(gray, edges, 50.0, 150.0)

            Imgproc.findContours(
                edges,
                contours,
                hierarchy,
                Imgproc.RETR_EXTERNAL,
                Imgproc.CHAIN_APPROX_SIMPLE
            )

            val totalArea = gray.cols().toDouble() * gray.rows().toDouble()
            val minBoardArea = totalArea * 0.08
            val maxBoardArea = totalArea * 0.92
            var bestRect: Rect? = null
            var bestArea = 0.0

            for (contour in contours) {
                val pts = MatOfPoint2f(*contour.toArray())
                val approx = MatOfPoint2f()
                try {
                    val peri = Imgproc.arcLength(pts, true)
                    Imgproc.approxPolyDP(pts, approx, 0.02 * peri, true)
                    if (approx.total() == 4L) {
                        val r = Imgproc.boundingRect(contour)
                        val aspect = r.width.toDouble() / r.height.coerceAtLeast(1)
                        val area = r.width.toDouble() * r.height.toDouble()
                        if (aspect in 0.80..1.25 && area in minBoardArea..maxBoardArea && area > bestArea) {
                            bestArea = area
                            bestRect = r
                        }
                    }
                } finally {
                    pts.release()
                    approx.release()
                }
            }

            if (bestRect == null) {
                return BoardDetectionOutput(false, null, 0f, 64, emptyList())
            }

            val safeX = bestRect.x.coerceIn(0, (gray.cols() - 1).coerceAtLeast(0))
            val safeY = bestRect.y.coerceIn(0, (gray.rows() - 1).coerceAtLeast(0))
            val safeW = bestRect.width.coerceIn(1, gray.cols() - safeX)
            val safeH = bestRect.height.coerceIn(1, gray.rows() - safeY)
            val clampedRect = Rect(safeX, safeY, safeW, safeH)

            warped = Mat(gray, clampedRect)
            val cellW = (warped.cols() / 8).coerceAtLeast(1)
            val cellH = (warped.rows() / 8).coerceAtLeast(1)
            val squares = ArrayList<SquareObservation>(64)
            var uncertain = 0
            var confSum = 0f

            for (r in 0 until 8) {
                for (c in 0 until 8) {
                    val x = c * cellW
                    val y = r * cellH
                    if (x + cellW > warped.cols() || y + cellH > warped.rows()) continue
                    val roi = Rect(x, y, cellW, cellH)
                    val cell = Mat(warped, roi)
                    val cellEdges = Mat()
                    try {
                        Imgproc.Canny(cell, cellEdges, 40.0, 120.0)
                        val density = Core.countNonZero(cellEdges).toFloat() / (cellW * cellH).coerceAtLeast(1)
                        val mean = Core.mean(cell).`val`[0]
                        val occupied = density > 0.08f
                        val conf = if (occupied) {
                            (0.65f + density).coerceAtMost(0.96f)
                        } else {
                            (0.90f - density).coerceAtLeast(0.55f)
                        }
                        if (abs(density - 0.08f) < 0.015f) uncertain++
                        confSum += conf
                        squares.add(
                            SquareObservation(
                                rank = 8 - r,
                                file = c,
                                occupied = occupied,
                                isWhitePiece = if (occupied) mean > 135.0 else null,
                                confidence = conf
                            )
                        )
                    } finally {
                        cell.release()
                        cellEdges.release()
                    }
                }
            }

            return BoardDetectionOutput(
                found = true,
                bounds = clampedRect,
                overallConfidence = if (squares.isNotEmpty()) confSum / squares.size else 0f,
                uncertainCount = uncertain,
                squares = squares
            )
        } finally {
            warped?.release()
            contours.forEach { it.release() }
            hierarchy.release()
            edges.release()
            gray.release()
            rgba.release()
        }
    }
}
