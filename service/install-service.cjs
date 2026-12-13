const path = require('path');
const { Service } = require('node-windows');

const PORT = process.env.PORT || '4000';

const svc = new Service({
    name: 'FLL Timer',
    description: `FLL timer web server (port ${PORT})`,
    script: path.join(__dirname, '..', 'server.js'),
    workingDirectory: path.join(__dirname, '..'),
    env: [{ name: 'PORT', value: PORT }],
});

svc.on('install', () => {
    console.log('Service installed. Starting...');
    svc.start();
});
svc.on('alreadyinstalled', () => console.log('Service is already installed. Uninstall it first to change the port.'));
svc.on('start', () => console.log(`Service started. Timer: http://localhost:${PORT}`));
svc.on('error', (e) => console.error('Error:', e));

svc.install();
