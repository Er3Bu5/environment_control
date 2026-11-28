// Runs the sample suite's parts side by side, each in a browser of its own, and reports them as one run (#197).
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";

/* The parts are the suite's runs("...") blocks, read from the script itself, so a new block is a new part with nothing else to keep in step. */
export const partsOf = (script) => [...new Set([...readFileSync(script, "utf8").matchAll(/\bruns\("([a-z][a-z0-9-]*)"\)/g)].map((m) => m[1]))];

const free = (port) => new Promise((ok) => { const probe = createServer().once("error", () => ok(false)).listen(port, "127.0.0.1", () => probe.close(() => ok(true))); });

export async function runParts({ script, dir, port, workers, build }) {
  const started = Date.now();
  const parts = partsOf(script);
  workers = Math.min(workers, parts.length);
  for (let i = 0; i < workers; i++) {
    if (port + i > 65535 || !(await free(port + i))) { console.log(`Error port ${port + i} is in use or out of range: each of the ${workers} browsers takes a port from MOCK_PORT up, so pick a free run of them`); process.exit(2); }
  }
  build();
  let pass = 0, fail = 0, stopping = false;
  /* "no script errors" is checked in every part's page, and reported once for the whole run, as a run in sequence does. */
  const scriptErrors = [];
  let scriptErrorsFailed = false;
  const running = new Set();
  const runOne = (name, slotPort) => new Promise((done) => {
    const t0 = Date.now();
    const child = spawn(process.execPath, [script, dir], { env: { ...process.env, MOCK_PART: name, MOCK_PORT: String(slotPort), MOCK_BUILT: "1" }, stdio: ["ignore", "pipe", "pipe"] });
    running.add(child);
    let out = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { out += d; });
    child.on("close", (code, signal) => {
      running.delete(child);
      const lines = out.split("\n");
      let summary = null, ownCheck = null;
      const shown = [];
      for (const line of lines) {
        const m = line.match(/^(\d+) passed, (\d+) failed$/);
        if (m) summary = [Number(m[1]), Number(m[2])];
        else if (line === "PASS no script errors") ownCheck = "pass";
        else if (line.startsWith("FAIL no script errors ")) { ownCheck = "fail"; try { scriptErrors.push(...JSON.parse(line.slice(22))); } catch { scriptErrors.push(line.slice(22)); } }
        else shown.push(line);
      }
      if (ownCheck === "fail") scriptErrorsFailed = true;
      while (shown.length && shown[shown.length - 1] === "") shown.pop();
      console.log(`\n-- Part ${name} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
      if (shown.length) console.log(shown.join("\n"));
      if (summary && (code === 0 || code === 1)) {
        pass += summary[0] - (ownCheck === "pass" ? 1 : 0);
        fail += summary[1] - (ownCheck === "fail" ? 1 : 0);
      } else {
        /* A part that stopped part way still counts what it got through, and counts as a failure, so it can't drop out of the total unseen. */
        pass += shown.filter((l) => l.startsWith("PASS ")).length;
        fail += shown.filter((l) => l.startsWith("FAIL ")).length + 1;
        console.log(`FAIL Part ${name} stopped before its end ${JSON.stringify(stopping ? "interrupted" : signal || `exit ${code}`)}`);
      }
      done();
    });
  });
  const stop = () => {
    if (stopping) return;
    stopping = true;
    console.log("Stopping: closing every part's browser");
    for (const child of running) child.kill("SIGTERM");
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  const queue = [...parts];
  await Promise.all(Array.from({ length: workers }, async (_, i) => {
    while (queue.length && !stopping) await runOne(queue.shift(), port + i);
  }));
  if (stopping) process.exit(130);
  if (scriptErrorsFailed) { fail++; console.log("FAIL no script errors", JSON.stringify(scriptErrors)); }
  else { pass++; console.log("PASS no script errors"); }
  console.log(`\nRan ${parts.length} parts on ${workers} browsers in ${((Date.now() - started) / 1000).toFixed(0)} s`);
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
