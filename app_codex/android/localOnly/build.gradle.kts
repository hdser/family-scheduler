plugins { id("com.android.application") }

val appRoot = rootProject.layout.projectDirectory.dir("..")
val shell = rootProject.layout.projectDirectory.dir("demo")
val bundledAssets = layout.buildDirectory.dir("generated/board-assets")
val bundleLocalSite by tasks.registering(Exec::class) {
    inputs.dir(appRoot.dir("web"))
    inputs.dir(appRoot.dir("shared"))
    inputs.file(appRoot.file("tools/build.mjs"))
    inputs.file(appRoot.file("package-lock.json"))
    inputs.file(shell.file("bundle.mjs"))
    inputs.file(shell.file("packaged-sw.js"))
    outputs.dir(bundledAssets)
    commandLine("node", shell.file("bundle.mjs"), bundledAssets.get().asFile, "--local-only")
}

android {
    namespace = "app.family.teamsheet.demo"
    compileSdk = 36
    defaultConfig {
        applicationId = "app.family.teamsheet.localonly"
        minSdk = 26
        targetSdk = 36
        versionCode = 7
        versionName = "0.1.6-local"
    }
    sourceSets.getByName("main") {
        manifest.srcFile(shell.file("src/main/AndroidManifest.xml"))
        java.srcDir(shell.dir("src/main/java"))
        res.srcDir(rootProject.file("shared/res"))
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
