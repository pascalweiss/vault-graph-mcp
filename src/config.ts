/**
 * Configuration loader and validation
 */

import { z } from 'zod';
import * as fs from 'node:fs';
import * as path from 'node:path';

// ============================================================================
// Schema Definition
// ============================================================================

const ConfigSchema = z.object({
  /** Path to the Obsidian vault (optional — auto-detected from MCP roots if omitted) */
  vaultPath: z.string().min(1).optional(),

  /** Glob patterns to include */
  includeGlobs: z.array(z.string()).default(['**/*.md']),

  /** Glob patterns to exclude */
  excludeGlobs: z.array(z.string()).default(['.obsidian/**', '.trash/**', '**/node_modules/**']),

  /** Directory for cache files */
  cacheDir: z.string().default('.mcp-cache'),

  /** Log level */
  logLevel: z.enum(['debug', 'info', 'warn', 'error']).default('info'),

  /** Whether to output logs as JSON (for Loki) */
  jsonLogs: z.boolean().default(true),
});

/** Config with vaultPath resolved (guaranteed present) */
export type Config = z.infer<typeof ConfigSchema> & { vaultPath: string };

/** Config before vault path resolution (vaultPath may be undefined) */
export type PartialConfig = z.infer<typeof ConfigSchema>;

// ============================================================================
// Environment Variable Mapping
// ============================================================================

const ENV_MAPPING: Record<string, keyof Config> = {
  VAULT_PATH: 'vaultPath',
  VAULT_GRAPH_VAULT_PATH: 'vaultPath',
  VAULT_GRAPH_INCLUDE_GLOBS: 'includeGlobs',
  VAULT_GRAPH_EXCLUDE_GLOBS: 'excludeGlobs',
  VAULT_GRAPH_CACHE_DIR: 'cacheDir',
  VAULT_GRAPH_LOG_LEVEL: 'logLevel',
  VAULT_GRAPH_JSON_LOGS: 'jsonLogs',
};

// ============================================================================
// Config Loader
// ============================================================================

function parseArrayEnv(value: string): string[] {
  return value.split(',').map((s) => s.trim());
}

function parseBoolEnv(value: string): boolean {
  return value.toLowerCase() === 'true' || value === '1';
}

function loadFromEnv(): Partial<Config> {
  const config: Record<string, unknown> = {};

  for (const [envKey, configKey] of Object.entries(ENV_MAPPING)) {
    const value = process.env[envKey];
    if (value === undefined) continue;

    switch (configKey) {
      case 'includeGlobs':
      case 'excludeGlobs':
        config[configKey] = parseArrayEnv(value);
        break;
      case 'jsonLogs':
        config[configKey] = parseBoolEnv(value);
        break;
      default:
        config[configKey] = value;
    }
  }

  return config;
}

function loadFromFile(filePath: string): Partial<Config> {
  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(content) as Partial<Config>;
  } catch {
    return {};
  }
}

// ============================================================================
// Validation
// ============================================================================

export function validateVaultPath(vaultPath: string): string {
  const resolved = path.resolve(vaultPath);

  if (!fs.existsSync(resolved)) {
    throw new Error(`Vault path does not exist: ${resolved}`);
  }

  const stat = fs.statSync(resolved);
  if (!stat.isDirectory()) {
    throw new Error(`Vault path is not a directory: ${resolved}`);
  }

  // Resolve symlinks, because the scanner globs with this path as `cwd` and glob does
  // not traverse a symlinked root: a vault reached through a symlink scans as zero
  // files, and an empty scan plus an empty cache then validate each other as fresh, so
  // the server keeps serving an empty graph and never reports anything wrong. Note that
  // path.resolve() only normalises the string and does not read the filesystem.
  return fs.realpathSync(resolved);
}

// ============================================================================
// Public API
// ============================================================================

export interface LoadConfigOptions {
  /** Override config values */
  overrides?: Partial<Config>;
  /** Path to config file */
  configFile?: string;
}

export function loadConfig(options: LoadConfigOptions = {}): PartialConfig {
  // Load from file if specified
  const fileConfig = options.configFile ? loadFromFile(options.configFile) : {};

  // Load from environment
  const envConfig = loadFromEnv();

  // Merge: defaults < file < env < overrides
  const merged = {
    ...fileConfig,
    ...envConfig,
    ...options.overrides,
  };

  // Parse and validate with Zod
  const result = ConfigSchema.safeParse(merged);

  if (!result.success) {
    const errors = result.error.errors.map((e) => `${e.path.join('.')}: ${e.message}`).join(', ');
    throw new Error(`Invalid configuration: ${errors}`);
  }

  const config = result.data;

  // Validate and resolve vault path if provided
  if (config.vaultPath) {
    config.vaultPath = validateVaultPath(config.vaultPath);
  }

  return config;
}

export function getDefaultConfig(): Omit<Config, 'vaultPath'> {
  return {
    includeGlobs: ['**/*.md'],
    excludeGlobs: ['.obsidian/**', '.trash/**', '**/node_modules/**'],
    cacheDir: '.mcp-cache',
    logLevel: 'info',
    jsonLogs: true,
  };
}
