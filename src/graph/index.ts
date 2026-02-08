/**
 * Graph Index
 *
 * In-memory graph representation with O(1) neighbor lookups.
 */

import type {
  Node,
  Edge,
  GraphIndex,
  GraphStats,
  Direction,
  ParsedFile,
} from '../types.js';
import { createScanner, type VaultScanner } from '../scanner/index.js';
import { createParser, type MarkdownParser } from '../parser/index.js';
import { GraphCache } from './cache.js';
import { createLogger } from '../logger/index.js';

// ============================================================================
// Graph Index Implementation
// ============================================================================

export class VaultGraphIndex implements GraphIndex {
  nodes: Map<string, Node> = new Map();
  edges: Edge[] = [];
  outNeighbors: Map<string, Set<string>> = new Map();
  inNeighbors: Map<string, Set<string>> = new Map();
  outDegree: Map<string, number> = new Map();
  inDegree: Map<string, number> = new Map();
  maxDegree: number = 0;
  stats: GraphStats = {
    nodeCount: 0,
    edgeCount: 0,
    brokenLinkCount: 0,
    maxInDegree: 0,
    maxOutDegree: 0,
    isolatedNodeCount: 0,
    buildTimeMs: 0,
    builtAt: 0,
  };

  private log = createLogger('graph');

  /**
   * Get a node by ID
   */
  getNode(id: string): Node | undefined {
    return this.nodes.get(id);
  }

  /**
   * Check if a node exists
   */
  hasNode(id: string): boolean {
    return this.nodes.has(id);
  }

  /**
   * Get neighbors in specified direction
   */
  getNeighbors(nodeId: string, direction: Direction = 'out'): Set<string> {
    const result = new Set<string>();

    if (direction === 'out' || direction === 'both') {
      const out = this.outNeighbors.get(nodeId);
      if (out) {
        for (const n of out) result.add(n);
      }
    }

    if (direction === 'in' || direction === 'both') {
      const inN = this.inNeighbors.get(nodeId);
      if (inN) {
        for (const n of inN) result.add(n);
      }
    }

    return result;
  }

  /**
   * Get degree in specified direction
   */
  getDegree(nodeId: string, direction: Direction = 'out'): number {
    if (direction === 'out') {
      return this.outDegree.get(nodeId) ?? 0;
    }
    if (direction === 'in') {
      return this.inDegree.get(nodeId) ?? 0;
    }
    // both
    return (this.outDegree.get(nodeId) ?? 0) + (this.inDegree.get(nodeId) ?? 0);
  }

  /**
   * Get all node IDs
   */
  getAllNodeIds(): string[] {
    return Array.from(this.nodes.keys());
  }

  /**
   * Get edges for a node
   */
  getEdgesFrom(nodeId: string): Edge[] {
    return this.edges.filter((e) => e.from === nodeId);
  }

  /**
   * Get edges to a node
   */
  getEdgesTo(nodeId: string): Edge[] {
    return this.edges.filter((e) => e.to === nodeId);
  }

  /**
   * Find nodes with highest degree (hubs)
   */
  getHubs(limit: number = 10, direction: Direction = 'in'): Node[] {
    const nodeIds = this.getAllNodeIds();

    const sorted = nodeIds
      .map((id) => ({
        id,
        degree: this.getDegree(id, direction),
      }))
      .sort((a, b) => b.degree - a.degree)
      .slice(0, limit);

    return sorted
      .map((item) => this.nodes.get(item.id))
      .filter((n): n is Node => n !== undefined);
  }

  /**
   * Find isolated nodes (no connections)
   */
  getIsolatedNodes(): Node[] {
    return this.getAllNodeIds()
      .filter((id) => this.getDegree(id, 'both') === 0)
      .map((id) => this.nodes.get(id))
      .filter((n): n is Node => n !== undefined);
  }

  /**
   * Get broken edges
   */
  getBrokenEdges(): Edge[] {
    return this.edges.filter((e) => e.broken === true);
  }

