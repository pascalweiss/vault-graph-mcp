/**
 * End-to-End Integration Tests
 *
 * Tests the full workflow from vault scan to ranked queries.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as path from 'node:path';
import * as fs from 'node:fs';
import { loadConfig } from '../src/config.js';
import { createGraphBuilder } from '../src/graph/index.js';
import { createRankingEngine } from '../src/ranking/index.js';
import { ToolHandlers } from '../src/server/tools.js';
import { ResourceHandlers } from '../src/server/resources.js';
import { metrics } from '../src/logger/index.js';

const TEST_VAULT_PATH = path.join(process.cwd(), 'test/vault');
const TEST_CACHE_DIR = path.join(process.cwd(), 'test/.test-cache-integration');

describe('End-to-End Integration', () => {
  let tools: ToolHandlers;
  let resources: ResourceHandlers;

  beforeAll(async () => {
    // Clean up
    if (fs.existsSync(TEST_CACHE_DIR)) {
      fs.rmSync(TEST_CACHE_DIR, { recursive: true });
    }
    metrics.reset();

    // Build graph
    const builder = createGraphBuilder(TEST_VAULT_PATH, {
      includeGlobs: ['**/*.md'],
      excludeGlobs: [],
      cacheDir: TEST_CACHE_DIR,
    });
    const graph = await builder.build({ force: true });
    const ranking = createRankingEngine(graph);

    tools = new ToolHandlers(graph, builder, ranking);
    resources = new ResourceHandlers(graph);
  });

  afterAll(() => {
    if (fs.existsSync(TEST_CACHE_DIR)) {
      fs.rmSync(TEST_CACHE_DIR, { recursive: true });
    }
  });

  describe('Full Workflow', () => {
    it('should complete full discovery workflow', () => {
      // 1. Get stats to understand the vault
      const stats = resources.getStats();
      expect(stats.nodeCount).toBe(12);
      expect(stats.edgeCount).toBeGreaterThan(0);

      // 2. Find hub nodes to identify central concepts
      const hubs = tools.getHubs({ limit: 3, mode: 'in' });
      expect(hubs.length).toBe(3);
      const hubIds = hubs.map((h) => h.id);

      // 3. Pick a hub and explore its neighbors
      const hubId = hubIds[0]!;
      const neighbors = tools.getNeighborsRanked({ node: hubId, limit: 5 });
      expect(neighbors.results.length).toBeGreaterThan(0);

      // 4. Each result should have a score and reasons
      for (const result of neighbors.results) {
        expect(result.score).toBeGreaterThanOrEqual(0);
        expect(result.score).toBeLessThanOrEqual(1);
        expect(Array.isArray(result.reasons)).toBe(true);
      }

      // 5. Find related notes (2-hop)
      const related = tools.getRelated({ node: hubId, limit: 5 });
      expect(Array.isArray(related.results)).toBe(true);

      // 6. Search for specific content
      const searchResults = tools.search({ query: 'kubernetes' });
      expect(searchResults.results.length).toBeGreaterThan(0);
    });

    it('should handle navigation from index to specific topic', () => {
      // Start at index
      const indexNode = tools.getNode({ node: 'index.md' });
      expect(indexNode.node.title).toBe('index');
      expect(indexNode.outNeighbors.length).toBeGreaterThan(0);

      // Navigate to first neighbor
      const firstNeighbor = indexNode.outNeighbors[0]!;
      const neighborNode = tools.getNode({ node: firstNeighbor });
      expect(neighborNode.node.id).toBe(firstNeighbor);

      // Get ranked recommendations from that node
      const recommendations = tools.getNeighborsRanked({
        node: firstNeighbor,
        direction: 'out',
        limit: 3,
      });

      // Should get actionable recommendations
      expect(recommendations.count).toBeGreaterThanOrEqual(0);
    });

    it('should provide consistent results', () => {
      // Run same query multiple times
      const results1 = tools.getNeighborsRanked({ node: 'DevOps/GitOps.md', limit: 5 });
      const results2 = tools.getNeighborsRanked({ node: 'DevOps/GitOps.md', limit: 5 });

      // Results should be identical (deterministic ranking)
      expect(results1.results.length).toBe(results2.results.length);
      for (let i = 0; i < results1.results.length; i++) {
        expect(results1.results[i]!.id).toBe(results2.results[i]!.id);
        expect(results1.results[i]!.score).toBe(results2.results[i]!.score);
      }
    });
  });

  describe('Error Handling', () => {
    it('should handle non-existent node gracefully', () => {
      expect(() => tools.getNode({ node: 'NonExistent.md' })).toThrow('Node not found');
      expect(() => tools.getNeighbors({ node: 'NonExistent.md' })).toThrow('Node not found');
      expect(() => tools.getNeighborsRanked({ node: 'NonExistent.md' })).toThrow('Node not found');
    });

    it('should handle empty search results', () => {
      const results = tools.search({ query: 'xyznonexistent123' });
      expect(results.results).toEqual([]);
      expect(results.count).toBe(0);
    });

    it('should handle isolated node correctly', () => {
      const isolated = tools.getNode({ node: 'Orphans/Isolated.md' });
      expect(isolated.outDegree).toBe(0);
      expect(isolated.inDegree).toBe(0);
      expect(isolated.outNeighbors).toEqual([]);
      expect(isolated.inNeighbors).toEqual([]);

      const neighbors = tools.getNeighbors({ node: 'Orphans/Isolated.md' });
      expect(neighbors.neighbors).toEqual([]);

      const related = tools.getRelated({ node: 'Orphans/Isolated.md' });
      expect(related.results).toEqual([]);
    });
  });

  describe('Resource Consistency', () => {
    it('should have consistent data between tools and resources', () => {
      // Get stats from resource
      const stats = resources.getStats();

      // Get graph from resource
      const graphPage = resources.getGraph(1, 100);

      // Should match
      expect(graphPage.pageInfo.totalNodes).toBe(stats.nodeCount);
      expect(graphPage.pageInfo.totalEdges).toBe(stats.edgeCount);
    });

    it('should have consistent node data', () => {
      // Get node via tool
      const toolNode = tools.getNode({ node: 'DevOps/GitOps.md' });

      // Get node via resource
      const resourceNode = resources.getNode('DevOps/GitOps.md');

      expect(resourceNode).not.toBeNull();
      expect(toolNode.node.id).toBe(resourceNode!.id);
      expect(toolNode.node.title).toBe(resourceNode!.title);
      expect(toolNode.outDegree).toBe(resourceNode!.outDegree);
      expect(toolNode.inDegree).toBe(resourceNode!.inDegree);
    });
  });

  describe('Ranking Quality', () => {
    it('should rank related content higher', () => {
      // GitOps should rank FluxCD/ArgoCD high (they share tags and neighbors)
      const gitOpsNeighbors = tools.getNeighborsRanked({
        node: 'DevOps/GitOps.md',
        direction: 'out',
      });

      const fluxResult = gitOpsNeighbors.results.find((r) => r.id === 'DevOps/FluxCD.md');
      const argoResult = gitOpsNeighbors.results.find((r) => r.id === 'DevOps/ArgoCD.md');

      // Both should be present and have reasonable scores
      expect(fluxResult).toBeDefined();
      expect(argoResult).toBeDefined();
      expect(fluxResult!.score).toBeGreaterThan(0.3);
      expect(argoResult!.score).toBeGreaterThan(0.3);
    });

    it('should provide meaningful reasons', () => {
      const neighbors = tools.getNeighborsRanked({
        node: 'DevOps/GitOps.md',
        direction: 'out',
      });

      // At least some results should have reasons
      const withReasons = neighbors.results.filter((r) => r.reasons.length > 0);
      expect(withReasons.length).toBeGreaterThan(0);

      // Check reason format
      for (const result of withReasons) {
        for (const reason of result.reasons) {
          expect(typeof reason).toBe('string');
          expect(reason.length).toBeGreaterThan(0);
        }
      }
    });
  });
});

