package com.example.sofy.wear

import android.app.Application
import com.example.sofy.wear.upload.UploadWorker

class SofyWearApp : Application() {
    override fun onCreate() {
        super.onCreate()
        UploadWorker.schedule(this)
    }
}
