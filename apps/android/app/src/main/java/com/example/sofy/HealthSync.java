package com.example.sofy;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.util.Log;
import androidx.health.connect.client.HealthConnectClient;
import androidx.health.connect.client.PermissionController;
import androidx.health.connect.client.aggregate.AggregateMetric;
import androidx.health.connect.client.aggregate.AggregationResult;
import androidx.health.connect.client.aggregate.AggregationResultGroupedByDuration;
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord;
import androidx.health.connect.client.records.DistanceRecord;
import androidx.health.connect.client.records.ExerciseSessionRecord;
import androidx.health.connect.client.records.HeartRateVariabilityRmssdRecord;
import androidx.health.connect.client.records.Record;
import androidx.health.connect.client.records.RestingHeartRateRecord;
import androidx.health.connect.client.records.SleepSessionRecord;
import androidx.health.connect.client.records.StepsRecord;
import androidx.health.connect.client.records.WeightRecord;
import androidx.health.connect.client.request.AggregateGroupByDurationRequest;
import androidx.health.connect.client.request.AggregateRequest;
import androidx.health.connect.client.request.ReadRecordsRequest;
import androidx.health.connect.client.response.ReadRecordsResponse;
import androidx.health.connect.client.time.TimeRangeFilter;
import androidx.health.connect.client.units.Energy;
import androidx.health.connect.client.units.Length;
import com.getcapacitor.JSObject;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import kotlin.coroutines.Continuation;
import kotlin.coroutines.EmptyCoroutineContext;
import kotlin.jvm.JvmClassMappingKt;
import kotlin.jvm.functions.Function1;
import kotlinx.coroutines.BuildersKt;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * 手机上 Health Connect 里的数据（手机自己记的步数，手环、手表的 App 同步进来的睡眠、心率）交给 Sofy，照 iPhone 的 PhoneHealth.swift：
 * 读睡眠（分期和整段）、步数、活动消耗、距离（按小时加总）、静息心率、HRV、体重、运动，
 * 按 /v1/health/ingest 的格式推上去（source 是 healthconnect），和 Galaxy Watch、iPhone 走同一条路，后端不用为它另写什么。
 * 推数据用一个只能写入的设备令牌：网页那边用登录的 token 换好交过来（configure），和推数据的地址一起存在本机。
 *
 * Health Connect 只有 Kotlin 协程的接口：这里都在插件自己的后台线程上，用 runBlocking 一个个同步调用，代码照常从上往下读。
 * 库本身要 Android 8（API 26）：插件在更低的系统上根本不碰这个类。没装 Google 服务的手机（国内 ROM）大多没有 Health Connect，
 * 查不到就说没有，什么都不推。
 */
final class HealthSync {

    private static final String TAG = "SofyHealth";
    static final String SOURCE = "healthconnect";
    /** 安卓 13 及以下要另装的 Health Connect，在 Play 商店里。 */
    private static final String PROVIDER = "com.google.android.apps.healthdata";
    private static final String PLAY_STORE = "com.android.vending";

    /** 只读这几样，和 AndroidManifest.xml 里的权限一一对应。 */
    private static final String READ_SLEEP = "android.permission.health.READ_SLEEP";
    private static final String READ_STEPS = "android.permission.health.READ_STEPS";
    private static final String READ_ACTIVE_CALORIES = "android.permission.health.READ_ACTIVE_CALORIES_BURNED";
    private static final String READ_DISTANCE = "android.permission.health.READ_DISTANCE";
    private static final String READ_RESTING_HEART_RATE = "android.permission.health.READ_RESTING_HEART_RATE";
    private static final String READ_HRV = "android.permission.health.READ_HEART_RATE_VARIABILITY";
    private static final String READ_WEIGHT = "android.permission.health.READ_WEIGHT";
    private static final String READ_EXERCISE = "android.permission.health.READ_EXERCISE";
    static final Set<String> PERMISSIONS = new HashSet<>(
        Arrays.asList(READ_SLEEP, READ_STEPS, READ_ACTIVE_CALORIES, READ_DISTANCE, READ_RESTING_HEART_RATE, READ_HRV, READ_WEIGHT, READ_EXERCISE)
    );

