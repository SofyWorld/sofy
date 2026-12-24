package com.example.sofy.wear.data

import android.content.Context
import android.content.SharedPreferences
import androidx.core.content.edit
import java.time.Instant

/** 设备令牌、推送地址，和给界面看的上传状态。 */
class Settings(context: Context) {
    private val prefs: SharedPreferences = context.applicationContext.getSharedPreferences("sofy", Context.MODE_PRIVATE)

    var token: String?
        get() = prefs.getString(KEY_TOKEN, null)
        set(value) = prefs.edit { putString(KEY_TOKEN, value?.trim()) }

    var ingestUrl: String
        get() = prefs.getString(KEY_URL, null) ?: DEFAULT_INGEST_URL
        set(value) = prefs.edit { putString(KEY_URL, value.trim()) }

    var lastUploadAt: Instant?
        get() = prefs.getLong(KEY_LAST_UPLOAD, 0).takeIf { it > 0 }?.let(Instant::ofEpochMilli)
        set(value) = prefs.edit { putLong(KEY_LAST_UPLOAD, value?.toEpochMilli() ?: 0) }

    /** 上一次没推成的原因，推成了清空。 */
    var lastError: String?
        get() = prefs.getString(KEY_ERROR, null)
        set(value) = prefs.edit { putString(KEY_ERROR, value) }

    /** 系统说他睡着的那一刻，醒了以后和醒来的时间一起记成一段睡眠。 */
    var asleepSince: Instant?
        get() = prefs.getLong(KEY_ASLEEP, 0).takeIf { it > 0 }?.let(Instant::ofEpochMilli)
        set(value) = prefs.edit { putLong(KEY_ASLEEP, value?.toEpochMilli() ?: 0) }

    /** 不再连这个账号（换账号、令牌作废）：扔掉令牌和上次推送的时间，界面回到出码。攒着的数据留着，连上新账号再推。 */
    fun forgetConnection(reason: String?) {
        prefs.edit {
            remove(KEY_TOKEN)
            remove(KEY_LAST_UPLOAD)
            putString(KEY_ERROR, reason)
        }
    }

    /** 令牌的样子对不对（sfh_<用户 id>_<43 位>），不对的不存。 */
    fun acceptsToken(candidate: String): Boolean = TOKEN_PATTERN.matches(candidate.trim())

    companion object {
        const val DEFAULT_INGEST_URL = "https://api.example.com/v1/health/ingest"
        private val TOKEN_PATTERN = Regex("^sfh_[0-9a-f-]{36}_[A-Za-z0-9_-]{43}$")
        private const val KEY_TOKEN = "token"
        private const val KEY_URL = "ingest_url"
        private const val KEY_LAST_UPLOAD = "last_upload"
        private const val KEY_ERROR = "last_error"
        private const val KEY_ASLEEP = "asleep_since"
    }
}
