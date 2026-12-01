const http = require('http');
const os = require('os');

// Adapter pattern.
// The EC2 Instance Metadata Service (IMDSv2) has its own interface: first PUT a
// request for a session token, then send that token with every GET. The health
// endpoint should not need to know any of that, so each adapter below offers the
// same simple method, getInfo(), and hides how the answer is obtained.

class Ec2MetadataAdapter {
  constructor({ host = '169.254.169.254', timeoutMs = 300, request = http.request } = {}) {
    this.host = host;
    this.timeoutMs = timeoutMs;
    this.request = request;
  }

  call(method, path, headers = {}) {
    return new Promise((resolve, reject) => {
      const req = this.request({ host: this.host, path, method, headers, timeout: this.timeoutMs }, (res) => {
        let body = '';
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => (res.statusCode === 200 ? resolve(body.trim()) : reject(new Error(`IMDS ${path} returned ${res.statusCode}`))));
      });
      req.on('timeout', () => req.destroy(new Error('IMDS timeout')));
      req.on('error', reject);
      req.end();
    });
  }

  async getInfo() {
    const token = await this.call('PUT', '/latest/api/token', { 'X-aws-ec2-metadata-token-ttl-seconds': '21600' });
    const headers = { 'X-aws-ec2-metadata-token': token };
    const [instanceId, availabilityZone] = await Promise.all([
      this.call('GET', '/latest/meta-data/instance-id', headers),
      this.call('GET', '/latest/meta-data/placement/availability-zone', headers),
    ]);
    return { instanceId, availabilityZone, hostname: os.hostname(), source: 'ec2-metadata' };
  }
}

// Used on a laptop or a CI runner, where there is no EC2 metadata service.
class LocalHostAdapter {
  async getInfo() {
    return { instanceId: 'local', availabilityZone: 'n/a', hostname: os.hostname(), source: 'local' };
  }
}

// Tries each adapter in order and remembers the first answer, because the
// instance a process runs on never changes while it is running.
class InstanceInfo {
  #adapters;

  #cached = null;

  constructor(adapters = [new Ec2MetadataAdapter(), new LocalHostAdapter()]) {
    this.#adapters = adapters;
  }

  async get() {
    if (this.#cached) return this.#cached;
    for (const adapter of this.#adapters) {
      try {
        // eslint-disable-next-line no-await-in-loop
        this.#cached = await adapter.getInfo();
        return this.#cached;
      } catch (e) {
        // not available here: try the next adapter
      }
    }
    return { instanceId: 'unknown', availabilityZone: 'unknown', hostname: os.hostname(), source: 'none' };
  }
}

module.exports = { InstanceInfo, Ec2MetadataAdapter, LocalHostAdapter, instanceInfo: new InstanceInfo() };
