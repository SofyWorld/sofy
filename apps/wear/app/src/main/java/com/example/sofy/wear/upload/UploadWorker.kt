package com.example.sofy.wear.upload

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.example.sofy.wear.data.SampleQueue
import com.example.sofy.wear.data.Settings
import com.example.sofy.wear.data.buildPayload
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.IOException
import java.time.Instant
import java.time.ZoneId
import java.util.concurrent.TimeUnit

/**
 * 把队列里的数据推给 Sofy：一批最多 BATCH 条，推完一批删一批，直到推空。
 * 定时的每 15 分钟一次，只在 Wi-Fi 这类不计流量的网络下跑；手表上点"立即同步"的那次有网就跑。
 */
class UploadWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val settings = Settings(applicationContext)
        val token = settings.token ?: return@withContext Result.success()
        val queue = SampleQueue.get(applicationContext)
        while (true) {
            val batch = queue.peek(BATCH)
            if (batch.lineCount == 0) break
            if (batch.samples.isEmpty()) {
                queue.drop(batch.lineCount)
                continue
            }
            val outcome = try {
                httpJson("POST", settings.ingestUrl, token, buildPayload(batch.samples, ZoneId.systemDefault()))
            } catch (error: IOException) {
                settings.lastError = "连不上 Sofy：${error.message ?: error.javaClass.simpleName}"
                return@withContext Result.retry()
            }
            when {
                outcome.code == 200 -> {
                    queue.drop(batch.lineCount)
                    settings.lastUploadAt = Instant.now()
                    settings.lastError = null
                }
                // 令牌作废了（手机上断开了这块表、换了账号、删了号）：重试也没用，扔掉令牌，手表回到出码，重新配对。
                outcome.code == 401 -> {
                    settings.forgetConnection("之前的连接断开了，在手机上输这串码重新连")
                    return@withContext Result.failure()
                }
                // 内容整批不收（比如 source 不对）：留着重试也一样，扔掉这一批，免得堵住后面的。
                outcome.code == 400 || outcome.code == 413 -> {
                    settings.lastError = "有一批数据没被收下：${outcome.body.take(120)}"
                    queue.drop(batch.lineCount)
                }
                else -> {
                    settings.lastError = "Sofy 暂时出错（${outcome.code}），等会儿自动重试"
                    return@withContext Result.retry()
                }
            }
        }
        Result.success()
    }

    companion object {
        private const val BATCH = 2000
        private const val PERIODIC = "upload-periodic"
        private const val NOW = "upload-now"

        /** 每 15 分钟推一次，只用 Wi-Fi。已经排着的不重排。 */
        fun schedule(context: Context) {
            val request = PeriodicWorkRequestBuilder<UploadWorker>(15, TimeUnit.MINUTES)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.UNMETERED).build())
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 1, TimeUnit.MINUTES)
                .build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.KEEP, request)
        }

        /** 手表上点了"立即同步"：有网就推。 */
        fun syncNow(context: Context) {
            val request = OneTimeWorkRequestBuilder<UploadWorker>()
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork(NOW, ExistingWorkPolicy.REPLACE, request)
        }
    }
}
