import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { loadConfig, getDefaultConfig } from '../src/config.js';
import * as path from 'node:path';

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

    it('should throw error when vault path is missing', () => {
      delete process.env.VAULT_PATH;
      delete process.env.VAULT_GRAPH_VAULT_PATH;

      expect(() => loadConfig()).toThrow('Invalid configuration');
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
});
