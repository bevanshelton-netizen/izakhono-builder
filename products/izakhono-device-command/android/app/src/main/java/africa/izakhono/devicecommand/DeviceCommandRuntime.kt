package africa.izakhono.devicecommand

import android.content.Context

/**
 * Assembles the Android-side authenticated command components after pairing
 * and at least one owner-confirmed FORTRESS key have been provisioned.
 */
class DeviceCommandRuntime private constructor(
    val pollingClient: CommandPollingClient,
    val actionAdapter: AndroidCommandActionAdapter
) {
    companion object {
        fun create(context: Context): DeviceCommandRuntime {
            val appContext = context.applicationContext
            val credentials = DeviceCredentialStore(appContext)
            val deviceId = credentials.readDeviceId()
                ?: throw IllegalStateException("Pair this device before starting command transport.")
            val organisationId = credentials.readOrganisationId()
                ?: throw IllegalStateException("The enrolled organisation identity is missing.")
            val publicKeys = FortressTrustStore(appContext).trustedPublicKeys()
            if (publicKeys.isEmpty()) {
                throw IllegalStateException("Pin an owner-confirmed FORTRESS public key before polling commands.")
            }
            val verifier = SignedCommandVerifier(
                organisationId = organisationId,
                deviceId = deviceId,
                trustedPublicKeys = publicKeys,
                replayGuard = SqliteCommandReplayGuard(appContext)
            )
            val signer = DeviceRequestSigner(DeviceKeyStore(), credentials)
            val polling = CommandPollingClient(signer, credentials, verifier)
            return DeviceCommandRuntime(
                pollingClient = polling,
                actionAdapter = AndroidCommandActionAdapter(appContext.packageManager)
            )
        }
    }
}
