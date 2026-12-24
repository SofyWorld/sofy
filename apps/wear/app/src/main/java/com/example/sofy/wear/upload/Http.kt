package com.example.sofy.wear.upload

import java.net.HttpURLConnection
import java.net.URL

/** 一次请求的结果：状态码和正文。连不上抛 IOException。 */
data class HttpOutcome(val code: Int, val body: String)

/** 推数据和配对共用的最小 HTTP：JSON 进、JSON 出，Bearer 鉴权。在 IO 线程里调。 */
fun httpJson(method: String, url: String, bearer: String?, body: String?): HttpOutcome {
    val connection = URL(url).openConnection() as HttpURLConnection
    try {
        connection.requestMethod = method
        connection.connectTimeout = 15_000
        connection.readTimeout = 30_000
        bearer?.let { connection.setRequestProperty("Authorization", "Bearer $it") }
        if (body != null) {
            connection.doOutput = true
            connection.setRequestProperty("Content-Type", "application/json")
            connection.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
        }
        val code = connection.responseCode
        val stream = if (code in 200..299) connection.inputStream else connection.errorStream
        return HttpOutcome(code, stream?.bufferedReader()?.use { it.readText() } ?: "")
    } finally {
        connection.disconnect()
    }
}
