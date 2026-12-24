package com.example.sofy.wear.collect

import androidx.health.services.client.PassiveListenerService
import androidx.health.services.client.data.DataPointContainer
import androidx.health.services.client.data.DataType
import androidx.health.services.client.data.UserActivityInfo
import androidx.health.services.client.data.UserActivityState
import com.example.sofy.wear.data.Sample
import com.example.sofy.wear.data.SampleQueue
import com.example.sofy.wear.data.Settings

/**
 * Health Services 攒够一批被动数据就叫醒这里（手表自己决定多久一次，很省电），转成 Sofy 的格式放进队列。
 * 睡着、醒来也从这里来：睡着时记下时刻，醒来时连同醒来的时刻记成一段睡眠（sleep_session）。
 */
class PassiveDataService : PassiveListenerService() {

    override fun onNewDataPointsReceived(dataPoints: DataPointContainer) {
        val boot = Collection.bootInstant()
        val samples = buildList {
            dataPoints.getData(DataType.STEPS).forEach {
                if (it.value > 0) add(Sample("steps", it.getStartInstant(boot), it.getEndInstant(boot), it.value.toDouble()))
            }
            // Health Services 的 CALORIES 是这段时间消耗的千卡，三星手表上大概含基础代谢，后端先按 active_energy 收。
            dataPoints.getData(DataType.CALORIES).forEach {
                if (it.value > 0) add(Sample("active_energy", it.getStartInstant(boot), it.getEndInstant(boot), it.value, "kcal"))
            }
            dataPoints.getData(DataType.DISTANCE).forEach {
                if (it.value > 0) add(Sample("distance", it.getStartInstant(boot), it.getEndInstant(boot), it.value, "m"))
            }
            dataPoints.getData(DataType.FLOORS).forEach {
                if (it.value > 0) add(Sample("floors", it.getStartInstant(boot), it.getEndInstant(boot), it.value))
            }
            dataPoints.getData(DataType.HEART_RATE_BPM).forEach {
                if (it.value in 20.0..250.0) add(Sample("heart_rate", it.getTimeInstant(boot), value = it.value, unit = "bpm"))
            }
        }
        SampleQueue.get(this).append(samples)
    }

    override fun onUserActivityInfoReceived(info: UserActivityInfo) {
        val settings = Settings(this)
        val since = settings.asleepSince
        if (info.userActivityState == UserActivityState.USER_ACTIVITY_ASLEEP) {
            if (since == null) settings.asleepSince = info.stateChangeTime
            return
        }
        if (since != null && info.stateChangeTime.isAfter(since)) {
            SampleQueue.get(this).append(listOf(Sample("sleep_session", since, info.stateChangeTime)))
        }
        settings.asleepSince = null
    }
}
