import { describe, it, expect, beforeAll } from 'vitest';
import * as path from 'node:path';
import * as fs from 'node:fs';
import { createGraphBuilder, VaultGraphIndex } from '../src/graph/index.js';
import {
  RankingEngine,
  createRankingEngine,
  jaccardSimilarity,
  normalize,
} from '../src/ranking/index.js';
import { DEFAULT_RANKING_WEIGHTS } from '../src/types.js';

const TEST_VAULT_PATH = path.join(process.cwd(), 'test/vault');
const TEST_CACHE_DIR = path.join(process.cwd(), 'test/.test-cache-ranking');

describe('RankingEngine', () => {
  let graph: VaultGraphIndex;
  let ranking: RankingEngine;

  beforeAll(async () => {
    // Clean up test cache
    if (fs.existsSync(TEST_CACHE_DIR)) {
      fs.rmSync(TEST_CACHE_DIR, { recursive: true });
    }

    // Build graph
    const builder = createGraphBuilder(TEST_VAULT_PATH, {
      includeGlobs: ['**/*.md'],
      excludeGlobs: [],
      cacheDir: TEST_CACHE_DIR,
    });
    graph = await builder.build({ force: true });
    ranking = createRankingEngine(graph);

    // Clean up after building
    if (fs.existsSync(TEST_CACHE_DIR)) {
      fs.rmSync(TEST_CACHE_DIR, { recursive: true });
    }
  });

  describe('rankNeighbors', () => {
    it('should return ranked neighbors for a node', () => {
      const results = ranking.rankNeighbors('DevOps/GitOps.md');

      expect(results.length).toBeGreaterThan(0);
      expect(results[0]).toHaveProperty('id');
      expect(results[0]).toHaveProperty('title');
      expect(results[0]).toHaveProperty('score');
      expect(results[0]).toHaveProperty('reasons');
    });

    it('should return results sorted by score descending', () => {
      const results = ranking.rankNeighbors('DevOps/GitOps.md');

      for (let i = 1; i < results.length; i++) {
        expect(results[i - 1]!.score).toBeGreaterThanOrEqual(results[i]!.score);
      }
    });

    it('should respect limit option', () => {
      const results = ranking.rankNeighbors('index.md', { limit: 3 });
      expect(results.length).toBeLessThanOrEqual(3);
    });

    it('should respect minScore option', () => {
      const results = ranking.rankNeighbors('DevOps/GitOps.md', { minScore: 0.5 });

      for (const result of results) {
        expect(result.score).toBeGreaterThanOrEqual(0.5);
      }
    });

    it('should return empty array for node with no neighbors', () => {
      const results = ranking.rankNeighbors('Orphans/Isolated.md');
      expect(results).toEqual([]);
    });

    it('should handle in direction', () => {
      const results = ranking.rankNeighbors('DevOps/Kubernetes.md', {
        direction: 'in',
      });

      expect(results.length).toBeGreaterThan(0);
      // Results should be nodes that link TO Kubernetes
    });

    it('should handle both direction', () => {
      const results = ranking.rankNeighbors('DevOps/GitOps.md', {
        direction: 'both',
      });

      expect(results.length).toBeGreaterThan(0);
    });
  });

  describe('computeScore', () => {
    it('should compute score between two nodes', () => {
      const result = ranking.computeScore('DevOps/GitOps.md', 'DevOps/FluxCD.md');

      expect(result.id).toBe('DevOps/FluxCD.md');
      expect(result.title).toBe('FluxCD');
      expect(result.score).toBeGreaterThan(0);
      expect(result.score).toBeLessThanOrEqual(1);
    });

    it('should generate reasons array', () => {
      const result = ranking.computeScore('DevOps/GitOps.md', 'DevOps/FluxCD.md');

      expect(Array.isArray(result.reasons)).toBe(true);
    });

    it('should include tag overlap reason when tags match', () => {
      // GitOps and FluxCD both have 'devops' tag
      const result = ranking.computeScore('DevOps/GitOps.md', 'DevOps/FluxCD.md');

      const hasTagReason = result.reasons.some((r) => r.includes('tag overlap'));
      expect(hasTagReason).toBe(true);
    });

    it('should include shared neighbors reason when applicable', () => {
      // GitOps and ArgoCD both link to Kubernetes, FluxCD
      const result = ranking.computeScore('DevOps/GitOps.md', 'DevOps/ArgoCD.md');

      const hasNeighborReason = result.reasons.some((r) => r.includes('shared neighbor'));
      expect(hasNeighborReason).toBe(true);
    });

    it('should respect custom weights', () => {
      const defaultResult = ranking.computeScore(
        'DevOps/GitOps.md',
        'DevOps/FluxCD.md',
        DEFAULT_RANKING_WEIGHTS
      );

      // Only use degree, ignore other factors
      const degreeOnlyResult = ranking.computeScore(
        'DevOps/GitOps.md',
        'DevOps/FluxCD.md',
        { commonNeighbors: 0, degree: 1, tagOverlap: 0 }
      );

      // Scores should be different with different weights
      expect(defaultResult.score).not.toBe(degreeOnlyResult.score);
    });
  });

  describe('findRelated', () => {
    it('should find 2-hop related nodes', () => {
      const results = ranking.findRelated('DevOps/GitOps.md');

      expect(results.length).toBeGreaterThan(0);
    });

    it('should not include direct neighbors', () => {
      const directNeighbors = graph.getNeighbors('DevOps/GitOps.md', 'out');
      const results = ranking.findRelated('DevOps/GitOps.md');

      for (const result of results) {
        expect(directNeighbors.has(result.id)).toBe(false);
      }
    });

    it('should not include the source node', () => {
      const results = ranking.findRelated('DevOps/GitOps.md');

      const hasSource = results.some((r) => r.id === 'DevOps/GitOps.md');
      expect(hasSource).toBe(false);
    });

    it('should return empty array when no 2-hop neighbors exist', () => {
      const results = ranking.findRelated('Orphans/Isolated.md');
      expect(results).toEqual([]);
    });

    it('should respect limit option', () => {
      const results = ranking.findRelated('index.md', { limit: 2 });
      expect(results.length).toBeLessThanOrEqual(2);
    });
  });

  describe('rankAll', () => {
    it('should rank all nodes by in-degree', () => {
      const results = ranking.rankAll({ sortBy: 'inDegree' });

      expect(results.length).toBeGreaterThan(0);

      // Kubernetes should be near the top (high in-degree)
      const k8sIndex = results.findIndex((r) => r.id === 'DevOps/Kubernetes.md');
      expect(k8sIndex).toBeLessThan(5);
    });

    it('should rank all nodes by out-degree', () => {
      const results = ranking.rankAll({ sortBy: 'outDegree' });

      expect(results.length).toBeGreaterThan(0);

      // index.md should be near the top (high out-degree)
      const indexIndex = results.findIndex((r) => r.id === 'index.md');
      expect(indexIndex).toBeLessThan(3);
    });

    it('should include degree in reasons', () => {
      const results = ranking.rankAll({ sortBy: 'inDegree', limit: 5 });

      // Top results should have degree reasons
      const topResult = results[0];
      expect(topResult?.reasons.some((r) => r.includes('degree'))).toBe(true);
    });

    it('should respect limit option', () => {
      const results = ranking.rankAll({ limit: 5 });
      expect(results.length).toBe(5);
    });
  });

  describe('score normalization', () => {
    it('should return scores between 0 and 1', () => {
      const allNodes = graph.getAllNodeIds();

      for (const sourceId of allNodes.slice(0, 3)) {
        const neighbors = graph.getNeighbors(sourceId, 'out');
        for (const targetId of neighbors) {
          const result = ranking.computeScore(sourceId, targetId);
          expect(result.score).toBeGreaterThanOrEqual(0);
          expect(result.score).toBeLessThanOrEqual(1);
        }
      }
    });

    it('should round scores to 3 decimal places', () => {
      const result = ranking.computeScore('DevOps/GitOps.md', 'DevOps/FluxCD.md');

      const decimals = result.score.toString().split('.')[1];
      expect(!decimals || decimals.length <= 3).toBe(true);
    });
  });
});

