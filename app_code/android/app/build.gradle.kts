import java.util.Properties
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

val host: String = providers.gradleProperty("teamsheet.host").get()
val origin = "https://$host"

// Release signing: an upload key described in android/keystore.properties (not committed):
//   storeFile=/path/to/upload.jks  storePassword=…  keyAlias=upload  keyPassword=…
val keystore = Properties().apply {
    val f = rootProject.file("keystore.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}

// What Android shares with the web app's share target (web/public/manifest.webmanifest).
val shareTarget = """{"action":"$origin/share","method":"POST","enctype":"multipart/form-data",""" +
    """"params":{"title":"title","text":"text","url":"url","files":[{"name":"media","accept":["image/*"]}]}}"""
// Ties this app to the site, so it opens without a browser bar (the site serves the
// matching /.well-known/assetlinks.json).
val assetStatements = """[{"relation":["delegate_permission/common.handle_all_urls"],""" +
    """"target":{"namespace":"web","site":"$origin"}}]"""
fun xmlString(s: String) = s.replace("\"", "\\\"")

// The demo build bundles the web app; build it first (cd app_code && npm run build).
val webDist = rootProject.file("../web/dist")
val checkWebDist by tasks.registering {
    val index = webDist.resolve("index.html")
    doLast {
        if (!index.exists()) throw GradleException("The demo app bundles the web app, but ${index.path} is missing. Run `npm run build` in app_code/ first.")
    }
}
tasks.configureEach {
    if (name.startsWith("mergeDemo") && name.endsWith("Assets")) dependsOn(checkWebDist)
}

android {
    namespace = "app.familyteamsheet"
    compileSdk = 36

    defaultConfig {
        applicationId = providers.gradleProperty("teamsheet.applicationId").get()
        minSdk = 26
        targetSdk = 36
        versionCode = providers.gradleProperty("teamsheet.versionCode").get().toInt()
        versionName = providers.gradleProperty("teamsheet.versionName").get()

        manifestPlaceholders["twaHost"] = host
        resValue("string", "launch_url", "$origin/?source=android")
        resValue("string", "share_target", xmlString(shareTarget))
        resValue("string", "asset_statements", xmlString(assetStatements))
        buildConfigField("String", "ORIGIN", "\"$origin\"")
    }

    signingConfigs {
        if (keystore.isNotEmpty()) {
            create("upload") {
                storeFile = file(keystore.getProperty("storeFile"))
                storePassword = keystore.getProperty("storePassword")
                keyAlias = keystore.getProperty("keyAlias")
                keyPassword = keystore.getProperty("keyPassword")
            }
        }
    }

    // Two builds of the same app:
    //   connected  the real app: the hosted web app in Chrome, paired with a household
    //   demo       the web app bundled inside (from ../web/dist), with the sample family;
    //              works without an account or a connection. Package <applicationId>.demo.
    flavorDimensions += "build"
    productFlavors {
        create("connected") { dimension = "build" }
        create("demo") {
            dimension = "build"
            applicationIdSuffix = ".demo"
            versionNameSuffix = "-demo"
        }
    }
    sourceSets.getByName("demo").assets.srcDir(webDist)

    buildTypes {
        release {
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            if (keystore.isNotEmpty()) signingConfig = signingConfigs.getByName("upload")
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
        resValues = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin {
    compilerOptions { jvmTarget.set(JvmTarget.JVM_17) }
}

dependencies {
    "connectedImplementation"("com.google.androidbrowserhelper:androidbrowserhelper:2.8.0")
    "connectedImplementation"("androidx.browser:browser:1.10.0")
    "demoImplementation"("androidx.webkit:webkit:1.17.1")
    "demoImplementation"("androidx.activity:activity-ktx:1.12.4")
    // 1.19 needs compileSdk 37 and Android Gradle plugin 9.1; stay on 1.18 with SDK 36.
    implementation("androidx.core:core-ktx:1.18.0")
    implementation("androidx.glance:glance-appwidget:1.1.1")
    implementation("androidx.work:work-runtime-ktx:2.11.2")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")
}
