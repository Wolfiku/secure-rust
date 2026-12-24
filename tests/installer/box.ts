import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import type { TestServer } from '../e2e/server';

const PORTS = { srn: 8421, srg: 8422, srs: 8423, srf: 8424, srt: 8420 };
export type Short = keyof typeof PORTS;
export const SHORTS = Object.keys(PORTS) as Short[];

/** The container that `installer/test/boxes.py serve` keeps running. */
export class Box {
  private constructor(private process: ChildProcessWithoutNullStreams) {}
  private text = '';
  private changed: () => void = () => {};

  static async start(command: string[]): Promise<Box> {
    const [program, ...args] = command;
    const box = new Box(spawn(program!, args));
    const collect = (chunk: Buffer) => {
      box.text += chunk.toString('utf8');
      box.changed();
    };
    box.process.stdout.on('data', collect);
    box.process.stderr.on('data', collect);
    box.process.on('exit', () => {
      box.text += '\nboxes.py has ended\n';
      box.changed();
    });
    await box.until(/^ready$/m);
    return box;
  }

  private async until(wanted: RegExp): Promise<[string, RegExpExecArray]> {
    for (;;) {
      const found = wanted.exec(this.text);
      if (found) {
        const before = this.text.slice(0, found.index);
        this.text = this.text.slice(found.index + found[0].length);
        return [before.trim(), found];
      }
      if (this.text.includes('boxes.py has ended')) throw new Error(this.text);
      await new Promise<void>((resolve) => (this.changed = resolve));
    }
  }

  /** Runs one command in the container and returns what it printed. */
  async run(line: string, fails = false): Promise<string> {
    this.process.stdin.write(`${line}\n`);
    const [output, [, code]] = await this.until(/^=== (-?\d+)$/m);
    if ((code !== '0') !== fails) throw new Error(`${line}: ${code}\n${output}`);
    return output;
  }

  program(short: Short, command: string, fails = false): Promise<string> {
    return this.run(`sh sudo SR_BASE_URL=http://127.0.0.1:8000/release ${short} ${command}`, fails);
  }

  url = (short: Short): string => `http://localhost:${PORTS[short]}`;

  /** Windows needs a moment until it forwards the port of a restarted service again. */
  async info(short: Short): Promise<{ version: string; setupNeeded: boolean }> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await (await fetch(`${this.url(short)}/api/info`)).json();
      } catch (error) {
        if (attempt === 40) throw error;
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
  }

  /** What the helpers of the other browser tests need to know about a server. */
  async server(short: Short): Promise<TestServer> {
    const { setupNeeded } = await this.info(short);
    const code = setupNeeded ? await this.program(short, 'code') : '';
    return { url: this.url(short), run: () => code } as unknown as TestServer;
  }

  async stop(): Promise<void> {
    const gone = new Promise((resolve) => this.process.once('exit', resolve));
    this.process.stdin.end();
    await gone;
  }
}
