import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { createServer as createSecureServer, type Server } from 'node:https';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generate } from 'selfsigned';

const root = join(import.meta.dirname, '..', '..');
const suffix = process.platform === 'win32' ? '.exe' : '';

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(() => {
        if (address && typeof address === 'object') resolve(address.port);
        else reject(new Error('no port'));
      });
    });
  });
}

/** A real server with an empty data folder of its own. */
export class TestServer {
  private process: ChildProcess | null = null;
  private front: Server | null = null;
  /** Everything the server has written, to search it for secrets. */
  log = '';
  /** What the installer writes down. Counts from the next start. */
  language = process.env.SR_LANG ?? 'de';

  private constructor(
    readonly binary: string,
    public data: string,
    readonly port: number,
  ) {}

  static async create(short = 'srn', secure = false): Promise<TestServer> {
    const binary = join(root, 'target', 'debug', short + suffix);
    const data = mkdtempSync(join(tmpdir(), `secure-rust-${short}-`));
    const server = new TestServer(binary, data, await freePort());
    server.run('init', '--port', String(server.port));
    await server.start();
    if (secure) await server.addFront();
    return server;
  }

  get url(): string {
    if (!this.front) return `http://localhost:${this.port}`;
    return `https://localhost:${(this.front.address() as AddressInfo).port}`;
  }

  /** Stands in for the proxy with HTTPS that real installations have. */
  private async addFront(): Promise<void> {
    const pems = await generate([{ name: 'commonName', value: 'localhost' }], {
      keyType: 'ec',
      algorithm: 'sha256',
    });
    const inside = `localhost:${this.port}`;
    const front = createSecureServer({ key: pems.private, cert: pems.cert }, (from, to) => {
      const headers = { ...from.headers, host: inside };
      if (headers.origin) headers.origin = `http://${inside}`;
      const { method, url: path } = from;
      const onward = request({ host: '127.0.0.1', port: this.port, method, path, headers });
      onward.on('response', (answer) => {
        to.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(to);
      });
      onward.on('error', () => {
        // A connection that breaks in the middle of an answer cannot turn into another answer.
        if (to.headersSent) to.destroy();
        else to.writeHead(502).end();
      });
      from.pipe(onward);
    });
    // Node gives up idle connections after five seconds, a request sent in that moment is lost.
    // Real proxies wait for minutes.
    front.keepAliveTimeout = 300_000;
    await new Promise<void>((resolve) => front.listen(0, 'localhost', resolve));
    this.front = front;
  }

  /** Restores a backup into a folder that has never been used. */
  async moveToEmptyFolder(backup: string): Promise<void> {
    const old = this.data;
    this.data = mkdtempSync(join(tmpdir(), 'secure-rust-restored-'));
    this.run('init', '--port', String(this.port));
    this.run('restore', backup);
    rmSync(old, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    await this.start();
  }

  run(command: string, ...args: string[]): string {
    return execFileSync(this.binary, [command, '--data', this.data, ...args], {
      encoding: 'utf8',
      env: { ...process.env, SR_LANG: this.language },
    }).trim();
  }

  async start(): Promise<void> {
    const child = spawn(this.binary, ['serve', '--data', this.data], {
      env: { ...process.env, SR_LANG: this.language },
    });
    this.process = child;
    const collect = (chunk: Buffer) => {
      this.log += chunk.toString('utf8');
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    for (let attempt = 0; attempt < 100; attempt++) {
      if (child.exitCode !== null) break;
      const up = await fetch(`http://localhost:${this.port}/api/info`).then(
        (answer) => answer.ok,
        () => false,
      );
      if (up) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(`server did not start: ${this.log}`);
  }

  async stop(): Promise<void> {
    const child = this.process;
    this.process = null;
    if (!child || child.exitCode !== null) return;
    const gone = new Promise((resolve) => child.once('exit', resolve));
    child.kill();
    await gone;
  }

  async destroy(): Promise<void> {
    await this.stop();
    this.front?.closeAllConnections();
    this.front?.close();
    rmSync(this.data, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}