    private static final long HOUR_MS = 3_600_000L;
    private static final long DAY_MS = 24 * HOUR_MS;
    /** 第一次推看多久以前的。 */
    private static final long FIRST_LOOKBACK_MS = 7 * DAY_MS;
    /** 往前多看一天：昨晚的睡眠、手表晚到的数据补得上；后端按 (source, type, start, end) 去重。 */
    private static final long OVERLAP_MS = DAY_MS;
    /** 两次推之间至少隔这么久，回前台太勤不重复查。 */
    private static final long MIN_INTERVAL_MS = 20 * 60_000L;
    /** 一次推多少条（后端上限 5000）。 */
    private static final int CHUNK = 2000;
    /** 一种数据一次最多读多少条，防着哪个 App 写了一大堆。 */
    private static final int MAX_RECORDS = 10_000;

    private static final String PREFS = "sofy.health";
    private static final String KEY_TOKEN = "token";
    private static final String KEY_URL = "ingestUrl";
    private static final String KEY_ACCOUNT = "account";
    private static final String KEY_DEVICE = "deviceId";
    /** 上一次推完的时刻（毫秒）：下次从它往前一天读起。 */
    private static final String KEY_LAST = "lastSyncAt";

    private HealthSync() {}

    // MARK: 状态和权限

    /**
     * 这台手机能不能读：yes 能读；needs_install 要先从 Play 商店装 Health Connect（没有 Play 商店的手机装不了，算 no）；no 没有。
     * granted 是给了我们要的几样里至少一样。真去问一次已给的权限，问得通才算 yes：有的 ROM 报有其实没有。
     */
    static JSObject status(Context context) {
        String available = "no";
        Set<String> granted = null;
        int sdk;
        try {
            sdk = HealthConnectClient.getSdkStatus(context);
        } catch (RuntimeException e) {
            sdk = HealthConnectClient.SDK_UNAVAILABLE;
        }
        if (sdk == HealthConnectClient.SDK_AVAILABLE) {
            granted = granted(context);
            if (granted != null) available = "yes";
        } else if (sdk == HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED && installed(context, PLAY_STORE)) {
            available = "needs_install";
        }
        SharedPreferences prefs = prefs(context);
        JSObject result = new JSObject();
        result.put("available", available);
        result.put("granted", granted != null && !granted.isEmpty());
        result.put("connected", prefs.getString(KEY_TOKEN, null) != null);
        result.put("deviceId", prefs.getString(KEY_DEVICE, null));
        long last = prefs.getLong(KEY_LAST, 0);
        result.put("lastSyncAt", last > 0 ? Instant.ofEpochMilli(last).toString() : null);
        return result;
    }

    /** 我们要的几样里他给了哪几样。Health Connect 不在或者出错返回 null。 */
    private static Set<String> granted(Context context) {
        try {
            PermissionController controller = HealthConnectClient.getOrCreate(context).getPermissionController();
            Set<String> all = await(continuation -> controller.getGrantedPermissions(continuation));
            Set<String> ours = new HashSet<>(all);
            ours.retainAll(PERMISSIONS);
            return ours;
        } catch (Exception e) {
            Log.w(TAG, "Health Connect 问不通", e);
            return null;
        }
    }

    /** 弹 Health Connect 自己的授权页的 Intent（插件用 startActivityForResult 打开，回来再查一次 status）。 */
    static Intent permissionIntent(Context context) {
        return PermissionController.createRequestPermissionResultContract().createIntent(context, PERMISSIONS);
    }

    /** 他拒过两次以后系统不再弹授权页：带他去 Health Connect 里自己打开。 */
    static Intent settingsIntent(Context context) {
        return HealthConnectClient.getHealthConnectManageDataIntent(context);
    }

