package tech.arvakreasidigital.nexmus

import android.app.Application

class ArvaNexmusApp : Application() {
    override fun onCreate() {
        super.onCreate()
        ThemePref.applySavedTheme(this)
    }
}
