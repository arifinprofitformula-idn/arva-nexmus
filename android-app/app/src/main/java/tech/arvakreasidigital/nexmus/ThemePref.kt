package tech.arvakreasidigital.nexmus

import android.content.Context
import androidx.appcompat.app.AppCompatDelegate

object ThemePref {
    private const val PREF_NAME = "arva_nexmus_ui_prefs"
    private const val KEY_THEME_MODE = "theme_mode"
    private const val KEY_LAST_TAB = "last_active_tab"

    const val MODE_LIGHT = "light"
    const val MODE_DARK = "dark"

    fun isDarkMode(context: Context): Boolean {
        val prefs = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
        // Default is Light mode when no preference has been saved yet
        return prefs.getString(KEY_THEME_MODE, MODE_LIGHT) == MODE_DARK
    }

    fun applySavedTheme(context: Context) {
        val dark = isDarkMode(context)
        val target = if (dark) AppCompatDelegate.MODE_NIGHT_YES else AppCompatDelegate.MODE_NIGHT_NO
        if (AppCompatDelegate.getDefaultNightMode() != target) {
            AppCompatDelegate.setDefaultNightMode(target)
        }
    }

    fun toggleTheme(context: Context): Boolean {
        val nextDark = !isDarkMode(context)
        context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_THEME_MODE, if (nextDark) MODE_DARK else MODE_LIGHT)
            .apply()
        AppCompatDelegate.setDefaultNightMode(
            if (nextDark) AppCompatDelegate.MODE_NIGHT_YES else AppCompatDelegate.MODE_NIGHT_NO
        )
        return nextDark
    }

    fun saveLastTab(context: Context, tabId: Int) {
        context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
            .edit()
            .putInt(KEY_LAST_TAB, tabId)
            .apply()
    }

    fun getLastTab(context: Context, defaultTabId: Int): Int {
        return context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
            .getInt(KEY_LAST_TAB, defaultTabId)
    }
}
