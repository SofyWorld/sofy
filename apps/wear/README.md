# Sofy for Wear OS

Galaxy Watch 7 上独立运行的小应用：不经过手机，连着 Wi-Fi 直接把健康数据推给 Sofy（`POST /v1/health/ingest`，后端见 `apps/api/src/health.ts`）。

- **采什么**：Health Services 被动监听步数、心率、卡路里、距离、爬楼，外加睡着/醒来（记成一段睡眠）；加速度计每分钟的活动计数（movement，以后后端用来推睡眠分期）。
- **怎么推**：先存进本地队列（`filesDir/samples.jsonl`），WorkManager 每 15 分钟在 Wi-Fi 下推一次，失败按指数退避重试。推送里带手表的时区，`source` 是 `wearos`。
- **怎么连**：第一次打开显示一串 6 位码，在手机 Sofy 里 → 工具 → 健康数据 → 连接手表，输进去就连上（后端 `pairing.ts`）。
- **Samsung Health Sensor SDK**（ibi、皮肤温度、手动测血氧）：要登录三星开发者网站下载，v1 没带。下载 `.aar` 放进 `app/libs/`，在 `samsung/SamsungSensors.kt` 里写实现就行，推送和后端不用改。

## 编译

要 JDK 21 和 Android SDK（platform-tools、platforms;android-35、build-tools;35.0.0）。

```bash
cd apps/wear
export JAVA_HOME=/opt/homebrew/opt/openjdk@21 ANDROID_HOME=$HOME/Library/Android/sdk
./gradlew assembleDebug testDebugUnitTest
```

APK 在 `app/build/outputs/apk/debug/app-debug.apk`。

## 装到手表上

1. 手表：设置 → 关于手表 → 软件信息，连点「软件版本」7 次，打开开发者选项。
2. 设置 → 开发者选项：打开「ADB 调试」和「无线调试」。手表和 Mac 连同一个 Wi-Fi。
3. 无线调试 → 「使用配对码配对设备」，手表上会显示 IP:端口和 6 位配对码：

```bash
adb pair <手表IP>:<配对端口>
```

输入手表上的配对码。然后用「无线调试」主页面上显示的那个端口（和配对端口不同）连接、安装：

```bash
adb connect <手表IP>:<调试端口>
```

```bash
adb install -r apps/wear/app/build/outputs/apk/debug/app-debug.apk
```

4. 在手表上打开 Sofy，允许读健康数据和后台读心率，屏幕上会出现一串码，在手机 Sofy 里输进去。

### 开发用：跳过配对，直接传令牌

手机 Sofy 的健康数据页点「改用设备令牌」，复制令牌后：

```bash
adb shell am start -n com.example.sofy.wear/.ui.MainActivity --es token '<sfh_开头的令牌>'
```
