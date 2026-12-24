package com.example.sofy.wear.collect

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import com.example.sofy.wear.upload.UploadWorker
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/** 开机后重新登记、重起活动计数，上传的定时任务 WorkManager 自己会恢复，这里顺手再排一次。 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED) return
        val pending = goAsync()
        CoroutineScope(Dispatchers.Default).launch {
            try {
                Collection.start(context.applicationContext)
                UploadWorker.schedule(context.applicationContext)
            } catch (error: IllegalStateException) {
                Log.w("SofyBoot", "开机后没能重新开始采：${error.message}")
            } finally {
                pending.finish()
            }
        }
    }
}