    /** 在 Play 商店里打开 Health Connect（安卓 13 及以下要另装）。 */
    static Intent installIntent() {
        Intent intent = new Intent(Intent.ACTION_VIEW, android.net.Uri.parse("market://details?id=" + PROVIDER + "&url=healthconnect%3A%2F%2Fonboarding"));
        intent.setPackage(PLAY_STORE);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return intent;
    }

    private static boolean installed(Context context, String pkg) {
        try {
            context.getPackageManager().getPackageInfo(pkg, 0);
            return true;
        } catch (PackageManager.NameNotFoundException e) {
            return false;
        }
    }

    // MARK: 令牌

    /** 网页那边换好的设备令牌和推数据的地址，按账号存下。换令牌就从头（往前 7 天）推。 */
    static void configure(Context context, String token, String ingestUrl, String account, String deviceId) {
        prefs(context)
            .edit()
            .putString(KEY_TOKEN, token)
            .putString(KEY_URL, ingestUrl)
            .putString(KEY_ACCOUNT, account)
            .putString(KEY_DEVICE, deviceId)
            .remove(KEY_LAST)
            .apply();
    }

    /** 断开：忘掉令牌，也把 Health Connect 里给 Sofy 的权限收回（他再连时重新问）。 */
    static void disconnect(Context context) {
        forget(context);
        try {
            PermissionController controller = HealthConnectClient.getOrCreate(context).getPermissionController();
            await(continuation -> controller.revokeAllPermissions(continuation));
        } catch (Exception e) {
            Log.w(TAG, "收回权限没成功", e);
        }
    }

