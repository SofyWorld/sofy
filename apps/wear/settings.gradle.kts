pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
        // Samsung Health Sensor SDK 不在任何仓库里，要登录三星开发者网站手动下载 .aar 放进 app/libs/（见 README）。
        flatDir { dirs("app/libs") }
    }
}
rootProject.name = "sofy-wear"
include(":app")
