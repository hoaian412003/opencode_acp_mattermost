import "dotenv/config";
import { ACPProcessManager } from "./dist/acpProcessManager.js";
import { MattermostClient } from "./dist/mattermostClient.js";
import { MessageRouter } from "./dist/messageRouter.js";
import { SessionRegistry } from "./dist/sessionRegistry.js";
import { StreamProcessor } from "./dist/streamProcessor.js";

const client = new MattermostClient();
const registry = new SessionRegistry();
const streamProcessor = new StreamProcessor(client);
const acpManager = new ACPProcessManager(registry, (event) => {
  console.log("[EVENT]", JSON.stringify(event).slice(0, 300));
  const session = registry.findBySessionId(event.sessionId);
  if (!session) {
    console.log("[WARN] no session found for event");
    return;
  }
  streamProcessor.handleEvent(session, event);
});
const router = new MessageRouter(acpManager);

const fakePost = {
  id: "repro-post-1",
  root_id: "",
  channel_id: "fxzn4tc16bbp9qwjdjzhwk398e",
  user_id: "some-human-user-id",
  message: "hello, are you there?",
};

console.log("[TEST] routing post...");
router.route(fakePost)
  .then(() => console.log("[TEST] route() resolved"))
  .catch((err) => console.error("[TEST] route() rejected:", err));

setTimeout(() => {
  console.log("[TEST] 30s elapsed, exiting");
  process.exit(0);
}, 30000);
