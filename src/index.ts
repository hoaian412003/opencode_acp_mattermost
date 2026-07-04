import { ClaudeAgentSessionManager } from "./claudeAgentSessionManager.js";
import { config } from "./config.js";
import { startHealthServer } from "./healthServer.js";
import { logger } from "./logger.js";
import { MattermostClient } from "./mattermostClient.js";
import { MessageRouter } from "./messageRouter.js";
import { SessionRegistry } from "./sessionRegistry.js";
import { StreamProcessor } from "./streamProcessor.js";
import { MattermostWsListener } from "./wsListener.js";

async function main(): Promise<void> {
  const client = new MattermostClient();
  const me = await client.getMe();
  logger.info({ username: me.username, id: me.id }, "authenticated as bot user");

  const registry = new SessionRegistry();
  const streamProcessor = new StreamProcessor(client);
  const agentManager = new ClaudeAgentSessionManager(registry, (event) => {
    const session = registry.findBySessionId(event.sessionId);
    if (!session) {
      logger.warn({ event }, "received agent event for unknown session");
      return;
    }
    streamProcessor.handleEvent(session, event);
  });
  const router = new MessageRouter(agentManager);

  const listener = new MattermostWsListener(me.id, (post) => {
    logger.info({ channelId: post.channel_id, postId: post.id }, "mention received");
    router.route(post).catch((err) => logger.error({ err }, "failed to route message to agent"));
  });
  listener.connect();

  agentManager.startIdleSweeper();
  const healthServer = startHealthServer(registry, config.port);

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, "shutting down");
    agentManager.stopIdleSweeper();
    healthServer.close();
    await agentManager.shutdownAll();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  logger.error({ err }, "fatal startup error");
  process.exit(1);
});
