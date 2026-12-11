/**
 * @param {import('node:http').Server} server
 * @param {import('pino').Logger} logger
 * @param {() => Promise<void>} [cleanup]
 */
export function manageLifecycle(server, logger, cleanup = async () => {}) {
  let shuttingDown = false;

  /**
   * @param {'SIGINT' | 'SIGTERM' | 'uncaught_exception' | 'unhandled_rejection' | 'startup_failed'} reason
   * @param {number} [exitCode]
   */
  function shutdown(reason, exitCode = 0) {
    process.exitCode = Math.max(Number(process.exitCode) || 0, exitCode);
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(
      { event: 'shutdown_started', reason },
      'I am closing the HTTP server.',
    );

    const deadline = setTimeout(() => {
      logger.fatal(
        { event: 'shutdown_timeout' },
        'I could not stop within 10 seconds.',
      );
      server.closeAllConnections();
      process.exit(1);
    }, 10_000);

    server.close(async (error) => {
      if (
        error &&
        !('code' in error && error.code === 'ERR_SERVER_NOT_RUNNING')
      ) {
        logger.error(
          { event: 'shutdown_failed' },
          'I could not close the HTTP server cleanly.',
        );
        process.exitCode = 1;
      }
      try {
        await cleanup();
      } catch {
        logger.error(
          { event: 'cleanup_failed' },
          'I could not close the database cleanly.',
        );
        process.exitCode = 1;
      } finally {
        clearTimeout(deadline);
      }
      if (process.exitCode) process.exit(1);
    });
  }

  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('uncaughtException', () => {
    logger.fatal(
      { event: 'uncaught_exception' },
      'I encountered an unrecoverable exception.',
    );
    shutdown('uncaught_exception', 1);
  });
  process.once('unhandledRejection', () => {
    logger.fatal(
      { event: 'unhandled_rejection' },
      'I encountered an unhandled promise rejection.',
    );
    shutdown('unhandled_rejection', 1);
  });
  return { shutdown, isShuttingDown: () => shuttingDown };
}
