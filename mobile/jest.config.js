module.exports = {
  preset: '@react-native/jest-preset',
  // The shared code sits outside this folder but uses this app's libraries.
  modulePaths: ['<rootDir>/node_modules'],
  testMatch: ['**/__tests__/**/*.test.js'],
};
