plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}
android {
    namespace = "africa.izakhono.devicecommand"
    compileSdk = 35
    defaultConfig {
        applicationId = "africa.izakhono.devicecommand"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0"
    }
}