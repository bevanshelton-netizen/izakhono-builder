package africa.izakhono.devicecommand

import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * Minimal HTTPS pairing client. The owner/admin first issues a challenge in
 * the authenticated control console, then supplies the returned challenge ID
 * and value to this device. The one-time credential is persisted immediately.
 */
class PairingClient(
    private val keyStore: DeviceKeyStore,
    private val credentialStore: DeviceCredentialStore
) {
    data class PairingResult(val deviceId: String, val organisationId: String, val expiresAt: String)

    fun complete(baseUrl: String, challengeId: String, challenge: String): PairingResult {
        val trimmedBase = baseUrl.trim().trimEnd('/')
        val endpoint = URL("$trimmedBase/v1/pairing/complete")
        require(endpoint.protocol == "https") { "Pairing requires HTTPS." }
        require(challengeId.length in 8..128) { "Invalid challenge ID." }
        require(challenge.length in 32..128) { "Invalid pairing challenge." }

        val publicKey = keyStore.createIdentity()
        val signature = keyStore.signChallenge(challenge)
        val body = JSONObject()
            .put("challengeId", challengeId)
            .put("challenge", challenge)
            .put("publicKeySpki", publicKey)
            .put("signature", signature)
            .toString()

        val connection = endpoint.openConnection() as HttpURLConnection
        connection.requestMethod = "POST"
        connection.connectTimeout = 15_000
        connection.readTimeout = 20_000
        connection.doOutput = true
        connection.setRequestProperty("Content-Type", "application/json")
        connection.setRequestProperty("Accept", "application/json")
        try {
            connection.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val response = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
            if (status !in 200..299) {
                throw IllegalStateException("Pairing was rejected by the control plane (HTTP $status).")
            }
            val result = JSONObject(response)
            val device = result.getJSONObject("device")
            val credential = result.getString("deviceCredential")
            // Persist the secret before returning success; never display or log it.
            credentialStore.save(credential, device.getString("id"), device.getString("organisationId"))
            return PairingResult(device.getString("id"), device.getString("organisationId"), result.getString("credentialExpiresAt"))
        } finally {
            connection.disconnect()
        }
    }
}
