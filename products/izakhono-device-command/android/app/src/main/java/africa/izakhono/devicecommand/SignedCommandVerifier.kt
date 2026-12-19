package africa.izakhono.devicecommand

import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.security.KeyFactory
import java.security.Signature
import java.security.spec.X509EncodedKeySpec
import java.time.Instant

/**
 * Verifies FORTRESS command envelopes before an Android action adapter sees them.
 * The caller must persist consumed command IDs atomically; this class never
 * performs package operations or bypasses Android user/enterprise controls.
 */
class SignedCommandVerifier(
    private val organisationId: String,
    private val deviceId: String,
    private val trustedPublicKeys: Map<String, ByteArray>,
    private val replayGuard: CommandReplayGuard,
    private val nowMillis: () -> Long = { System.currentTimeMillis() }
) {
    fun verifyAndConsume(envelope: JSONObject): Boolean {
        return try {
            val keyId = envelope.getString("keyId")
            val commandId = envelope.getString("commandId")
            val nonce = envelope.getString("nonce")
            val issuedAt = Instant.parse(envelope.getString("issuedAt")).toEpochMilli()
            val expiresAt = Instant.parse(envelope.getString("expiresAt")).toEpochMilli()
            val action = envelope.getString("actionType")
            val payload = envelope.getJSONObject("payload")
            if (envelope.getInt("version") != 1 ||
                envelope.getString("organisationId") != organisationId ||
                envelope.getString("deviceId") != deviceId ||
                !commandId.matches(Regex("[A-Za-z0-9_-]{8,128}")) ||
                !nonce.matches(Regex("[A-Za-z0-9_-]{8,128}")) ||
                action !in setOf("INVENTORY_REFRESH", "HEALTH_CHECK", "APP_UNINSTALL_USER", "APP_DISABLE", "APP_OPEN_UNINSTALL_SCREEN") ||
                issuedAt > nowMillis() + 30_000L || expiresAt <= nowMillis() ||
                expiresAt <= issuedAt || expiresAt - issuedAt > 300_000L) return false

            val publicKeyBytes = trustedPublicKeys[keyId] ?: return false
            val payloadHash = sha256Url(canonicalJson(payload))
            if (payloadHash != envelope.getString("payloadHash")) return false

            val signed = canonicalEnvelope(envelope)
            val signatureBytes = Base64.decode(envelope.getString("signature"), Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
            val publicKey = KeyFactory.getInstance("RSA").generatePublic(X509EncodedKeySpec(publicKeyBytes))
            val verifier = Signature.getInstance("RSASSA-PSS")
            verifier.setParameter(java.security.spec.PSSParameterSpec("SHA-256", "MGF1", java.security.spec.MGF1ParameterSpec.SHA256, 32, 1))
            verifier.initVerify(publicKey)
            verifier.update(signed.toByteArray(Charsets.UTF_8))
            if (!verifier.verify(signatureBytes)) return false
            replayGuard.consume(commandId, nonce, expiresAt)
        } catch (_: Exception) {
            false
        }
    }

    private fun canonicalEnvelope(value: JSONObject): String {
        return "{" +
            "\"version\":" + value.getInt("version") + "," +
            "\"commandId\":" + JSONObject.quote(value.getString("commandId")) + "," +
            "\"organisationId\":" + JSONObject.quote(value.getString("organisationId")) + "," +
            "\"deviceId\":" + JSONObject.quote(value.getString("deviceId")) + "," +
            "\"proposalId\":" + JSONObject.quote(value.getString("proposalId")) + "," +
            "\"actionType\":" + JSONObject.quote(value.getString("actionType")) + "," +
            "\"payload\":" + canonicalJson(value.getJSONObject("payload")) + "," +
            "\"issuedAt\":" + JSONObject.quote(value.getString("issuedAt")) + "," +
            "\"expiresAt\":" + JSONObject.quote(value.getString("expiresAt")) + "," +
            "\"nonce\":" + JSONObject.quote(value.getString("nonce")) + "," +
            "\"keyId\":" + JSONObject.quote(value.getString("keyId")) +
            "}"
    }

    private fun canonicalJson(value: Any): String = when (value) {
        is JSONObject -> value.keys().asSequence().toList().sorted().joinToString(",", "{", "}") { key ->
            JSONObject.quote(key) + ":" + canonicalJson(value.get(key))
        }
        is JSONArray -> (0 until value.length()).joinToString(",", "[", "]") { index ->
            canonicalJson(value.get(index))
        }
        JSONObject.NULL -> "null"
        is String -> JSONObject.quote(value)
        is Number, is Boolean -> value.toString()
        else -> throw IllegalArgumentException("Unsupported JSON value")
    }

    private fun sha256Url(value: String): String {
        val digest = java.security.MessageDigest.getInstance("SHA-256").digest(value.toByteArray(Charsets.UTF_8))
        return Base64.encodeToString(digest, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
    }
}

interface CommandReplayGuard {
    /** Must atomically consume both IDs/nonces and reject any prior use. */
    fun consume(commandId: String, nonce: String, expiresAtMillis: Long): Boolean
}
