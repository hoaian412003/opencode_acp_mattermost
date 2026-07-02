import "dotenv/config";

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export const config = {
  mattermostUrl: required("MATTERMOST_URL").replace(/\/+$/, ""),
  botToken: required("MATTERMOST_BOT_TOKEN"),
  claudeAgentAcpBin: process.env.CLAUDE_AGENT_ACP_BIN ?? "claude-agent-acp",
  port: Number(process.env.PORT ?? 3000),
};
