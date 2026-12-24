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
        Utils.bitmapToMat(bitmap, rgba)

        val gray = Mat()
        Imgproc.cvtColor(rgba, gray, Imgproc.COLOR_RGBA2GRAY)
        Imgproc.GaussianBlur(gray, gray, Size(5.0, 5.0), 0.0)

        val edges = Mat()
        Imgproc.Canny(gray, edges, 50.0, 150.0)

        val contours = ArrayList<MatOfPoint>()
        val hierarchy = Mat()
        Imgproc.findContours(
            edges,
            contours,
            hierarchy,
            Imgproc.RETR_EXTERNAL,
            Imgproc.CHAIN_APPROX_SIMPLE
        )

        var bestRect: Rect? = null
        var bestArea = 0.0

        for (contour in contours) {
            val pts = MatOfPoint2f(*contour.toArray())
            val peri = Imgproc.arcLength(pts, true)
            val approx = MatOfPoint2f()
            Imgproc.approxPolyDP(pts, approx, 0.02 * peri, true)
            if (approx.total() == 4L) {
                val r = Imgproc.boundingRect(contour)
                val aspect = r.width.toDouble() / r.height.coerceAtLeast(1)
                val area = r.width.toDouble() * r.height.toDouble()
                if (aspect in 0.80..1.25 && area > bestArea) {
                    bestArea = area
                    bestRect = r
                }
            }
        }

        if (bestRect == null) {
            return BoardDetectionOutput(false, null, 0f, 64, emptyList())
        }

        val warped = Mat(gray, bestRect)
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
            }
        }

        return BoardDetectionOutput(
            found = true,
            bounds = bestRect,
            overallConfidence = if (squares.isNotEmpty()) confSum / squares.size else 0f,
            uncertainCount = uncertain,
            squares = squares
        )
    }
}
