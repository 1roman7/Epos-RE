package ru.epos.fast

import android.app.Application

class EposApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        CrashReporter.installUncaughtHandler(this)
        CrashReporter.flushPendingOnLaunchAsync(this)
    }
}
