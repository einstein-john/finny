Pod::Spec.new do |s|
  s.name           = 'FinnyOcr'
  s.version        = '1.0.0'
  s.summary        = 'On-device receipt OCR with Apple Vision'
  s.description    = 'On-device receipt OCR with Apple Vision'
  s.author         = 'Einstein John'
  s.homepage       = 'https://github.com/einstein-john/finny'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  # Swift/Objective-C compatibility
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end
