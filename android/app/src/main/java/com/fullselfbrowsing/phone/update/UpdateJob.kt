package com.fullselfbrowsing.phone.update

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import java.util.concurrent.atomic.AtomicBoolean

/**
 * The updater's two jobs (quick task 261223-uld). [DAILY] looks for a new version and brings it, on a network that is not
 * metered. [IDLE] installs it once Android finds the phone out of use. Android keeps neither over a restart of the phone,
 * so [Updates.start] sets them again whenever FSB's process starts.
 */
class UpdateJob : JobService() {
    /** The run under way, by its job. The jobs' callbacks are all on the main thread. */
    private val runs = HashMap<Int, Updates.Run>()

    override fun onStartJob(params: JobParameters): Boolean {
        val run = Updates.Run()
        runs[params.jobId] = run
        val over = AtomicBoolean()
        Updates.job(applicationContext, params.jobId == IDLE, run) { again ->
            if (over.compareAndSet(false, true)) jobFinished(params, again)
        }
        return true
    }

    /**
     * Android takes the network or the time back, or the owner picked the phone up. Both jobs come back later, and the
     * daily one goes on from where its download stopped.
     */
    override fun onStopJob(params: JobParameters): Boolean {
        runs.remove(params.jobId)?.stop()
        return true
    }

    companion object {
        const val DAILY = 7231
        const val IDLE = 7232
        private const val DAY_MS = 24L * 60 * 60 * 1000

        /** The daily look, unless it is set already: setting it again would start its day again. */
        fun daily(context: Context) {
            val jobs = context.getSystemService(JobScheduler::class.java)
            if (jobs.getPendingJob(DAILY) != null) return
            jobs.schedule(JobInfo.Builder(DAILY, ComponentName(context, UpdateJob::class.java))
                .setPeriodic(DAY_MS)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_UNMETERED)
                .setRequiresBatteryNotLow(true)
                .build())
        }

        /** The install, the next time the phone is out of use. */
        fun idle(context: Context) {
            context.getSystemService(JobScheduler::class.java).schedule(JobInfo.Builder(IDLE, ComponentName(context, UpdateJob::class.java))
                .setRequiresDeviceIdle(true)
                .build())
        }

        fun none(context: Context) {
            val jobs = context.getSystemService(JobScheduler::class.java)
            jobs.cancel(DAILY)
            jobs.cancel(IDLE)
        }
    }
}
