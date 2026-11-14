// Explicit file discovery works on Node 22+ and Windows without shell glob expansion.
import { readdir } from "node:fs/promises";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const files = (await readdir(join(root, "tests"))).filter((name) => name.endsWith(".test.ts")).sort();
if (!files.length) throw new Error("No test files discovered");
const child = spawn(process.execPath, ["--test", "--test-concurrency=1", ...files.map((name) => join(root, "tests", name))], { cwd: root, stdio: "inherit" });
child.on("error", (error) => { console.error(error); process.exitCode = 1; });
child.on("exit", (code) => { process.exitCode = code ?? 1; });
