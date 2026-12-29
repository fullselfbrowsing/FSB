package com.fullselfbrowsing.phone.update

import java.io.BufferedInputStream
import java.io.File
import java.net.InetAddress
import java.net.ServerSocket
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/** Answers each request on this computer with [answer], given its head, or hangs up when that is null. Keeps what it heard. */
internal class UpdateServer(private val answer: (String) -> ByteArray?) : AutoCloseable {
    val heard = LinkedBlockingQueue<String>()
    private val socket = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
    val url = "http://127.0.0.1:${socket.localPort}/fsb"
    private val worker = thread(isDaemon = true) {
        while (true) {
            val client = runCatching { socket.accept() }.getOrNull() ?: return@thread
            // A client that lets go in the middle of an answer is one of the tests.
            runCatching {
                client.use {
                    val input = BufferedInputStream(it.getInputStream())
                    val head = StringBuilder()
                    while (!head.endsWith("\r\n\r\n")) {
                        val c = input.read()
                        if (c < 0) return@use
                        head.append(c.toChar())
                    }
                    heard += head.toString()
                    answer(head.toString())?.let { bytes -> it.getOutputStream().apply { write(bytes); flush() } }
                }
            }
        }
    }

    fun next(): String = heard.poll(2, TimeUnit.SECONDS)!!

    override fun close() {
        socket.close()
        worker.join(2_000)
    }

    companion object {
        /** [says] is the length it promises, when that is not what it sends. */
        fun answer(status: String, body: ByteArray, vararg headers: String, says: Int = body.size): ByteArray =
            ("HTTP/1.1 $status\r\n" + headers.joinToString("") { "$it\r\n" } + "Content-Length: $says\r\nConnection: close\r\n\r\n")
                .toByteArray() + body

        /** The file as GitHub's store serves it: whole, or from where a Range says. */
        fun file(head: String, bytes: ByteArray): ByteArray {
            val from = Regex("(?i)range: bytes=(\\d+)-").find(head)?.groupValues?.get(1)?.toInt() ?: return answer("200 OK", bytes)
            return answer("206 Partial Content", bytes.copyOfRange(from, bytes.size), "Content-Range: bytes $from-${bytes.size - 1}/${bytes.size}")
        }
    }
}

internal fun updateSource(relative: String): String {
    val root = System.getProperty("fsb.repo.root") ?: error("fsb.repo.root is not set")
    return File(root, relative).readText()
}
