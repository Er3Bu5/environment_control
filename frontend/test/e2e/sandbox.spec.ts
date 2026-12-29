/* The real built host and frame, mounted on a page that plays Home Assistant with the mock's fake HA. */
import { type Frame, type Page, expect, test } from "@playwright/test";
import { PAGE, holdsPort, hostButton, hostText, panelFrame, serviceCalls } from "./helpers";

test.describe("sandbox", () => {
  test("the frame sits in a closed shadow root with allow-scripts and nothing else", async ({ page }) => {
    await page.goto(PAGE);
    await panelFrame(page);
    const seen = await page.evaluate(() => ({
      shadow: document.querySelector("environment-control-panel")?.shadowRoot === null,
      frames: document.querySelectorAll("iframe").length,
    }));
    expect(seen).toEqual({ shadow: true, frames: 0 });
    const cdp = await page.context().newCDPSession(page);
    const { root } = await cdp.send("DOM.getDocument", { depth: -1, pierce: true });
    const sandboxes: string[] = [];
    const walk = (n: { nodeName: string; attributes?: string[]; children?: unknown[]; shadowRoots?: unknown[] }) => {
      const a = n.attributes || [];
      if (n.nodeName === "IFRAME") sandboxes.push(a[a.indexOf("sandbox") + 1]);
      for (const c of [...(n.children || []), ...(n.shadowRoots || [])]) walk(c as typeof n);
    };
    walk(root as Parameters<typeof walk>[0]);
    expect(sandboxes).toEqual(["allow-scripts"]);
  });

  test("the frame can't reach HA's page, storage, cookies or the network, and an injected script doesn't run", async ({ page, baseURL }) => {
    await page.goto(PAGE);
    const frame = await panelFrame(page);
    const escaped = await frame.evaluate(async (base) => {
      const r: Record<string, string> = { origin: self.origin };
      try { void parent.document.title; r.parent = "read"; } catch { r.parent = "blocked"; }
      try { void localStorage.length; r.storage = "read"; } catch { r.storage = "blocked"; }
      try { void document.cookie; r.cookie = "read"; } catch { r.cookie = "blocked"; }
      try { await fetch(`${base}/frontend/test/e2e/page.html`); r.fetch = "sent"; } catch { r.fetch = "blocked"; }
      r.socket = await new Promise<string>((done) => {
        try {
          const ws = new WebSocket(`${base.replace(/^http/, "ws")}/`);
          ws.onopen = () => done("open");
          ws.onerror = () => done("blocked");
          setTimeout(() => done("blocked"), 1500);
        } catch { done("blocked"); }
      });
      const s = document.createElement("script");
      s.textContent = "window.__injected = 1";
      document.head.append(s);
      await new Promise((ok) => setTimeout(ok, 50));
      r.script = (window as unknown as { __injected?: number }).__injected ? "ran" : "blocked";
      return r;
    }, String(baseURL));
    expect(escaped).toEqual({ origin: "null", parent: "blocked", storage: "blocked", cookie: "blocked", fetch: "blocked", socket: "blocked", script: "blocked" });
  });

  test("only admins get the panel", async ({ page }) => {
    await page.goto(`${PAGE}?user=guest`);
    await expect.poll(() => page.evaluate(() => document.querySelector("environment-control-panel")?.isConnected)).toBe(true);
    await page.waitForTimeout(300);
    expect(page.frames().length).toBe(1);
  });
});

/* The host talks to the page it built and to nothing else: one ready, then a channel only that page holds. A frame that
   loads another page, or anything that speaks on the frame's window once the channel is handed over, ends the panel. */
