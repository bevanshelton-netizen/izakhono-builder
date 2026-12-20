package africa.izakhono.devicecommand

import android.content.Context
import android.util.Base64
import java.security.KeyFactory
import java.security.MessageDigest
import java.security.spec.X509EncodedKeySpec

/**
 * Stores explicitly owner-pinned FORTRESS verification keys.
 * The fingerprint must be compared with the value shown in the authenticated
 * IZAKHONO owner console before pinning. Public keys are not secrets.
 */
class FortressTrustStore(context: Context) {
    private val preferences = context.applicationContext.getSharedPreferences(
        "izakhono_fortress_trust", Context.MODE_PRIVATE
    )

    fun fingerprint(publicKeySpkiBase64Url: String): String {
        val bytes = decode(publicKeySpkiBase64Url)
        require(bytes.size in 256..2048) { "Invalid FORTRESS public key." }
        KeyFactory.getInstance("RSA").generatePublic(X509EncodedKeySpec(bytes))
        return Base64.encodeToString(
            MessageDigest.getInstance("SHA-256").digest(bytes),
            Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING
        )
    }

    fun pin(keyId: String, publicKeySpkiBase64Url: String, ownerConfirmedFingerprint: String) {
        require(keyId.matches(Regex("[A-Za-z0-9._-]{1,80}"))) { "Invalid FORTRESS key ID." }
        val actual = fingerprint(publicKeySpkiBase64Url)
        val expectedBytes = ownerConfirmedFingerprint.toByteArray(Charsets.UTF_8)
        val actualBytes = actual.toByteArray(Charsets.UTF_8)
        require(MessageDigest.isEqual(actualBytes, expectedBytes)) {
            "The public-key fingerprint does not match the owner-confirmed fingerprint."
        }
        check(preferences.edit().putString("key_$keyId", publicKeySpkiBase64Url).commit()) {
            "Could not save the FORTRESS trust key."
        }
    }

    fun trustedPublicKeys(): Map<String, ByteArray> {
        return preferences.all.mapNotNull { (name, value) ->
            if (!name.startsWith("key_") || value !is String) return@mapNotNull null
            val keyId = name.removePrefix("key_")
            try {
                val bytes = decode(value)
                KeyFactory.getInstance("RSA").generatePublic(X509EncodedKeySpec(bytes))
                keyId to bytes
            } catch (_: Exception) {
                null
            }
        }.toMap()
    }

    fun unpin(keyId: String) {
        require(keyId.matches(Regex("[A-Za-z0-9._-]{1,80}")))
        preferences.edit().remove("key_$keyId").commit()
    }

    private fun decode(value: String): ByteArray =
        Base64.decode(value, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
}
