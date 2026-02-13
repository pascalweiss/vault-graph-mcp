#!/usr/bin/env node

/**
 * Vault Graph MCP Server
 *
 * An MCP server for Obsidian vault graph navigation and ranking.
 */

import { loadConfig, type PartialConfig } from './config.js';
import { initLogger, createLogger } from './logger/index.js';
import { createServer } from './server/index.js';

// ============================================================================
// Main Entry Point
// ============================================================================

async function main(): Promise<void> {
  let config: PartialConfig;

  try {
    // Load configuration (vaultPath may be undefined — resolved later from MCP roots)
    config = loadConfig();
  } catch (error) {
    // Can't use logger yet since we don't have config
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`Configuration error: ${message}\n`);
    process.exit(1);
  }

  // Initialize logger
  initLogger({
    level: config.logLevel,
    jsonFormat: config.jsonLogs,
  });

  const log = createLogger('main', { vault: config.vaultPath ?? 'auto-detect' });

  log.info('Starting Vault Graph MCP Server', {
    event: 'startup',
    vaultPath: config.vaultPath ?? 'auto-detect from MCP roots',
    logLevel: config.logLevel,
  });

  // Handle shutdown
  const shutdown = (): void => {
    log.info('Shutting down', { event: 'shutdown' });
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  try {
    // Create and start the MCP server
    const server = createServer(config);
    await server.start();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log.error('Server failed to start', { event: 'startup_error', error: message });
    process.exit(1);
  }
}

// Run
main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`Fatal error: ${message}\n`);
  process.exit(1);
});
