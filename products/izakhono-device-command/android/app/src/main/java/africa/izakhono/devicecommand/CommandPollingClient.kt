package africa.izakhono.devicecommand

import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * HTTPS transport for authenticated command polling and acknowledgements.
 * A returned envelope is signature-checked and replay-consumed before being
 * returned to the caller. This class never executes the requested operation.
 */
class CommandPollingClient(
    private val requestSigner: DeviceRequestSigner,
    private val credentialStore: DeviceCredentialStore,
    private val verifier: SignedCommandVerifier
) {
    fun pollAndVerify(baseUrl: String): JSONObject? {
        val deviceId = credentialStore.readDeviceId()
            ?: throw IllegalStateException("This device has no enrolled device ID.")
        val path = "/v1/device/commands/next"
        val response = request("GET", baseUrl, path, ByteArray(0), deviceId)
        if (response.optJSONObject("command") == null) return null
        val command = response.getJSONObject("command")
        val envelope = command.getJSONObject("envelope")
        if (!verifier.verifyAndConsume(envelope)) {
            throw SecurityException("The command signature, scope, expiry or replay check failed.")
        }
        return envelope
    }

    fun pollAndPrepare(
        baseUrl: String,
        actionAdapter: AndroidCommandActionAdapter
    ): Pair<JSONObject, PreparedDeviceAction>? {
        val envelope = pollAndVerify(baseUrl) ?: return null
        return Pair(envelope, actionAdapter.prepare(envelope))
    }

    fun acknowledge(
        baseUrl: String,
        commandId: String,
        outcome: String,
        summary: String
    ): JSONObject {
        require(commandId.matches(Regex("[A-Za-z0-9_-]{8,128}")))
        require(outcome in setOf("succeeded", "failed", "cancelled", "user_declined"))
        require(summary.length <= 1000)
        val deviceId = credentialStore.readDeviceId()
            ?: throw IllegalStateException("This device has no enrolled device ID.")
        val path = "/v1/device/commands/$commandId/ack"
        val body = JSONObject()
            .put("outcome", outcome)
            .put("summary", summary)
            .toString()
            .toByteArray(Charsets.UTF_8)
        return request("POST", baseUrl, path, body, deviceId)
    }

    private fun request(
        method: String,
        baseUrl: String,
        path: String,
        body: ByteArray,
        deviceId: String
    ): JSONObject {
        val root = URL(baseUrl.trim().trimEnd('/') + "/")
        require(root.protocol == "https") { "Device command transport requires HTTPS." }
        val endpoint = URL(root, path.removePrefix("/"))
        val headers = requestSigner.sign(method, path, body)
        val connection = endpoint.openConnection() as HttpURLConnection
        connection.requestMethod = method
        connection.connectTimeout = 15_000
        connection.readTimeout = 20_000
        connection.setRequestProperty("Accept", "application/json")
        connection.setRequestProperty("Authorization", headers.authorization)
        connection.setRequestProperty("X-Device-ID", deviceId)
        connection.setRequestProperty("X-Device-Timestamp", headers.timestamp)
        connection.setRequestProperty("X-Device-Nonce", headers.nonce)
        connection.setRequestProperty("X-Device-Signature", headers.signature)
        if (method == "POST") {
            connection.doOutput = true
            connection.setRequestProperty("Content-Type", "application/json")
        }
        try {
            if (method == "POST") connection.outputStream.use { it.write(body) }
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
            if (status !in 200..299) {
                throw IllegalStateException("Device command request failed (HTTP $status).")
            }
            return if (text.isBlank()) JSONObject() else JSONObject(text)
        } finally {
            connection.disconnect()
        }
    }
}
