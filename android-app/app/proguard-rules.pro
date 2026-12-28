# Preserve annotations for WebView @JavascriptInterface and Kotlin metadata
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod

# Keep JNI native bridge
-keep class ru.epos.fast.RustCore { *; }

# Keep WebView JS bridges and @JavascriptInterface methods
-keep class ru.epos.fast.MainActivity$EposNativeBridge { *; }
-keep class ru.epos.fast.MainActivity$EposSplashBridge { *; }
-keep class ru.epos.fast.RegistrationActivity$RegistrationJsBridge { *; }
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# Keep optional OkHttp platform references from triggering R8 warnings
-dontwarn org.bouncycastle.jsse.**
-dontwarn org.conscrypt.**
-dontwarn org.openjsse.**
