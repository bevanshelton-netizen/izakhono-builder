package africa.izakhono.devicecommand

import android.system.Os

/**
 * Read-only Shizuku UserService handshake.
 * No package or system mutations are exposed in this first adapter slice.
 */
class DeviceCommandShizukuService : IDeviceCommandShizukuService.Stub() {
    override fun getRuntimeIdentity(): String {
        return when (Os.getuid()) {
            0 -> "ROOT/SUI"
            2000 -> "ADB"
            else -> "UID:${Os.getuid()}"
        }
    }

    override fun destroy() {
        System.exit(0)
    }
}
