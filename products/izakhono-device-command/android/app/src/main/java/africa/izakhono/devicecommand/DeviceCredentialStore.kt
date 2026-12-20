package africa.izakhono.devicecommand

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Stores the one-time device bearer credential encrypted at rest.
 * AES-256 key material is generated and retained inside Android Keystore.
 */
class DeviceCredentialStore(
    context: Context,
    private val alias: String = "izakhono.device-command.credential.aes.v1"
) {
    private val preferences = context.getSharedPreferences(
        "izakhono_device_command_secure", Context.MODE_PRIVATE
    )

    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(alias, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(
            KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore"
        )
        generator.init(
            KeyGenParameterSpec.Builder(
                alias,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
            )
                .setKeySize(256)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true)
                .setUserAuthenticationRequired(false)
                .build()
        )
        return generator.generateKey()
    }

    fun save(credential: String, deviceId: String, organisationId: String) {
        require(credential.length in 32..256) { "Invalid device credential." }
        require(deviceId.matches(Regex("[A-Za-z0-9_-]{8,128}"))) { "Invalid device ID." }
        require(organisationId.isNotBlank() && organisationId.length <= 128) { "Invalid organisation ID." }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key())
        val ciphertext = cipher.doFinal(credential.toByteArray(Charsets.UTF_8))
        val encoded = Base64.encodeToString(ciphertext, Base64.NO_WRAP)
        val iv = Base64.encodeToString(cipher.iv, Base64.NO_WRAP)
        check(preferences.edit().putString("credential_ciphertext", encoded)
            .putString("credential_iv", iv).putString("device_id", deviceId).putString("organisation_id", organisationId).commit()) {
            "Could not persist the encrypted device credential."
        }
    }

    fun read(): String? {
        val encoded = preferences.getString("credential_ciphertext", null) ?: return null
        val ivEncoded = preferences.getString("credential_iv", null) ?: return null
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(
            Cipher.DECRYPT_MODE, key(),
            GCMParameterSpec(128, Base64.decode(ivEncoded, Base64.NO_WRAP))
        )
        val plaintext = cipher.doFinal(Base64.decode(encoded, Base64.NO_WRAP))
        return plaintext.toString(Charsets.UTF_8)
    }

    fun readDeviceId(): String? = preferences.getString("device_id", null)

    fun readOrganisationId(): String? = preferences.getString("organisation_id", null)

    fun clear() {
        preferences.edit().remove("credential_ciphertext").remove("credential_iv").remove("device_id").remove("organisation_id").commit()
    }
}
