package africa.izakhono.devicecommand

import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.net.Uri
import org.json.JSONObject

sealed class PreparedDeviceAction {
    data class ReadOnly(val actionType: String) : PreparedDeviceAction()
    data class UserConfirmation(val packageName: String, val intent: Intent) : PreparedDeviceAction()
    data class Blocked(val reason: String) : PreparedDeviceAction()
}

/**
 * Conservative Android action boundary. This class prepares an operation but
 * never launches it. The Activity/UI must present the resulting confirmation
 * intent to the device owner. Android remains authoritative for uninstall.
 */
class AndroidCommandActionAdapter(
    private val packageManager: PackageManager
) {
    private val protectedPackages = setOf(
        "android", "com.android.settings", "com.android.systemui",
        "com.android.permissioncontroller", "com.android.packageinstaller",
        "com.android.providers.settings", "com.android.providers.telephony",
        "com.android.phone", "com.google.android.gms", "com.google.android.gsf",
        "com.android.vending", "com.samsung.android.knox.containercore",
        "com.samsung.android.knox.kpu", "com.samsung.android.fmm",
        "com.sec.android.app.launcher"
    )

    fun prepare(envelope: JSONObject): PreparedDeviceAction {
        val action = envelope.optString("actionType")
        val payload = envelope.optJSONObject("payload") ?: return PreparedDeviceAction.Blocked("Command payload is missing.")
        return when (action) {
            "INVENTORY_REFRESH", "HEALTH_CHECK" -> PreparedDeviceAction.ReadOnly(action)
            "APP_UNINSTALL_USER", "APP_OPEN_UNINSTALL_SCREEN" -> prepareUninstall(action, payload)
            "APP_DISABLE" -> PreparedDeviceAction.Blocked(
                "App disabling is not enabled until Android Enterprise Device Owner provisioning is verified."
            )
            else -> PreparedDeviceAction.Blocked("Action is not supported by this Android companion.")
        }
    }

    private fun prepareUninstall(action: String, payload: JSONObject): PreparedDeviceAction {
        val packageName = payload.optString("packageName")
        if (!packageName.matches(Regex("[A-Za-z][A-Za-z0-9_]*(?:\\.[A-Za-z][A-Za-z0-9_]*)+"))) {
            return PreparedDeviceAction.Blocked("Invalid Android package name.")
        }
        if (packageName in protectedPackages) {
            return PreparedDeviceAction.Blocked("This protected Android, Google or Samsung package cannot be targeted.")
        }
        val appInfo = try {
            packageManager.getApplicationInfo(packageName, 0)
        } catch (_: PackageManager.NameNotFoundException) {
            return PreparedDeviceAction.Blocked("The application is no longer installed.")
        }
        val isSystem = (appInfo.flags and ApplicationInfo.FLAG_SYSTEM) != 0
        if (action == "APP_UNINSTALL_USER" && isSystem) {
            return PreparedDeviceAction.Blocked("System applications cannot use the user-app uninstall action.")
        }
        if (action == "APP_UNINSTALL_USER" && payload.optBoolean("isSystem", false)) {
            return PreparedDeviceAction.Blocked("The signed proposal incorrectly classifies this system package.")
        }
        val intent = Intent(Intent.ACTION_DELETE, Uri.parse("package:$packageName"))
        return PreparedDeviceAction.UserConfirmation(packageName, intent)
    }
}
