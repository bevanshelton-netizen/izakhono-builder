package africa.izakhono.devicecommand

import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64

/**
 * Creates the request authentication headers expected by the control-plane
 * device authenticator. The caller must send exactly the signed method, path,
 * query and body bytes; changing any of them invalidates the signature.
 */
class DeviceRequestSigner(
    private val keyStore: DeviceKeyStore,
    private val credentialStore: DeviceCredentialStore,
    private val clock: () -> Long = { System.currentTimeMillis() }
) {
    data class Headers(
        val authorization: String,
        val timestamp: String,
        val nonce: String,
        val signature: String
    )

    fun sign(method: String, pathAndQuery: String, body: ByteArray): Headers {
        val credential = credentialStore.read()
            ?: throw IllegalStateException("This device has not completed pairing.")
        require(method.matches(Regex("[A-Z]{3,10}"))) { "Invalid HTTP method." }
        require(pathAndQuery.startsWith("/") && !pathAndQuery.contains("\n")) {
            "A relative request path and query are required."
        }
        val timestamp = clock().toString()
        val nonceBytes = ByteArray(24).also { SecureRandom().nextBytes(it) }
        val nonce = Base64.getUrlEncoder().withoutPadding().encodeToString(nonceBytes)
        val bodyHash = Base64.getUrlEncoder().withoutPadding().encodeToString(
            MessageDigest.getInstance("SHA-256").digest(body)
        )
        val canonical = listOf(method, pathAndQuery, timestamp, nonce, bodyHash).joinToString("\n")
        return Headers(
            authorization = "Bearer $credential",
            timestamp = timestamp,
            nonce = nonce,
            signature = keyStore.signRequest(canonical)
        )
    }
}
