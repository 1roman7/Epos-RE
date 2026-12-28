package ru.epos.fast

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.ActivityManager
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobScheduler
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Shader
import android.graphics.drawable.AdaptiveIconDrawable
import android.os.Build
import android.os.PowerManager
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale
import java.util.concurrent.atomic.AtomicInteger

object MarkNotificationHelper {
    private const val CHANNEL_ID = "epos_marks"
    private const val JOB_ID = 4107
    private const val POLL_ALARM_REQUEST_CODE = 4108
    private const val POLL_PREFS_NAME = "epos_poll_prefs"
    private const val KEY_CONSECUTIVE_FAILS = "consecutive_fails"
    const val POLL_INTERVAL_MS = 30_000L
    private const val PREF_NOTIF_ENABLED = "markNotificationsEnabled"
    private const val PREF_KNOWN_MARKS = "knownMarkKeys"
    private const val PREF_KNOWN_MARKS_V2 = "knownMarkKeysV2"
    private const val KNOWN_MARKS_SP_NAME = "epos_known_marks_store"
    private const val KEY_KNOWN_MARKS_PREFIX = "known_v2_student_"
    private const val KEY_LEGACY_MIGRATED = "legacy_prefs_migrated_v1"

    private val knownMarksLock = Any()

    @Volatile
    var isAppInForeground: Boolean = false

    const val ACTION_OPEN_MARK_LESSON = "io.github.eposre.app.ACTION_OPEN_MARK_LESSON"
    const val EXTRA_NOTIF_OPEN_TAB = "notif_open_tab"
    const val EXTRA_NOTIF_DATE = "notif_date"
    const val EXTRA_NOTIF_SCHEDULE_ID = "notif_schedule_id"
    const val EXTRA_NOTIF_LESSON_ID = "notif_lesson_id"
    const val EXTRA_NOTIF_SUBJECT = "notif_subject"
    const val EXTRA_NOTIF_MARK = "notif_mark"

    private val notifSeq = AtomicInteger(1000)

    private val STYLE_ALIASES = mapOf(
        "guofeng" to "ru.epos.fast.LauncherGuofeng",
        "pixel" to "ru.epos.fast.LauncherPixel",
    )

    private val ISO_DATE_RE = Regex("""^(\d{4})-(\d{2})-(\d{2})""")
    private val RU_DATE_RE = Regex("""^(\d{1,2})\.(\d{1,2})\.(\d{2,4})""")
    private val MULTI_WS_RE = Regex("""\s+""")

    fun normalizeStyle(styleId: String?): String =
        if (styleId != null && styleId in STYLE_ALIASES) styleId else "pixel"

    fun ensureValidLauncherIcon(context: Context) {
        val saved = RustCore.getStringPref(context, "uiStyle", "pixel")
        val normalized = normalizeStyle(saved)
        if (normalized != saved) {
            RustCore.setStringPref(context, "uiStyle", normalized)
        }
        syncLauncherAliases(context, normalized)
    }

    fun switchLauncherIcon(context: Context, styleId: String) {
        val normalized = normalizeStyle(styleId)
        syncLauncherAliases(context, normalized)
    }

    private fun isAliasEffectivelyEnabled(state: Int, aliasId: String): Boolean = when (state) {
        PackageManager.COMPONENT_ENABLED_STATE_ENABLED -> true
        PackageManager.COMPONENT_ENABLED_STATE_DISABLED -> false
        else -> aliasId == "pixel"
    }

    private fun syncLauncherAliases(context: Context, normalizedStyle: String) {
        val targetAlias = STYLE_ALIASES[normalizedStyle]!!
        val pm = context.packageManager
        val pkg = context.packageName

        // Enable target alias first so launcher never temporarily loses the app icon
        val targetCn = ComponentName(pkg, targetAlias)
        val targetState = runCatching { pm.getComponentEnabledSetting(targetCn) }
            .getOrDefault(PackageManager.COMPONENT_ENABLED_STATE_DEFAULT)
        if (!isAliasEffectivelyEnabled(targetState, normalizedStyle)) {
            runCatching {
                pm.setComponentEnabledSetting(
                    targetCn,
                    PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
                    PackageManager.DONT_KILL_APP,
                )
            }
        }

        // Disable inactive aliases only if their effective state is currently enabled
        for ((id, cls) in STYLE_ALIASES) {
            if (id != normalizedStyle) {
                val cn = ComponentName(pkg, cls)
                val state = runCatching { pm.getComponentEnabledSetting(cn) }
                    .getOrDefault(PackageManager.COMPONENT_ENABLED_STATE_DEFAULT)
                if (isAliasEffectivelyEnabled(state, id)) {
                    runCatching {
                        pm.setComponentEnabledSetting(
                            cn,
                            PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                            PackageManager.DONT_KILL_APP,
                        )
                    }
                }
            }
        }
    }

