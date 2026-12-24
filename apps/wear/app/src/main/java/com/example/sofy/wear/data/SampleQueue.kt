package com.example.sofy.wear.data

import android.content.Context
import java.io.File

/**
 * 还没推上去的数据：一行一条存在文件里，推成功了才从头删掉。断网、关机都不丢。
 * 采数据的服务和上传都在同一个进程里，用一把锁就够了。
 */
class SampleQueue(private val file: File) {

    @Synchronized
    fun append(samples: List<Sample>) {
        if (samples.isEmpty()) return
        file.appendText(samples.joinToString(separator = "\n", postfix = "\n") { it.toLine() })
    }

    /** 从头取最多 limit 条。读不懂的行跳过，但照样算在条数里，删的时候一起删掉。 */
    @Synchronized
    fun peek(limit: Int): Batch {
        if (!file.exists()) return Batch(emptyList(), 0)
        val lines = file.useLines { it.filter(String::isNotBlank).take(limit).toList() }
        return Batch(lines.mapNotNull(Sample::fromLine), lines.size)
    }

    /** 推成功了：删掉最前面的 count 条。 */
    @Synchronized
    fun drop(count: Int) {
        if (!file.exists() || count <= 0) return
        val rest = file.useLines { it.filter(String::isNotBlank).drop(count).toList() }
        val temp = File(file.parentFile, "${file.name}.tmp")
        temp.writeText(if (rest.isEmpty()) "" else rest.joinToString(separator = "\n", postfix = "\n"))
        if (!temp.renameTo(file)) throw java.io.IOException("队列文件换不过去：${file.path}")
    }

    @Synchronized
    fun size(): Int = if (file.exists()) file.useLines { lines -> lines.count(String::isNotBlank) } else 0

    data class Batch(val samples: List<Sample>, val lineCount: Int)

    companion object {
        @Volatile private var shared: SampleQueue? = null

        fun get(context: Context): SampleQueue =
            shared ?: synchronized(this) {
                shared ?: SampleQueue(File(context.applicationContext.filesDir, "samples.jsonl")).also { shared = it }
            }
    }
}
