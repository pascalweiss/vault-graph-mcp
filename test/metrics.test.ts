import { describe, it, expect, beforeEach } from 'vitest';
import {
  metrics,
  timedOperation,
  timedOperationAsync,
  MetricNames,
} from '../src/logger/index.js';

describe('Metrics', () => {
  beforeEach(() => {
    metrics.reset();
  });

  describe('recordOperation', () => {
    it('should record operation timing', () => {
      metrics.recordOperation('test.op', 100);

      const op = metrics.getOperation('test.op');
      expect(op).toBeDefined();
      expect(op?.count).toBe(1);
      expect(op?.totalMs).toBe(100);
      expect(op?.minMs).toBe(100);
      expect(op?.maxMs).toBe(100);
      expect(op?.lastMs).toBe(100);
      expect(op?.errors).toBe(0);
    });

    it('should accumulate multiple operations', () => {
      metrics.recordOperation('test.op', 100);
      metrics.recordOperation('test.op', 200);
      metrics.recordOperation('test.op', 50);

      const op = metrics.getOperation('test.op');
      expect(op?.count).toBe(3);
      expect(op?.totalMs).toBe(350);
      expect(op?.minMs).toBe(50);
      expect(op?.maxMs).toBe(200);
      expect(op?.lastMs).toBe(50);
    });

    it('should track errors', () => {
      metrics.recordOperation('test.op', 100);
      metrics.recordOperation('test.op', 50, 'Something failed');

      const op = metrics.getOperation('test.op');
      expect(op?.errors).toBe(1);
      expect(op?.lastError).toBe('Something failed');
    });
  });

  describe('counters', () => {
    it('should increment counters', () => {
      metrics.increment('test.counter');
      metrics.increment('test.counter');
      metrics.increment('test.counter', 5);

      expect(metrics.getCounter('test.counter')).toBe(7);
    });

    it('should set counter values', () => {
      metrics.set('test.counter', 42);
      expect(metrics.getCounter('test.counter')).toBe(42);

      metrics.set('test.counter', 100);
      expect(metrics.getCounter('test.counter')).toBe(100);
    });

    it('should return 0 for unknown counters', () => {
      expect(metrics.getCounter('unknown')).toBe(0);
    });
  });

  describe('getSnapshot', () => {
    it('should return metrics snapshot', () => {
      metrics.recordOperation('op1', 100);
      metrics.recordOperation('op2', 200);
      metrics.increment('counter1', 5);

      const snapshot = metrics.getSnapshot();

      expect(snapshot.uptime_ms).toBeGreaterThanOrEqual(0);
      expect(snapshot.operations['op1']).toBeDefined();
      expect(snapshot.operations['op2']).toBeDefined();
      expect(snapshot.counters['counter1']).toBe(5);
    });
  });

  describe('reset', () => {
    it('should clear all metrics', () => {
      metrics.recordOperation('op1', 100);
      metrics.increment('counter1', 5);

      metrics.reset();

      expect(metrics.getOperation('op1')).toBeUndefined();
      expect(metrics.getCounter('counter1')).toBe(0);
    });
  });
});

describe('timedOperation', () => {
  beforeEach(() => {
    metrics.reset();
  });

  it('should time synchronous operations', () => {
    const result = timedOperation('sync.op', () => {
      // Simulate some work
      let sum = 0;
      for (let i = 0; i < 1000; i++) sum += i;
      return sum;
    });

    expect(result).toBe(499500);

    const op = metrics.getOperation('sync.op');
    expect(op).toBeDefined();
    expect(op?.count).toBe(1);
    expect(op?.errors).toBe(0);
  });

  it('should record errors for failing operations', () => {
    expect(() => {
      timedOperation('failing.op', () => {
        throw new Error('Test error');
      });
    }).toThrow('Test error');

    const op = metrics.getOperation('failing.op');
    expect(op?.errors).toBe(1);
    expect(op?.lastError).toBe('Test error');
  });
});

describe('timedOperationAsync', () => {
  beforeEach(() => {
    metrics.reset();
  });

  it('should time async operations', async () => {
    const result = await timedOperationAsync('async.op', async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      return 'done';
    });

    expect(result).toBe('done');

    const op = metrics.getOperation('async.op');
    expect(op).toBeDefined();
    expect(op?.count).toBe(1);
    expect(op?.lastMs).toBeGreaterThanOrEqual(10);
  });

  it('should record errors for failing async operations', async () => {
    await expect(
      timedOperationAsync('failing.async', async () => {
        throw new Error('Async error');
      })
    ).rejects.toThrow('Async error');

    const op = metrics.getOperation('failing.async');
    expect(op?.errors).toBe(1);
    expect(op?.lastError).toBe('Async error');
  });
});

describe('MetricNames', () => {
  it('should have predefined metric names', () => {
    expect(MetricNames.GRAPH_BUILD).toBe('graph.build');
    expect(MetricNames.TOOL_CALLS).toBe('tool_calls');
    expect(MetricNames.ERRORS).toBe('errors');
  });
});
