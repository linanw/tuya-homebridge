const { readFile } = require('fs').promises;
const { join } = require('path');
const { mac } = require('../lib/device_inventory');

async function readJson(path, fallback) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw new Error('Device inventory could not be read.');
  }
}

async function loadInventory(server, { alias, packages, project }) {
  const storage = server.homebridgeStoragePath;
  const config = await readJson(server.homebridgeConfigPath || join(storage, 'config.json'), {});
  const blocks = (config.platforms || []).filter(c => c && (c.platform === alias || packages.some(p => c.platform === p + '.' + alias)));
  const groups = new Map();
  for (const block of blocks) {
    const username = block._bridge?.username;
    const suffix = mac(username).replace(/:/g, '');
    if (username && !suffix) continue;
    const file = 'cachedAccessories' + (suffix ? '.' + suffix : '');
    if (!groups.has(file)) groups.set(file, []);
    groups.get(file).push(block);
  }
  const rows = [];
  for (const [file, group] of groups) {
    const cached = await readJson(join(storage, 'accessories', file), []);
    const owned = cached.filter(a => packages.includes(a.plugin) && a.platform === alias);
    rows.push(...await project(group, owned, storage));
  }
  return rows;
}

module.exports = { readJson, loadInventory };
