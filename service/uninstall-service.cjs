const path = require('path');
const { Service } = require('node-windows');

const svc = new Service({
    name: 'FLL Timer',
    script: path.join(__dirname, '..', 'server.js'),
});

svc.on('uninstall', () => console.log('Service uninstalled.'));
svc.on('alreadyuninstalled', () => console.log('Service was not installed.'));
svc.on('error', (e) => console.error('Error:', e));

svc.uninstall();
