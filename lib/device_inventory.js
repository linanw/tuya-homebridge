const { createHash, randomUUID } = require('node:crypto');
const { mkdir, readFile, writeFile, rename, rm } = require('node:fs/promises');
const { join, dirname } = require('node:path');
const { isIP } = require('node:net');

function mac(value) {
  if (typeof value !== 'string' || !/^(?:[a-f0-9]{12}|[a-f0-9]{2}([:-])(?:[a-f0-9]{2}\1){4}[a-f0-9]{2})$/i.test(value)) return '';
  return value.replace(/[:-]/g, '').toUpperCase().match(/../g).join(':');
}

function ip(value) {
  return typeof value === 'string' && !value.includes('%') && isIP(value) ? value : '';
}

function inventoryPath(storage, block) {
  const options = block.options || {};
  const identity = [block._bridge?.username?.toUpperCase(), options.projectType || '2', options.endPoint,
    options.accessId, options.username, options.countryCode, options.appSchema].map(v => String(v || ''));
  const scope = createHash('sha256').update(JSON.stringify(identity)).digest('hex');
  return join(storage, 'tuya-device-info', scope + '.json');
}

function deviceRow(device) {
  const id = typeof device?.id === 'string' ? device.id : '';
  if (!id || id.length > 256 || /[\u0000-\u001f]/.test(id)) return null;
  const name = typeof device.name === 'string' ? device.name : '';
  const sub = device.sub === true || typeof device.gateway_id === 'string' && device.gateway_id !== '' && device.gateway_id !== id;
  return { id, name, ip: ip(device.local_ip) || (sub ? '' : ip(device.ip)), mac: mac(device.wifi_mac) || (sub ? '' : mac(device.mac)),
    sub, offline: device.online === false,
    gateway: sub && typeof device.gateway_id === 'string' ? device.gateway_id : '' };
}

async function storeInventory(storage, config, rows) {
  const file = inventoryPath(storage, config);
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  let previous = [];
  try { previous = JSON.parse(await readFile(file, 'utf8')); } catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
  }
  const byId = new Map(Array.isArray(previous) ? previous.map(row => [row.id, row]) : []);
  const retained = rows.map(row => {
    const old = byId.get(row.id);
    if (!row.offline || !old || old.sub !== row.sub || old.gateway !== row.gateway) return row;
    return { ...row, ip: row.ip || ip(old.ip), mac: row.mac || mac(old.mac) };
  });
  const temp = file + '.' + randomUUID();
  try {
    await writeFile(temp, JSON.stringify(retained), { mode: 0o600, flag: 'wx' });
    await rename(temp, file);
  } finally {
    await rm(temp, { force: true });
  }
}

module.exports = { ip, mac, inventoryPath, deviceRow, storeInventory };
