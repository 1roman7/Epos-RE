plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

fun resolveConfig(propName: String, envName: String, defaultValue: String = ""): String {
    val prop = (project.findProperty(propName) as? String)?.trim()
    if (!prop.isNullOrEmpty()) return prop
    val env = System.getenv(envName)?.trim()
    if (!env.isNullOrEmpty()) return env
    return defaultValue
}

fun quoteBuildConfig(value: String): String =
    "\"" + value.replace("\\", "\\\\").replace("\"", "\\\"") + "\""

val githubReleasesRepo = resolveConfig("githubReleasesRepo", "GITHUB_RELEASES_REPO", "1roman7/Epos-RE")
    .trim('/')
val otaChannel = if (resolveConfig("otaChannel", "OTA_CHANNEL", "release").equals("beta", ignoreCase = true)) {
    "beta"
} else {
    "release"
}
val otaManifestUrl = if (otaChannel == "beta") {
    "https://github.com/$githubReleasesRepo/releases/download/beta/manifest.json"
} else {
    "https://github.com/$githubReleasesRepo/releases/latest/download/manifest.json"
}
val reportsBaseUrl = resolveConfig("reportsBaseUrl", "REPORTS_BASE_URL", "")
val reportsApiKey = resolveConfig("reportsApiKey", "REPORTS_API_KEY", "")

val releaseKeystorePath = System.getenv("ANDROID_KEYSTORE_PATH")?.trim().orEmpty()
val releaseKeystorePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")?.trim().orEmpty()
val releaseKeyAlias = System.getenv("ANDROID_KEY_ALIAS")?.trim().orEmpty()
val releaseKeyPassword = System.getenv("ANDROID_KEY_PASSWORD")?.trim().orEmpty()
val releaseKeystoreFile = if (releaseKeystorePath.isNotEmpty()) file(releaseKeystorePath) else null
val hasReleaseSigning = releaseKeystoreFile != null &&
    releaseKeystoreFile.isFile &&
    releaseKeystorePassword.isNotEmpty() &&
    releaseKeyAlias.isNotEmpty() &&
    releaseKeyPassword.isNotEmpty()

android {
    namespace = "ru.epos.fast"
    compileSdk = 35

    defaultConfig {
        applicationId = "io.github.eposre.app"
        minSdk = 26
        targetSdk = 35
        versionCode = 28
        versionName = "1.6.0-v28"

        buildConfigField("String", "GITHUB_RELEASES_REPO", quoteBuildConfig(githubReleasesRepo))
        buildConfigField("String", "OTA_CHANNEL", quoteBuildConfig(otaChannel))
        buildConfigField("String", "OTA_MANIFEST_URL", quoteBuildConfig(otaManifestUrl))
        buildConfigField("String", "REPORTS_BASE_URL", quoteBuildConfig(reportsBaseUrl))
        buildConfigField("String", "REPORTS_API_KEY", quoteBuildConfig(reportsApiKey))
        buildConfigField("int", "BUNDLED_HOT_UI_VERSION", "27")

        ndk {
            abiFilters += listOf("arm64-v8a", "armeabi-v7a")
        }
    }

    buildFeatures {
        buildConfig = true
    }

    signingConfigs {
        if (hasReleaseSigning) {
            create("release") {
                storeFile = releaseKeystoreFile
                storePassword = releaseKeystorePassword
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPassword
                enableV1Signing = true
                enableV2Signing = true
                enableV3Signing = true
                enableV4Signing = false
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            signingConfig = if (hasReleaseSigning) signingConfigs.getByName("release") else null
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    packaging {
        jniLibs {
            useLegacyPackaging = false
        }
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.constraintlayout:constraintlayout:2.2.0")
    implementation("androidx.fragment:fragment-ktx:1.8.5")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
}
