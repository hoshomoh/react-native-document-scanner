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

  /// Read by the JS integration suite (example/src/integration/launch.ts).
  private func registerDeviceKind() {
    #if targetEnvironment(simulator)
    UserDefaults.standard.register(defaults: ["dsitDeviceKind": "simulator"])
    #endif
  }
}
