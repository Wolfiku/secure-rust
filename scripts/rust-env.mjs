import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';

export const root = resolve(import.meta.dirname, '..');

/** Environment for release builds. Without the flags, panic messages would contain the folders and
 *  with them the user name of the computer that built the program. */
export function rustEnv() {
  const env = { ...process.env };
  const tools = join(root, '.tools', 'cargo', 'bin');
  if (existsSync(tools)) env.PATH = tools + delimiter + (env.PATH ?? env.Path);
  const cargo = env.CARGO_HOME ?? join(homedir(), '.cargo');
  // Separated by an unusual character, because paths may contain spaces.
  env.CARGO_ENCODED_RUSTFLAGS = [
    `--remap-path-prefix=${root}=.`,
    `--remap-path-prefix=${cargo}=cargo`,
  ].join('\x1f');
  return env;
}
