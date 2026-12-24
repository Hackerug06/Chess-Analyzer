package com.smartchess.ai.engine

import com.github.bhlangonijr.chesslib.Board
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.BufferedReader
import java.io.BufferedWriter
import java.io.InputStreamReader
import java.io.OutputStreamWriter

data class EngineCandidate(
    val multiPvRank: Int,
    val uciMove: String,
    val scoreCp: Int,
    val mateIn: Int?,
    val pv: List<String>
)

class StockfishEngine(private val binaryPath: String) {
    private var process: Process? = null
    private var writer: BufferedWriter? = null
    private var reader: BufferedReader? = null

    suspend fun start() = withContext(Dispatchers.IO) {
        process = ProcessBuilder(binaryPath).redirectErrorStream(true).start()
        writer = BufferedWriter(OutputStreamWriter(process!!.outputStream))
        reader = BufferedReader(InputStreamReader(process!!.inputStream))
        send("uci")
        waitFor("uciok")
        send("setoption name Threads value 2")
        send("setoption name Hash value 64")
        send("isready")
        waitFor("readyok")
    }

    suspend fun analyze(
        fen: String,
        depth: Int = 14,
        moveTimeMs: Int = 1200,
        multiPv: Int = 3
    ): List<EngineCandidate> = withContext(Dispatchers.IO) {
        val board = Board().apply { loadFromFen(fen) }
        val legalUcis = board.legalMoves().map { it.toString() }.toSet()

        send("setoption name MultiPV value $multiPv")
        send("position fen $fen")
        send("go depth $depth movetime $moveTimeMs")

        val results = LinkedHashMap<Int, EngineCandidate>()
        while (true) {
            val line = reader?.readLine() ?: break
            if (line.startsWith("info ") && line.contains(" pv ")) {
                val parsed = parseInfoLine(line) ?: continue
                if (parsed.uciMove in legalUcis) {
                    results[parsed.multiPvRank] = parsed
                }
            }
            if (line.startsWith("bestmove")) break
        }
        results.values.sortedBy { it.multiPvRank }
    }

    private fun parseInfoLine(line: String): EngineCandidate? {
        val tokens = line.split(" ")
        val pvIndex = tokens.indexOf("pv")
        if (pvIndex == -1 || pvIndex + 1 >= tokens.size) return null

        val mpvIdx = tokens.indexOf("multipv")
        val rank = if (mpvIdx != -1) tokens[mpvIdx + 1].toIntOrNull() ?: 1 else 1
        val cpIdx = tokens.indexOf("cp")
        val mateIdx = tokens.indexOf("mate")

        val scoreCp = if (cpIdx != -1) tokens[cpIdx + 1].toIntOrNull() ?: 0 else 0
        val mateIn = if (mateIdx != -1) tokens[mateIdx + 1].toIntOrNull() else null
        val pv = tokens.subList(pvIndex + 1, tokens.size)
        return EngineCandidate(rank, pv.first(), scoreCp, mateIn, pv)
    }

    private fun send(cmd: String) {
        writer?.write(cmd)
        writer?.newLine()
        writer?.flush()
    }

    private fun waitFor(token: String) {
        while (true) {
            val line = reader?.readLine() ?: break
            if (line.contains(token)) break
        }
    }

    fun stop() {
        runCatching {
            send("quit")
            process?.destroy()
        }
    }
}
