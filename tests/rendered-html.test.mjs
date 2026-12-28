import assert from "node:assert/strict";
import test from "node:test";

const templateRoot = new URL("../", import.meta.url);

async function render(pathname = "/") {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request(`http://localhost${pathname}`, {
      headers: { accept: "text/html" },
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );
}

test("server-renders the Echo Arena entry screen", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<html[^>]*lang="ru"/i);
  assert.match(html, /<title>ЭХО-АРЕНА — переживи своё прошлое<\/title>/i);
  assert.match(html, /Echo Arena/);
  assert.match(html, /Выбери режим/);
  assert.match(html, /aria-label="Играть"/);
  assert.match(html, /Локальная игра/);
  assert.doesNotMatch(html, /codex-preview|Your site is taking shape|react-loading-skeleton/i);
});

test("ships the PWA and game metadata", async () => {
  const { readFile } = await import("node:fs/promises");
  const [manifest, packageJson, layout] = await Promise.all([
    readFile(new URL("public/manifest.webmanifest", templateRoot), "utf8"),
    readFile(new URL("package.json", templateRoot), "utf8"),
    readFile(new URL("app/layout.tsx", templateRoot), "utf8"),
  ]);

  assert.equal(JSON.parse(manifest).display, "standalone");
  assert.match(packageJson, /"pixi\.js"/);
  assert.doesNotMatch(packageJson, /react-loading-skeleton/);
  assert.match(layout, /manifest:\s*"\/manifest\.webmanifest"/);
});
