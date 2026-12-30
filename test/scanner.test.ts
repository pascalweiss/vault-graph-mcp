import { describe, it, expect } from 'vitest';
import * as path from 'node:path';
import { VaultScanner, createScanner } from '../src/scanner/index.js';

const TEST_VAULT_PATH = path.join(process.cwd(), 'test/vault');

describe('VaultScanner', () => {
  const defaultOptions = {
    includeGlobs: ['**/*.md'],
    excludeGlobs: ['.obsidian/**', '.trash/**'],
  };

  describe('scan', () => {
    it('should find all markdown files in the test vault', async () => {
      const scanner = createScanner(TEST_VAULT_PATH, defaultOptions);
      const result = await scanner.scan();

      // We have 12 markdown files in the test vault
      expect(result.files.length).toBe(12);
      expect(result.durationMs).toBeGreaterThanOrEqual(0);
      expect(result.scannedAt).toBeGreaterThan(0);
    });

    it('should return correct file paths', async () => {
      const scanner = createScanner(TEST_VAULT_PATH, defaultOptions);
      const result = await scanner.scan();

      const paths = result.files.map((f) => f.relativePath).sort();

      expect(paths).toContain('index.md');
      expect(paths).toContain('DevOps/GitOps.md');
      expect(paths).toContain('DevOps/FluxCD.md');
      expect(paths).toContain('DevOps/ArgoCD.md');
      expect(paths).toContain('DevOps/Kubernetes.md');
      expect(paths).toContain('Programming/TypeScript.md');
      expect(paths).toContain('Programming/JavaScript.md');
      expect(paths).toContain('Programming/Patterns.md');
      expect(paths).toContain('Notes/Ideas.md');
      expect(paths).toContain('Notes/Daily/2024-01-15.md');
      expect(paths).toContain('Orphans/Isolated.md');
      expect(paths).toContain('broken-links.md');
    });

    it('should include file metadata', async () => {
      const scanner = createScanner(TEST_VAULT_PATH, defaultOptions);
      const result = await scanner.scan();

      const indexFile = result.files.find((f) => f.relativePath === 'index.md');
      expect(indexFile).toBeDefined();
      expect(indexFile?.absolutePath).toContain('test/vault/index.md');
      expect(indexFile?.mtime).toBeGreaterThan(0);
      expect(indexFile?.size).toBeGreaterThan(0);
    });

    it('should respect exclude patterns', async () => {
      const scanner = createScanner(TEST_VAULT_PATH, {
        includeGlobs: ['**/*.md'],
        excludeGlobs: ['DevOps/**'],
      });
      const result = await scanner.scan();

      const devOpsPaths = result.files.filter((f) => f.relativePath.startsWith('DevOps/'));
      expect(devOpsPaths.length).toBe(0);
    });

    it('should handle specific include patterns', async () => {
      const scanner = createScanner(TEST_VAULT_PATH, {
        includeGlobs: ['DevOps/*.md'],
        excludeGlobs: [],
      });
      const result = await scanner.scan();

      expect(result.files.length).toBe(4);
      expect(result.files.every((f) => f.relativePath.startsWith('DevOps/'))).toBe(true);
    });
  });

  describe('getFileInfo', () => {
    it('should return info for existing file', () => {
      const scanner = createScanner(TEST_VAULT_PATH, defaultOptions);
      const info = scanner.getFileInfo('index.md');

      expect(info).not.toBeNull();
      expect(info?.relativePath).toBe('index.md');
      expect(info?.mtime).toBeGreaterThan(0);
    });

    it('should return null for non-existent file', () => {
      const scanner = createScanner(TEST_VAULT_PATH, defaultOptions);
      const info = scanner.getFileInfo('nonexistent.md');

      expect(info).toBeNull();
    });
  });

  describe('fileExists', () => {
    it('should return true for existing file', () => {
      const scanner = createScanner(TEST_VAULT_PATH, defaultOptions);
      expect(scanner.fileExists('index.md')).toBe(true);
      expect(scanner.fileExists('DevOps/GitOps.md')).toBe(true);
    });

    it('should return false for non-existent file', () => {
      const scanner = createScanner(TEST_VAULT_PATH, defaultOptions);
      expect(scanner.fileExists('nonexistent.md')).toBe(false);
      expect(scanner.fileExists('Missing/Path.md')).toBe(false);
    });
  });
});
