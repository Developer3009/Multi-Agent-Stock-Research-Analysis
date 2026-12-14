import fs from "node:fs";
import path from "node:path";

const LOG_DIR = path.join(process.cwd(), ".data");
const LOG_PATH = path.join(LOG_DIR, "agent-activity.log");
const MAX_LOG_BYTES = 512 * 1024; // Keep local log bounded (~512 KB)

export function logAgentActivity(params: {
  jobId: string;
  symbol: string;
  agent: string;
  status: "START" | "DONE" | "WARN" | "FALLBACK" | "GATE";
  message: string;
}): void {
  const ts = new Date().toISOString();
  const safeMsg = params.message.replace(/[\r\n]+/g, " ").slice(0, 320);
  const line = `[${ts}] [${params.jobId}] [${params.symbol}] [${params.agent}] ${params.status}: ${safeMsg}`;

  // Emit to server terminal stdout so running `npm run dev` / `npm run start` shows live progress
  if (process.env.NODE_ENV !== "test") {
    console.info(line);
  }

  // Also append to `.data/agent-activity.log` for `npm run watch:agents`
  if (process.env.STOCKMIND_DB_PATH?.trim()) {
    return;
  }

  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    if (fs.existsSync(LOG_PATH)) {
      const stat = fs.statSync(LOG_PATH);
      if (stat.size > MAX_LOG_BYTES) {
        const tail = fs.readFileSync(LOG_PATH, "utf8").slice(-128 * 1024);
        fs.writeFileSync(LOG_PATH, tail, "utf8");
      }
    }
    fs.appendFileSync(LOG_PATH, `${line}\n`, "utf8");
  } catch {
    // Non-fatal: logging must never break API requests
  }
}