  /**
   * Clear the index
   */
  clear(): void {
    this.nodes.clear();
    this.edges = [];
    this.outNeighbors.clear();
    this.inNeighbors.clear();
    this.outDegree.clear();
    this.inDegree.clear();
    this.maxDegree = 0;
    this.stats = {
      nodeCount: 0,
      edgeCount: 0,
      brokenLinkCount: 0,
      maxInDegree: 0,
      maxOutDegree: 0,
      isolatedNodeCount: 0,
      buildTimeMs: 0,
      builtAt: 0,
    };
  }
}

// ============================================================================
// Index Builder
// ============================================================================

export interface BuildOptions {
  /** Force rebuild even if cache is valid */
  force?: boolean;
}

export class GraphIndexBuilder {
  private vaultPath: string;
  private scanner: VaultScanner;
  private parser: MarkdownParser;
  private cache: GraphCache;
  private log = createLogger('graph.builder');

  constructor(
    vaultPath: string,
    options: {
      includeGlobs: string[];
      excludeGlobs: string[];
      cacheDir: string;
    }
  ) {
    this.vaultPath = vaultPath;
    this.scanner = createScanner(vaultPath, {
      includeGlobs: options.includeGlobs,
      excludeGlobs: options.excludeGlobs,
    });
    this.parser = createParser(vaultPath);
    this.cache = new GraphCache(vaultPath, options.cacheDir);
    this.log = createLogger('graph.builder', { vault: vaultPath });
  }

