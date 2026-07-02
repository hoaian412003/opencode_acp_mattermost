import { logger } from "./logger.js";
import { MattermostClient } from "./mattermostClient.js";
import { MattermostWsListener } from "./wsListener.js";

// Stub reply generator for the first happy-case slice. Will be replaced by
// ACPProcessManager-backed session replies once ACP integration lands.
function generateReply(message: string): string {
  return `Got it: "${message}"`;
}

async function main(): Promise<void> {
  const client = new MattermostClient();
  const me = await client.getMe();
  logger.info({ username: me.username, id: me.id }, "authenticated as bot user");

  const listener = new MattermostWsListener(me.id, (post) => {
    logger.info({ channelId: post.channel_id, postId: post.id }, "mention received");
    const reply = generateReply(post.message);
    client
      .createPost(post.channel_id, reply, post.root_id || post.id)
      .catch((err) => logger.error({ err }, "failed to send reply"));
  });

  listener.connect();
}

main().catch((err) => {
  logger.error({ err }, "fatal startup error");
  process.exit(1);
});
