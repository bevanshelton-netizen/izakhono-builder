package africa.izakhono.devicecommand

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.Signature
import java.util.Base64

/**
 * Non-exportable device identity key. Only the public SPKI key is exported.
 * The private key remains managed by Android Keystore.
 */
class DeviceKeyStore(private val alias: String = "izakhono.device-command.identity.v1") {
    private fun keyStore(): KeyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

    fun hasIdentity(): Boolean = keyStore().containsAlias(alias)

    fun createIdentity(): String {
        val store = keyStore()
        if (!store.containsAlias(alias)) {
            val generator = KeyPairGenerator.getInstance(
                KeyProperties.KEY_ALGORITHM_RSA, "AndroidKeyStore"
            )
            generator.initialize(
                KeyGenParameterSpec.Builder(
                    alias,
                    KeyProperties.PURPOSE_SIGN or KeyProperties.PURPOSE_VERIFY
                )
                    .setKeySize(3072)
                    .setDigests(KeyProperties.DIGEST_SHA256)
                    .setSignaturePaddings(KeyProperties.SIGNATURE_PADDING_RSA_PSS)
                    .setUserAuthenticationRequired(false)
                    .build()
            )
            generator.generateKeyPair()
        }
        val certificate = store.getCertificate(alias)
            ?: throw IllegalStateException("Device identity certificate is unavailable.")
        return Base64.getUrlEncoder().withoutPadding().encodeToString(certificate.publicKey.encoded)
    }

    fun signChallenge(challenge: String): String {
        require(challenge.length in 32..128) { "Invalid pairing challenge." }
        val privateKey = keyStore().getKey(alias, null) as? java.security.PrivateKey
            ?: throw IllegalStateException("Create the device identity before signing.")
        val signer = Signature.getInstance("SHA256withRSA/PSS")
        signer.setParameter(java.security.spec.PSSParameterSpec(
            "SHA-256", "MGF1", java.security.spec.MGF1ParameterSpec.SHA256, 32, 1
        ))
        signer.initSign(privateKey)
        signer.update(challenge.toByteArray(Charsets.UTF_8))
        return Base64.getUrlEncoder().withoutPadding().encodeToString(signer.sign())
    }

    fun signRequest(canonicalRequest: String): String {
        require(canonicalRequest.length in 1..16384) { "Invalid request signing payload." }
        val privateKey = keyStore().getKey(alias, null) as? java.security.PrivateKey
            ?: throw IllegalStateException("Create the device identity before signing.")
        val signer = Signature.getInstance("SHA256withRSA/PSS")
        signer.setParameter(java.security.spec.PSSParameterSpec(
            "SHA-256", "MGF1", java.security.spec.MGF1ParameterSpec.SHA256, 32, 1
        ))
        signer.initSign(privateKey)
        signer.update(canonicalRequest.toByteArray(Charsets.UTF_8))
        return Base64.getUrlEncoder().withoutPadding().encodeToString(signer.sign())
    }

    fun deleteIdentity() {
        keyStore().deleteEntry(alias)
    }
}
