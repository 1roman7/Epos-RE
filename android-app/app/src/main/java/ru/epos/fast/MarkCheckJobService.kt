package ru.epos.fast

import android.app.job.JobParameters
import android.app.job.JobService
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

class MarkCheckJobService : JobService() {
    private val serviceScope = CoroutineScope(
        SupervisorJob() + Dispatchers.IO + CoroutineExceptionHandler { _, _ -> }
    )

    @Volatile
    private var activeJob: Job? = null

    override fun onStartJob(params: JobParameters?): Boolean {
        val appCtx = applicationContext
        if (!RustCore.hasActiveSession(appCtx) ||
            !MarkNotificationHelper.isEnabled(appCtx) ||
            !MarkNotificationHelper.hasPostPermission(appCtx)
        ) {
            MarkNotificationHelper.cancelBackgroundCheck(appCtx)
            return false
        }
        if (MarkNotificationHelper.isAppInForeground) {
            MarkNotificationHelper.pauseForegroundAlarm(appCtx)
            return false
        }

        activeJob?.cancel()
        activeJob = serviceScope.launch {
            var outcome: QuickMarksOutcome? = null
            try {
                outcome = withTimeoutOrNull(12_000L) {
                    EposApiClient.fetchQuickMarksResult(
                        context = appCtx,
                        allowNetworkProgressFallback = true,
                        isBackground = true,
                    )
                }
            } catch (ce: kotlinx.coroutines.CancellationException) {
                throw ce
            } catch (_: Throwable) {
                outcome = null
            } finally {
                if (outcome?.sessionExpired == true) {
                    MarkNotificationHelper.cancelBackgroundCheck(appCtx)
                } else if (MarkNotificationHelper.isAppInForeground) {
                    MarkNotificationHelper.pauseForegroundAlarm(appCtx)
                } else if (isActive) {
                    val nextDelayMs = MarkNotificationHelper.recordPollOutcomeAndNextDelay(appCtx, outcome?.ok == true)
                    MarkNotificationHelper.scheduleNextPollAlarm(appCtx, nextDelayMs)
                }
                if (isActive) {
                    jobFinished(params, false)
                }
            }
        }
        return true
    }

    override fun onStopJob(params: JobParameters?): Boolean {
        activeJob?.cancel()
        activeJob = null
        return true
    }

    override fun onDestroy() {
        activeJob?.cancel()
        activeJob = null
        serviceScope.cancel()
        super.onDestroy()
    }
}
