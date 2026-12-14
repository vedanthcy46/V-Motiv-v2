import { describe, expect, it } from 'vitest';
import appConfig from '../app.json';
import plugin from '../plugins/with-play-in-app-update';

const playPlugin = plugin as unknown as {
  PLAY_APP_UPDATE_VERSION: string;
  PLAY_IN_APP_UPDATE_MODULE_KT: string;
  PLAY_IN_APP_UPDATE_PACKAGE_KT: string;
  addPlayUpdateDependencies: (gradle: string) => string;
  addPackageRegistration: (mainApp: string) => string;
};

const sampleBuildGradle = `dependencies {
    implementation("com.facebook.react:react-android")
}`;

const sampleMainApp = `package \`in\`.vmotiv.customer

class MainApplication : Application(), ReactApplication {
  override val reactHost: ReactHost by lazy {
    ExpoReactHostFactory.getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          // add(MyReactNativePackage())
        }
    )
  }
}`;

describe('Google Play In-App Update Expo plugin & Android native module', () => {
  it('adds Play app-update dependencies once to app/build.gradle', () => {
    const once = playPlugin.addPlayUpdateDependencies(sampleBuildGradle);
    expect(once).toContain(`implementation("com.google.android.play:app-update:${playPlugin.PLAY_APP_UPDATE_VERSION}")`);
    expect(once).toContain(`implementation("com.google.android.play:app-update-ktx:${playPlugin.PLAY_APP_UPDATE_VERSION}")`);
    expect(playPlugin.addPlayUpdateDependencies(once)).toBe(once);
  });

  it('registers PlayInAppUpdatePackage once in MainApplication.kt', () => {
    const once = playPlugin.addPackageRegistration(sampleMainApp);
    expect(once).toContain('add(PlayInAppUpdatePackage())');
    expect(playPlugin.addPackageRegistration(once)).toBe(once);
  });

  it('is enabled in app.json and provides complete Kotlin native module templates', () => {
    expect(appConfig.expo.plugins).toContain('./plugins/with-play-in-app-update');
    expect(playPlugin.PLAY_IN_APP_UPDATE_MODULE_KT).toContain('class PlayInAppUpdateModule');
    expect(playPlugin.PLAY_IN_APP_UPDATE_MODULE_KT).toContain('AppUpdateManagerFactory');
    expect(playPlugin.PLAY_IN_APP_UPDATE_PACKAGE_KT).toContain('class PlayInAppUpdatePackage');
  });
});
