import payonePackage from '../../packages/task-payone-plugin/package.json?raw';

const { version } = JSON.parse(payonePackage) as { version?: string };
if (!version) throw new Error('No version in packages/task-payone-plugin/package.json');

export const payoneVersion = version;
