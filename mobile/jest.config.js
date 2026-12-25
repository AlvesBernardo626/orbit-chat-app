module.exports = {
  preset: '@react-native/jest-preset',
  // The shared code sits outside this folder but uses this app's libraries.
  setupFiles: ['<rootDir>/jest.setup.js'],
  modulePaths: ['<rootDir>/node_modules'],
  testMatch: ['**/__tests__/**/*.test.js'],
};
