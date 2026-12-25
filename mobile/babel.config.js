module.exports = {
  presets: ['module:@react-native/babel-preset'],
  plugins: [['module-resolver', { cwd: __dirname, alias: { '@shared': '../shared/client' } }]],
};
