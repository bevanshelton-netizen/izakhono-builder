package africa.izakhono.devicecommand

import android.app.Activity
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.net.Uri
import android.os.Bundle
import android.os.StatFs
import android.os.BatteryManager
import android.content.Context
import android.view.Gravity
import android.view.ViewGroup
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/**
 * First local-only companion slice.
 * Inventory is displayed on-device. App removal opens Android's own confirmation UI.
 * No network pairing, remote commands, background monitoring or silent package changes
 * are implemented in this initial activity.
 */
class MainActivity : Activity() {
    private lateinit var content: LinearLayout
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
        heading("IZAKHONO")
        heading("DEVICE COMMAND")
        line("LOCAL DEVICE INSPECTION · OWNER CONTROL")
        section("Device")
        line("Manufacturer: ${android.os.Build.MANUFACTURER}")
        line("Model: ${android.os.Build.MODEL}")
        line("Android: ${android.os.Build.VERSION.RELEASE} (API ${android.os.Build.VERSION.SDK_INT})")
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
        val apps = packageManager.getInstalledApplications(0).sortedBy { packageManager.getApplicationLabel(it).toString().lowercase() }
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
                val button = Button(this).apply {
                    text = "Request uninstall"
                    setOnClickListener { openSystemUninstall(app.packageName) }
                }
                row.addView(button)
            }
            content.addView(row)
            divider()
        }
    }

    private fun packageNameForSelf() = applicationContext.packageName

    private fun openSystemUninstall(packageName: String) {
        // Android owns the final confirmation. A user can cancel without side effects.
        val intent = Intent(Intent.ACTION_DELETE, Uri.parse("package:$packageName"))
        startActivity(intent)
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