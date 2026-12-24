package com.example.sofy.wear.collect

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import com.example.sofy.wear.R
import com.example.sofy.wear.data.Sample
import com.example.sofy.wear.data.SampleQueue
import com.example.sofy.wear.ui.MainActivity
import java.time.Instant
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlin.math.sqrt

/**
 * 每分钟的活动计数（movement）：加速度计 10 Hz，事件攒在传感器芯片里几分钟才交一次，CPU 大部分时间睡着。
 * 以后后端用它加心率推睡眠时段和分期。要一直在后台跑，所以是前台服务，挂一条安静的通知。
 */
class MovementService : Service(), SensorEventListener {
    private lateinit var sensors: SensorManager
    private val counter = MinuteCounter()

    override fun onCreate() {
        super.onCreate()
        sensors = getSystemService(SensorManager::class.java)
        ServiceCompat.startForeground(
            this, NOTIFICATION_ID, notification(),
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) ServiceInfo.FOREGROUND_SERVICE_TYPE_HEALTH else 0,
        )
        sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)?.let {
            sensors.registerListener(this, it, SAMPLING_US, MAX_LATENCY_US)
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int = START_STICKY

    override fun onDestroy() {
        sensors.unregisterListener(this)
        counter.flushAll()?.let { SampleQueue.get(this).append(listOf(it)) }
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onSensorChanged(event: SensorEvent) {
        val at = Collection.bootInstant().plusNanos(event.timestamp)
        val (x, y, z) = Triple(event.values[0], event.values[1], event.values[2])
        counter.add(at, sqrt(x * x + y * y + z * z))?.let { SampleQueue.get(this).append(listOf(it)) }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

    private fun notification(): Notification {
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel(CHANNEL, getString(R.string.movement_channel), NotificationManager.IMPORTANCE_MIN))
        val open = android.app.PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), android.app.PendingIntent.FLAG_IMMUTABLE)
        return NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .setContentTitle(getString(R.string.movement_notification))
            .setContentIntent(open)
            .setOngoing(true)
            .setSilent(true)
            .build()
    }

    companion object {
        private const val CHANNEL = "movement"
        private const val NOTIFICATION_ID = 1
        private const val SAMPLING_US = 100_000
        private const val MAX_LATENCY_US = 5 * 60 * 1_000_000
    }
}

/**
 * 按分钟累计：每个读数离 1g 偏多少（去掉 0.3 m/s² 以内的抖动），一分钟加起来乘 10 取整，就是这一分钟的活动计数。
 * 读数进到下一分钟时交出上一分钟的那条。
 */
class MinuteCounter {
    private var minute: Long = -1
    private var total = 0.0

    fun add(at: Instant, magnitude: Float): Sample? {
        val current = at.epochSecond / 60
        val finished = if (minute >= 0 && current != minute) flush() else null
        minute = current
        total += (abs(magnitude - SensorManager.GRAVITY_EARTH) - NOISE).coerceAtLeast(0.0)
        return finished
    }

    fun flushAll(): Sample? = if (minute >= 0) flush().also { minute = -1 } else null

    private fun flush(): Sample {
        val start = Instant.ofEpochSecond(minute * 60)
        val sample = Sample("movement", start, start.plusSeconds(60), (total * 10).roundToInt().toDouble())
        total = 0.0
        return sample
    }

    private companion object {
        const val NOISE = 0.3
    }
}