    private static void forget(Context context) {
        prefs(context).edit().clear().apply();
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    // MARK: 推给 Sofy

    /**
     * 回前台时（网页叫）和刚连上时（force）：把上次以来的新数据推上去。
     * account 是网页上现在登着的号：和连的时候不是同一个，就不往上一个号里推，忘掉令牌，新号自己在工具页里再连。
     * 结果：ok、reason（not_connected、account、unavailable、permission、token、network、http）、sent、accepted、lastSyncAt。
     */
    static JSObject sync(Context context, String account, boolean force) {
        SharedPreferences prefs = prefs(context);
        String token = prefs.getString(KEY_TOKEN, null);
        String url = prefs.getString(KEY_URL, null);
        if (token == null || url == null) return failed("not_connected");
        if (account != null && !account.isEmpty() && !account.equals(prefs.getString(KEY_ACCOUNT, ""))) {
            forget(context);
            return failed("account");
        }
        long now = System.currentTimeMillis();
        long last = prefs.getLong(KEY_LAST, 0);
        if (!force && last > 0 && now - last < MIN_INTERVAL_MS) {
            JSObject skipped = done(last);
            skipped.put("skipped", true);
            return skipped;
        }
        Set<String> granted = granted(context);
        if (granted == null) return failed("unavailable");
        if (granted.isEmpty()) return failed("permission");

        Instant end = Instant.ofEpochMilli(now);
        Instant since = Instant.ofEpochMilli(last > 0 ? last - OVERLAP_MS : now - FIRST_LOOKBACK_MS);
        Reader reader = new Reader(HealthConnectClient.getOrCreate(context), granted);
        List<JSONObject> samples = reader.collect(since, end);

        int accepted = 0;
        for (int from = 0; from < samples.size(); from += CHUNK) {
            Pushed pushed = push(url, token, samples.subList(from, Math.min(from + CHUNK, samples.size())));
            if (pushed.status == 401) {
                // 令牌被他在工具页里断开了（或者整个健康数据关了）：忘掉，算没连。
                forget(context);
                return failed("token");
            }
            if (pushed.status != 200) {
                JSObject result = failed(pushed.status == 0 ? "network" : "http");
                result.put("status", pushed.status);
                return result;
            }
            accepted += pushed.accepted;
        }
        // 有哪一样没读成（不是没给权限，是出错了）就不往前挪，下次再读这一段。
        if (reader.complete) prefs.edit().putLong(KEY_LAST, now).apply();
        JSObject result = done(prefs.getLong(KEY_LAST, 0));
        result.put("sent", samples.size());
        result.put("accepted", accepted);
        return result;
    }

    private static JSObject failed(String reason) {
        JSObject result = new JSObject();
        result.put("ok", false);
        result.put("reason", reason);
        return result;
    }

    private static JSObject done(long last) {
        JSObject result = new JSObject();
        result.put("ok", true);
        result.put("lastSyncAt", last > 0 ? Instant.ofEpochMilli(last).toString() : null);
        return result;
    }

    private static final class Pushed {

        final int status;
        final int accepted;

        Pushed(int status, int accepted) {
            this.status = status;
            this.accepted = accepted;
        }
    }

    /** 推一批。没连上网 status 是 0。 */
    private static Pushed push(String url, String token, List<JSONObject> samples) {
        HttpURLConnection connection = null;
        try {
            JSONObject batch = new JSONObject();
            batch.put("source", SOURCE);
            batch.put("device", "Android");
            batch.put("timezone", ZoneId.systemDefault().getId());
            batch.put("samples", new JSONArray(samples));
            byte[] body = batch.toString().getBytes(StandardCharsets.UTF_8);

            connection = (HttpURLConnection) new URL(url).openConnection();
            connection.setRequestMethod("POST");
            connection.setConnectTimeout(15_000);
            connection.setReadTimeout(30_000);
            connection.setDoOutput(true);
            connection.setFixedLengthStreamingMode(body.length);
            connection.setRequestProperty("Authorization", "Bearer " + token);
            connection.setRequestProperty("Content-Type", "application/json");
            try (OutputStream out = connection.getOutputStream()) {
                out.write(body);
            }
            int status = connection.getResponseCode();
            if (status != 200) {
                Log.w(TAG, "推送失败 " + status);
                return new Pushed(status, 0);
            }
            JSONObject reply = new JSONObject(readAll(connection.getInputStream()));
            return new Pushed(200, reply.optInt("accepted", 0));
        } catch (IOException | JSONException e) {
            Log.w(TAG, "推送没连上", e);
            return new Pushed(0, 0);
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private static String readAll(InputStream in) throws IOException {
        try (InputStream stream = in) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            for (int read; (read = stream.read(buffer)) != -1; ) out.write(buffer, 0, read);
            return out.toString("UTF-8");
        }
    }

    // MARK: 读 Health Connect

    /** 一次同步读到的数据，按后端认的格式一条条攒着。没给权限的那几样跳过；读出错的记下来，这次不往前挪。 */
    private static final class Reader {

        private final HealthConnectClient client;
        private final Set<String> granted;
        private final List<JSONObject> samples = new ArrayList<>();
        boolean complete = true;

        Reader(HealthConnectClient client, Set<String> granted) {
            this.client = client;
            this.granted = granted;
        }

        List<JSONObject> collect(Instant since, Instant end) {
            step(READ_SLEEP, () -> sleep(since, end));
            step(READ_STEPS, () -> hourly(StepsRecord.COUNT_TOTAL, "steps", since, end));
            step(READ_ACTIVE_CALORIES, () -> hourly(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL, "active_energy", since, end));
            step(READ_DISTANCE, () -> hourly(DistanceRecord.DISTANCE_TOTAL, "distance", since, end));
            step(READ_RESTING_HEART_RATE, () -> {
                for (RestingHeartRateRecord record : read(RestingHeartRateRecord.class, since, end)) {
                    add("resting_heart_rate", record.getTime(), record.getTime(), record.getZoneOffset()).put("value", record.getBeatsPerMinute());
                }
            });
            step(READ_HRV, () -> {
                // Health Connect 记的是 RMSSD，不是 iPhone 的 SDNN，后端分开存。
                for (HeartRateVariabilityRmssdRecord record : read(HeartRateVariabilityRmssdRecord.class, since, end)) {
                    add("hrv_rmssd", record.getTime(), record.getTime(), record.getZoneOffset()).put("value", record.getHeartRateVariabilityMillis());
                }
            });
            step(READ_WEIGHT, () -> {
                for (WeightRecord record : read(WeightRecord.class, since, end)) {
                    add("weight", record.getTime(), record.getTime(), record.getZoneOffset()).put("value", record.getWeight().getKilograms());
                }
            });
            step(READ_EXERCISE, () -> workouts(since, end));
            return samples;
        }

        private interface Step {
            void run() throws Exception;
        }

        private void step(String permission, Step step) {
            if (!granted.contains(permission)) return;
            try {
                step.run();
            } catch (SecurityException e) {
                Log.i(TAG, "没给权限：" + permission);
            } catch (Exception e) {
                complete = false;
                Log.w(TAG, "读 " + permission + " 出错", e);
            }
        }

        /** 睡眠：整段推一条 sleep_session，分期一段段推（后端认 Health Connect 的 sleeping、out_of_bed、awake_in_bed）。 */
        private void sleep(Instant since, Instant end) throws Exception {
            for (SleepSessionRecord session : read(SleepSessionRecord.class, since, end)) {
                ZoneOffset offset = session.getStartZoneOffset();
                add("sleep_session", session.getStartTime(), session.getEndTime(), offset);
                for (SleepSessionRecord.Stage stage : session.getStages()) {
                    String name = stageName(stage.getStage());
                    if (name != null) add("sleep_stage", stage.getStartTime(), stage.getEndTime(), offset).put("stage", name);
                }
            }
        }

        /**
         * 量大的按小时加总再推，不一条条推。Health Connect 的加总会替他去掉几个 App 重复记的。
         * 每个小时都推成整点到下一个整点：这一小时还没过完时推的是到现在的数，下次推同一段时间就覆盖掉，不会算两遍。
         */
        private void hourly(AggregateMetric<?> metric, String type, Instant since, Instant end) throws Exception {
            Instant start = since.atZone(ZoneId.systemDefault()).truncatedTo(ChronoUnit.HOURS).toInstant();
            AggregateGroupByDurationRequest request = new AggregateGroupByDurationRequest(
                Collections.singleton(metric),
                TimeRangeFilter.between(start, end),
                Duration.ofHours(1),
                Collections.emptySet()
            );
            List<AggregationResultGroupedByDuration> groups = await(continuation -> client.aggregateGroupByDuration(request, continuation));
            for (AggregationResultGroupedByDuration group : groups) {
                double value = amount(group.getResult().get(metric));
                if (value <= 0) continue;
                Instant from = group.getStartTime();
                add(type, from, from.plus(Duration.ofHours(1)), group.getZoneOffset()).put("value", value);
            }
        }

        private void workouts(Instant since, Instant end) throws Exception {
            List<ExerciseSessionRecord> records = read(ExerciseSessionRecord.class, since, end);
            for (ExerciseSessionRecord record : records.subList(0, Math.min(records.size(), 200))) {
                JSONObject workout = add("workout", record.getStartTime(), record.getEndTime(), record.getStartZoneOffset());
                workout.put("activity", activityName(record.getExerciseType()));
                double kcal = workoutEnergy(record);
                if (kcal > 0) workout.put("value", kcal).put("unit", "kcal");
            }
        }

        /** 一次运动里的活动消耗：没给这项权限或者读不出就不带。 */
        private double workoutEnergy(ExerciseSessionRecord record) {
            if (!granted.contains(READ_ACTIVE_CALORIES)) return 0;
            try {
                AggregateRequest request = new AggregateRequest(
                    Collections.singleton(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL),
                    TimeRangeFilter.between(record.getStartTime(), record.getEndTime()),
                    Collections.emptySet()
                );
                AggregationResult result = await(continuation -> client.aggregate(request, continuation));
                return amount(result.get(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL));
            } catch (Exception e) {
                return 0;
            }
        }

        /** 一种数据在这段时间里的全部记录，一页页翻完。 */
        private <T extends Record> List<T> read(Class<T> type, Instant since, Instant end) throws Exception {
            List<T> records = new ArrayList<>();
            String page = null;
            do {
                ReadRecordsRequest<T> request = new ReadRecordsRequest<>(
                    JvmClassMappingKt.getKotlinClass(type),
                    TimeRangeFilter.between(since, end),
                    Collections.emptySet(),
                    true,
                    1000,
                    page
                );
                ReadRecordsResponse<T> response = await(continuation -> client.readRecords(request, continuation));
                records.addAll(response.getRecords());
                page = response.getPageToken();
            } while (page != null && !page.isEmpty() && records.size() < MAX_RECORDS);
            return records;
        }

        /** 加一条，时间带上他当时的时区偏移（后端按设备当时的钟点分天）。 */
        private JSONObject add(String type, Instant start, Instant end, ZoneOffset offset) throws JSONException {
            JSONObject sample = new JSONObject();
            sample.put("type", type);
            sample.put("start", iso(start, offset));
            sample.put("end", iso(end, offset));
            samples.add(sample);
            return sample;
        }
    }

    /** 加总出来的数：步数是 Long，消耗是 Energy，距离是 Length。 */
    private static double amount(Object value) {
        if (value instanceof Long) return (Long) value;
        if (value instanceof Energy) return ((Energy) value).getKilocalories();
        if (value instanceof Length) return ((Length) value).getMeters();
        return 0;
    }

    /** T23:15:00+08:00：到秒，带偏移。没记偏移的按手机现在的时区。 */
    private static String iso(Instant instant, ZoneOffset offset) {
        Instant seconds = instant.truncatedTo(ChronoUnit.SECONDS);
        ZoneOffset zone = offset != null ? offset : ZoneId.systemDefault().getRules().getOffset(seconds);
        return OffsetDateTime.ofInstant(seconds, zone).format(DateTimeFormatter.ISO_OFFSET_DATE_TIME);
    }

    /** 不认识的分期不推；躺在床上醒着、起床了都算醒着（后端换算）。 */
    private static String stageName(int stage) {
        switch (stage) {
            case SleepSessionRecord.STAGE_TYPE_AWAKE:
                return "awake";
            case SleepSessionRecord.STAGE_TYPE_AWAKE_IN_BED:
                return "awake_in_bed";
            case SleepSessionRecord.STAGE_TYPE_OUT_OF_BED:
                return "out_of_bed";
            case SleepSessionRecord.STAGE_TYPE_SLEEPING:
                return "sleeping";
            case SleepSessionRecord.STAGE_TYPE_LIGHT:
                return "light";
            case SleepSessionRecord.STAGE_TYPE_DEEP:
                return "deep";
            case SleepSessionRecord.STAGE_TYPE_REM:
                return "rem";
            default:
                return null;
        }
    }

    /** 运动的种类，和 iPhone 那边用同一套名字。 */
    private static String activityName(int type) {
        switch (type) {
            case ExerciseSessionRecord.EXERCISE_TYPE_RUNNING:
            case ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL:
                return "running";
            case ExerciseSessionRecord.EXERCISE_TYPE_WALKING:
                return "walking";
            case ExerciseSessionRecord.EXERCISE_TYPE_BIKING:
            case ExerciseSessionRecord.EXERCISE_TYPE_BIKING_STATIONARY:
                return "cycling";
            case ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_POOL:
            case ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_OPEN_WATER:
                return "swimming";
            case ExerciseSessionRecord.EXERCISE_TYPE_HIKING:
                return "hiking";
            case ExerciseSessionRecord.EXERCISE_TYPE_YOGA:
                return "yoga";
            case ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING:
            case ExerciseSessionRecord.EXERCISE_TYPE_WEIGHTLIFTING:
                return "strength";
            case ExerciseSessionRecord.EXERCISE_TYPE_HIGH_INTENSITY_INTERVAL_TRAINING:
                return "hiit";
            default:
                return "other";
        }
    }

    /** 在当前（后台）线程上等一个 Health Connect 的挂起函数做完。不能在主线程上调。 */
    @SuppressWarnings("unchecked")
    private static <T> T await(Function1<Continuation<? super T>, Object> call) throws InterruptedException {
        return BuildersKt.runBlocking(EmptyCoroutineContext.INSTANCE, (scope, continuation) -> call.invoke((Continuation<? super T>) continuation));
    }
}
