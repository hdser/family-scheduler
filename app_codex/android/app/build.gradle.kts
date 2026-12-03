plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

val schedulerHost = providers.gradleProperty("schedulerHost").orElse("family-teamsheet.invalid").get()
val validDnsLabel = Regex("[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?")
require(schedulerHost.length in 1..253 && schedulerHost.split('.').all(validDnsLabel::matches)) {
    "schedulerHost must be a DNS hostname"
}
val localEmulators = providers.gradleProperty("localEmulators").orElse("false").get().toBooleanStrict()

fun com.android.build.api.dsl.VariantDimension.configureBoard(origin: String) {
    manifestPlaceholders["schedulerOrigin"] = origin
    buildConfigField("String", "WEB_ORIGIN", "\"$origin\"")
    // Double quotes must survive the Android string-resource parser.
    resValue("string", "asset_statements",
        """[{\"relation\":[\"delegate_permission/common.handle_all_urls\"],\"target\":{\"namespace\":\"web\",\"site\":\"$origin\"}}]""")
    resValue("string", "share_target",
        """{\"action\":\"$origin/share-target\",\"method\":\"POST\",\"enctype\":\"multipart/form-data\",\"params\":{\"title\":\"title\",\"text\":\"text\",\"url\":\"url\",\"files\":[{\"name\":\"files\",\"accept\":[\"image/png\",\"image/jpeg\",\"image/webp\",\"message/rfc822\"]}]}}""")
}

android {
    namespace = "app.family.teamsheet"
    sourceSets.getByName("main").res.srcDir(rootProject.file("shared/res"))
    compileSdk = 36
    defaultConfig {
        applicationId = "app.family.teamsheet"
        minSdk = 26
        targetSdk = 36
        versionCode = providers.gradleProperty("schedulerVersionCode").orElse("1").get().toInt()
        versionName = providers.gradleProperty("schedulerVersionName").orElse("1.0.0").get()
        manifestPlaceholders["schedulerHost"] = schedulerHost
        manifestPlaceholders["verifyWebHost"] = "true"
        configureBoard("https://$schedulerHost")
        buildConfigField("boolean", "LOCAL_EMULATORS", "false")
        manifestPlaceholders["networkPolicy"] = "@xml/https_only"
        manifestPlaceholders["schedulerLabel"] = "@string/app_name"
    }
    if (localEmulators) {
        buildTypes.getByName("debug") {
            applicationIdSuffix = ".local"
            versionNameSuffix = "-local"
            // Leave all actual loopback links to the browser. Widget links use an explicit activity.
            manifestPlaceholders["schedulerHost"] = "local-app-links.invalid"
            manifestPlaceholders["verifyWebHost"] = "false"
            configureBoard("http://localhost:15000")
            buildConfigField("boolean", "LOCAL_EMULATORS", "true")
            manifestPlaceholders["networkPolicy"] = "@xml/loopback_emulator"
            manifestPlaceholders["schedulerLabel"] = "Family Team Sheet (local)"
        }
    }
    val uploadFile = providers.environmentVariable("SCHEDULER_UPLOAD_KEYSTORE").orNull
    if (uploadFile != null) {
        val upload = signingConfigs.create("playUpload") {
            storeFile = file(uploadFile)
            storePassword = providers.environmentVariable("SCHEDULER_STORE_PASSWORD").get()
            keyAlias = providers.environmentVariable("SCHEDULER_KEY_ALIAS").get()
            keyPassword = providers.environmentVariable("SCHEDULER_KEY_PASSWORD").get()
        }
        buildTypes.getByName("release").signingConfig = upload
    }
    buildFeatures { compose = true; buildConfig = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

// Fail early if a distributable is requested before selecting its real site.
tasks.matching { it.name == "preReleaseBuild" }.configureEach {
    doFirst {
        require(!localEmulators) { "localEmulators is for debug builds only." }
        require(!schedulerHost.endsWith(".invalid")) { "Pass -PschedulerHost=YOUR_DEPLOYED_HOST for release." }
    }
}

dependencies {
    testImplementation("junit:junit:4.13.2")
    implementation("com.google.androidbrowserhelper:androidbrowserhelper:2.7.2")
    implementation("androidx.glance:glance-appwidget:1.1.1")
    implementation("androidx.work:work-runtime-ktx:2.10.1")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("androidx.activity:activity-ktx:1.10.1")
}
