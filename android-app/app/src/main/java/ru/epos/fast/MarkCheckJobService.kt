package ru.epos.fast

import android.app.job.JobParameters
import android.app.job.JobService
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

class MarkCheckJobService : JobService() {
    private val serviceScope = CoroutineScope(Dispatchers.IO + Job())

    override fun onStartJob(params: JobParameters?): Boolean {
        val appCtx = applicationContext
        if (!RustCore.hasActiveSession(appCtx) ||
            !MarkNotificationHelper.isEnabled(appCtx) ||
            !MarkNotificationHelper.hasPostPermission(appCtx)
        ) {
            MarkNotificationHelper.cancelBackgroundCheck(appCtx)
            return false
        }
        serviceScope.launch {
            var ok = false
            runCatching {
                ok = withTimeoutOrNull(12_000L) {
                    EposApiClient.fetchQuickMarksForNotifications(appCtx)
                } ?: false
            }
            val nextDelayMs = MarkNotificationHelper.recordPollOutcomeAndNextDelay(appCtx, ok)
            MarkNotificationHelper.scheduleNextPollAlarm(appCtx, nextDelayMs)
            jobFinished(params, false)
        }
        return true
    }

    override fun onStopJob(params: JobParameters?): Boolean = true

    override fun onDestroy() {
        serviceScope.cancel()
        super.onDestroy()
    }
}