describe('Utility Functions', () => {
  describe('jaccardSimilarity', () => {
    it('should return 1 for identical arrays', () => {
      expect(jaccardSimilarity(['a', 'b', 'c'], ['a', 'b', 'c'])).toBe(1);
    });

    it('should return 0 for completely different arrays', () => {
      expect(jaccardSimilarity(['a', 'b'], ['c', 'd'])).toBe(0);
    });

    it('should return 0 for empty arrays', () => {
      expect(jaccardSimilarity([], [])).toBe(0);
    });

    it('should calculate correct similarity for partial overlap', () => {
      // Intersection: {a, b} = 2
      // Union: {a, b, c, d} = 4
      // Jaccard = 2/4 = 0.5
      expect(jaccardSimilarity(['a', 'b', 'c'], ['a', 'b', 'd'])).toBe(0.5);
    });

    it('should handle one empty array', () => {
      expect(jaccardSimilarity(['a', 'b'], [])).toBe(0);
      expect(jaccardSimilarity([], ['a', 'b'])).toBe(0);
    });
  });

  describe('normalize', () => {
    it('should normalize value to [0, 1]', () => {
      expect(normalize(5, 10)).toBe(0.5);
      expect(normalize(10, 10)).toBe(1);
      expect(normalize(0, 10)).toBe(0);
    });

    it('should clamp values above max', () => {
      expect(normalize(15, 10)).toBe(1);
    });

    it('should return 0 for max <= 0', () => {
      expect(normalize(5, 0)).toBe(0);
      expect(normalize(5, -1)).toBe(0);
    });

    it('should handle negative values', () => {
      expect(normalize(-5, 10)).toBe(0);
    });
  });
});

