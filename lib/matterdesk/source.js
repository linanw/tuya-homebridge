const { createHash } = require('node:crypto');
const TuyaMetadataProvider = require('../metadata_sync/tuya_provider');

const BACKGROUND_RETRY_DELAY_MS = 60000;
const retryBackgroundAfter = new WeakMap();

function hash(value) { return createHash('sha256').update(value).digest('hex'); }

function sourceFor(platform, accessory) {
  const device = accessory.controller.deviceConfig;
  const fallback = { name: device.name || accessory.displayName, caps: { name: false, roomKey: false } };
  if (typeof platform.tuyaOpenApi?.getDeviceListInfo !== 'function') {
    return { initial: fallback, canRead: false };
  }
  if (!platform.genericMetadataProvider) {
    const options = platform.config.options;
    platform.genericMetadataProvider = new TuyaMetadataProvider({
      api: platform.tuyaOpenApi, projectType: options.projectType || '2',
      getManagedDevices: () => [...platform.deviceAccessories.values()].map(driver => driver.deviceConfig),
      bindingForDevice: raw => ({ hapAccessoryUuid: platform.api.hap.uuid.generate(raw) }),
      identitySalt: hash(JSON.stringify([options.projectType || '2', options.endPoint, options.accessId, options.username])),
      allowWrites: options.metadataSync?.enabled === true && options.metadataSync.allowWrites === true, log: platform.logger,
    });
  }
  const provider = platform.genericMetadataProvider;
  let target;
  function project(snapshot) {
    const row = snapshot.devices.find(d => d.bindings.hapAccessoryUuid === accessory.UUID);
    if (!row || !snapshot.available) throw new Error('Tuya device metadata unavailable');
    target = row.id;
    const result = { name: row.name, home: row.homeId || '', caps: { name: snapshot.capabilities.renameDevice, roomKey: false } };
    if (snapshot.roomsAvailable) {
      const available = snapshot.rooms.filter(r => r.homeId === row.homeId);
      const visible = available.slice(0, 256);
      const current = available.find(room => room.id === row.roomId);
      if (current && !visible.some(room => room.id === current.id)) visible[visible.length - 1] = current;
      result.rooms = visible.map(r => ({ key: r.id, label: r.name }));
      result.roomKey = result.rooms.some(r => r.key === row.roomId) ? row.roomId : '';
    }
    return result;
  }
  return { initial: fallback, canRead: true, project,
    async read() { return project(await provider.read()); },
    async poll() {
      // The provider already reports an unavailable inventory. Staggered
      // endpoint polls should neither repeat the request nor log it again.
      if (Date.now() < (retryBackgroundAfter.get(provider) ?? 0)) return;
      const snapshot = await provider.read({ retryTimedOutBatch: true });
      if (!snapshot.available) {
        retryBackgroundAfter.set(provider, Date.now() + BACKGROUND_RETRY_DELAY_MS);
        return;
      }
      retryBackgroundAfter.delete(provider);
      return project(snapshot);
    },
    async write(patch) {
      if (typeof patch.name !== 'string' || patch.roomKey !== undefined || !target) throw new Error('Unsupported Tuya metadata change');
      await provider.apply({ type: 'device.rename', targetId: target, name: patch.name });
    },
  };
}

module.exports = { sourceFor };
