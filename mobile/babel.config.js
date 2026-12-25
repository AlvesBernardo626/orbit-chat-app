module.exports = (api) => {
  const local = process.env.ORBIT_SERVER === 'local';
  const production = api.env('production');
  api.cache.using(() => `${local}-${production}`);
  if (local && production) throw new Error('A versão final não pode usar o servidor local (ORBIT_SERVER).');
  return {
    presets: ['module:@react-native/babel-preset'],
    plugins: [['module-resolver', {
      cwd: __dirname,
      alias: { '@shared': '../shared/client', '@server': `./src/server/${local ? 'local' : 'hosted'}` },
    }]],
  };
};
