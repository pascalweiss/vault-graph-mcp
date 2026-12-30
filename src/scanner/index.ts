/**
 * Vault file scanner
 *
 * Discovers markdown files in the vault using glob patterns.
 */

import { glob } from 'glob';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createLogger } from '../logger/index.js';

// ============================================================================
// Types
// ============================================================================

export interface FileInfo {
  /** Absolute path to the file */
  absolutePath: string;
  /** Relative path from vault root (used as node ID) */
  relativePath: string;
  /** File modification time (unix timestamp ms) */
  mtime: number;
  /** File size in bytes */
  size: number;
}

export interface ScanResult {
  files: FileInfo[];
  scannedAt: number;
  durationMs: number;
}

export interface ScannerOptions {
  /** Glob patterns to include */
  includeGlobs: string[];
  /** Glob patterns to exclude */
  excludeGlobs: string[];
}

// ============================================================================
// Scanner Implementation
// ============================================================================

export class VaultScanner {
  private vaultPath: string;
  private options: ScannerOptions;
  private log = createLogger('scanner');

  constructor(vaultPath: string, options: ScannerOptions) {
    this.vaultPath = vaultPath;
    this.options = options;
    this.log = createLogger('scanner', { vault: vaultPath });
  }

  /**
   * Scan the vault for matching files
   */
  async scan(): Promise<ScanResult> {
    const startTime = performance.now();

    this.log.debug('Starting vault scan', {
      event: 'scan_start',
      includeGlobs: this.options.includeGlobs,
      excludeGlobs: this.options.excludeGlobs,
    });

    const files: FileInfo[] = [];

    // Process each include pattern
    for (const pattern of this.options.includeGlobs) {
      const matches = await glob(pattern, {
        cwd: this.vaultPath,
        ignore: this.options.excludeGlobs,
        nodir: true,
        absolute: false,
      });

      for (const relativePath of matches) {
        const absolutePath = path.join(this.vaultPath, relativePath);

        try {
          const stat = fs.statSync(absolutePath);
          files.push({
            absolutePath,
            relativePath: this.normalizePath(relativePath),
            mtime: stat.mtimeMs,
            size: stat.size,
          });
        } catch (error) {
          this.log.warn('Failed to stat file', {
            event: 'stat_error',
            path: relativePath,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
    }

    // Deduplicate (in case patterns overlap)
    const uniqueFiles = this.deduplicateFiles(files);

    const durationMs = Math.round(performance.now() - startTime);

    this.log.info('Vault scan completed', {
      event: 'scan_complete',
      filesFound: uniqueFiles.length,
      duration_ms: durationMs,
    });

    // A scan that matches nothing is almost always a misconfigured path rather than an
    // empty vault, and it is otherwise invisible: the empty result is cached and the
    // empty cache then validates against the next empty scan, so the server serves an
    // empty graph indefinitely. Say so once per scan instead.
    if (uniqueFiles.length === 0) {
      this.log.warn('Vault scan matched no files', {
        event: 'scan_empty',
        vaultPath: this.vaultPath,
        includeGlobs: this.options.includeGlobs,
        excludeGlobs: this.options.excludeGlobs,
      });
    }

    return {
      files: uniqueFiles,
      scannedAt: Date.now(),
      durationMs,
    };
  }

  /**
   * Get info for a single file
   */
  getFileInfo(relativePath: string): FileInfo | null {
    const normalized = this.normalizePath(relativePath);
    const absolutePath = path.join(this.vaultPath, normalized);

    try {
      const stat = fs.statSync(absolutePath);
      return {
        absolutePath,
        relativePath: normalized,
        mtime: stat.mtimeMs,
        size: stat.size,
      };
    } catch {
      return null;
    }
  }

  /**
   * Check if a file exists in the vault
   */
  fileExists(relativePath: string): boolean {
    const normalized = this.normalizePath(relativePath);
    const absolutePath = path.join(this.vaultPath, normalized);
    return fs.existsSync(absolutePath);
  }

  /**
   * Normalize path separators and handle case sensitivity
   */
  private normalizePath(filePath: string): string {
    // Normalize to forward slashes
    return filePath.replace(/\\/g, '/');
  }

  /**
   * Remove duplicate files (by relativePath)
   */
  private deduplicateFiles(files: FileInfo[]): FileInfo[] {
    const seen = new Set<string>();
    const unique: FileInfo[] = [];

    for (const file of files) {
      if (!seen.has(file.relativePath)) {
        seen.add(file.relativePath);
        unique.push(file);
      }
    }

    return unique;
  }
}

/**
 * Create a scanner instance
 */
export function createScanner(vaultPath: string, options: ScannerOptions): VaultScanner {
  return new VaultScanner(vaultPath, options);
}
