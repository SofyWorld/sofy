package com.example.sofy.wear.samsung

import android.content.Context
import com.example.sofy.wear.data.Sample

/**
 * Samsung Health Sensor SDK 那一块：ibi（心跳间隔，一批一批）、皮肤温度、手动测血氧。
 *
 * SDK 的 .aar 要登录三星开发者网站才能下（developer.samsung.com/health/sensor），第一版没带。
 * 下好放进 app/libs/ 以后，在这里写一个实现：用 HealthTrackingService 连上，
 * HealthTrackerType.HEART_RATE_CONTINUOUS 取 ibi 列表交成 Sample("ibi", values = …)，
 * SKIN_TEMPERATURE_CONTINUOUS 交成 Sample("skin_temperature", value = °C)，SPO2_ON_DEMAND 交成 Sample("spo2", value = %)，
 * 都放进 SampleQueue，推送和后端不用改。手表还要在 Samsung Health 里打开开发者模式才让第三方读这些。
 */
interface SensorExtension {
    /** 能不能手动测一次血氧（界面上有没有那个按钮）。 */
    val canMeasureSpo2: Boolean

    /** 开始在后台收 ibi 和皮肤温度。 */
    fun start(context: Context)

    /** 测一次血氧，大约 30 秒，测不出来返回 null。 */
    suspend fun measureSpo2(context: Context): Sample?
}

/** 没装 SDK 时用的：什么都不做。 */
object NoSamsungSensors : SensorExtension {
    override val canMeasureSpo2 = false
    override fun start(context: Context) = Unit
    override suspend fun measureSpo2(context: Context): Sample? = null
}

object SamsungSensors {
    /** .aar 放进来了没有（只看类在不在，接上之前一律用 NoSamsungSensors）。 */
    val sdkBundled: Boolean = try {
        Class.forName("com.samsung.android.service.health.tracking.HealthTrackingService")
        true
    } catch (error: ClassNotFoundException) {
        false
    }

    val current: SensorExtension = NoSamsungSensors
}
