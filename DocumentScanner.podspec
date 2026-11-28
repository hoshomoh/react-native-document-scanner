require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  s.name         = "DocumentScanner"
  s.version      = package["version"]
  s.summary      = package["description"]
  s.homepage     = package["homepage"]
  s.license      = package["license"]
  s.authors      = package["author"]

  # Runs on iOS 16+. Must be built with Xcode 26 or newer (iOS 26 SDK): the
  # iOS 26 document-understanding APIs are compiled in and gated at runtime.
  s.platforms    = { :ios => "16.0" }
  s.swift_version = "5.9"
  s.source       = { :git => "https://github.com/hoshomoh/react-native-document-scanner.git", :tag => "#{s.version}" }

  s.source_files = "ios/**/*.{h,m,mm,swift,cpp}"
  s.private_header_files = "ios/**/*.h"
  s.frameworks   = "VisionKit", "Vision", "CoreImage"
  # DataDetection ships with iOS 26. Weak-link it so the app still launches on
  # iOS 16–25, where every use of it is behind `#available(iOS 26.0, *)`.
  s.weak_frameworks = "DataDetection"

  install_modules_dependencies(s)
end
