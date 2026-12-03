const { readJson } = require('./storage');
const { inventoryPath, deviceRow, ip, mac } = require('../lib/device_inventory');
const alias = 'TuyaPlatform';
const packages = ['@linanw/homebridge-tuya-platform', '@linanw/tuya-homebridge', 'homebridge-tuya-platform'];

async function project(configs, cache, storage) {
  const rows = new Map();
  for (const block of configs) {
    for (const item of [...(block.options?.accessoryType || []), ...(block.options?.disabledDevice || [])]) {
      const row = deviceRow({ id: item?.id });
      if (row) rows.set(row.id, row);
    }
  }
  for (const accessory of cache) {
    const row = deviceRow({ id: accessory.context?.deviceId, name: accessory.displayName });
    if (row) rows.set(row.id, row);
  }
  for (const block of configs) {
    const saved = await readJson(inventoryPath(storage, block), []);
    for (const device of saved) {
      const row = deviceRow({ id: device?.id, name: device?.name });
      if (row) rows.set(row.id, { ...row, ip: ip(device.ip), mac: mac(device.mac),
        gateway: typeof device.gateway === 'string' ? device.gateway : '' });
    }
  }
  return [...rows.values()].map(row => {
    const hub = rows.get(row.gateway);
    return [row.name, row.id, ip(row.ip), mac(row.mac), ip(hub?.ip), mac(hub?.mac)];
  });
}

module.exports = { alias, packages, project };
