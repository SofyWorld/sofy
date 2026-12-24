package com.example.sofy.wear.data

import com.example.sofy.wear.collect.MinuteCounter
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.io.File
import java.nio.file.Files
import java.time.Instant
import java.time.ZoneId

class QueueAndPayloadTest {
    private val start = Instant.parse("2026-10-25T00:00:00Z")

    @Test
    fun queueKeepsOrderAndDropsFromTheFront() {
        val queue = SampleQueue(File(Files.createTempDirectory("queue").toFile(), "samples.jsonl"))
        queue.append((1..5).map { Sample("steps", start.plusSeconds(it * 60L), value = it.toDouble()) })
        val batch = queue.peek(3)
        assertEquals(3, batch.lineCount)
        assertEquals(listOf(1.0, 2.0, 3.0), batch.samples.map { it.value })
        queue.drop(batch.lineCount)
        assertEquals(2, queue.size())
        assertEquals(4.0, queue.peek(10).samples.first().value!!, 0.0)
    }

    @Test
    fun payloadCarriesOffsetTimesAndTimezone() {
        val payload = JSONObject(buildPayload(listOf(
            Sample("heart_rate", start, value = 62.0, unit = "bpm"),
            Sample("ibi", start, start.plusSeconds(60), values = listOf(810, 800)),
        ), ZoneId.of("Asia/Shanghai")))
        assertEquals("wearos", payload.getString("source"))
        assertEquals("Asia/Shanghai", payload.getString("timezone"))
        val first = payload.getJSONArray("samples").getJSONObject(0)
        assertEquals("2026-10-25T08:00:00+08:00", first.getString("start"))
        assertEquals(false, first.has("end"))
        assertEquals(2, payload.getJSONArray("samples").getJSONObject(1).getJSONArray("values").length())
    }

    @Test
    fun minuteCounterHandsOverEachFinishedMinute() {
        val counter = MinuteCounter()
        assertNull(counter.add(start, 9.80665f))
        assertNull(counter.add(start.plusSeconds(30), 11.80665f))
        val first = counter.add(start.plusSeconds(61), 9.80665f)!!
        assertEquals("movement", first.type)
        assertEquals(start, first.start)
        assertEquals(17.0, first.value!!, 0.01) // (2.0 - 0.3) × 10
        assertEquals(0.0, counter.flushAll()!!.value!!, 0.0)
    }
}
