const path = require('node:path');
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

// The desktop app's connection and call code lives outside this folder.
const SHARED = path.resolve(__dirname, '..', 'shared');

module.exports = mergeConfig(getDefaultConfig(__dirname), {
  watchFolders: [SHARED],
  // Test builds point at another server; the two must not share a cache.
  cacheVersion: process.env.ORBIT_SERVER || 'hosted',
  // Libraries come from this app only, never from the desktop's node_modules.
  resolver: { nodeModulesPaths: [path.resolve(__dirname, 'node_modules')] },
});
