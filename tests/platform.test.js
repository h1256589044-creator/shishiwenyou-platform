import test from "node:test";
import assert from "node:assert/strict";
import { createApp, createMemoryStore, isMainModule } from "../server.js";

async function withServer(run) {
  const store = createMemoryStore();
  const app = createApp({ store });
  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    await run(baseUrl, store);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("bootstraps an anonymous wallet with 50 credits", async () => {
  await withServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/wallet/bootstrap`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        walletId: "wlt_test",
        walletSecret: "secret_test"
      })
    });

    const body = await res.json();

    assert.equal(res.status, 201);
    assert.equal(body.wallet.walletId, "wlt_test");
    assert.equal(body.wallet.creditBalance, 50);
  });
});

test("generates editable worldbook modules from a long prompt", async () => {
  await withServer(async (baseUrl) => {
    const projectRes = await fetch(`${baseUrl}/api/workshop/projects`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: "雾中书院",
        gameType: "visual-novel",
        sourcePrompt: "古风书院中，玩家调查一场失踪案。"
      })
    });
    const project = await projectRes.json();

    const res = await fetch(`${baseUrl}/api/workshop/projects/${project.project.id}/generate-worldbook`, {
      method: "POST"
    });
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.modules.some((module) => module.moduleType === "world_overview"), true);
    assert.equal(body.modules.some((module) => module.moduleType === "characters"), true);
    assert.equal(body.modules.some((module) => module.moduleType === "locations"), true);
  });
});

test("generates a panorama RPG plan with scenes, hotspots, and sprites", async () => {
  await withServer(async (baseUrl) => {
    const projectRes = await fetch(`${baseUrl}/api/workshop/projects`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: "河畔茶楼",
        gameType: "panorama-rpg",
        sourcePrompt: "玩家在河畔茶楼寻找一封密信。"
      })
    });
    const project = await projectRes.json();

    const res = await fetch(`${baseUrl}/api/workshop/projects/${project.project.id}/generate-panorama-plan`, {
      method: "POST"
    });
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.scenes.length >= 1, true);
    assert.equal(body.hotspots.length >= 1, true);
    assert.equal(body.sprites.length >= 1, true);
  });
});

test("serves player, creator workshop, and admin pages", async () => {
  await withServer(async (baseUrl) => {
    const paths = [
      ["/", "石室文游"],
      ["/workshop", "创作者工坊"],
      ["/admin", "管理员后台"]
    ];

    for (const [path, expectedText] of paths) {
      const res = await fetch(`${baseUrl}${path}`);
      const html = await res.text();

      assert.equal(res.status, 200);
      assert.match(html, new RegExp(expectedText));
    }
  });
});

test("generates editable rule and combat systems for a creator project", async () => {
  await withServer(async (baseUrl) => {
    const projectRes = await fetch(`${baseUrl}/api/workshop/projects`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: "山门试炼",
        gameType: "rpg-lite",
        sourcePrompt: "修仙门派入门试炼，玩家通过属性和战斗判定晋级。"
      })
    });
    const project = await projectRes.json();

    const ruleRes = await fetch(`${baseUrl}/api/workshop/projects/${project.project.id}/generate-rule-system`, {
      method: "POST"
    });
    const rules = await ruleRes.json();

    const combatRes = await fetch(`${baseUrl}/api/workshop/projects/${project.project.id}/generate-combat-rules`, {
      method: "POST"
    });
    const combat = await combatRes.json();

    assert.equal(ruleRes.status, 200);
    assert.equal(rules.attributes.some((item) => item.name === "智力"), true);
    assert.equal(rules.resources.some((item) => item.name === "行动点"), true);
    assert.equal(combatRes.status, 200);
    assert.equal(combat.stats.some((item) => item.name === "生命值"), true);
    assert.equal(combat.turnRules.mode, "turn-based");
  });
});

test("generates a playable single-file HTML preview for panorama projects", async () => {
  await withServer(async (baseUrl) => {
    const projectRes = await fetch(`${baseUrl}/api/workshop/projects`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: "雾桥夜行",
        gameType: "panorama-rpg",
        sourcePrompt: "玩家在雾桥上寻找失踪的信使。"
      })
    });
    const project = await projectRes.json();

    await fetch(`${baseUrl}/api/workshop/projects/${project.project.id}/generate-panorama-plan`, {
      method: "POST"
    });

    const res = await fetch(`${baseUrl}/api/workshop/projects/${project.project.id}/generate-game`, {
      method: "POST"
    });
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.match(body.html, /Three\.js/);
    assert.match(body.html, /DeviceOrientationEvent/);
    assert.match(body.html, /雾桥夜行/);
  });
});

test("detects Windows direct node execution as main module", () => {
  assert.equal(
    isMainModule("file:///D:/projects/shishiwenyou-platform/server.js", "D:\\projects\\shishiwenyou-platform\\server.js"),
    true
  );
});
