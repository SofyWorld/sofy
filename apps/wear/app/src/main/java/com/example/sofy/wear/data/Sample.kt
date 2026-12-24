package com.example.sofy.wear.data

import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant

/**
 * 一条要推给 Sofy 的数据，字段和后端 POST /v1/health/ingest 的 HealthSampleInput 一致
 * （packages/protocol/schema/protocol.schema.json）。时间在推的时候才按手表的时区写成带偏移的 ISO。
 */
data class Sample(
    val type: String,
    val start: Instant,
    val end: Instant? = null,
    val value: Double? = null,
    val unit: String? = null,
    val stage: String? = null,
    val activity: String? = null,
    val values: List<Int>? = null,
) {
    /** 存进本地队列的一行：时间存毫秒，不带时区。 */
    fun toLine(): String = JSONObject().apply {
        put("type", type)
        put("start", start.toEpochMilli())
        end?.let { put("end", it.toEpochMilli()) }
        value?.let { put("value", it) }
        unit?.let { put("unit", it) }
        stage?.let { put("stage", it) }
        activity?.let { put("activity", it) }
        values?.let { put("values", JSONArray(it)) }
    }.toString()

    companion object {
        fun fromLine(line: String): Sample? = try {
            val json = JSONObject(line)
            Sample(
                type = json.getString("type"),
                start = Instant.ofEpochMilli(json.getLong("start")),
                end = if (json.has("end")) Instant.ofEpochMilli(json.getLong("end")) else null,
                value = if (json.has("value")) json.getDouble("value") else null,
                unit = json.optString("unit").ifEmpty { null },
                stage = json.optString("stage").ifEmpty { null },
                activity = json.optString("activity").ifEmpty { null },
                values = json.optJSONArray("values")?.let { array -> List(array.length()) { array.getInt(it) } },
            )
        } catch (error: org.json.JSONException) {
            null
        }
    }
}
