package ru.epos.fast

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

class MarkPollReceiver : BroadcastReceiver() {
    companion object {
        const val ACTION_POLL_MARKS = "io.github.eposre.app.ACTION_POLL_MARKS"
    }

    override fun onReceive(context: Context, intent: Intent?) {
        val appCtx = context.applicationContext
        if (intent?.action != ACTION_POLL_MARKS) return

        if (!RustCore.hasActiveSession(appCtx) ||
            !MarkNotificationHelper.isEnabled(appCtx) ||
            !MarkNotificationHelper.hasPostPermission(appCtx)
        ) {
            MarkNotificationHelper.cancelBackgroundCheck(appCtx)
            return
        }

        // If the app is visible, MainActivity handles foreground polling itself; do not re-arm 30s alarm.
        if (MarkNotificationHelper.isAppInForeground) {
            MarkNotificationHelper.pauseForegroundAlarm(appCtx)
            return
        }

        val pendingResult = goAsync()
        CoroutineScope(SupervisorJob() + Dispatchers.IO).launch {
            var outcome: QuickMarksOutcome? = null
            try {
                outcome = withTimeoutOrNull(8_500L) {
                    EposApiClient.fetchQuickMarksResult(
                        context = appCtx,
                        allowNetworkProgressFallback = true,
                        isBackground = true,
                    )
                }
            } catch (_: Throwable) {
                outcome = null
            } finally {
                if (outcome?.sessionExpired == true) {
                    MarkNotificationHelper.cancelBackgroundCheck(appCtx)
                } else if (MarkNotificationHelper.isAppInForeground) {
                    MarkNotificationHelper.pauseForegroundAlarm(appCtx)
                } else {
                    val nextDelayMs = MarkNotificationHelper.recordPollOutcomeAndNextDelay(appCtx, outcome?.ok == true)
                    MarkNotificationHelper.scheduleNextPollAlarm(appCtx, nextDelayMs)
                }
                runCatching { pendingResult.finish() }
            }
        }
    }
}
