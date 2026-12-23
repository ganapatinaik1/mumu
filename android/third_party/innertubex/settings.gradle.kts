@file:Suppress("UnstableApiUsage")

pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

plugins {
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
        maven("https://jitpack.io") {
            content { includeGroup("com.github.MetrolistGroup.quackjs") }
        }
    }
}

rootProject.name = "innertubex"
if (providers.gradleProperty("useLocalQuackJS").isPresent) {
    includeBuild("../quackjs") {
        dependencySubstitution {
            substitute(module("com.github.MetrolistGroup.quackjs:quackjs")).using(project(":"))
        }
    }
}
include(":harness")

includeBuild("../quackjs") {
    dependencySubstitution {
        substitute(module("com.github.MetrolistGroup.quackjs:quackjs")).using(project(":"))
        substitute(module("com.github.MetrolistGroup.quackjs:quackjs-android")).using(project(":"))
    }
}
