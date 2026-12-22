import chart from '../../helm-chart/Chart.yaml?raw';

const match = chart.match(/^version:\s*(\d+\.\d+\.\d+)\s*$/m);
if (!match) throw new Error('No release version in helm-chart/Chart.yaml');

export const version = match[1];