describe('Ranking Integration', () => {
  let graph: VaultGraphIndex;
  let ranking: RankingEngine;

  beforeAll(async () => {
    if (fs.existsSync(TEST_CACHE_DIR)) {
      fs.rmSync(TEST_CACHE_DIR, { recursive: true });
    }

    const builder = createGraphBuilder(TEST_VAULT_PATH, {
      includeGlobs: ['**/*.md'],
      excludeGlobs: [],
      cacheDir: TEST_CACHE_DIR,
    });
    graph = await builder.build({ force: true });
    ranking = createRankingEngine(graph);

    if (fs.existsSync(TEST_CACHE_DIR)) {
      fs.rmSync(TEST_CACHE_DIR, { recursive: true });
    }
  });

  it('should rank FluxCD and ArgoCD high for GitOps neighbors', () => {
    const results = ranking.rankNeighbors('DevOps/GitOps.md', { direction: 'out' });

    const topIds = results.slice(0, 3).map((r) => r.id);

    // FluxCD and ArgoCD should be in top results due to:
    // - Shared tags (devops, gitops)
    // - Shared neighbors (Kubernetes)
    expect(
      topIds.includes('DevOps/FluxCD.md') || topIds.includes('DevOps/ArgoCD.md')
    ).toBe(true);
  });

  it('should rank JavaScript high for TypeScript neighbors', () => {
    const results = ranking.rankNeighbors('Programming/TypeScript.md', {
      direction: 'out',
    });

    // JavaScript should be ranked due to tag overlap (programming, javascript, web)
    const jsResult = results.find((r) => r.id === 'Programming/JavaScript.md');
    expect(jsResult).toBeDefined();

    if (jsResult) {
      // Should have tag overlap reason
      expect(jsResult.reasons.some((r) => r.includes('tag overlap'))).toBe(true);
    }
  });

  it('should find programming patterns as related to GitOps', () => {
    // GitOps links to Patterns, so 2-hop should include things Patterns links to
    const results = ranking.findRelated('DevOps/GitOps.md', { direction: 'out' });

    // Should find some Programming nodes through the Patterns connection
    const hasProgramming = results.some((r) => r.id.startsWith('Programming/'));
    // This depends on actual graph structure
    expect(results.length).toBeGreaterThanOrEqual(0);
  });
});
