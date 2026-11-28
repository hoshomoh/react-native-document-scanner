package com.documentscanner

import android.util.Log

/**
 * Centralized logging for the Document Scanner.
 *
 * Info logs are written only in debug builds of the library. Messages never
 * contain URIs, file paths or recognized text — refer to sources by index.
 */
object Logger {
    private const val TAG = "DocumentScanner"

    /** Logs an informational message (debug builds only). */
    fun log(message: String) {
        if (BuildConfig.DEBUG) Log.d(TAG, message)
    }

    /** Logs a warning message. */
    fun warn(message: String) {
        Log.w(TAG, message)
    }

    /**
     * Logs an error. The exception's stack trace is included in debug builds only:
     * exception messages (e.g. FileNotFoundException) can contain file paths.
     */
    fun error(message: String, throwable: Throwable? = null) {
        when {
            throwable == null -> Log.e(TAG, message)
            BuildConfig.DEBUG -> Log.e(TAG, message, throwable)
            else -> Log.e(TAG, "$message (${throwable.javaClass.simpleName})")
        }
    }
}