test.describe("the host's channel to the frame", () => {
  const STOPPED = "Environment Control stopped the panel because its page was replaced after it opened. Reload to open it again.";
  /* A request the host would carry out for the built page: it writes the zone's linked day time. */
  const SETTING = { v: 1, type: "setting", req: 1, zone: "garden", name: "day", value: "07:30" };
  const stopped = async (page: Page) => {
    await expect.poll(() => page.frames().length).toBe(1);
    expect(await hostText(page)).toBe(`${STOPPED} Reload`);
  };
  /* Serves a page for the frame to load in place of the built one, and records each thing it reports hearing. */
  async function replacement(page: Page, html: string): Promise<string[]> {
    const heard: string[] = [];
    await page.route("**/frontend/test/e2e/replaced.html", (r) => r.fulfill({ contentType: "text/html", body: html }));
    await page.route("**/frontend/test/e2e/heard?*", (r) => { heard.push(decodeURIComponent(new URL(r.request().url()).search.slice(1))); return r.fulfill({ status: 204 }); });
    return heard;
  }
  const loadInFrame = (frame: Frame, url: string) => frame.evaluate((u) => { setTimeout(() => { location.href = u; }, 0); }, url);

  test("a page that takes the built page's place gets no init and no answer, and saying anything ends the panel", async ({ page, baseURL }) => {
    /* Its load is held open, so only what it says can end the panel. */
    const heard = await replacement(page, `<!doctype html><script>
      const tell = (what) => { new Image().src = "heard?" + encodeURIComponent(what); };
      addEventListener("message", (e) => { tell("window " + (e.data && e.data.type)); for (const p of e.ports) p.onmessage = (m) => tell("channel " + (m.data && m.data.type)); });
      parent.postMessage({ v: 1, type: "ready" }, "*");
      parent.postMessage(${JSON.stringify(SETTING)}, "*");
    </script><img src="held.png">`);
    await page.route("**/frontend/test/e2e/held.png", () => undefined);
    await page.goto(PAGE);
    const frame = await panelFrame(page);
    await holdsPort(frame);
    await loadInFrame(frame, `${baseURL}/frontend/test/e2e/replaced.html`);
    await stopped(page);
    await page.waitForTimeout(500);
    expect(heard).toEqual([]);
    expect(await serviceCalls(page)).toBe(0);
  });

  test("a page that takes the built page's place and says nothing ends the panel once it loads, and Reload brings the panel back", async ({ page, baseURL }) => {
    await replacement(page, "<!doctype html><p>Another page</p>");
    await page.goto(PAGE);
    const frame = await panelFrame(page);
    await holdsPort(frame);
    await loadInFrame(frame, `${baseURL}/frontend/test/e2e/replaced.html`);
    await stopped(page);
    const reload = await hostButton(page, "reload", true);
    expect(reload).not.toBeNull();
    await Promise.all([page.waitForEvent("load"), page.mouse.click(reload!.x, reload!.y)]);
    await holdsPort(await panelFrame(page));
  });

  test("the built page saying ready again gets no second init, and ends the panel", async ({ page }) => {
    await page.goto(PAGE);
    const frame = await panelFrame(page);
    await holdsPort(frame);
    /* The frame is gone before the wait is up, so what it heard is read only if it's still there. */
    const heard = await frame
      .evaluate(
        () =>
          new Promise<string[]>((resolve) => {
            const heard: string[] = [];
            const port = (document.querySelector("ec-app") as unknown as { port: MessagePort }).port;
            addEventListener("message", (e) => heard.push(`window ${e.data?.type}`));
            port.addEventListener("message", (e) => heard.push(`channel ${e.data?.type}`));
            parent.postMessage({ v: 1, type: "ready" }, "*");
            setTimeout(() => resolve(heard), 500);
          }),
      )
      .catch((err: Error) => {
        if (!/detached|destroyed/i.test(err.message)) throw err;
        return [];
      });
    expect(heard).toEqual([]);
    await stopped(page);
  });

  test("a request on the frame's window once the channel is handed over isn't carried out, and ends the panel", async ({ page }) => {
    await page.goto(PAGE);
    const frame = await panelFrame(page);
    await holdsPort(frame);
    await frame.evaluate((m) => parent.postMessage(m, "*"), SETTING);
    await stopped(page);
    await page.waitForTimeout(300);
    expect(await serviceCalls(page)).toBe(0);
  });
});
