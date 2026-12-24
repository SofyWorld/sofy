package com.example.sofy.wear.upload

import com.example.sofy.wear.data.DEVICE
import com.example.sofy.wear.data.Settings
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONException
import org.json.JSONObject
import java.io.IOException
import java.time.Instant

/**
 * 和手机配对（后端 pairing.ts）：手表要一串 6 位码显示出来，他在手机 Sofy 的「健康数据」里输进去，
 * 手表拿 secret 轮询，绑上了就拿到自己的设备令牌。码 10 分钟有效，过期了重新要一个。
 */
object Pairing {
    data class Code(val code: String, val secret: String, val expiresAt: Instant, val pollSeconds: Long)

    sealed interface Poll {
        data object Pending : Poll
        data object Expired : Poll
        data class Bound(val token: String, val ingestUrl: String?) : Poll
    }

    class PairingError(message: String) : Exception(message)

    /** 配对接口在推数据地址的同一台服务器上。 */
    private fun base(settings: Settings) = settings.ingestUrl.removeSuffix("/ingest")

    suspend fun start(settings: Settings): Code = withContext(Dispatchers.IO) {
        val outcome = request { httpJson("POST", "${base(settings)}/pair/start", null, JSONObject().put("device", DEVICE).toString()) }
        if (outcome.code == 429) throw PairingError("配对太频繁了，等一会儿再试")
        if (outcome.code != 200) throw PairingError("Sofy 暂时出错（${outcome.code}）")
        parse(outcome.body) { json ->
            Code(json.getString("code"), json.getString("secret"), Instant.parse(json.getString("expiresAt")), json.optLong("pollIntervalSeconds", 5))
        }
    }

    suspend fun poll(settings: Settings, secret: String): Poll = withContext(Dispatchers.IO) {
        val outcome = request { httpJson("GET", "${base(settings)}/pair/poll", secret, null) }
        when (outcome.code) {
            404 -> Poll.Expired
            200 -> parse(outcome.body) { json ->
                if (json.getString("status") == "bound") Poll.Bound(json.getString("token"), json.optString("ingestUrl").ifEmpty { null }) else Poll.Pending
            }
            else -> throw PairingError("Sofy 暂时出错（${outcome.code}）")
        }
    }

    /** 换账号前先把当前这条连接作废，旧账号里就不留一块不再推数据的表。断网、已经作废都不拦着换。 */
    suspend fun unlink(settings: Settings, token: String) = withContext(Dispatchers.IO) {
        try {
            httpJson("POST", "${base(settings)}/unlink", token, null)
        } catch (error: IOException) {
            null
        }
    }

    private inline fun request(block: () -> HttpOutcome): HttpOutcome = try {
        block()
    } catch (error: IOException) {
        throw PairingError("连不上 Sofy，看看手表连上 Wi-Fi 没有")
    }

    private inline fun <T> parse(body: String, read: (JSONObject) -> T): T = try {
        read(JSONObject(body))
    } catch (error: JSONException) {
        throw PairingError("Sofy 回的内容看不懂")
    }
}
