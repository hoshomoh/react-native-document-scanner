import UIKit

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    registerDeviceKind()
    return true
  }

  /// Tells the integration suite it runs in the Simulator, where Vision finds no
  /// barcodes. JS reads it with `Settings.get('dsitDeviceKind')`. Registered
  /// defaults are not persisted.
  private func registerDeviceKind() {
    #if targetEnvironment(simulator)
    UserDefaults.standard.register(defaults: ["dsitDeviceKind": "simulator"])
    #endif
  }
}
