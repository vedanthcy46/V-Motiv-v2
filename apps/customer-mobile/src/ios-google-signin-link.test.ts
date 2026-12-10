import { describe, expect, it } from 'vitest';
import appConfig from '../app.json';
import plugin from '../plugins/with-ios-google-signin-link';

const podfile = "target 'VMOTIV' do\n  post_install do |installer|\n  end\nend\n";

describe('iOS Google sign-in link fix', () => {
  it('adds one post_integrate hook after the existing Podfile', () => {
    const result = plugin.addGoogleLinks(podfile);
    expect(result.startsWith(podfile.trimEnd())).toBe(true);
    expect(result.match(/^post_integrate do \|installer\|$/gm)).toHaveLength(1);
    // Both packages the last two iOS builds reported as missing.
    expect(plugin.PRODUCTS.map(item => item.product)).toEqual(['GTMSessionFetcherCore', 'GULUserDefaults']);
    for (const item of plugin.PRODUCTS) expect(result).toContain(`['${item.product}', '${item.url}', '${item.minimum}', '${item.maximum}'],`);
    // The Ruby string interpolation must reach the Podfile unchanged.
    expect(result).toContain('"[vmotiv] Linked #{product} into #{target.name}"');
  });

  it('does nothing the second time', () => {
    const once = plugin.addGoogleLinks(podfile);
    expect(plugin.addGoogleLinks(once)).toBe(once);
  });

  it('refuses to create a second post_integrate block, which CocoaPods rejects', () => {
    expect(() => plugin.addGoogleLinks(`${podfile}\npost_integrate do |installer|\nend\n`)).toThrow(/already has a post_integrate/);
  });

  it('is switched on together with the settings that make it necessary', () => {
    const plugins: unknown[] = appConfig.expo.plugins;
    expect(plugins).toContain('./plugins/with-ios-google-signin-link');
    expect(plugins).toContainEqual(['@react-native-google-signin/google-signin', { iosDependencyManager: 'spm' }]);
  });
});
