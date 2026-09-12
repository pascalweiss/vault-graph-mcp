import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { loadConfig, getDefaultConfig, validateVaultPath } from '../src/config.js';
import * as path from 'node:path';
import * as fs from 'node:fs';
import * as os from 'node:os';

const TEST_VAULT_PATH = path.join(process.cwd(), 'test/vault');

describe('Config', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    // Reset environment
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe('loadConfig', () => {
    it('should load config from VAULT_PATH env var', () => {
      process.env.VAULT_PATH = TEST_VAULT_PATH;

      const config = loadConfig();

      expect(config.vaultPath).toBe(TEST_VAULT_PATH);
      expect(config.includeGlobs).toEqual(['**/*.md']);
      expect(config.excludeGlobs).toContain('.obsidian/**');
      expect(config.logLevel).toBe('info');
    });

    it('should succeed with vaultPath undefined when not provided', () => {
      delete process.env.VAULT_PATH;
      delete process.env.VAULT_GRAPH_VAULT_PATH;

      const config = loadConfig();
      expect(config.vaultPath).toBeUndefined();
    });

    it('should throw error when vault path does not exist', () => {
      process.env.VAULT_PATH = '/nonexistent/path';

      expect(() => loadConfig()).toThrow('Vault path does not exist');
    });

    it('should accept overrides', () => {
      const config = loadConfig({
        overrides: {
          vaultPath: TEST_VAULT_PATH,
          logLevel: 'debug',
        },
      });

      expect(config.vaultPath).toBe(TEST_VAULT_PATH);
      expect(config.logLevel).toBe('debug');
    });

    it('should parse array environment variables', () => {
      process.env.VAULT_PATH = TEST_VAULT_PATH;
      process.env.VAULT_GRAPH_INCLUDE_GLOBS = '*.md,notes/**/*.md';

      const config = loadConfig();

      expect(config.includeGlobs).toEqual(['*.md', 'notes/**/*.md']);
    });

    it('should parse boolean environment variables', () => {
      process.env.VAULT_PATH = TEST_VAULT_PATH;
      process.env.VAULT_GRAPH_JSON_LOGS = 'false';

      const config = loadConfig();

      expect(config.jsonLogs).toBe(false);
    });
  });

  describe('getDefaultConfig', () => {
    it('should return default configuration values', () => {
      const defaults = getDefaultConfig();

      expect(defaults.includeGlobs).toEqual(['**/*.md']);
      expect(defaults.excludeGlobs).toContain('.obsidian/**');
      expect(defaults.cacheDir).toBe('.mcp-cache');
      expect(defaults.logLevel).toBe('info');
      expect(defaults.jsonLogs).toBe(true);
    });
  });

  describe('validateVaultPath', () => {
    it('should resolve and return a valid vault path', () => {
      const result = validateVaultPath(TEST_VAULT_PATH);
      expect(result).toBe(TEST_VAULT_PATH);
    });

    it('should throw when path does not exist', () => {
      expect(() => validateVaultPath('/nonexistent/path')).toThrow('Vault path does not exist');
    });

    it('should throw when path is not a directory', () => {
      const filePath = path.join(TEST_VAULT_PATH, 'index.md');
      expect(() => validateVaultPath(filePath)).toThrow('Vault path is not a directory');
    });

    it('should resolve a symlinked vault to its real path', () => {
      // glob does not traverse a symlinked `cwd`, so a vault handed over as a symlink
      // scans as empty unless the path is resolved here first.
      const linkPath = path.join(os.tmpdir(), `vault-graph-symlink-test-${process.pid}`);
      fs.symlinkSync(TEST_VAULT_PATH, linkPath, 'dir');

      try {
        expect(validateVaultPath(linkPath)).toBe(fs.realpathSync(TEST_VAULT_PATH));
      } finally {
        fs.unlinkSync(linkPath);
      }
    });
  });
});
