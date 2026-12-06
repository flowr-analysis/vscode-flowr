import flowr from '@eagleoutice/eslint-config-flowr';

export default [...flowr, {
	rules: { 'flowr/no-node-id-parsing': 'error' }
}, {
	ignores: ['dist/', 'out/', 'webpack-shims/', 'webpack.config.js', '.vscode-test*']
}];
