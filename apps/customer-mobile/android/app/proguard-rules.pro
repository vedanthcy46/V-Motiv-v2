# Add project specific ProGuard rules here.
# By default, the flags in this file are appended to flags specified
# in proguard-android-optimize.txt.

# react-native-reanimated / TurboModules
-keep class com.swmansion.reanimated.** { *; }
-keep class com.facebook.react.turbomodule.** { *; }

# Custom V MOTIV Play In-App Update native bridge
-keep class in.vmotiv.customer.PlayInAppUpdateModule { *; }
-keep class in.vmotiv.customer.PlayInAppUpdatePackage { *; }
-dontwarn com.google.android.play.core.**

# WebRTC & InCallManager JNI classes invoked natively
-keep class org.webrtc.** { *; }
-dontwarn org.webrtc.Dav1dDecoder$Natives
-keep class com.oney.WebRTCModule.** { *; }
-keep class com.zxcpoiu.incallmanager.** { *; }