describe('Configuration', () => {
  it('should load config with test vault path', () => {
    const config = loadConfig({
      overrides: { vaultPath: TEST_VAULT_PATH },
    });

    expect(config.vaultPath).toBe(TEST_VAULT_PATH);
    expect(config.includeGlobs).toContain('**/*.md');
    expect(config.excludeGlobs).toContain('.obsidian/**');
  });

  it('should fail with invalid vault path', () => {
    expect(() => {
      loadConfig({
        overrides: { vaultPath: '/nonexistent/path' },
      });
    }).toThrow();
  });
});

describe('Performance', () => {
  it('should build index quickly', async () => {
    const builder = createGraphBuilder(TEST_VAULT_PATH, {
      includeGlobs: ['**/*.md'],
      excludeGlobs: [],
      cacheDir: TEST_CACHE_DIR,
    });

    const start = performance.now();
    await builder.build({ force: true });
    const duration = performance.now() - start;

    // Should complete in under 100ms for 12 files
    // (Scaled target: 1000 files < 1s, so 12 files should be < 12ms, but allow margin)
    expect(duration).toBeLessThan(100);
  });

  it('should rank neighbors quickly', async () => {
    const builder = createGraphBuilder(TEST_VAULT_PATH, {
      includeGlobs: ['**/*.md'],
      excludeGlobs: [],
      cacheDir: TEST_CACHE_DIR,
    });
    const graph = await builder.build();
    const ranking = createRankingEngine(graph);

    const start = performance.now();
    ranking.rankNeighbors('DevOps/GitOps.md', { limit: 20 });
    const duration = performance.now() - start;

    // Target: < 50ms
    expect(duration).toBeLessThan(50);
  });

  it('should find related nodes quickly', async () => {
    const builder = createGraphBuilder(TEST_VAULT_PATH, {
      includeGlobs: ['**/*.md'],
      excludeGlobs: [],
      cacheDir: TEST_CACHE_DIR,
    });
    const graph = await builder.build();
    const ranking = createRankingEngine(graph);

    const start = performance.now();
    ranking.findRelated('index.md', { limit: 10 });
    const duration = performance.now() - start;

    // Target: < 150ms
    expect(duration).toBeLessThan(150);
  });
});