  /**
   * Build the graph index
   */
  async build(options: BuildOptions = {}): Promise<VaultGraphIndex> {
    const startTime = performance.now();

    this.log.info('Starting graph index build', {
      event: 'build_start',
      force: options.force ?? false,
    });

    // Try to load from cache if not forcing rebuild
    if (!options.force) {
      const cached = await this.tryLoadFromCache();
      if (cached) {
        return cached;
      }
    }

    // Scan vault
    const scanResult = await this.scanner.scan();

    // Parse all files
    const parsedFiles: ParsedFile[] = [];
    for (const fileInfo of scanResult.files) {
      try {
        const parsed = this.parser.parseFile(fileInfo);
        parsedFiles.push(parsed);
      } catch (error) {
        this.log.warn('Failed to parse file', {
          event: 'parse_error',
          path: fileInfo.relativePath,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    // Build graph from parsed files
    const graph = this.buildFromParsedFiles(parsedFiles);

    // Calculate stats
    const buildTimeMs = Math.round(performance.now() - startTime);
    graph.stats = this.calculateStats(graph, buildTimeMs);

    // Save to cache
    this.cache.save(graph);

    this.log.info('Graph index build completed', {
      event: 'build_complete',
      nodeCount: graph.stats.nodeCount,
      edgeCount: graph.stats.edgeCount,
      brokenLinkCount: graph.stats.brokenLinkCount,
      duration_ms: buildTimeMs,
    });

    return graph;
  }

  /**
   * Try to load from cache
   */
  private async tryLoadFromCache(): Promise<VaultGraphIndex | null> {
    try {
      const cached = this.cache.load();
      if (!cached) {
        this.log.debug('No cache found', { event: 'cache_miss' });
        return null;
      }

      // Validate cache is still fresh
      const scanResult = await this.scanner.scan();
      const isValid = this.validateCache(cached, scanResult.files);

      if (!isValid) {
        this.log.info('Cache invalidated, rebuilding', { event: 'cache_invalid' });
        return null;
      }

      this.log.info('Loaded graph from cache', {
        event: 'cache_hit',
        nodeCount: cached.stats.nodeCount,
        edgeCount: cached.stats.edgeCount,
      });

      return cached;
    } catch (error) {
      this.log.warn('Failed to load cache', {
        event: 'cache_error',
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }

  /**
   * Validate cache against current files
   */
  private validateCache(
    cached: VaultGraphIndex,
    currentFiles: { relativePath: string; mtime: number }[]
  ): boolean {
    // Check file count
    if (cached.nodes.size !== currentFiles.length) {
      return false;
    }

    // Check each file exists and mtime matches
    for (const file of currentFiles) {
      const node = cached.nodes.get(file.relativePath);
      if (!node) {
        return false;
      }
      // Allow 1 second tolerance for mtime comparison
      if (Math.abs(node.mtime - file.mtime) > 1000) {
        return false;
      }
    }

    return true;
  }

  /**
   * Build graph from parsed files
   */
  private buildFromParsedFiles(parsedFiles: ParsedFile[]): VaultGraphIndex {
    const graph = new VaultGraphIndex();

    // Create node ID set for quick lookup
    const nodeIds = new Set(parsedFiles.map((f) => f.id));

    // Add all nodes
    for (const file of parsedFiles) {
      const node: Node = {
        id: file.id,
        title: file.title,
        tags: file.tags,
        mtime: file.mtime,
      };
      graph.nodes.set(file.id, node);

      // Initialize neighbor sets
      graph.outNeighbors.set(file.id, new Set());
      graph.inNeighbors.set(file.id, new Set());
      graph.outDegree.set(file.id, 0);
      graph.inDegree.set(file.id, 0);
    }

    // Add edges
    for (const file of parsedFiles) {
      for (const link of file.links) {
        const targetId = this.resolveTarget(link.target, file.id, nodeIds);
        const broken = targetId === null;

        const edge: Edge = {
          from: file.id,
          to: broken ? link.target : targetId,
          type: link.type,
          broken,
        };
        graph.edges.push(edge);

        if (!broken) {
          // Update neighbor sets
          graph.outNeighbors.get(file.id)?.add(targetId);
          graph.inNeighbors.get(targetId)?.add(file.id);

          // Update degrees
          graph.outDegree.set(file.id, (graph.outDegree.get(file.id) ?? 0) + 1);
          graph.inDegree.set(targetId, (graph.inDegree.get(targetId) ?? 0) + 1);
        }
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

    return graph;
  }

  /**
   * Resolve link target to actual node ID
   */
  private resolveTarget(
    target: string,
    sourceId: string,
    nodeIds: Set<string>
  ): string | null {
    // Direct match
    if (nodeIds.has(target)) {
      return target;
    }

    // Try with source directory prefix (for short names like [[Note]])
    const sourceDir = sourceId.includes('/') ? sourceId.substring(0, sourceId.lastIndexOf('/')) : '';
    if (sourceDir) {
      const withDir = `${sourceDir}/${target}`;
      if (nodeIds.has(withDir)) {
        return withDir;
      }
    }

    // Try case-insensitive match
    const targetLower = target.toLowerCase();
    for (const nodeId of nodeIds) {
      if (nodeId.toLowerCase() === targetLower) {
        return nodeId;
      }
      // Also try just the filename part
      const filename = nodeId.includes('/') ? nodeId.substring(nodeId.lastIndexOf('/') + 1) : nodeId;
      if (filename.toLowerCase() === targetLower) {
        return nodeId;
      }
    }

    // Not found - broken link
    return null;
  }

  /**
   * Calculate graph statistics
   */
  private calculateStats(graph: VaultGraphIndex, buildTimeMs: number): GraphStats {
    let maxInDegree = 0;
    let maxOutDegree = 0;

    for (const [, degree] of graph.inDegree) {
      maxInDegree = Math.max(maxInDegree, degree);
    }
    for (const [, degree] of graph.outDegree) {
      maxOutDegree = Math.max(maxOutDegree, degree);
    }

    const isolatedCount = graph.getAllNodeIds().filter(
      (id) => graph.getDegree(id, 'both') === 0
    ).length;

    const brokenCount = graph.edges.filter((e) => e.broken === true).length;

    return {
      nodeCount: graph.nodes.size,
      edgeCount: graph.edges.length,
      brokenLinkCount: brokenCount,
      maxInDegree,
      maxOutDegree,
      isolatedNodeCount: isolatedCount,
      buildTimeMs,
      builtAt: Date.now(),
    };
  }
}

// ============================================================================
// Factory Function
// ============================================================================

export function createGraphBuilder(
  vaultPath: string,
  options: {
    includeGlobs: string[];
    excludeGlobs: string[];
    cacheDir: string;
  }
): GraphIndexBuilder {
  return new GraphIndexBuilder(vaultPath, options);
}
