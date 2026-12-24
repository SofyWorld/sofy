package com.example.sofy.wear.collect

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.SystemClock
import android.util.Log
import androidx.core.content.ContextCompat
import androidx.health.services.client.HealthServices
import androidx.health.services.client.data.DataType
import androidx.health.services.client.data.PassiveListenerConfig
import kotlinx.coroutines.guava.await
import java.time.Instant

/**
 * 开始采：向 Health Services 登记被动监听（步数、心率、卡路里、距离、爬楼，外加睡着、醒来），
 * 再起记活动计数的前台服务。重复调没关系，登记会覆盖上一次的。
 */
object Collection {
    private const val TAG = "SofyCollect"

    /** 要先拿到的权限。后台读传感器要在这几个给了之后单独再要（系统规定）。 */
    val foregroundPermissions: Array<String> = buildList {
        add(Manifest.permission.BODY_SENSORS)
        add(Manifest.permission.ACTIVITY_RECOGNITION)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) add(Manifest.permission.POST_NOTIFICATIONS)
    }.toTypedArray()

    const val BACKGROUND_PERMISSION = Manifest.permission.BODY_SENSORS_BACKGROUND

    fun granted(context: Context, permission: String) =
        ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED

    fun hasCorePermissions(context: Context) =
        granted(context, Manifest.permission.BODY_SENSORS) && granted(context, Manifest.permission.ACTIVITY_RECOGNITION)

    private val wanted = setOf(DataType.STEPS, DataType.HEART_RATE_BPM, DataType.CALORIES, DataType.DISTANCE, DataType.FLOORS)

    suspend fun start(context: Context) {
        if (!hasCorePermissions(context)) return
        val client = HealthServices.getClient(context).passiveMonitoringClient
        val capabilities = client.getCapabilitiesAsync().await()
        val types = wanted.filter { it in capabilities.supportedDataTypesPassiveMonitoring }.toSet()
        val config = PassiveListenerConfig.builder()
            .setDataTypes(types)
            .setShouldUserActivityInfoBeRequested(capabilities.supportedUserActivityStates.isNotEmpty())
            .build()
        client.setPassiveListenerServiceAsync(PassiveDataService::class.java, config).await()
        Log.i(TAG, "被动监听登记好了：${types.joinToString { it.name }}")
        ContextCompat.startForegroundService(context, Intent(context, MovementService::class.java))
    }

    /** 开机那一刻，Health Services 的时间都是相对开机算的。 */
    fun bootInstant(): Instant = Instant.ofEpochMilli(System.currentTimeMillis() - SystemClock.elapsedRealtime())
}
