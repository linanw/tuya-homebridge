const { operationName } = require('../util/tuya_signing');

class TuyaDeviceListTimeout extends Error {
  constructor(code) {
    if (code !== 'ETIMEDOUT' && code !== 'ECONNABORTED') throw new TypeError('Invalid device list timeout code');
    super('Network request failed (' + code + ')');
    this.code = code;
  }

  static fromRequest(error, method, path, timeoutMs) {
    if (String(method).toUpperCase() !== 'GET' || operationName(path, method) !== 'batch device information'
      || error?.isAxiosError !== true || error.response) return;
    if (error.code === 'ETIMEDOUT'
      || (error.code === 'ECONNABORTED' && error.message === 'timeout of ' + timeoutMs + 'ms exceeded')) {
      return new TuyaDeviceListTimeout(error.code);
    }
  }
}

module.exports = TuyaDeviceListTimeout;
