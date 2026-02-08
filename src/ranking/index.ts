/**
 * Ranking Engine
 *
 * Provides deterministic, explainable ranking of graph nodes.
 */

import type {
  ScoredNode,
  RankingWeights,
  Direction,
} from '../types.js';
import { DEFAULT_RANKING_WEIGHTS } from '../types.js';
import type { VaultGraphIndex } from '../graph/index.js';
import { createLogger } from '../logger/index.js';

// ============================================================================
// Types
// ============================================================================

export interface RankingOptions {
  /** Custom weights for ranking components */
  weights?: Partial<RankingWeights>;
  /** Maximum results to return */
  limit?: number;
  /** Minimum score threshold (0-1) */
  minScore?: number;
  /** Direction for neighbor-based ranking */
  direction?: Direction;
}

interface ScoreComponents {
  commonNeighbors: number;
  commonNeighborsNorm: number;
  degree: number;
  degreeNorm: number;
  tagOverlap: string[];
  tagJaccard: number;
}

// ============================================================================
// Ranking Engine Implementation
// ============================================================================

export class RankingEngine {
  private graph: VaultGraphIndex;
  private log = createLogger('ranking');

  constructor(graph: VaultGraphIndex) {
    this.graph = graph;
  }

  /**
   * Get ranked neighbors for a node
   */
  rankNeighbors(
    nodeId: string,
    options: RankingOptions = {}
  ): ScoredNode[] {
    const {
      weights = {},
      limit = 20,
      minScore = 0,
      direction = 'out',
    } = options;

    const mergedWeights = { ...DEFAULT_RANKING_WEIGHTS, ...weights };

    // Get neighbors
    const neighbors = this.graph.getNeighbors(nodeId, direction);
    if (neighbors.size === 0) {
      return [];
    }

    // Score each neighbor
    const scored: ScoredNode[] = [];
    for (const targetId of neighbors) {
      const result = this.computeScore(nodeId, targetId, mergedWeights);
      if (result.score >= minScore) {
        scored.push(result);
      }
    }

    // Sort by score descending
    scored.sort((a, b) => b.score - a.score);

    // Apply limit
    return scored.slice(0, limit);
  }

  /**
   * Find related nodes (2-hop neighbors, excluding direct neighbors)
   */
  findRelated(
    nodeId: string,
    options: RankingOptions = {}
  ): ScoredNode[] {
    const {
      weights = {},
      limit = 10,
      minScore = 0,
      direction = 'out',
    } = options;

    const mergedWeights = { ...DEFAULT_RANKING_WEIGHTS, ...weights };

    // Get direct neighbors (1-hop)
    const directNeighbors = this.graph.getNeighbors(nodeId, direction);

    // Collect 2-hop neighbors
    const twoHopNeighbors = new Set<string>();
    for (const neighborId of directNeighbors) {
      const secondHop = this.graph.getNeighbors(neighborId, direction);
      for (const secondId of secondHop) {
        // Exclude the source node and direct neighbors
        if (secondId !== nodeId && !directNeighbors.has(secondId)) {
          twoHopNeighbors.add(secondId);
        }
      }
    }

    if (twoHopNeighbors.size === 0) {
      return [];
    }

    // Score each 2-hop neighbor
    const scored: ScoredNode[] = [];
    for (const targetId of twoHopNeighbors) {
      const result = this.computeScore(nodeId, targetId, mergedWeights);
      if (result.score >= minScore) {
        scored.push(result);
      }
    }

    // Sort by score descending
    scored.sort((a, b) => b.score - a.score);

    return scored.slice(0, limit);
  }

