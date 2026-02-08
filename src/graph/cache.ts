/**
 * Graph Cache Management
 *
 * Persists the graph index to disk for faster startup.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import type { CacheFile } from '../types.js';
import { CACHE_VERSION } from '../types.js';
import { VaultGraphIndex } from './index.js';
import { createLogger } from '../logger/index.js';

// ============================================================================
// Cache Implementation
// ============================================================================

export class GraphCache {
  private vaultPath: string;
  private cacheDir: string;
  private cacheFile: string;
  private log = createLogger('cache');

  constructor(vaultPath: string, cacheDir: string) {
    this.vaultPath = vaultPath;
    // Cache directory is relative to vault path
    this.cacheDir = path.isAbsolute(cacheDir)
      ? cacheDir
      : path.join(vaultPath, cacheDir);
    this.cacheFile = path.join(this.cacheDir, 'graph-index.json');
    this.log = createLogger('cache', { vault: vaultPath });
  }

  /**
   * Save graph index to cache
   */
  save(graph: VaultGraphIndex): void {
    const startTime = performance.now();

    // Ensure cache directory exists
    if (!fs.existsSync(this.cacheDir)) {
      fs.mkdirSync(this.cacheDir, { recursive: true });
    }

    // Convert graph to cache format
    const cacheData: CacheFile = {
      version: CACHE_VERSION,
      builtAt: graph.stats.builtAt,
      vaultPath: this.vaultPath,
      nodes: Array.from(graph.nodes.values()),
      edges: graph.edges,
    };

    // Write to file
    const json = JSON.stringify(cacheData, null, 2);
    fs.writeFileSync(this.cacheFile, json, 'utf-8');

    const duration_ms = Math.round(performance.now() - startTime);

    this.log.info('Cache saved', {
      event: 'cache_save',
      path: this.cacheFile,
      nodeCount: cacheData.nodes.length,
      edgeCount: cacheData.edges.length,
      sizeBytes: json.length,
      duration_ms,
    });
  }

  /**
   * Load graph index from cache
   */
  load(): VaultGraphIndex | null {
    if (!fs.existsSync(this.cacheFile)) {
      return null;
    }

    const startTime = performance.now();

    try {
      const json = fs.readFileSync(this.cacheFile, 'utf-8');
      const cacheData = JSON.parse(json) as CacheFile;

      // Validate version
      if (cacheData.version !== CACHE_VERSION) {
        this.log.info('Cache version mismatch, invalidating', {
          event: 'cache_version_mismatch',
          expected: CACHE_VERSION,
          found: cacheData.version,
        });
        return null;
      }

      // Validate vault path
      if (cacheData.vaultPath !== this.vaultPath) {
        this.log.info('Cache vault path mismatch, invalidating', {
          event: 'cache_path_mismatch',
          expected: this.vaultPath,
          found: cacheData.vaultPath,
        });
        return null;
      }

      // Rebuild graph from cache
      const graph = this.rebuildFromCache(cacheData);

      const duration_ms = Math.round(performance.now() - startTime);

      this.log.debug('Cache loaded', {
        event: 'cache_load',
        nodeCount: graph.nodes.size,
        edgeCount: graph.edges.length,
        duration_ms,
      });

      return graph;
    } catch (error) {
      this.log.warn('Failed to parse cache file', {
        event: 'cache_parse_error',
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }

  /**
   * Delete cache file
   */
  clear(): void {
    if (fs.existsSync(this.cacheFile)) {
      fs.unlinkSync(this.cacheFile);
      this.log.info('Cache cleared', { event: 'cache_clear' });
    }
  }

  /**
   * Check if cache exists
   */
  exists(): boolean {
    return fs.existsSync(this.cacheFile);
  }

  /**
   * Get cache file path
   */
  getCachePath(): string {
    return this.cacheFile;
  }

  /**
   * Rebuild graph from cache data
   */
  private rebuildFromCache(cacheData: CacheFile): VaultGraphIndex {
    const graph = new VaultGraphIndex();

    // Add nodes
    for (const node of cacheData.nodes) {
      graph.nodes.set(node.id, node);
      graph.outNeighbors.set(node.id, new Set());
      graph.inNeighbors.set(node.id, new Set());
      graph.outDegree.set(node.id, 0);
      graph.inDegree.set(node.id, 0);
    }

    // Add edges and rebuild neighbor sets
    graph.edges = cacheData.edges;

    for (const edge of cacheData.edges) {
      if (!edge.broken) {
        graph.outNeighbors.get(edge.from)?.add(edge.to);
        graph.inNeighbors.get(edge.to)?.add(edge.from);
        graph.outDegree.set(edge.from, (graph.outDegree.get(edge.from) ?? 0) + 1);
        graph.inDegree.set(edge.to, (graph.inDegree.get(edge.to) ?? 0) + 1);
      }
    }

    // Calculate max degree
    let maxDegree = 0;
    for (const [, degree] of graph.inDegree) {
      maxDegree = Math.max(maxDegree, degree);
    }
    for (const [, degree] of graph.outDegree) {
      maxDegree = Math.max(maxDegree, degree);
    }
    graph.maxDegree = maxDegree;

    // Calculate stats
    const brokenCount = graph.edges.filter((e) => e.broken === true).length;
    const isolatedCount = graph.getAllNodeIds().filter(
      (id) => graph.getDegree(id, 'both') === 0
    ).length;

    let maxInDegree = 0;
    let maxOutDegree = 0;
    for (const [, degree] of graph.inDegree) {
      maxInDegree = Math.max(maxInDegree, degree);
    }
    for (const [, degree] of graph.outDegree) {
      maxOutDegree = Math.max(maxOutDegree, degree);
    }

    graph.stats = {
      nodeCount: graph.nodes.size,
      edgeCount: graph.edges.length,
      brokenLinkCount: brokenCount,
      maxInDegree,
      maxOutDegree,
      isolatedNodeCount: isolatedCount,
      buildTimeMs: 0, // Not applicable for cached load
      builtAt: cacheData.builtAt,
    };

    return graph;
  }
}
