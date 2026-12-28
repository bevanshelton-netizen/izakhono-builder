package africa.izakhono.devicecommand

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.os.StatFs
import android.os.BatteryManager
import android.content.Context
import android.text.InputType
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import java.util.concurrent.Executors

/**
 * Local inventory plus explicit, owner-initiated pairing.
 * No background polling, silent package changes or remote action execution.
 */
class MainActivity : Activity() {
    private lateinit var content: LinearLayout
    private lateinit var shizukuStatus: TextView
    private lateinit var shizukuAdapter: ShizukuPackageAdapter
    private lateinit var auditTrail: DeviceCommandAuditTrail
    private val executor = Executors.newSingleThreadExecutor()
    private val protectedPackages = setOf(
        "android", "com.android.settings", "com.android.systemui",
        "com.android.permissioncontroller", "com.android.packageinstaller",
        "com.android.providers.settings", "com.android.providers.telephony",
        "com.android.phone", "com.google.android.gms", "com.google.android.gsf",
        "com.android.vending", "com.samsung.android.knox.containercore",
        "com.samsung.android.knox.kpu", "com.samsung.android.fmm",
        "com.sec.android.app.launcher"
    )

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val scroll = ScrollView(this)
        content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(36, 42, 36, 36)
            setBackgroundColor(0xFF101014.toInt())
        }
        scroll.addView(content)
        setContentView(scroll)
        auditTrail = DeviceCommandAuditTrail(this)
        shizukuAdapter = ShizukuPackageAdapter(this) { message ->
            runOnUiThread { if (::shizukuStatus.isInitialized) shizukuStatus.text = message }
        }
        heading("IZAKHONO")
        heading("DEVICE COMMAND")
        line("LOCAL DEVICE INSPECTION · OWNER CONTROL")
        section("Device")
        line("Manufacturer: ${android.os.Build.MANUFACTURER}")
        line("Model: ${android.os.Build.MODEL}")
        line("Android: ${android.os.Build.VERSION.RELEASE} (API ${android.os.Build.VERSION.SDK_INT})")
        section("Pairing")
        line("Pairing is started by the owner. The device remains pending until the owner activates it in the authenticated console.")
        val pairButton = Button(this).apply {
            text = "Pair with IZAKHONO control plane"
            setOnClickListener { showPairingDialog(this) }
        }
        content.addView(pairButton)
        section("Optional Shizuku / Sui adapter")
        shizukuStatus = TextView(this).apply {
            text = "Not connected. Standard Android mode works without Shizuku."
            textSize = 13f
            setTextColor(0xFFF6F3EC.toInt())
            setPadding(0, 8, 0, 8)
        }
        content.addView(shizukuStatus)
        content.addView(Button(this).apply {
            text = "Connect Shizuku / Sui (permission required)"
            setOnClickListener { shizukuAdapter.connect() }
        })
        content.addView(Button(this).apply {
            text = "View local encrypted action audit"
            setOnClickListener { showAuditLog() }
        })
        section("Storage")
        val stat = StatFs(filesDir.absolutePath)
        val free = stat.availableBytes / (1024L * 1024L * 1024L)
        val total = stat.totalBytes / (1024L * 1024L * 1024L)
        line("App-visible storage volume: $free GB free of $total GB")
        section("Battery")
        val battery = getSystemService(Context.BATTERY_SERVICE) as BatteryManager
        line("Battery level: ${battery.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)}%")
        section("Applications")
        line("Inventory is read locally. System apps are marked for review, never automatically removed.")
        // Include disabled packages so an owner can still find and re-enable an app after disabling it.
        val apps = packageManager.getInstalledApplications(PackageManager.MATCH_DISABLED_COMPONENTS).sortedBy { packageManager.getApplicationLabel(it).toString().lowercase() }
        val userAppCount = apps.count { (it.flags and ApplicationInfo.FLAG_SYSTEM) == 0 }
        val systemAppCount = apps.size - userAppCount
        line("Inventory summary: ${apps.size} applications · $userAppCount user-installed · $systemAppCount system/review")
        line("Only user-installed apps can be disabled in this release. Protected system and launcher packages are excluded.")
        apps.forEach { app ->
            val isSystem = (app.flags and ApplicationInfo.FLAG_SYSTEM) != 0
            val label = packageManager.getApplicationLabel(app).toString()
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(0, 18, 0, 18)
            }
            val title = TextView(this).apply {
                text = "$label ${if (isSystem) "· SYSTEM / REVIEW" else "· USER APP"}"
                setTextColor(0xFFF6F3EC.toInt())
                textSize = 15f
            }
            val packageName = TextView(this).apply {
                text = app.packageName
                setTextColor(0xFFAAA7A0.toInt())
                textSize = 11f
            }
            row.addView(title)
            row.addView(packageName)
            if (!isSystem && app.packageName != packageNameForSelf() && app.packageName !in protectedPackages) {
                val uninstallButton = Button(this).apply {
                    text = "Request uninstall"
                    setOnClickListener { openSystemUninstall(app.packageName) }
                }
                row.addView(uninstallButton)
                val currentState = try { packageManager.getApplicationEnabledSetting(app.packageName) } catch (_: Exception) { PackageManager.COMPONENT_ENABLED_STATE_DEFAULT }
                val enabled = currentState != PackageManager.COMPONENT_ENABLED_STATE_DISABLED && currentState != PackageManager.COMPONENT_ENABLED_STATE_DISABLED_USER && currentState != PackageManager.COMPONENT_ENABLED_STATE_DISABLED_UNTIL_USED
                var appEnabled = enabled
                lateinit var toggleButton: Button
                toggleButton = Button(this).apply {
                    text = if (appEnabled) "Disable app (owner approval)" else "Re-enable app (recovery)"
                    setOnClickListener {
                        val disabling = appEnabled
                        val actionLabel = if (disabling) "disable" else "re-enable"
                        AlertDialog.Builder(this@MainActivity)
                            .setTitle(if (disabling) "Disable this application?" else "Re-enable this application?")
                            .setMessage("You are approving a local $actionLabel action for $label ($packageName). Only user-installed apps are eligible. Disabling may affect features that depend on this app.")
                            .setNegativeButton("Cancel", null)
                            .setPositiveButton(if (disabling) "Approve disable" else "Approve re-enable") { _, _ ->
                                executor.execute {
                                    val action = if (disabling) "APP_DISABLE" else "APP_ENABLE"
                                    val beforeState = try { packageManager.getApplicationEnabledSetting(app.packageName) } catch (_: Exception) { PackageManager.COMPONENT_ENABLED_STATE_DEFAULT }
                                    val runtimeIdentity = shizukuAdapter.runtimeIdentity()
                                    // Fail closed: persist the approval/intent evidence before changing package state.
                                    try {
                                        auditTrail.record(
                                            action = "${action}_REQUESTED",
                                            packageName = app.packageName,
                                            runtimeIdentity = runtimeIdentity,
                                            beforeState = beforeState,
                                            afterState = beforeState,
                                            result = "owner_confirmed_pending_execution"
                                        )
                                    } catch (auditError: Exception) {
                                        runOnUiThread {
                                            Toast.makeText(this@MainActivity, "Action blocked: audit could not be written. ${auditError.message}", Toast.LENGTH_LONG).show()
                                        }
                                        return@execute
                                    }
                                    val result = shizukuAdapter.setPackageEnabled(app.packageName, !disabling)
                                    val afterState = try { packageManager.getApplicationEnabledSetting(app.packageName) } catch (_: Exception) { beforeState }
                                    val succeeded = if (disabling) result == "disabled" else result == "enabled"
                                    if (succeeded) appEnabled = !disabling
                                    var auditResult = "recorded"
                                    try {
                                        auditTrail.record(
                                            action = "${action}_RESULT",
                                            packageName = app.packageName,
                                            runtimeIdentity = runtimeIdentity,
                                            beforeState = beforeState,
                                            afterState = afterState,
                                            result = result
                                        )
                                    } catch (auditError: Exception) {
                                        auditResult = "FAILED: ${auditError.message}"
                                    }
                                    runOnUiThread {
                                        if (succeeded) toggleButton.text = if (appEnabled) "Disable app (owner approval)" else "Re-enable app (recovery)"
                                        val auditNotice = if (auditResult == "recorded") "" else " · WARNING: result audit failed ($auditResult)"
                                        Toast.makeText(this@MainActivity, "$action · $result$auditNotice", Toast.LENGTH_LONG).show()
                                    }
                                }
                            }
                            .show()
                    }
                }
                row.addView(toggleButton)
            }
            content.addView(row)
            divider()
        }
    }

    private fun showPairingDialog(trigger: Button) {
        val form = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(32, 12, 32, 0)
        }
        fun field(hintText: String, type: Int = InputType.TYPE_CLASS_TEXT): EditText {
            return EditText(this).apply {
                hint = hintText
                inputType = type
                isSingleLine = true
                setTextColor(0xFF171717.toInt())
            }.also { form.addView(it) }
        }
        val api = field("HTTPS control-plane base URL", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI)
        val deviceId = field("Pending device ID")
        val challengeId = field("One-time challenge ID")
        val challenge = field("One-time pairing challenge")
        val dialog = AlertDialog.Builder(this)
            .setTitle("Secure device pairing")
            .setMessage("Create the pending device and one-time challenge in the authenticated owner console, then enter the pairing details here.")
            .setView(form)
            .setNegativeButton("Cancel", null)
            .setPositiveButton("Pair", null)
            .create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val values = listOf(api.text.toString().trim(), deviceId.text.toString().trim(),
                    challengeId.text.toString().trim(), challenge.text.toString().trim())
                if (values.any { it.isBlank() }) {
                    Toast.makeText(this, "All pairing fields are required.", Toast.LENGTH_LONG).show()
                    return@setOnClickListener
                }
                trigger.isEnabled = false
                dialog.getButton(AlertDialog.BUTTON_POSITIVE).isEnabled = false
                executor.execute {
                    try {
                        PairingClient(this).complete(
                            values[0], values[1], values[2], values[3]
                        )
                        runOnUiThread {
                            trigger.isEnabled = true
                            Toast.makeText(this, "Paired. Awaiting owner activation; remote control remains disabled.", Toast.LENGTH_LONG).show()
                            dialog.dismiss()
                        }
                    } catch (error: Exception) {
                        runOnUiThread {
                            trigger.isEnabled = true
                            dialog.getButton(AlertDialog.BUTTON_POSITIVE).isEnabled = true
                            Toast.makeText(this, error.message ?: "Pairing failed.", Toast.LENGTH_LONG).show()
                        }
                    }
                }
            }
        }
        dialog.show()
    }

    private fun showAuditLog() {
        val entries = try { auditTrail.readRecent(50) } catch (error: Exception) {
            Toast.makeText(this, "Audit log unavailable: ${error.message}", Toast.LENGTH_LONG).show()
            return
        }
        val message = if (entries.isEmpty()) "No package actions have been recorded on this device." else entries.joinToString("\n\n") { entry ->
            "${entry.optString("timestamp")}\n${entry.optString("action")} · ${entry.optString("package")}\n${entry.optString("result")} · ${entry.optString("runtime")}"
        }
        AlertDialog.Builder(this)
            .setTitle("Encrypted local action audit")
            .setMessage(message)
            .setPositiveButton("Close", null)
            .show()
    }

    private fun packageNameForSelf() = applicationContext.packageName

    private fun openSystemUninstall(packageName: String) {
        val intent = Intent(Intent.ACTION_DELETE, Uri.parse("package:$packageName"))
        startActivity(intent)
    }

    override fun onDestroy() {
        executor.shutdownNow()
        shizukuAdapter.close()
        super.onDestroy()
    }

    private fun heading(value: String) {
        val view = TextView(this).apply {
            text = value
            textSize = 25f
            setTextColor(0xFFD7B56D.toInt())
            setPadding(0, 8, 0, 8)
        }
        content.addView(view)
    }

    private fun section(value: String) {
        val view = TextView(this).apply {
            text = value.uppercase()
            textSize = 12f
            setTextColor(0xFFD7B56D.toInt())
            setPadding(0, 26, 0, 8)
        }
        content.addView(view)
    }

    private fun line(value: String) {
        val view = TextView(this).apply {
            text = value
            textSize = 14f
            setTextColor(0xFFF6F3EC.toInt())
            setPadding(0, 6, 0, 6)
        }
        content.addView(view)
    }

    private fun divider() {
        val view = TextView(this).apply {
            text = "────────────────────────────"
            setTextColor(0xFF38343A.toInt())
        }
        content.addView(view)
    }
}
