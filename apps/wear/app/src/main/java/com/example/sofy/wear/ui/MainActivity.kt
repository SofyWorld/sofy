package com.example.sofy.wear.ui

import android.content.Intent
import android.os.Bundle
import android.util.Log
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.foundation.lazy.rememberScalingLazyListState
import androidx.wear.compose.material.Chip
import androidx.wear.compose.material.ChipDefaults
import androidx.wear.compose.material.MaterialTheme
import androidx.wear.compose.material.Scaffold
import androidx.wear.compose.material.Text
import androidx.wear.compose.material.TimeText
import com.example.sofy.wear.collect.Collection
import com.example.sofy.wear.data.SampleQueue
import com.example.sofy.wear.data.Settings
import com.example.sofy.wear.samsung.SamsungSensors
import com.example.sofy.wear.upload.Pairing
import com.example.sofy.wear.upload.UploadWorker
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.Duration
import java.time.Instant

/**
 * 手表上唯一的一页。还没连上时显示一串配对码，他在手机 Sofy 的「健康数据」里输进去就连上；
 * 连上以后看上次推送、还攒着几条，加上授权、立即同步。
 * 开发时也可以跳过配对，用 adb 直接把令牌传进来（见 README）：
 *   adb shell am start -n com.example.sofy.wear/.ui.MainActivity --es token <令牌> [--es url <地址>]
 */
class MainActivity : ComponentActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        acceptExtras(intent)
        setContent { SofyWatch() }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        acceptExtras(intent)
    }

    /** adb 传进来的令牌和地址：样子对才存，存了马上推一次。 */
    private fun acceptExtras(intent: Intent?) {
        val settings = Settings(this)
        intent?.getStringExtra("url")?.takeIf { it.startsWith("https://") || it.startsWith("http://") }?.let { settings.ingestUrl = it }
        val token = intent?.getStringExtra("token") ?: return
        if (settings.acceptsToken(token)) {
            settings.token = token
            settings.lastError = null
            UploadWorker.syncNow(this)
        } else {
            settings.lastError = "传进来的令牌格式不对"
            Log.w("SofyWatch", "令牌格式不对，没存")
        }
    }
}

private val Ink = Color(0xFFF5F5F2)
private val Mute = Color(0xFF8E8E8A)
private val Panel = Color(0xFF2A2A28)

/** 界面上那几行，每 5 秒重读一次。 */
private data class Status(val connected: Boolean, val lastUploadAt: Instant?, val queued: Int, val error: String?)

private fun readStatus(settings: Settings, queue: SampleQueue) =
    Status(settings.token != null, settings.lastUploadAt, queue.size(), settings.lastError)

