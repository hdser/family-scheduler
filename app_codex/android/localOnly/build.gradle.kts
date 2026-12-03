plugins { id("com.android.application") }

val appRoot = rootProject.layout.projectDirectory.dir("..")
val shell = rootProject.layout.projectDirectory.dir("demo")
val bundledAssets = layout.buildDirectory.dir("generated/board-assets")
val bundledResources = layout.buildDirectory.dir("generated/board-resources")
val bundleLocalSite by tasks.registering(Exec::class) {
    inputs.dir(appRoot.dir("web"))
    inputs.dir(appRoot.dir("shared"))
    inputs.file(appRoot.file("tools/build.mjs"))
    inputs.file(appRoot.file("package-lock.json"))
    inputs.file(shell.file("bundle.mjs"))
    inputs.file(shell.file("packaged-sw.js"))
    outputs.dir(bundledAssets)
    outputs.dir(bundledResources)
    commandLine("node", shell.file("bundle.mjs"), bundledAssets.get().asFile, bundledResources.get().asFile, "--local-only")
}

android {
    namespace = "app.family.teamsheet.demo"
    compileSdk = 36
    defaultConfig {
        applicationId = "app.family.teamsheet.localonly"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0-local"
    }
    sourceSets.getByName("main") {
        manifest.srcFile(shell.file("src/main/AndroidManifest.xml"))
        java.srcDir(shell.dir("src/main/java"))
        res.srcDir(rootProject.file("shared/res"))
        res.srcDir(bundledResources)
        assets.srcDir(bundledAssets)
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
    rename { "family-team-sheet-local-only.apk" }
}
