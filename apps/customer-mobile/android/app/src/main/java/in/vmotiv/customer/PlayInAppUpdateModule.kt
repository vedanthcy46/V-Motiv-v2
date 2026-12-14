package `in`.vmotiv.customer

import android.app.Activity
import android.content.Intent
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.google.android.play.core.appupdate.AppUpdateManager
import com.google.android.play.core.appupdate.AppUpdateManagerFactory
import com.google.android.play.core.appupdate.AppUpdateOptions
import com.google.android.play.core.install.InstallStateUpdatedListener
import com.google.android.play.core.install.model.ActivityResult
import com.google.android.play.core.install.model.AppUpdateType
import com.google.android.play.core.install.model.InstallStatus
import com.google.android.play.core.install.model.UpdateAvailability

class PlayInAppUpdateModule(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  companion object {
    const val NAME = "PlayInAppUpdate"
    private const val REQUEST_CODE_PLAY_UPDATE = 9412
    private const val STATE_EVENT = "PlayInAppUpdateState"
  }

  private val appUpdateManager: AppUpdateManager by lazy {
    AppUpdateManagerFactory.create(reactApplicationContext)
  }

  private var pendingUpdatePromise: Promise? = null
  private var listenerRegistered = false

  private val installStateListener = InstallStateUpdatedListener { state ->
    val params = Arguments.createMap().apply {
      putInt("status", state.installStatus())
      putDouble("bytesDownloaded", state.bytesDownloaded().toDouble())
      putDouble("totalBytesToDownload", state.totalBytesToDownload().toDouble())
      putInt("errorCode", state.installErrorCode())
    }
    emitEvent(STATE_EVENT, params)
  }

  private val activityListener = object : BaseActivityEventListener() {
    override fun onActivityResult(
      activity: Activity,
      requestCode: Int,
      resultCode: Int,
      data: Intent?,
    ) {
      if (requestCode != REQUEST_CODE_PLAY_UPDATE) return
      val promise = pendingUpdatePromise ?: return
      pendingUpdatePromise = null

      val map = Arguments.createMap().apply {
        putBoolean("started", resultCode != ActivityResult.RESULT_IN_APP_UPDATE_FAILED)
        putInt("resultCode", resultCode)
        putBoolean("accepted", resultCode == Activity.RESULT_OK)
        putBoolean("cancelled", resultCode == Activity.RESULT_CANCELED)
        putBoolean("failed", resultCode == ActivityResult.RESULT_IN_APP_UPDATE_FAILED)
      }
      promise.resolve(map)
    }
  }

  init {
    reactApplicationContext.addActivityEventListener(activityListener)
  }

  override fun getName(): String = NAME

  private fun emitEvent(eventName: String, params: com.facebook.react.bridge.WritableMap) {
    if (!reactApplicationContext.hasActiveReactInstance()) return
    reactApplicationContext
      .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
      .emit(eventName, params)
  }

  private fun ensureInstallListenerRegistered() {
    if (listenerRegistered) return
    appUpdateManager.registerListener(installStateListener)
    listenerRegistered = true
  }

  @ReactMethod
  fun addListener(@Suppress("UNUSED_PARAMETER") eventName: String) {
    // Required for React Native NativeEventEmitter
  }

  @ReactMethod
  fun removeListeners(@Suppress("UNUSED_PARAMETER") count: Int) {
    // Required for React Native NativeEventEmitter
  }

  @ReactMethod
  fun checkForUpdate(promise: Promise) {
    try {
      appUpdateManager.appUpdateInfo
        .addOnSuccessListener { info ->
          val availability = info.updateAvailability()
          val map = Arguments.createMap().apply {
            putInt("updateAvailability", availability)
            putBoolean(
              "available",
              availability == UpdateAvailability.UPDATE_AVAILABLE ||
                availability == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS
            )
            putInt("availableVersionCode", info.availableVersionCode())
            putInt("updatePriority", info.updatePriority())
            putInt("installStatus", info.installStatus())
            putBoolean("immediateAllowed", info.isUpdateTypeAllowed(AppUpdateType.IMMEDIATE))
            putBoolean("flexibleAllowed", info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE))
            val staleness = info.clientVersionStalenessDays()
            if (staleness != null) {
              putInt("clientVersionStalenessDays", staleness)
            } else {
              putNull("clientVersionStalenessDays")
            }
          }
          promise.resolve(map)
        }
        .addOnFailureListener { err ->
          val map = Arguments.createMap().apply {
            putBoolean("available", false)
            putInt("updateAvailability", UpdateAvailability.UNKNOWN)
            putInt("installStatus", InstallStatus.UNKNOWN)
            putBoolean("immediateAllowed", false)
            putBoolean("flexibleAllowed", false)
            putString("unavailableReason", err.message ?: "PLAY_STORE_UNAVAILABLE")
          }
          promise.resolve(map)
        }
    } catch (err: Exception) {
      val map = Arguments.createMap().apply {
        putBoolean("available", false)
        putInt("updateAvailability", UpdateAvailability.UNKNOWN)
        putInt("installStatus", InstallStatus.UNKNOWN)
        putBoolean("immediateAllowed", false)
        putBoolean("flexibleAllowed", false)
        putString("unavailableReason", err.message ?: "PLAY_STORE_UNAVAILABLE")
      }
      promise.resolve(map)
    }
  }

  @ReactMethod
  fun startUpdate(mode: String, promise: Promise) {
    val activity = reactApplicationContext.currentActivity
    if (activity == null) {
      val map = Arguments.createMap().apply {
        putBoolean("started", false)
        putString("reason", "NO_ACTIVE_ACTIVITY")
      }
      promise.resolve(map)
      return
    }

    if (pendingUpdatePromise != null) {
      val map = Arguments.createMap().apply {
        putBoolean("started", false)
        putString("reason", "UPDATE_FLOW_IN_PROGRESS")
      }
      promise.resolve(map)
      return
    }

    val updateType = if (mode.uppercase() == "IMMEDIATE") {
      AppUpdateType.IMMEDIATE
    } else {
      AppUpdateType.FLEXIBLE
    }

    try {
      appUpdateManager.appUpdateInfo
        .addOnSuccessListener { info ->
          if (info.installStatus() == InstallStatus.DOWNLOADED) {
            val map = Arguments.createMap().apply {
              putBoolean("started", true)
              putBoolean("alreadyDownloaded", true)
            }
            promise.resolve(map)
            return@addOnSuccessListener
          }

          val availability = info.updateAvailability()
          val isAvailable = availability == UpdateAvailability.UPDATE_AVAILABLE ||
            availability == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS

          if (!isAvailable || !info.isUpdateTypeAllowed(updateType)) {
            val map = Arguments.createMap().apply {
              putBoolean("started", false)
              putString("reason", if (!isAvailable) "NO_UPDATE_AVAILABLE" else "UPDATE_TYPE_NOT_ALLOWED")
            }
            promise.resolve(map)
            return@addOnSuccessListener
          }

          if (updateType == AppUpdateType.FLEXIBLE) {
            ensureInstallListenerRegistered()
          }

          pendingUpdatePromise = promise
          activity.runOnUiThread {
            try {
              val options = AppUpdateOptions.newBuilder(updateType).build()
              val launched = appUpdateManager.startUpdateFlowForResult(
                info,
                activity,
                options,
                REQUEST_CODE_PLAY_UPDATE
              )
              if (!launched) {
                pendingUpdatePromise = null
                val map = Arguments.createMap().apply {
                  putBoolean("started", false)
                  putString("reason", "FLOW_NOT_LAUNCHED")
                }
                promise.resolve(map)
              }
            } catch (launchErr: Exception) {
              pendingUpdatePromise = null
              val map = Arguments.createMap().apply {
                putBoolean("started", false)
                putString("reason", launchErr.message ?: "FLOW_LAUNCH_FAILED")
              }
              promise.resolve(map)
            }
          }
        }
        .addOnFailureListener { err ->
          val map = Arguments.createMap().apply {
            putBoolean("started", false)
            putString("reason", err.message ?: "PLAY_STORE_UNAVAILABLE")
          }
          promise.resolve(map)
        }
    } catch (err: Exception) {
      pendingUpdatePromise = null
      val map = Arguments.createMap().apply {
        putBoolean("started", false)
        putString("reason", err.message ?: "PLAY_STORE_UNAVAILABLE")
      }
      promise.resolve(map)
    }
  }

  @ReactMethod
  fun completeUpdate(promise: Promise) {
    try {
      appUpdateManager.completeUpdate()
        .addOnSuccessListener { promise.resolve(true) }
        .addOnFailureListener { err ->
          promise.reject("PLAY_COMPLETE_UPDATE_FAILED", err.message, err)
        }
    } catch (err: Exception) {
      promise.reject("PLAY_COMPLETE_UPDATE_FAILED", err.message, err)
    }
  }

  override fun invalidate() {
    if (listenerRegistered) {
      try {
        appUpdateManager.unregisterListener(installStateListener)
      } catch (_: Exception) {
      }
      listenerRegistered = false
    }
    reactApplicationContext.removeActivityEventListener(activityListener)
    pendingUpdatePromise = null
    super.invalidate()
  }
}
