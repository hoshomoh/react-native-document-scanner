package com.documentscanner

import android.util.Log

/** Messages must never contain URIs, file paths or recognized text; refer to sources by index. */
object Logger {
    private const val TAG = "DocumentScanner"

    fun log(message: String) {
        if (BuildConfig.DEBUG) Log.d(TAG, message)
    }

    fun warn(message: String) {
        Log.w(TAG, message)
    }

    /** Exception messages (e.g. FileNotFoundException's) can contain file paths. */
    fun error(message: String, throwable: Throwable? = null) {
        when {
            throwable == null -> Log.e(TAG, message)
            BuildConfig.DEBUG -> Log.e(TAG, message, throwable)
            else -> Log.e(TAG, "$message (${throwable.javaClass.simpleName})")
        }
    }
}
