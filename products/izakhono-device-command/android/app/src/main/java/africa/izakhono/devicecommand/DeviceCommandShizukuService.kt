package africa.izakhono.devicecommand

import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.system.Os

/** Shizuku UserService. Only non-system apps can be toggled. */
class DeviceCommandShizukuService(private val context: Context) : IDeviceCommandShizukuService.Stub() {
    override fun getRuntimeIdentity(): String = when (Os.getuid()) {
        0 -> "ROOT/SUI"
        2000 -> "ADB"
        else -> "UID:${Os.getuid()}"
    }

    override fun setPackageEnabled(packageName: String, enabled: Boolean): String {
        require(PACKAGE_ID.matches(packageName)) { "Invalid Android package identifier." }
        require(packageName != context.packageName) { "DEVICE COMMAND cannot disable its own companion application." }
        require(packageName !in PROTECTED_PACKAGES) { "This Android/Google/Samsung package is protected." }
        val info = try { context.packageManager.getApplicationInfo(packageName, 0) }
        catch (_: PackageManager.NameNotFoundException) { throw IllegalArgumentException("The selected application is no longer installed.") }
        require((info.flags and ApplicationInfo.FLAG_SYSTEM) == 0) { "System applications are excluded from this initial release." }
        val homeIntent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
        val homePackages = context.packageManager.queryIntentActivities(homeIntent, 0).map { it.activityInfo.packageName }.toSet()
        require(packageName !in homePackages) { "Home/launcher applications are protected to prevent loss of the device home screen." }
        val state = if (enabled) PackageManager.COMPONENT_ENABLED_STATE_DEFAULT else PackageManager.COMPONENT_ENABLED_STATE_DISABLED_USER
        context.packageManager.setApplicationEnabledSetting(packageName, state, 0)
        return if (enabled) "enabled" else "disabled"
    }

    override fun destroy() { System.exit(0) }

    companion object {
        private val PACKAGE_ID = Regex("[A-Za-z][A-Za-z0-9_]*(?:\\.[A-Za-z][A-Za-z0-9_]*)+")
        private val PROTECTED_PACKAGES = setOf(
            "android", "com.android.settings", "com.android.systemui",
            "com.android.permissioncontroller", "com.android.packageinstaller",
            "com.android.providers.settings", "com.android.providers.telephony",
            "com.android.phone", "com.google.android.gms", "com.google.android.gsf",
            "com.android.vending", "com.samsung.android.knox.containercore",
            "com.samsung.android.knox.kpu", "com.samsung.android.fmm",
            "com.sec.android.app.launcher", "africa.izakhono.devicecommand"
        )
    }
}
