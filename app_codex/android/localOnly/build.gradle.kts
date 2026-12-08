plugins { id("com.android.application") }

val appRoot = rootProject.layout.projectDirectory.dir("..")
val shell = rootProject.layout.projectDirectory.dir("demo")
val personalAi = providers.gradleProperty("personalAi").orNull == "true"
val edition = if (personalAi) "--local-ai" else "--local-only"
val bundledAssets = layout.buildDirectory.dir("generated/board-assets")
val bundleLocalSite by tasks.registering(Exec::class) {
    inputs.property("edition", edition)
    inputs.dir(appRoot.dir("web"))
    inputs.dir(appRoot.dir("shared"))
    inputs.file(appRoot.file("tools/build.mjs"))
    inputs.file(appRoot.file("tools/ocr-assets.mjs"))
    inputs.file(appRoot.file("package-lock.json"))
    inputs.file(shell.file("bundle.mjs"))
    inputs.file(shell.file("packaged-sw.js"))
    outputs.dir(bundledAssets)
    commandLine("node", shell.file("bundle.mjs"), bundledAssets.get().asFile, edition)
}

android {
    namespace = "app.family.teamsheet.demo"
    compileSdk = 36
    defaultConfig {
        applicationId = if (personalAi) "app.family.teamsheet.localai" else "app.family.teamsheet.localonly"
        minSdk = 26
        targetSdk = 36
        versionCode = if (personalAi) 10 else 9
        versionName = if (personalAi) "0.1.9-local-ai" else "0.1.8-local"
    }
    sourceSets.getByName("main") {
        manifest.srcFile(shell.file("src/main/AndroidManifest.xml"))
        java.srcDir(shell.dir("src/main/java"))
        res.srcDir(rootProject.file("shared/res"))
        assets.srcDir(bundledAssets)
    }
    if (personalAi) {
        for (variant in listOf("debug", "release")) {
            sourceSets.getByName(variant).manifest.srcFile("src/personalAi/AndroidManifest.xml")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

tasks.named("preBuild").configure { dependsOn(bundleLocalSite) }
tasks.register<Copy>("standaloneApk") {
    dependsOn("assembleDebug")
    from(layout.buildDirectory.file("outputs/apk/debug/localOnly-debug.apk"))
    into(appRoot.dir("build/artifacts"))
    rename { if (personalAi) "kinday-local-ai.apk" else "family-team-sheet-local-only.apk" }
}
