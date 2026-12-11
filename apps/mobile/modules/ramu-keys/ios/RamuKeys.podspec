Pod::Spec.new do |s|
  s.name           = 'RamuKeys'
  s.version        = '1.0.0'
  s.summary        = 'Hardware-keyboard Enter and Command-Enter in the message box'
  s.description    = 'Lets a hardware keyboard send from the message box: Enter sends, Command-Enter takes the alternate send.'
  s.author         = 'Ramu'
  s.homepage       = 'https://github.com/akalstack/ramu'
  s.platforms      = { :ios => '15.1' }
  s.source         = { :git => '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '**/*.{h,m,mm,swift}'
end
