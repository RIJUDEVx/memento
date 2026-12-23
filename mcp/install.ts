import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { mementoHomeDir, NATIVE_HOST_NAME } from "./protocol";

const args = process.argv.slice(2);
const readFlag = (flag: string): string | undefined => {
  const index = args.indexOf(flag);
  if (index >= 0 && index + 1 < args.length) return args[index + 1];
  return undefined;
};

const extId = readFlag("--ext-id")?.trim();
if (!extId || !/^[a-p]{32}$/.test(extId)) {
  console.error(
    "Usage: bun run mcp:install -- --ext-id <32-char-extension-id> [--hosts-dir <dir>]",
  );
  process.exit(1);
}

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..");
const hostScript = join(here, "native-host.ts");
const mcpScript = join(here, "memento-mcp.ts");
const bunBin = process.execPath;

const home = mementoHomeDir();
mkdirSync(home, { recursive: true, mode: 0o700 });

const wrapperPath = join(home, "native-host.sh");
const wrapper = `#!/bin/sh
exec "${bunBin}" "${hostScript}"
`;
writeFileSync(wrapperPath, wrapper, { mode: 0o755 });
chmodSync(wrapperPath, 0o755);

const manifest = {
  name: NATIVE_HOST_NAME,
  description: "Memento read-only local archive bridge for MCP agents",
  path: wrapperPath,
  type: "stdio",
  allowed_origins: [`chrome-extension://${extId}/`],
};

const customHostsDir = readFlag("--hosts-dir");
const candidates = customHostsDir
  ? [resolve(customHostsDir)]
  : process.platform === "darwin"
    ? [
        join(homedir(), "Library/Application Support/Google/Chrome/NativeMessagingHosts"),
        join(homedir(), "Library/Application Support/Chromium/NativeMessagingHosts"),
        join(
          homedir(),
          "Library/Application Support/com.ardia.browser/Chromium/NativeMessagingHosts",
        ),
        join(
          homedir(),
          "Library/Application Support/BraveSoftware/Brave-Browser/NativeMessagingHosts",
        ),
        join(homedir(), "Library/Application Support/Arc/User Data/NativeMessagingHosts"),
      ]
    : [
        join(homedir(), ".config/google-chrome/NativeMessagingHosts"),
        join(homedir(), ".config/chromium/NativeMessagingHosts"),
      ];

const installed: string[] = [];
for (const dir of candidates) {
  if (!customHostsDir && !existsSync(dirname(dir))) continue;
  mkdirSync(dir, { recursive: true });
  const target = join(dir, `${NATIVE_HOST_NAME}.json`);
  writeFileSync(target, `${JSON.stringify(manifest, null, 2)}\n`);
  installed.push(target);
}

console.log(`Wrapper written: ${wrapperPath}`);
if (installed.length === 0) {
  console.log("No browser NativeMessagingHosts directories were detected automatically.");
  console.log("Re-run with --hosts-dir <path-to-browser/NativeMessagingHosts>.");
} else {
  console.log("Installed native host manifest:");
  for (const path of installed) console.log(`  - ${path}`);
}
console.log("\nAdd this MCP server to your agent config:\n");
console.log(
  JSON.stringify(
    {
      mcpServers: {
        memento: {
          command: bunBin,
          args: [mcpScript],
          cwd: repoRoot,
        },
      },
    },
    null,
    2,
  ),
);
