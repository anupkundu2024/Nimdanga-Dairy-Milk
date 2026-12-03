module.exports = {
  content: [require('node:path').join(__dirname, 'src/**/*.{js,jsx}')],
  corePlugins: { preflight: false },
  theme: { extend: { colors: { dairy: '#145444' } } },
};
