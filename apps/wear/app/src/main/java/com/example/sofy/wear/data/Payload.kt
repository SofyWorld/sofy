package com.example.sofy.wear.data

import org.json.JSONArray
import org.json.JSONObject
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/** 后端认的来源名和设备名。 */
const val SOURCE = "wearos"
const val DEVICE = "Galaxy Watch7"

/**
 * 一批队列里的数据拼成推送的请求体。时间写成带偏移的 ISO（00:00+08:00），
 * 再带上手表的时区，后端按手表当时的钟点分天。
 */
fun buildPayload(samples: List<Sample>, zone: ZoneId): String {
    val format = DateTimeFormatter.ISO_OFFSET_DATE_TIME
    val items = JSONArray()
    for (sample in samples) {
        items.put(JSONObject().apply {
            put("type", sample.type)
            put("start", format.format(sample.start.atZone(zone)))
            sample.end?.let { put("end", format.format(it.atZone(zone))) }
            sample.value?.let { put("value", it) }
            sample.unit?.let { put("unit", it) }
            sample.stage?.let { put("stage", it) }
            sample.activity?.let { put("activity", it) }
            sample.values?.let { put("values", JSONArray(it)) }
        })
    }
    return JSONObject().apply {
        put("source", SOURCE)
        put("device", DEVICE)
        put("timezone", zone.id)
        put("samples", items)
    }.toString()
}
