package africa.izakhono.devicecommand

import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.content.ServiceConnection
import android.os.IBinder
import rikka.shizuku.Shizuku

/**
 * Optional Shizuku/Sui UserService bridge.
 * Supports runtime identity plus owner-confirmed enable/disable for eligible
 * user-installed apps. Uninstall, bulk changes and remote dispatch are excluded.
 */
class ShizukuPackageAdapter(
    context: Context,
    private val onStatus: (String) -> Unit
) {
    private val appContext = context.applicationContext
    private var service: IDeviceCommandShizukuService? = null
    private var bound = false

    private val args = Shizuku.UserServiceArgs(
        ComponentName(appContext, DeviceCommandShizukuService::class.java)
    )
        .daemon(false)
        .tag("izakhono-device-command-shizuku-v1")
        .version(1)
        .processNameSuffix("device_command")

    private val connection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName?, binder: IBinder?) {
            service = binder?.let { IDeviceCommandShizukuService.Stub.asInterface(it) }
            val identity = try {
                service?.getRuntimeIdentity() ?: "Shizuku service returned no identity."
            } catch (error: Exception) {
                "Shizuku service unavailable: ${error.message ?: "unknown error"}"
            }
            onStatus("Shizuku connected · $identity · owner-controlled package adapter")
        }

        override fun onServiceDisconnected(name: ComponentName?) {
            service = null
            bound = false
            onStatus("Shizuku connection ended. No package changes were made.")
        }
    }

    private val permissionListener = Shizuku.OnRequestPermissionResultListener { requestCode, grantResult ->
        if (requestCode == REQUEST_CODE) {
            if (grantResult == PackageManager.PERMISSION_GRANTED) bindUserService()
            else onStatus("Shizuku permission was not granted. Standard Android mode remains available.")
        }
    }

    init {
        Shizuku.addRequestPermissionResultListener(permissionListener)
    }

    fun connect() {
        if (!Shizuku.pingBinder()) {
            onStatus("Shizuku/Sui is not running. Start it from its own app, then retry. DEVICE COMMAND works without it.")
            return
        }
        try {
            if (Shizuku.checkSelfPermission() != PackageManager.PERMISSION_GRANTED) {
                onStatus("Waiting for your Shizuku permission decision…")
                Shizuku.requestPermission(REQUEST_CODE)
            } else {
                bindUserService()
            }
        } catch (error: Exception) {
            onStatus("Shizuku is unavailable: ${error.message ?: "permission or binder error"}")
        }
    }

    private fun bindUserService() {
        if (bound) return
        try {
            Shizuku.bindUserService(args, connection)
            bound = true
            onStatus("Connecting to the owner-authorised Shizuku UserService…")
        } catch (error: Exception) {
            bound = false
            onStatus("Could not connect to Shizuku: ${error.message ?: "service error"}")
        }
    }

    fun runtimeIdentity(): String {
        return try {
            service?.getRuntimeIdentity() ?: "NOT_CONNECTED"
        } catch (_: Exception) {
            "UNKNOWN"
        }
    }

    fun setPackageEnabled(packageName: String, enabled: Boolean): String {
        if (service == null || !Shizuku.pingBinder()) {
            val result = "not_connected"
            onStatus("Shizuku is not connected. No package change was made.")
            return result
        }
        return try {
            val result = service?.setPackageEnabled(packageName, enabled) ?: "not_confirmed"
            onStatus(if (result == "enabled") "Application re-enabled: $packageName" else if (result == "disabled") "Application disabled: $packageName" else "No package change was confirmed.")
            result
        } catch (error: Exception) {
            val result = "failed: ${error.message ?: "permission or Android policy denied it"}"
            onStatus("Package change failed: ${error.message ?: "permission or Android policy denied it"}")
            result
        }
    }

    fun close() {
        Shizuku.removeRequestPermissionResultListener(permissionListener)
        if (bound) {
            try { Shizuku.unbindUserService(args, connection, true) } catch (_: Exception) {}
        }
        bound = false
        service = null
    }

    companion object {
        private const val REQUEST_CODE = 7401
    }
}
