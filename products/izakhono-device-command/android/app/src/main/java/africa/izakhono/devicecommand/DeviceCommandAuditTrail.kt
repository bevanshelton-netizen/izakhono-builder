package africa.izakhono.devicecommand

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * App-private, locally encrypted audit trail for owner-confirmed package actions.
 * This is device-local evidence, not a remote or tamper-proof audit service.
 */
class DeviceCommandAuditTrail(context: Context) {
    private val file = File(context.filesDir, "device-command-audit.enc")

    data class AuditEntry(val json: JSONObject)

    @Synchronized
    fun record(
        action: String,
        packageName: String,
        runtimeIdentity: String,
        beforeState: Int,
        afterState: Int,
        result: String
    ) {
        val event = JSONObject()
            .put("timestamp", System.currentTimeMillis())
            .put("action", action)
            .put("package", packageName)
            .put("runtime", runtimeIdentity)
            .put("before_state", beforeState)
            .put("after_state", afterState)
            .put("result", result)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        // Let Android Keystore generate the nonce; explicit caller IVs are rejected
        // when randomized encryption is required by the key policy.
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
        val iv = cipher.iv
        val encrypted = cipher.doFinal(event.toString().toByteArray(Charsets.UTF_8))
        val record = Base64.encodeToString(iv + encrypted, Base64.NO_WRAP) + "\n"
        FileOutputStream(file, true).use { stream ->
            stream.write(record.toByteArray(Charsets.UTF_8))
            stream.flush()
            stream.fd.sync()
        }
    }

    @Synchronized
    fun readRecent(limit: Int): List<JSONObject> {
        if (!file.exists()) return emptyList()
        val rows = file.readLines(Charsets.UTF_8).filter { it.isNotBlank() }.takeLast(limit.coerceIn(1, 100))
        return rows.mapNotNull { row ->
            try {
                val payload = Base64.decode(row, Base64.NO_WRAP)
                require(payload.size > 12) { "Invalid audit record." }
                val iv = payload.copyOfRange(0, 12)
                val ciphertext = payload.copyOfRange(12, payload.size)
                val cipher = Cipher.getInstance("AES/GCM/NoPadding")
                cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(128, iv))
                JSONObject(String(cipher.doFinal(ciphertext), Charsets.UTF_8))
            } catch (_: Exception) {
                null
            }
        }.asReversed()
    }

    private fun getOrCreateKey(): SecretKey {
        val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (keyStore.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(
            KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true)
                .build()
        )
        return generator.generateKey()
    }

    private companion object {
        const val KEY_ALIAS = "izakhono-device-command-audit-v1"
    }
}