  /**
   * Rank all nodes by a specific criteria
   */
  rankAll(
    options: RankingOptions & { sortBy?: 'degree' | 'inDegree' | 'outDegree' } = {}
  ): ScoredNode[] {
    const { limit = 20, sortBy = 'inDegree' } = options;

    const nodes = this.graph.getAllNodeIds();
    const maxDegree = this.graph.maxDegree || 1;

    const scored: ScoredNode[] = nodes.map((nodeId) => {
      const node = this.graph.getNode(nodeId);
      let degree: number;
      let degreeType: string;

      switch (sortBy) {
        case 'outDegree':
          degree = this.graph.getDegree(nodeId, 'out');
          degreeType = 'out-degree';
          break;
        case 'degree':
          degree = this.graph.getDegree(nodeId, 'both');
          degreeType = 'total degree';
          break;
        case 'inDegree':
        default:
          degree = this.graph.getDegree(nodeId, 'in');
          degreeType = 'in-degree';
      }

      const score = degree / maxDegree;
      const reasons: string[] = [];

      if (degree > 0) {
        reasons.push(`${degreeType}: ${degree}`);
      }

      return {
        id: nodeId,
        title: node?.title ?? nodeId,
        score,
        reasons,
      };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit);
  }

  /**
   * Compute score between two nodes
   */
  computeScore(
    sourceId: string,
    targetId: string,
    weights: RankingWeights = DEFAULT_RANKING_WEIGHTS
  ): ScoredNode {
    const components = this.computeComponents(sourceId, targetId);
    const targetNode = this.graph.getNode(targetId);

    // Calculate weighted score
    const score =
      weights.commonNeighbors * components.commonNeighborsNorm +
      weights.degree * components.degreeNorm +
      weights.tagOverlap * components.tagJaccard;

    // Clamp to [0, 1]
    const clampedScore = Math.max(0, Math.min(1, score));

    // Generate reasons
    const reasons = this.generateReasons(components, weights);

    return {
      id: targetId,
      title: targetNode?.title ?? targetId,
      score: Math.round(clampedScore * 1000) / 1000, // Round to 3 decimal places
      reasons,
    };
  }

  /**
   * Compute individual score components
   */
  private computeComponents(
    sourceId: string,
    targetId: string
  ): ScoreComponents {
    // Common neighbors
    const sourceNeighbors = this.graph.getNeighbors(sourceId, 'both');
    const targetNeighbors = this.graph.getNeighbors(targetId, 'both');
    const commonNeighbors = this.intersection(sourceNeighbors, targetNeighbors).size;

    // Normalize common neighbors
    // Max possible is min of the two neighbor set sizes
    const maxPossible = Math.max(
      1,
      Math.min(sourceNeighbors.size, targetNeighbors.size)
    );
    const commonNeighborsNorm = commonNeighbors / maxPossible;

    // Degree (using in-degree as importance measure)
    const degree = this.graph.getDegree(targetId, 'in');
    const maxDegree = Math.max(1, this.graph.maxDegree);
    const degreeNorm = degree / maxDegree;

    // Tag overlap (Jaccard similarity)
    const sourceNode = this.graph.getNode(sourceId);
    const targetNode = this.graph.getNode(targetId);
    const sourceTags = new Set(sourceNode?.tags ?? []);
    const targetTags = new Set(targetNode?.tags ?? []);

    const tagIntersection = this.intersection(sourceTags, targetTags);
    const tagUnion = this.union(sourceTags, targetTags);
    const tagJaccard = tagUnion.size > 0 ? tagIntersection.size / tagUnion.size : 0;
    const tagOverlap = Array.from(tagIntersection);

    return {
      commonNeighbors,
      commonNeighborsNorm,
      degree,
      degreeNorm,
      tagOverlap,
      tagJaccard,
    };
  }

  /**
   * Generate human-readable reasons for the score
   */
  private generateReasons(
    components: ScoreComponents,
    weights: RankingWeights
  ): string[] {
    const reasons: string[] = [];

    // Common neighbors reason (if significant contribution)
    if (components.commonNeighbors > 0 && weights.commonNeighbors > 0) {
      const contribution = weights.commonNeighbors * components.commonNeighborsNorm;
      if (contribution > 0.05) {
        reasons.push(
          `${components.commonNeighbors} shared neighbor${components.commonNeighbors > 1 ? 's' : ''}`
        );
      }
    }

    // Degree reason (if significant)
    if (components.degree > 0 && weights.degree > 0) {
      const contribution = weights.degree * components.degreeNorm;
      if (contribution > 0.05) {
        if (components.degreeNorm > 0.7) {
          reasons.push(`high in-degree (${components.degree})`);
        } else if (components.degreeNorm > 0.3) {
          reasons.push(`moderate in-degree (${components.degree})`);
        } else if (components.degree >= 2) {
          reasons.push(`in-degree: ${components.degree}`);
        }
      }
    }

    // Tag overlap reason
    if (components.tagOverlap.length > 0 && weights.tagOverlap > 0) {
      const contribution = weights.tagOverlap * components.tagJaccard;
      if (contribution > 0.01) {
        const displayTags = components.tagOverlap.slice(0, 3);
        const suffix = components.tagOverlap.length > 3 ? ', ...' : '';
        reasons.push(`tag overlap: ${displayTags.join(', ')}${suffix}`);
      }
    }

    return reasons;
  }

  /**
   * Set intersection
   */
  private intersection<T>(setA: Set<T>, setB: Set<T>): Set<T> {
    const result = new Set<T>();
    for (const item of setA) {
      if (setB.has(item)) {
        result.add(item);
      }
    }
    return result;
  }

  /**
   * Set union
   */
  private union<T>(setA: Set<T>, setB: Set<T>): Set<T> {
    const result = new Set<T>(setA);
    for (const item of setB) {
      result.add(item);
    }
    return result;
  }
}

// ============================================================================
// Factory Function
// ============================================================================

export function createRankingEngine(graph: VaultGraphIndex): RankingEngine {
  return new RankingEngine(graph);
}

// ============================================================================
// Utility Functions
// ============================================================================

/**
 * Calculate Jaccard similarity between two tag arrays
 */
export function jaccardSimilarity(tagsA: string[], tagsB: string[]): number {
  const setA = new Set(tagsA);
  const setB = new Set(tagsB);

  if (setA.size === 0 && setB.size === 0) {
    return 0;
  }

  let intersectionSize = 0;
  for (const tag of setA) {
    if (setB.has(tag)) {
      intersectionSize++;
    }
  }

  const unionSize = setA.size + setB.size - intersectionSize;
  return unionSize > 0 ? intersectionSize / unionSize : 0;
}

/**
 * Normalize a value to [0, 1] range
 */
export function normalize(value: number, max: number): number {
  if (max <= 0) return 0;
  return Math.max(0, Math.min(1, value / max));
}
