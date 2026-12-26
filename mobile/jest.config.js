const { transformIgnorePatterns: [ignored] } = require('@react-native/jest-preset');

module.exports = {
  preset: '@react-native/jest-preset',
  // The navigation library is not compiled either.
  transformIgnorePatterns: [ignored.replace('(?!', '(?!@react-navigation/|')],
  haste: { defaultPlatform: 'android', platforms: ['android', 'native'] },
  setupFiles: ['<rootDir>/jest.setup.js'],
  // The shared code sits outside this folder but uses this app's libraries.
  modulePaths: ['<rootDir>/node_modules'],
  // The first test of each file waits for React Native to be compiled.
  testTimeout: 30000,
  testMatch: ['**/__tests__/**/*.test.js'],
};
