import { existsSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, normalize, relative, sep } from 'node:path';
import { ProviderAdapterError } from './shared.js';

const INVALID = (message: string) => new ProviderAdapterError(message, 'provider.profile_directory');

/**
 * Validate a Claude profile folder and return its absolute form. The folder may not exist yet;
 * Pudly never reads its contents, it only hands the path to the Claude CLI.
 */
export function resolveClaudeProfileDirectory(input: unknown): string {
  if (typeof input !== 'string' || !input.trim() || input.length > 1024) throw INVALID('Enter a Claude profile folder path, or leave it empty for the default login.');
  if (input.includes('\0')) throw INVALID('The Claude profile folder contains invalid characters.');
  const home = homedir();
  let expanded = input.trim();
  if (expanded === '~') throw INVALID('Choose a folder inside your home directory, such as ~/.claude-cuenta2.');
  if (expanded.startsWith('~/') || expanded.startsWith('~\\')) expanded = join(home, expanded.slice(2));
  if (!isAbsolute(expanded)) throw INVALID('The Claude profile folder must be an absolute path or start with ~/.');
  if (expanded.split(/[\\/]+/).includes('..')) throw INVALID('The Claude profile folder must not contain "..".');
  const trimmed = expanded.length > 1 ? expanded.replace(/[\\/]+$/, '') : expanded;
  if (normalize(trimmed) !== trimmed) throw INVALID('The Claude profile folder path must be normalized.');
  if (!isInside(home, trimmed)) throw INVALID('The Claude profile folder must be inside your home directory.');
  // Symbolic links must not lead outside the home directory.
  let realHome = home;
  try { realHome = realpathSync(home); } catch { /* Home is unreadable; fall back to the lexical check. */ }
  let probe = trimmed;
  while (!existsSync(probe) && dirname(probe) !== probe) probe = dirname(probe);
  let realProbe: string;
  try { realProbe = realpathSync(probe); } catch { throw INVALID('The Claude profile folder could not be checked.'); }
  if (realProbe !== realHome && !isInside(realHome, realProbe)) throw INVALID('The Claude profile folder resolves outside your home directory.');
  return trimmed;
}

/** Light structural check for an already persisted value. */
export function isStoredProfileDirectory(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 1024 && !value.includes('\0') && isAbsolute(value);
}

function isInside(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

export function profileNotLoggedInMessage(directory: string): string {
  return `Claude has no login in ${directory}. Run CLAUDE_CONFIG_DIR=${directory} claude, then /login, and verify again.`;
}
