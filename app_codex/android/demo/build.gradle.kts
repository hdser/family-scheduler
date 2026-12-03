plugins { id("com.android.application") }

val appRoot = rootProject.layout.projectDirectory.dir("..")
val bundledAssets = layout.buildDirectory.dir("generated/board-assets")
val bundledResources = layout.buildDirectory.dir("generated/board-resources")
val bundleDemoSite by tasks.registering(Exec::class) {
    inputs.dir(appRoot.dir("web"))
    inputs.dir(appRoot.dir("shared"))
    inputs.file(appRoot.file("tests/fixtures/autumn-cup.json"))
    inputs.file(appRoot.file("tools/build.mjs"))
    inputs.file(appRoot.file("package-lock.json"))
    inputs.file(project.file("bundle.mjs"))
    inputs.file(project.file("packaged-sw.js"))
    outputs.dir(bundledAssets)
    outputs.dir(bundledResources)
    commandLine("node", project.file("bundle.mjs"), bundledAssets.get().asFile, bundledResources.get().asFile)
}

android {
    namespace = "app.family.teamsheet.demo"
    compileSdk = 36
    defaultConfig {
        applicationId = "app.family.teamsheet.demo"
        minSdk = 26
        targetSdk = 36
        versionCode = 10
        versionName = "0.3.7-demo"
    }
    sourceSets.getByName("main") {
        res.srcDir(rootProject.file("shared/res"))
        assets.srcDir(bundledAssets)
        res.srcDir(bundledResources)
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

tasks.named("preBuild").configure { dependsOn(bundleDemoSite) }
tasks.register<Copy>("standaloneApk") {
    dependsOn("assembleDebug")
    from(layout.buildDirectory.file("outputs/apk/debug/demo-debug.apk"))
    into(appRoot.dir("build/artifacts"))
    rename { "family-team-sheet-demo.apk" }
}
