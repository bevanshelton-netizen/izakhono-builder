package africa.izakhono.devicecommand

import android.content.Context
import org.json.JSONObject
import java.net.URI
import java.net.URL
import javax.net.ssl.HttpsURLConnection

/**
 * One-shot HTTPS pairing client. The server endpoint must already be deployed
 * behind FORTRESS; this class does not configure or bypass authentication.
 */
class PairingClient(context: Context) {
    private val appContext = context.applicationContext
    private val keys = DeviceKeyStore()
    private val credentials = DeviceCredentialStore(appContext)

    fun complete(baseUrl: String, deviceId: String, challengeId: String, challenge: String) {
        require(deviceId.matches(Regex("[A-Za-z0-9_-]{8,128}"))) { "Invalid device ID." }
        require(challengeId.matches(Regex("[A-Za-z0-9_-]{8,128}"))) { "Invalid challenge ID." }
        require(challenge.matches(Regex("[A-Za-z0-9_-]{43}"))) { "Invalid one-time challenge." }

        val uri = try { URI(baseUrl.trim().trimEnd('/')) } catch (_: Exception) {
            throw IllegalArgumentException("Enter a valid HTTPS control-plane URL.")
        }
        require(uri.scheme?.equals("https", ignoreCase = true) == true && !uri.host.isNullOrBlank() &&
            uri.userInfo == null && uri.query == null && uri.fragment == null) {
            "Pairing requires a clean HTTPS control-plane URL."
        }
        val publicKey = keys.createIdentity()
        val signature = keys.signChallenge(challenge)
        val payload = JSONObject()
            .put("challengeId", challengeId)
            .put("deviceId", deviceId)
            .put("challenge", challenge)
            .put("publicKeySpki", publicKey)
            .put("signature", signature)
            .toString()

        val endpoint = URL(uri.toString().trimEnd('/') + "/v1/pairing/complete")
        val connection = endpoint.openConnection() as? HttpsURLConnection
            ?: throw IllegalArgumentException("Pairing endpoint must use HTTPS.")
        try {
            connection.requestMethod = "POST"
            connection.connectTimeout = 15000
            connection.readTimeout = 20000
            connection.instanceFollowRedirects = false
            connection.doOutput = true
            connection.setRequestProperty("content-type", "application/json; charset=utf-8")
            connection.setRequestProperty("accept", "application/json")
            connection.setFixedLengthStreamingMode(payload.toByteArray(Charsets.UTF_8).size)
            connection.outputStream.use { it.write(payload.toByteArray(Charsets.UTF_8)) }
            val status = connection.responseCode
            val responseStream = if (status in 200..299) connection.inputStream else connection.errorStream
            val responseText = responseStream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
            if (status != 201) {
                val code = try { JSONObject(responseText).optString("error", "PAIRING_FAILED") } catch (_: Exception) { "PAIRING_FAILED" }
                throw IllegalStateException("Pairing was rejected ($status: $code).")
            }
            val response = JSONObject(responseText)
            val pairedDevice = response.optJSONObject("device")
                ?: throw IllegalStateException("The server did not confirm a paired device.")
            require(pairedDevice.optString("id") == deviceId &&
                pairedDevice.optString("status") == "paired_pending_activation") {
                "The server returned a mismatched device or activation state."
            }
            val credential = response.optString("deviceCredential")
            require(credential.length in 32..256) { "The server did not return a valid device credential." }
            credentials.save(credential, deviceId)
        } finally {
            connection.disconnect()
        }
    }
}
