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

        // If the app is visible, MainActivity handles faster foreground polling itself.
        if (MarkNotificationHelper.isAppInForeground) {
            MarkNotificationHelper.scheduleNextPollAlarm(appCtx, MarkNotificationHelper.POLL_INTERVAL_MS)
            return
        }

        val pendingResult = goAsync()
        CoroutineScope(SupervisorJob() + Dispatchers.IO).launch {
            var ok = false
            try {
                ok = withTimeoutOrNull(8_500L) {
                    EposApiClient.fetchQuickMarksForNotifications(appCtx)
                } ?: false
            } catch (_: Throwable) {
                ok = false
            } finally {
                val nextDelayMs = MarkNotificationHelper.recordPollOutcomeAndNextDelay(appCtx, ok)
                MarkNotificationHelper.scheduleNextPollAlarm(appCtx, nextDelayMs)
                runCatching { pendingResult.finish() }
            }
        }
    }
}
