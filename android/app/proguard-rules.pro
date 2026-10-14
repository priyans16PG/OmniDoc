# OmniDoc — ProGuard / R8 rules (release builds)
#
# R8 renames Java/Kotlin classes and strips "unused" code. That is correct
# for app code, but WRONG for native modules whose methods are invoked from
# C++ (JNI) by exact name — the libraries below ship NO consumer rules of
# their own, so each gets an explicit keep here.
#
# Keep these blocks in sync with package.json dependencies.

# --- @dr.pogodin/react-native-fs -------------------------------------------
# NativeModule invoked reflectively by the React Native bridge.
-keep class com.drpogodin.reactnativefs.** { *; }

# --- react-native-nitro-modules (Nitro core: C++ <-> JSI <-> Kotlin) --------
# Nitro HybridObjects are entered from C++ by exact class/method name;
# renaming anything under com.margelo.nitro breaks the whole bridge.
-keep class com.margelo.nitro.** { *; }

# --- react-native-mmkv v4 (Nitro-based MMKV bindings) ----------------------
# Covered by the com.margelo.nitro rule, kept explicit for readability.
-keep class com.margelo.nitro.mmkv.** { *; }

# --- ML Kit document scanner (Play Services, used by the scanner plugin) ----
# R8 renaming corrupts ML Kit's internal init state — the second scanDocument
# call in a session NPEs inside minified gms classes. Keep the whole package.
-keep class com.google.mlkit.** { *; }
-dontwarn com.google.mlkit.**
