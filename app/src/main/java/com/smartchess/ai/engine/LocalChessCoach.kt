package com.smartchess.ai.engine

import com.github.bhlangonijr.chesslib.Board
import com.github.bhlangonijr.chesslib.move.Move
import com.github.bhlangonijr.chesslib.Piece
import com.github.bhlangonijr.chesslib.PieceType
import com.github.bhlangonijr.chesslib.Side
import com.github.bhlangonijr.chesslib.Square

data class CoachCandidate(
    val rank: Int,
    val from: Square,
    val to: Square,
    val move: Move,
    val label: String,
    val scoreCp: Int,
    val reason: String
)

/**
 * Guaranteed-legal local tactical chess evaluator built on chesslib.
 * Runs fully on-device without requiring an external Stockfish binary.
 */
object LocalChessCoach {

    private val CENTER = setOf(Square.D4, Square.E4, Square.D5, Square.E5)
    private val EXTENDED_CENTER = setOf(
        Square.C3, Square.D3, Square.E3, Square.F3,
        Square.C4, Square.F4, Square.C5, Square.F5,
        Square.C6, Square.D6, Square.E6, Square.F6
    )

    private fun pieceValue(type: PieceType?): Int = when (type) {
        PieceType.PAWN -> 100
        PieceType.KNIGHT -> 320
        PieceType.BISHOP -> 335
        PieceType.ROOK -> 500
        PieceType.QUEEN -> 900
        else -> 0
    }

    private fun evaluateWhite(board: Board): Int {
        if (board.isMated) {
            return if (board.sideToMove == Side.WHITE) -10000 else 10000
        }
        if (board.isStaleMate || board.isDraw) return 0

        var score = 0
        for (sq in Square.values()) {
            if (sq == Square.NONE) continue
            val p = board.getPiece(sq)
            if (p == Piece.NONE) continue
            val sign = if (p.pieceSide == Side.WHITE) 1 else -1
            var value = pieceValue(p.pieceType)

            if (sq in CENTER) {
                value += when (p.pieceType) {
                    PieceType.PAWN -> 26
                    PieceType.KNIGHT, PieceType.BISHOP -> 22
                    else -> 8
                }
            } else if (sq in EXTENDED_CENTER) {
                value += 8
            }

            if (p.pieceType == PieceType.PAWN) {
                val r = sq.rank.ordinal
                value += if (p.pieceSide == Side.WHITE) r * 6 else (7 - r) * 6
            }
            if (p.pieceType == PieceType.KING) {
                if (p.pieceSide == Side.WHITE && (sq == Square.G1 || sq == Square.C1)) value += 36
                if (p.pieceSide == Side.BLACK && (sq == Square.G8 || sq == Square.C8)) value += 36
            }
            score += sign * value
        }
        return score
    }

    private fun negamax(board: Board, depth: Int, alphaInit: Int, beta: Int): Int {
        if (board.isMated) return -10000 + (2 - depth)
        if (board.isStaleMate || board.isDraw) return 0
        if (depth <= 0) {
            val w = evaluateWhite(board)
            return if (board.sideToMove == Side.WHITE) w else -w
        }

        var alpha = alphaInit
        var best = -20000
        val moves = board.legalMoves()
        val ordered = moves.sortedByDescending { m ->
            val cap = board.getPiece(m.to)
            (if (cap != Piece.NONE) pieceValue(cap.pieceType) * 10 else 0) +
                (if (m.to in CENTER) 40 else 0)
        }

        for (m in ordered.take(18)) {
            if (!board.doMove(m)) continue
            val sc = -negamax(board, depth - 1, -beta, -alpha)
            board.undoMove()
            if (sc > best) best = sc
            if (best > alpha) alpha = best
            if (alpha >= beta) break
        }
        return if (best == -20000) 0 else best
    }

    fun recommendMoves(fen: String, count: Int = 3): List<CoachCandidate> {
        val board = Board()
        runCatching { board.loadFromFen(fen) }.onFailure { return emptyList() }
        val legal = board.legalMoves()
        if (legal.isEmpty()) return emptyList()

        val side = board.sideToMove
        val scored = ArrayList<Triple<Move, Int, String>>()

        for (m in legal) {
            val captured = board.getPiece(m.to)
            val moving = board.getPiece(m.from)
            val isCapture = captured != Piece.NONE
            val isCastle = moving.pieceType == PieceType.KING &&
                (kotlin.math.abs(m.from.file.ordinal - m.to.file.ordinal) == 2)

            if (!board.doMove(m)) continue
            val isMate = board.isMated
            val isCheck = board.isKingAttacked
            val scorePerspective = if (isMate) 9999 else -negamax(board, 1, -20000, 20000)
            board.undoMove()

            val whiteScore = if (side == Side.WHITE) scorePerspective else -scorePerspective
            val reason = when {
                isMate -> "Delivers checkmate"
                isCheck && isCapture -> "Capture with check"
                isCheck -> "Gives check"
                isCastle -> "Castles king to safety"
                isCapture -> "Wins/trades material"
                m.to in CENTER -> "Controls center square"
                else -> "Develops piece activity"
            }
            scored.add(Triple(m, whiteScore, reason))
        }

        val sorted = if (side == Side.WHITE) {
            scored.sortedByDescending { it.second }
        } else {
            scored.sortedBy { it.second }
        }

        return sorted.take(count).mapIndexed { idx, (m, scoreCp, reason) ->
            CoachCandidate(
                rank = idx + 1,
                from = m.from,
                to = m.to,
                move = m,
                label = "${m.from.name.lowercase()}→${m.to.name.lowercase()}",
                scoreCp = scoreCp,
                reason = reason
            )
        }
    }
}