    fun styleAvatarBitmap(context: Context, styleId: String? = null, sizePx: Int = 192): Bitmap? {
        val activeStyle = normalizeStyle(styleId ?: RustCore.getStringPref(context, "uiStyle", "pixel"))
        val roundRes = when (activeStyle) {
            "guofeng" -> R.mipmap.ic_launcher_guofeng_round
            else -> R.mipmap.ic_launcher_pixel_round
        }
        val fallbackBg = when (activeStyle) {
            "guofeng" -> Color.parseColor("#05082B")
            else -> Color.parseColor("#D2E4FD")
        }
        val drawable = ContextCompat.getDrawable(context, roundRes)?.mutate() ?: return null
        val size = sizePx.coerceAtLeast(64)
        val src = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val srcCanvas = Canvas(src)
        srcCanvas.drawColor(fallbackBg)

        val half = size / 2f
        srcCanvas.save()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && drawable is AdaptiveIconDrawable) {
            // Map 108dp adaptive layers into 72dp viewport (pad = size / 4) with subtle 1.08x center zoom
            // so outer bevels and OEM squircle masks never leave a frame or transparent corners.
            srcCanvas.scale(1.08f, 1.08f, half, half)
            val pad = size / 4
            drawable.background?.let { bg ->
                bg.setBounds(-pad, -pad, size + pad, size + pad)
                bg.draw(srcCanvas)
            }
            drawable.foreground?.let { fg ->
                fg.setBounds(-pad, -pad, size + pad, size + pad)
                fg.draw(srcCanvas)
            }
        } else {
            srcCanvas.scale(1.16f, 1.16f, half, half)
            drawable.setBounds(0, 0, size, size)
            drawable.draw(srcCanvas)
        }
        srcCanvas.restore()

