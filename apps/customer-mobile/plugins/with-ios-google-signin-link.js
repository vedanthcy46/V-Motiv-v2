// Links two Google libraries into the iOS app itself, without which the app fails to link:
//   Undefined symbols: _OBJC_CLASS_$_GTMSessionFetcher, referenced from libRNGoogleSignin.a (GoogleSignIn.o)
//   Undefined symbols: _OBJC_CLASS_$_GULUserDefaults, referenced from libRNGoogleSignin.a (AppCheckCore.o)
//
// Why it happens: Expo builds every pod that depends on React as a static library, including RNGoogleSignin, even though the app uses
// dynamic frameworks. GoogleSignIn (a Swift package) is then packed inside that static library. Some of the packages it needs are also
// used by Firebase, so Xcode builds those as separate frameworks, and a static library cannot tell the app to link them. The app has to
// ask for them. (react-native-firebase does the same thing for FirebaseCore.) This can be removed once RNGoogleSignin links them itself.
const { withPodfile } = require('@expo/config-plugins');

const MARKER = '# vmotiv: link the Google sign-in dependencies into the app target';

// Swift package products to add to the app. Each version range covers what both Firebase and GoogleSignIn accept.
const PRODUCTS = [
  { product: 'GTMSessionFetcherCore', url: 'https://github.com/google/gtm-session-fetcher.git', minimum: '3.4.0', maximum: '6.0.0' },
  { product: 'GULUserDefaults', url: 'https://github.com/google/GoogleUtilities.git', minimum: '8.1.0', maximum: '9.0.0' },
];

const rubyList = PRODUCTS.map(item => `    ['${item.product}', '${item.url}', '${item.minimum}', '${item.maximum}'],`).join('\n');

// Runs after CocoaPods has written the app's Xcode project.
const HOOK = `${MARKER}
post_integrate do |installer|
  package_class = Xcodeproj::Project::Object::XCRemoteSwiftPackageReference
  links = [
${rubyList}
  ]

  installer.aggregate_targets.map(&:user_project).compact.uniq.each do |project|
    project.native_targets.each do |target|
      next unless target.product_type == 'com.apple.product-type.application'

      links.each do |product, package_url, minimum, maximum|
        next if target.package_product_dependencies.any? { |dependency| dependency.product_name == product }

        package = project.root_object.package_references.find do |reference|
          reference.instance_of?(package_class) && reference.repositoryURL == package_url
        end
        unless package
          package = project.new(package_class)
          package.repositoryURL = package_url
          package.requirement = { 'kind' => 'versionRange', 'minimumVersion' => minimum, 'maximumVersion' => maximum }
          project.root_object.package_references << package
        end

        dependency = project.new(Xcodeproj::Project::Object::XCSwiftPackageProductDependency)
        dependency.package = package
        dependency.product_name = product
        target.package_product_dependencies << dependency

        build_file = project.new(Xcodeproj::Project::Object::PBXBuildFile)
        build_file.product_ref = dependency
        target.frameworks_build_phase.files << build_file

        project.save
        Pod::UI.puts "[vmotiv] Linked #{product} into #{target.name}"
      end
    end
  end
end
`;

/** Appends the hook to a Podfile, once. CocoaPods allows only one post_integrate block, so a second one is reported instead. */
function addGoogleLinks(podfile) {
  if (podfile.includes(MARKER)) return podfile;
  if (/^\s*post_integrate\b/m.test(podfile)) {
    throw new Error('with-ios-google-signin-link: the Podfile already has a post_integrate block. Move this hook into that block.');
  }
  return `${podfile.trimEnd()}\n\n${HOOK}`;
}

module.exports = config => withPodfile(config, mod => {
  mod.modResults.contents = addGoogleLinks(mod.modResults.contents);
  return mod;
});
module.exports.addGoogleLinks = addGoogleLinks;
module.exports.PRODUCTS = PRODUCTS;