@Composable
private fun SofyWatch() {
    val context = LocalContext.current
    val settings = remember { Settings(context) }
    val queue = remember { SampleQueue.get(context) }
    val scope = rememberCoroutineScope()
    var status by remember { mutableStateOf(readStatus(settings, queue)) }
    var permitted by remember { mutableStateOf(Collection.hasCorePermissions(context)) }
    var background by remember { mutableStateOf(Collection.granted(context, Collection.BACKGROUND_PERMISSION)) }

    val askBackground = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        background = granted
    }
    val askCore = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        permitted = Collection.hasCorePermissions(context)
        if (permitted) {
            scope.launch { Collection.start(context.applicationContext) }
            if (!background) askBackground.launch(Collection.BACKGROUND_PERMISSION)
        }
    }

    // 授权了就确保在采；开着的时候每 5 秒刷新一下状态。
    LaunchedEffect(permitted) {
        if (permitted) Collection.start(context.applicationContext)
        while (true) {
            status = withContext(Dispatchers.IO) { readStatus(settings, queue) }
            delay(5_000)
        }
    }

    // 没连上：要一串配对码显示出来，轮询到绑上为止；码过期了换一个，出错了等 10 秒再来。
    var pairCode by remember { mutableStateOf<String?>(null) }
    var pairError by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(status.connected) {
        if (status.connected) return@LaunchedEffect
        while (true) {
            try {
                val started = Pairing.start(settings)
                pairCode = started.code
                pairError = null
                var bound = false
                while (Instant.now().isBefore(started.expiresAt)) {
                    delay(started.pollSeconds * 1_000)
                    val polled = Pairing.poll(settings, started.secret)
                    if (polled is Pairing.Poll.Bound) {
                        polled.ingestUrl?.let { settings.ingestUrl = it }
                        settings.token = polled.token
                        settings.lastError = null
                        UploadWorker.syncNow(context)
                        status = withContext(Dispatchers.IO) { readStatus(settings, queue) }
                        bound = true
                        break
                    }
                    if (polled is Pairing.Poll.Expired) break
                }
                if (bound) break
            } catch (error: Pairing.PairingError) {
                pairCode = null
                pairError = error.message
                delay(10_000)
            }
        }
    }

    // 换个账号连：点两下才断开，防止抬腕误触；4 秒内没点第二下就恢复。
    var confirmingSwitch by remember { mutableStateOf(false) }
    LaunchedEffect(confirmingSwitch) {
        if (confirmingSwitch) {
            delay(4_000)
            confirmingSwitch = false
        }
    }
    val switchAccount: () -> Unit = {
        if (!confirmingSwitch) {
            confirmingSwitch = true
        } else {
            confirmingSwitch = false
            scope.launch {
                settings.token?.let { Pairing.unlink(settings, it) }
                withContext(Dispatchers.IO) { settings.forgetConnection(null) }
                status = withContext(Dispatchers.IO) { readStatus(settings, queue) }
            }
        }
    }

    val state = rememberScalingLazyListState()
    MaterialTheme {
        Scaffold(timeText = { TimeText() }) {
            ScalingLazyColumn(
                state = state,
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                item {
                    Text("Sofy", fontSize = 22.sp, fontWeight = FontWeight.SemiBold, color = Ink)
                }
                if (status.connected) {
                    item { Text("已连接", color = Ink, fontSize = 14.sp) }
                    item { Line("上次推送", status.lastUploadAt?.let(::ago) ?: "还没推过") }
                    item { Line("攒着", "${status.queued} 条") }
                } else {
                    item {
                        Text(
                            pairCode?.chunked(3)?.joinToString(" ") ?: "······",
                            color = Ink, fontSize = 30.sp, fontWeight = FontWeight.SemiBold, fontFamily = FontFamily.Monospace,
                        )
                    }
                    item {
                        Text(
                            pairError ?: "在手机 Sofy 里 → 工具 → 健康数据 → 连接手表，输入这串码",
                            color = Mute, fontSize = 12.sp, textAlign = TextAlign.Center, modifier = Modifier.padding(horizontal = 16.dp),
                        )
                    }
                }
                status.error?.let { error ->
                    item {
                        Text(error, color = Mute, fontSize = 12.sp, textAlign = TextAlign.Center, modifier = Modifier.padding(horizontal = 12.dp))
                    }
                }
                if (!permitted || !background) {
                    item {
                        Action(if (permitted) "允许后台读心率" else "允许读健康数据") {
                            if (permitted) askBackground.launch(Collection.BACKGROUND_PERMISSION)
                            else askCore.launch(Collection.foregroundPermissions)
                        }
                    }
                }
                if (status.connected) {
                    item { Action("立即同步") { UploadWorker.syncNow(context) } }
                }
                if (status.connected) {
                    item { Action(if (confirmingSwitch) "再点一次，断开当前账号" else "换个账号连", soft = true, onClick = switchAccount) }
                }
                if (SamsungSensors.current.canMeasureSpo2) {
                    item {
                        Action("测一次血氧") {
                            scope.launch {
                                SamsungSensors.current.measureSpo2(context)?.let { queue.append(listOf(it)) }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun Line(label: String, value: String) {
    Text("$label · $value", color = Mute, fontSize = 13.sp)
}

@Composable
private fun Action(title: String, soft: Boolean = false, onClick: () -> Unit) {
    Chip(
        onClick = onClick,
        label = { Text(title, color = if (soft) Ink else Color.Black, fontWeight = FontWeight.Medium) },
        colors = ChipDefaults.chipColors(backgroundColor = if (soft) Panel else Ink),
        modifier = Modifier.fillMaxWidth(),
    )
}

private fun ago(at: Instant): String {
    val minutes = Duration.between(at, Instant.now()).toMinutes()
    return when {
        minutes < 1 -> "刚刚"
        minutes < 60 -> "$minutes 分钟前"
        minutes < 60 * 24 -> "${minutes / 60} 小时前"
        else -> "${minutes / 60 / 24} 天前"
    }
}