        val out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val outCanvas = Canvas(out)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply {
            shader = BitmapShader(src, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP)
        }
        outCanvas.drawCircle(half, half, half, paint)
        src.recycle()
        return out
    }

    @SuppressLint("ResourceType")
    fun applyTaskDescription(activity: Activity, styleId: String? = null) {
        val activeStyle = normalizeStyle(styleId ?: RustCore.getStringPref(activity, "uiStyle", "pixel"))
        val label = runCatching { activity.getString(R.string.app_name) }.getOrDefault("ЭПОС")
        val iconRes = when (activeStyle) {
            "guofeng" -> R.mipmap.ic_launcher_guofeng
            else -> R.mipmap.ic_launcher_pixel
        }
        val rawPrimary = when (activeStyle) {
            "guofeng" -> Color.parseColor("#091540")
            else -> Color.parseColor("#1A73E8")
        }
        val opaquePrimary = rawPrimary or 0xFF000000.toInt()
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                val td = ActivityManager.TaskDescription.Builder()
                    .setLabel(label)
                    .setIcon(iconRes)
                    .setPrimaryColor(opaquePrimary)
                    .build()
                activity.setTaskDescription(td)
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                @Suppress("DEPRECATION")
                val td = ActivityManager.TaskDescription(label, iconRes, opaquePrimary)
                activity.setTaskDescription(td)
            } else {
                val bmp = styleAvatarBitmap(activity, activeStyle)
                @Suppress("DEPRECATION")
                val td = ActivityManager.TaskDescription(label, bmp, opaquePrimary)
                activity.setTaskDescription(td)
            }
        }
    }

    fun isEnabled(context: Context): Boolean {
        val v = RustCore.getStringPref(context, PREF_NOTIF_ENABLED, "true")
        return v != "false"
    }

    fun setEnabled(context: Context, enabled: Boolean) {
        RustCore.setStringPref(context, PREF_NOTIF_ENABLED, if (enabled) "true" else "false")
        if (enabled && hasPostPermission(context) && RustCore.hasActiveSession(context)) {
            scheduleBackgroundCheck(context)
        } else {
            cancelBackgroundCheck(context)
        }
    }

    fun hasPostPermission(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true
        return ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
    }

    fun ensureChannel(context: Context) {
        val mgr = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        val existing = mgr.getNotificationChannel(CHANNEL_ID)
        if (existing != null) return
        val ch = NotificationChannel(
            CHANNEL_ID,
            "Новые оценки ЭПОС",
            NotificationManager.IMPORTANCE_DEFAULT,
        ).apply {
            description = "Мгновенные уведомления о выставлении новых оценок"
            enableLights(true)
            lightColor = Color.parseColor("#2E6BFF")
        }
        mgr.createNotificationChannel(ch)
    }

    private fun styleNotifIconAndAccent(styleId: String): Pair<Int, Int> = when (styleId) {
        "guofeng" -> R.drawable.ic_notif_guofeng to Color.parseColor("#1B2CC1")
        else -> R.drawable.ic_notif_pixel to Color.parseColor("#1A73E8")
    }

    private fun buildPollPendingIntent(context: Context): PendingIntent {
        val intent = Intent(context, MarkPollReceiver::class.java).apply {
            action = MarkPollReceiver.ACTION_POLL_MARKS
        }
        return PendingIntent.getBroadcast(
            context,
            POLL_ALARM_REQUEST_CODE,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    fun canScheduleExactPoll(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true
        val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return false
        return runCatching { am.canScheduleExactAlarms() }.getOrDefault(false)
    }

    fun isIgnoringBatteryOptimizations(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true
        val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return false
        return runCatching { pm.isIgnoringBatteryOptimizations(context.packageName) }.getOrDefault(false)
    }

    fun getBackgroundPollState(context: Context): JSONObject {
        val exactAllowed = canScheduleExactPoll(context)
        val ignoringBattery = isIgnoringBatteryOptimizations(context)
        return JSONObject().apply {
            put("exactAlarmAllowed", exactAllowed)
            put("ignoringBatteryOptimizations", ignoringBattery)
            put("pollIntervalSec", (POLL_INTERVAL_MS / 1000L).toInt())
            put("fastBackgroundReady", exactAllowed && ignoringBattery)
        }
    }

    fun recordPollOutcomeAndNextDelay(context: Context, ok: Boolean): Long {
        val sp = context.applicationContext.getSharedPreferences(POLL_PREFS_NAME, Context.MODE_PRIVATE)
        if (ok) {
            if (sp.getInt(KEY_CONSECUTIVE_FAILS, 0) != 0) {
                sp.edit().putInt(KEY_CONSECUTIVE_FAILS, 0).apply()
            }
            return POLL_INTERVAL_MS
        }
        val fails = (sp.getInt(KEY_CONSECUTIVE_FAILS, 0) + 1).coerceAtMost(10)
        sp.edit().putInt(KEY_CONSECUTIVE_FAILS, fails).apply()
        return when {
            fails >= 6 -> 120_000L
            fails >= 3 -> 60_000L
            else -> POLL_INTERVAL_MS
        }
    }

    fun scheduleNextPollAlarm(context: Context, delayMs: Long = POLL_INTERVAL_MS) {
        val appCtx = context.applicationContext
        if (!isEnabled(appCtx) || !hasPostPermission(appCtx) || !RustCore.hasActiveSession(appCtx)) {
            cancelPollAlarm(appCtx)
            return
        }
        if (isAppInForeground) {
            cancelPollAlarm(appCtx)
            return
        }
        val am = appCtx.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val pi = buildPollPendingIntent(appCtx)
        val safeDelay = delayMs.coerceAtLeast(15_000L)
        val triggerAt = SystemClock.elapsedRealtime() + safeDelay
        runCatching {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms()) {
                am.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi)
            } else {
                am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi)
            }
        }.onFailure {
            runCatching {
                am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi)
            }
        }
    }

    fun pauseForegroundAlarm(context: Context) {
        cancelPollAlarm(context.applicationContext)
    }

    private fun cancelPollAlarm(context: Context) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val pi = buildPollPendingIntent(context)
        runCatching { am.cancel(pi) }
    }

    fun clearKnownMarks(context: Context) {
        synchronized(knownMarksLock) {
            val appCtx = context.applicationContext
            runCatching {
                appCtx.getSharedPreferences(KNOWN_MARKS_SP_NAME, Context.MODE_PRIVATE)
                    .edit()
                    .clear()
                    .commit()
            }
            runCatching {
                appCtx.deleteSharedPreferences(KNOWN_MARKS_SP_NAME)
            }
        }
    }

    private fun resolveKnownMarksStudentKey(context: Context, liveJson: JSONObject): String {
        val fromLive = liveJson.optLong("selectedStudentId", 0L)
            .takeIf { it > 0L }
            ?: liveJson.optJSONArray("students")?.optJSONObject(0)?.optLong("id", 0L)?.takeIf { it > 0L }
            ?: 0L
        val sid = if (fromLive > 0L) {
            fromLive
        } else {
            RustCore.getStringPref(context, "selectedStudentId", "").toLongOrNull()?.takeIf { it > 0L }
                ?: RustCore.getStringPref(context, "eposProfileId", "").toLongOrNull()?.takeIf { it > 0L }
                ?: 0L
        }
        return if (sid > 0L) "$KEY_KNOWN_MARKS_PREFIX$sid" else "${KEY_KNOWN_MARKS_PREFIX}default"
    }

    fun scheduleBackgroundCheck(context: Context) {
        val appCtx = context.applicationContext
        if (!isEnabled(appCtx) || !hasPostPermission(appCtx) || !RustCore.hasActiveSession(appCtx)) {
            cancelBackgroundCheck(appCtx)
            return
        }
        val scheduler = appCtx.getSystemService(Context.JOB_SCHEDULER_SERVICE) as? JobScheduler
        if (scheduler != null) {
            val info = JobInfo.Builder(JOB_ID, ComponentName(appCtx, MarkCheckJobService::class.java))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPeriodic(15 * 60 * 1000L)
                .setPersisted(true)
                .build()
            runCatching { scheduler.schedule(info) }
        }
        scheduleNextPollAlarm(appCtx, POLL_INTERVAL_MS)
    }

    fun cancelBackgroundCheck(context: Context) {
        val appCtx = context.applicationContext
        cancelPollAlarm(appCtx)
        val scheduler = appCtx.getSystemService(Context.JOB_SCHEDULER_SERVICE) as? JobScheduler ?: return
        runCatching { scheduler.cancel(JOB_ID) }
    }

    fun showMarkNotification(
        context: Context,
        title: String,
        text: String,
        styleId: String? = null,
        targetDateIso: String = "",
        targetScheduleId: Long = 0L,
        targetLessonId: Long = 0L,
        targetSubject: String = "",
        targetMark: String = "",
    ) {
        if (!hasPostPermission(context)) return
        ensureChannel(context)
        val activeStyle = normalizeStyle(styleId ?: RustCore.getStringPref(context, "uiStyle", "pixel"))
        val (smallIcon, accent) = styleNotifIconAndAccent(activeStyle)
        val largeAvatar = styleAvatarBitmap(context, activeStyle)

        val seq = notifSeq.incrementAndGet()
        val notifId = (((System.currentTimeMillis() and 0x0FFFFFFF).toInt()) xor seq).let {
            if (it <= 0) seq else it
        }

        val intent = Intent(context, MainActivity::class.java).apply {
            action = ACTION_OPEN_MARK_LESSON
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(EXTRA_NOTIF_OPEN_TAB, "diary")
            putExtra(EXTRA_NOTIF_DATE, targetDateIso)
            putExtra(EXTRA_NOTIF_SCHEDULE_ID, targetScheduleId)
            putExtra(EXTRA_NOTIF_LESSON_ID, targetLessonId)
            putExtra(EXTRA_NOTIF_SUBJECT, targetSubject)
            putExtra(EXTRA_NOTIF_MARK, targetMark)
        }
        val pi = PendingIntent.getActivity(
            context,
            notifId,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val builder = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(smallIcon)
            .setColor(accent)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setAutoCancel(true)
            .setContentIntent(pi)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)

        if (largeAvatar != null) {
            builder.setLargeIcon(largeAvatar)
        }

        runCatching {
            NotificationManagerCompat.from(context).notify(notifId, builder.build())
        }
    }

    data class MarkDigest(
        val key: String,
        val subject: String,
        val value: String,
        val info: String,
        val dateIso: String = "",
        val scheduleId: Long = 0L,
        val lessonId: Long = 0L,
        val subjNorm: String = normalizeTextKey(subject),
    )

    private data class LessonMatch(
        val scheduleId: Long,
        val lessonId: Long,
        val subjectId: Long,
        val subjectName: String,
        val subjectNorm: String,
        val dateIso: String,
    )

    private data class PmCandidate(
        val digest: MarkDigest,
        val triple: Triple<String, String, String>,
        val quad: List<String>,
    )

    private fun JSONObject.optCleanString(key: String): String {
        if (isNull(key)) return ""
        val v = optString(key, "").trim()
        return if (v.equals("null", ignoreCase = true)) "" else v
    }

    private fun normalizeTextKey(raw: String?): String =
        raw?.trim()?.replace(MULTI_WS_RE, " ")?.lowercase(Locale.ROOT).orEmpty()

    fun normalizeDateIso(raw: String?): String {
        val s = raw?.trim().orEmpty()
        if (s.isBlank()) return ""
        val isoMatch = ISO_DATE_RE.find(s)
        if (isoMatch != null) return isoMatch.value
        val ruMatch = RU_DATE_RE.find(s)
        if (ruMatch != null) {
            val dd = ruMatch.groupValues[1].padStart(2, '0')
            val mm = ruMatch.groupValues[2].padStart(2, '0')
            val yyyyRaw = ruMatch.groupValues[3]
            val yyyy = if (yyyyRaw.length == 2) "20$yyyyRaw" else yyyyRaw
            return "$yyyy-$mm-$dd"
        }
        return s
    }

    private fun formatDisplayDate(dateIso: String): String {
        val m = ISO_DATE_RE.find(dateIso) ?: return dateIso
        return "${m.groupValues[3]}.${m.groupValues[2]}.${m.groupValues[1]}"
    }

    fun extractMarkValue(m: JSONObject): String {
        val v0 = m.optJSONArray("values")?.optJSONObject(0)
        if (v0 != null) {
            val gradeObj = v0.optJSONObject("grade")
            val orig = v0.optCleanString("original")
                .ifBlank { gradeObj?.optCleanString("origin").orEmpty() }
                .ifBlank { v0.optCleanString("value") }
            if (orig.isNotBlank()) return orig
            val five = v0.optInt("five", 0).takeIf { it > 0 }
                ?: gradeObj?.optInt("five", 0)?.takeIf { it > 0 }
            if (five != null) return five.toString()
        }
        return m.optCleanString("value")
            .ifBlank { m.optCleanString("name") }
    }

    private fun parseStringSetJson(raw: String): MutableSet<String> {
        if (raw.isBlank()) return mutableSetOf()
        return runCatching {
            val arr = JSONArray(raw)
            val out = LinkedHashSet<String>(arr.length())
            for (i in 0 until arr.length()) {
                val item = arr.optString(i, "").trim()
                if (item.isNotBlank()) out.add(item)
            }
            out
        }.getOrElse { mutableSetOf() }
    }

    fun inspectAndNotifyNewMarks(context: Context, liveJson: JSONObject, allowBaseline: Boolean = true) {
        // 1) Dictionaries: subjects & controlForms
        val subjMap = mutableMapOf<Long, String>()
        val subjectsArr = liveJson.optJSONArray("subjects") ?: JSONArray()
        for (i in 0 until subjectsArr.length()) {
            val s = subjectsArr.optJSONObject(i) ?: continue
            val id = s.optLong("id", 0L)
            val name = s.optCleanString("name").ifBlank { s.optCleanString("short_name") }
            if (id > 0L && name.isNotBlank()) {
                subjMap[id] = name
            }
        }

        val cfMap = mutableMapOf<Long, String>()
        val cfArr = liveJson.optJSONArray("controlForms") ?: JSONArray()
        for (i in 0 until cfArr.length()) {
            val cf = cfArr.optJSONObject(i) ?: continue
            val id = cf.optLong("id", 0L)
            val name = cf.optCleanString("name")
            if (id > 0L && name.isNotBlank()) {
                cfMap[id] = name
            }
        }

        // 2) Lesson index from scheduleItems + ecScheduleItems
        val lessonByScheduleId = mutableMapOf<Long, LessonMatch>()
        val lessonByLessonId = mutableMapOf<Long, LessonMatch>()
        val lessonBySubjIdDate = mutableMapOf<Pair<Long, String>, LessonMatch>()
        val lessonBySubjNormDate = mutableMapOf<Pair<String, String>, LessonMatch>()

        for (arrKey in listOf("scheduleItems", "ecScheduleItems")) {
            val arr = liveJson.optJSONArray(arrKey) ?: continue
            for (i in 0 until arr.length()) {
                val it = arr.optJSONObject(i) ?: continue
                val schedId = it.optLong("id", 0L)
                val lId = it.optLong("lesson_id", 0L).takeIf { v -> v > 0L } ?: schedId
                val subjId = it.optLong("subject_id", 0L)
                val subjName = it.optCleanString("subject_name")
                    .ifBlank { it.optCleanString("ec_activity_name") }
                    .ifBlank { subjMap[subjId].orEmpty() }
                val subjNorm = normalizeTextKey(subjName)
                val dateIso = normalizeDateIso(
                    it.optCleanString("iso_date_time").ifBlank { it.optCleanString("date") }
                )
                val lm = LessonMatch(
                    scheduleId = schedId,
                    lessonId = lId,
                    subjectId = subjId,
                    subjectName = subjName,
                    subjectNorm = subjNorm,
                    dateIso = dateIso,
                )
                if (schedId > 0L && !lessonByScheduleId.containsKey(schedId)) {
                    lessonByScheduleId[schedId] = lm
                }
                if (lId > 0L && !lessonByLessonId.containsKey(lId)) {
                    lessonByLessonId[lId] = lm
                }
                if (subjId > 0L && dateIso.isNotBlank() && !lessonBySubjIdDate.containsKey(subjId to dateIso)) {
                    lessonBySubjIdDate[subjId to dateIso] = lm
                }
                if (subjNorm.isNotBlank() && dateIso.isNotBlank() && !lessonBySubjNormDate.containsKey(subjNorm to dateIso)) {
                    lessonBySubjNormDate[subjNorm to dateIso] = lm
                }
            }
        }

        val collected = mutableListOf<MarkDigest>()
        val seenMidKeys = HashSet<String>()
        val marksCount = mutableMapOf<Triple<String, String, String>, Int>()
        val marksCountExact = mutableMapOf<List<String>, Int>()
        val syntheticMidOcc = mutableMapOf<List<String>, Int>()

        // 3) Source #1: /core/api/marks (unique MID|<id>)
        val marksArr = liveJson.optJSONArray("marks") ?: JSONArray()
        for (i in 0 until marksArr.length()) {
            val m = marksArr.optJSONObject(i) ?: continue
            val markStr = extractMarkValue(m)
            if (markStr.isBlank()) continue

            val mid = m.optLong("id", 0L)
            val sid = m.optLong("subject_id", 0L)
            val rawSchedLessonId = m.optLong("schedule_lesson_id", 0L)
            val rawLessonId = m.optLong("lesson_id", 0L)

            val rawDate = m.optCleanString("date")
                .ifBlank { m.optCleanString("point_date") }
                .ifBlank { m.optCleanString("created_at") }
            val parsedDateIso = normalizeDateIso(rawDate)

            val preMatched = lessonByScheduleId[rawSchedLessonId]
                ?: lessonByLessonId[rawSchedLessonId]
                ?: lessonByLessonId[rawLessonId]
                ?: (if (sid > 0L && parsedDateIso.isNotBlank()) lessonBySubjIdDate[sid to parsedDateIso] else null)

            val subj = subjMap[sid]?.takeIf { it.isNotBlank() }
                ?: m.optCleanString("subject_name").takeIf { it.isNotBlank() }
                ?: preMatched?.subjectName?.takeIf { it.isNotBlank() }
                ?: "Предмет"
            val subjNorm = normalizeTextKey(subj)
            val matched = preMatched
                ?: (if (subjNorm.isNotBlank() && parsedDateIso.isNotBlank()) lessonBySubjNormDate[subjNorm to parsedDateIso] else null)

            val dateIso = parsedDateIso.ifBlank { matched?.dateIso.orEmpty() }
            val finalScheduleId = rawSchedLessonId.takeIf { it > 0L } ?: matched?.scheduleId ?: 0L
            val finalLessonId = rawLessonId.takeIf { it > 0L } ?: matched?.lessonId ?: finalScheduleId

            val cfId = m.optLong("control_form_id", 0L)
            val cf = cfMap[cfId]?.takeIf { it.isNotBlank() }
                ?: m.optCleanString("control_form_name")
                    .ifBlank { m.optCleanString("name") }
                    .ifBlank { "Оценка" }
            val cfNorm = normalizeTextKey(cf)

            val key = if (mid > 0L) {
                "MID|$mid"
            } else {
                val sig = listOf(subjNorm, dateIso, markStr, cfNorm)
                val occ = syntheticMidOcc[sig] ?: 0
                syntheticMidOcc[sig] = occ + 1
                "MIDF|$subjNorm|$dateIso|$markStr|$cfNorm|$occ"
            }
            if (!seenMidKeys.add(key)) continue

            val triple = Triple(subjNorm, dateIso, markStr)
            marksCount[triple] = (marksCount[triple] ?: 0) + 1
            val quad = listOf(subjNorm, dateIso, markStr, cfNorm)
            marksCountExact[quad] = (marksCountExact[quad] ?: 0) + 1

            val info = listOf(cf, formatDisplayDate(dateIso)).filter { it.isNotBlank() }.joinToString(" · ")
            collected.add(
                MarkDigest(
                    key = key,
                    subject = subj,
                    value = markStr,
                    info = info,
                    dateIso = dateIso,
                    scheduleId = finalScheduleId,
                    lessonId = finalLessonId,
                    subjNorm = subjNorm,
                )
            )
        }

        // 4) Source #2: progressMarks (/reports/api/progress/json)
        // Deduplicate overlapping periods (semester / quarter / module) by taking per-period occurrence index
        // and keeping the union across periods without summing duplicates across periods.
        val pmCandidates = LinkedHashMap<String, PmCandidate>()
        val progress = liveJson.optJSONArray("progressMarks") ?: JSONArray()
        for (i in 0 until progress.length()) {
            val prog = progress.optJSONObject(i) ?: continue
            val subj = prog.optCleanString("subject_name").ifBlank { "Предмет" }
            val subjNorm = normalizeTextKey(subj)
            val periods = prog.optJSONArray("periods") ?: continue
            for (pIdx in 0 until periods.length()) {
                val period = periods.optJSONObject(pIdx) ?: continue
                if (period.optBoolean("is_year_mark", false)) continue
                val marks = period.optJSONArray("marks") ?: continue
                val periodCounter = mutableMapOf<List<String>, Int>()
                for (mIdx in 0 until marks.length()) {
                    val m = marks.optJSONObject(mIdx) ?: continue
                    val markStr = extractMarkValue(m)
                    if (markStr.isBlank()) continue

                    val rawDt = m.optCleanString("date")
                        .ifBlank { m.optCleanString("point_date") }
                        .ifBlank { m.optCleanString("created_at") }
                    val dateIso = normalizeDateIso(rawDt)
                    val cf = m.optCleanString("control_form_name").ifBlank { "Оценка" }
                    val cfNorm = normalizeTextKey(cf)

                    val quad = listOf(subjNorm, dateIso, markStr, cfNorm)
                    val occIdx = periodCounter[quad] ?: 0
                    periodCounter[quad] = occIdx + 1

                    val pmKey = "PM|$subjNorm|$dateIso|$markStr|$cfNorm|$occIdx"
                    if (!pmCandidates.containsKey(pmKey)) {
                        val matched = if (subjNorm.isNotBlank() && dateIso.isNotBlank()) {
                            lessonBySubjNormDate[subjNorm to dateIso]
                        } else {
                            null
                        }
                        val info = listOf(cf, formatDisplayDate(dateIso)).filter { it.isNotBlank() }.joinToString(" · ")
                        pmCandidates[pmKey] = PmCandidate(
                            digest = MarkDigest(
                                key = pmKey,
                                subject = subj,
                                value = markStr,
                                info = info,
                                dateIso = dateIso,
                                scheduleId = matched?.scheduleId ?: 0L,
                                lessonId = matched?.lessonId ?: matched?.scheduleId ?: 0L,
                                subjNorm = subjNorm,
                            ),
                            triple = Triple(subjNorm, dateIso, markStr),
                            quad = quad,
                        )
                    }
                }
            }
        }

        // Ignore occurrences already covered by Source #1 (/core/api/marks);
        // match exact controlForm first, then remaining (subjNorm, dateIso, markStr) budget.
        val remainingTriple = marksCount.toMutableMap()
        val remainingExact = marksCountExact.toMutableMap()
        val coveredPmKeys = mutableListOf<String>()
        val unmatchedPm = mutableListOf<Pair<String, PmCandidate>>()

        for ((pmKey, candidate) in pmCandidates) {
            val exactAvail = remainingExact[candidate.quad] ?: 0
            val tripleAvail = remainingTriple[candidate.triple] ?: 0
            if (exactAvail > 0 && tripleAvail > 0) {
                remainingExact[candidate.quad] = exactAvail - 1
                remainingTriple[candidate.triple] = tripleAvail - 1
                coveredPmKeys.add(pmKey)
            } else {
                unmatchedPm.add(pmKey to candidate)
            }
        }
        for ((pmKey, candidate) in unmatchedPm) {
            val tripleAvail = remainingTriple[candidate.triple] ?: 0
            if (tripleAvail > 0) {
                remainingTriple[candidate.triple] = tripleAvail - 1
                coveredPmKeys.add(pmKey)
            } else {
                collected.add(candidate.digest)
            }
        }

        if (collected.isEmpty()) return

        // 5) Baseline / one-time migration into dedicated student-keyed SharedPreferences store
        val allCurrentKeys = (collected.map { it.key } + coveredPmKeys).distinct()
        val appCtx = context.applicationContext
        val studentKey = resolveKnownMarksStudentKey(appCtx, liveJson)

        val toNotify: List<MarkDigest> = synchronized(knownMarksLock) {
            val sp = appCtx.getSharedPreferences(KNOWN_MARKS_SP_NAME, Context.MODE_PRIVATE)
            var knownV2Set = parseStringSetJson(sp.getString(studentKey, "").orEmpty())
            val legacyMigrated = sp.getBoolean(KEY_LEGACY_MIGRATED, false)

            if (!legacyMigrated) {
                val legacyV2Raw = RustCore.getStringPref(appCtx, PREF_KNOWN_MARKS_V2, "")
                val legacyRaw = RustCore.getStringPref(appCtx, PREF_KNOWN_MARKS, "")
                if (knownV2Set.isEmpty()) {
                    if (legacyV2Raw.isNotBlank()) {
                        knownV2Set = parseStringSetJson(legacyV2Raw)
                        sp.edit()
                            .putString(studentKey, JSONArray(knownV2Set.toList()).toString())
                            .putBoolean(KEY_LEGACY_MIGRATED, true)
                            .apply()
                        RustCore.removePrefs(appCtx, PREF_KNOWN_MARKS, PREF_KNOWN_MARKS_V2)
                    } else {
                        val legacyArr = runCatching { JSONArray(legacyRaw) }.getOrNull()
                        if (legacyArr != null && legacyArr.length() > 0) {
                            val migratedSet = LinkedHashSet<String>()
                            val legacyPeriodCounts = mutableMapOf<String, MutableMap<Triple<String, String, String>, Int>>()
                            val legacyFallbackCounts = mutableMapOf<Triple<String, String, String>, Int>()

                            for (i in 0 until legacyArr.length()) {
                                val lk = legacyArr.optString(i, "").trim()
                                if (lk.isBlank()) continue
                                val parts = lk.split('|')
                                when (parts.firstOrNull()) {
                                    "M" -> {
                                        if (parts.size == 2 && parts[1].toLongOrNull() != null) {
                                            migratedSet.add("MID|${parts[1]}")
                                        } else if (parts.size >= 4) {
                                            val subjNorm = normalizeTextKey(parts[1])
                                            val dateIso = normalizeDateIso(parts[2])
                                            val markVal = parts[3].trim()
                                            if (subjNorm.isNotBlank() && markVal.isNotBlank()) {
                                                val t = Triple(subjNorm, dateIso, markVal)
                                                legacyFallbackCounts[t] = (legacyFallbackCounts[t] ?: 0) + 1
                                            }
                                        }
                                    }
                                    "P" -> {
                                        if (parts.size >= 5) {
                                            val subjNorm = normalizeTextKey(parts[1])
                                            val pName = parts[2].trim()
                                            val dateIso = normalizeDateIso(parts[3])
                                            val markVal = parts[4].trim()
                                            if (subjNorm.isNotBlank() && markVal.isNotBlank()) {
                                                val t = Triple(subjNorm, dateIso, markVal)
                                                val pMap = legacyPeriodCounts.getOrPut(pName) { mutableMapOf() }
                                                pMap[t] = (pMap[t] ?: 0) + 1
                                            }
                                        }
                                    }
                                    "MID", "PM", "MIDF" -> {
                                        migratedSet.add(lk)
                                    }
                                }
                            }

                            val legacyBudget = mutableMapOf<Triple<String, String, String>, Int>()
                            for (pMap in legacyPeriodCounts.values) {
                                for ((t, cnt) in pMap) {
                                    val cur = legacyBudget[t] ?: 0
                                    if (cnt > cur) legacyBudget[t] = cnt
                                }
                            }
                            for ((t, cnt) in legacyFallbackCounts) {
                                val cur = legacyBudget[t] ?: 0
                                if (cnt > cur) legacyBudget[t] = cnt
                            }

                            val newItems = mutableListOf<MarkDigest>()
                            for (item in collected) {
                                if (item.key in migratedSet) continue
                                val t = Triple(item.subjNorm, item.dateIso, item.value)
                                val avail = legacyBudget[t] ?: 0
                                if (avail > 0) {
                                    legacyBudget[t] = avail - 1
                                    migratedSet.add(item.key)
                                } else {
                                    newItems.add(item)
                                }
                            }

                            migratedSet.addAll(allCurrentKeys)
                            sp.edit()
                                .putString(studentKey, JSONArray(migratedSet.toList()).toString())
                                .putBoolean(KEY_LEGACY_MIGRATED, true)
                                .apply()
                            RustCore.removePrefs(appCtx, PREF_KNOWN_MARKS, PREF_KNOWN_MARKS_V2)
                            return@synchronized newItems
                        } else {
                            sp.edit().putBoolean(KEY_LEGACY_MIGRATED, true).apply()
                            if (legacyRaw.isNotBlank() || legacyV2Raw.isNotBlank()) {
                                RustCore.removePrefs(appCtx, PREF_KNOWN_MARKS, PREF_KNOWN_MARKS_V2)
                            }
                        }
                    }
                } else {
                    sp.edit().putBoolean(KEY_LEGACY_MIGRATED, true).apply()
                    if (legacyRaw.isNotBlank() || legacyV2Raw.isNotBlank()) {
                        RustCore.removePrefs(appCtx, PREF_KNOWN_MARKS, PREF_KNOWN_MARKS_V2)
                    }
                }
            }

            if (knownV2Set.isEmpty()) {
                if (!allowBaseline) {
                    // Do not establish baseline from a partial delta fetch
                    return@synchronized emptyList<MarkDigest>()
                }
                // Silent baseline for new user or newly selected student profile
                sp.edit().putString(studentKey, JSONArray(allCurrentKeys).toString()).apply()
                return@synchronized emptyList<MarkDigest>()
            }

            val newItems = collected.filter { it.key !in knownV2Set }
            val needsPersist = newItems.isNotEmpty() || allCurrentKeys.any { it !in knownV2Set }
            if (needsPersist) {
                knownV2Set.addAll(allCurrentKeys)
                sp.edit().putString(studentKey, JSONArray(knownV2Set.toList()).toString()).apply()
            }
            newItems
        }

        if (toNotify.isNotEmpty() && isEnabled(appCtx)) {
            notifyMarkDigests(appCtx, toNotify)
        }
    }

    private fun notifyMarkDigests(context: Context, newItems: List<MarkDigest>) {
        if (newItems.isEmpty()) return
        if (newItems.size == 1) {
            val m = newItems[0]
            showMarkNotification(
                context = context,
                title = "Новая оценка: ${m.value} по «${m.subject}»",
                text = m.info.ifBlank { "Выставлена новая отметка в ЭПОС" },
                targetDateIso = m.dateIso,
                targetScheduleId = m.scheduleId,
                targetLessonId = m.lessonId,
                targetSubject = m.subject,
                targetMark = m.value,
            )
        } else {
            val primary = newItems.maxWithOrNull(
                compareBy<MarkDigest> { it.dateIso }
                    .thenBy { if (it.scheduleId > 0L || it.lessonId > 0L) 1 else 0 }
            ) ?: newItems.first()
            val summary = newItems.take(4).joinToString(", ") { "${it.subject}: ${it.value}" }
            showMarkNotification(
                context = context,
                title = "Новые оценки (${newItems.size})",
                text = summary,
                targetDateIso = primary.dateIso,
                targetScheduleId = primary.scheduleId,
                targetLessonId = primary.lessonId,
                targetSubject = primary.subject,
                targetMark = primary.value,
            )
        }
    }
}
