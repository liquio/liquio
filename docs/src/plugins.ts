import xroadPackage from '../../packages/event-xroad-plugin/package.json?raw';
import payonePackage from '../../packages/task-payone-plugin/package.json?raw';

function readVersion(name: string, packageJson: string): string {
  const { version } = JSON.parse(packageJson) as { version?: string };
  if (!version) throw new Error(`No version in packages/${name}/package.json`);
  return version;
}

export const payoneVersion = readVersion('task-payone-plugin', payonePackage);
export const xroadVersion = readVersion('event-xroad-plugin', xroadPackage);
