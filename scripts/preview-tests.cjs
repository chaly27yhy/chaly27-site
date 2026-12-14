const assert = require("node:assert/strict");

async function checkImageControls(page, id, trigger) {
  const dialog = page.locator("#" + id);
  const surface = dialog.locator(".preview-image");
  const image = surface.locator("img");
  await surface.waitFor();
  const state = () => image.evaluate(img => {
    const transform = new DOMMatrix(getComputedStyle(img).transform);
    return [transform.a, Math.round(transform.e), Math.round(transform.f)];
  });
  const original = await trigger.evaluate(a => a.href);
  assert.equal(await dialog.locator(".preview-original").evaluate(a => a.href), original);
  assert.deepEqual(await state(), [1, 0, 0]);
  const box = await surface.boundingBox();
  const x = Math.round(box.x + box.width / 2);
  const y = Math.round(box.y + box.height / 2);
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) {
    const session = await page.context().newCDPSession(page);
    const send = (type, ...touchPoints) => session.send("Input.dispatchTouchEvent", { type, touchPoints });
    const tap = async () => {
      await send("touchStart", { x, y });
      await send("touchEnd");
    };
    await tap();
    assert.deepEqual(await state(), [1, 0, 0], "One touch should not zoom");
    await tap();
    assert.equal((await state())[0], 2, "Double tap zooms in");
    await send("touchStart", { x, y });
    await send("touchMove", { x: x + 42, y: y + 20 });
    await send("touchEnd");
    const [zoom, dx, dy] = await state();
    assert(zoom === 2 && dx > 35 && dy > 15, "Drag should pan without resetting zoom");
    await tap();
    await tap();
    assert.deepEqual(await state(), [1, 0, 0]);
    const pinch = (type, r) => send(type, { id: 1, x: x - r, y }, { id: 2, x: x + r, y });
    await pinch("touchStart", 20);
    await pinch("touchMove", 50);
    assert(Math.abs((await state())[0] - 2.5) < .02);
    await pinch("touchMove", 30);
    await send("touchEnd");
    assert(Math.abs((await state())[0] - 1.5) < .02);
    await session.detach();
  } else {
    await surface.click();
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 70, y + 30, { steps: 5 });
    await page.mouse.up();
    const [zoom, dx, dy] = await state();
    assert(zoom === 2 && dx > 65 && dy > 25);
    await surface.click();
    assert.deepEqual(await state(), [1, 0, 0]);
  }
  await surface.press("0");
  await dialog.locator('[data-zoom="in"]').click();
  assert.equal((await state())[0], 1.5);
  await dialog.locator('[data-zoom="out"]').click();
  assert.deepEqual(await state(), [1, 0, 0]);
  await surface.press("Enter");
  await surface.press("ArrowRight");
  assert.deepEqual(await state(), [2, -40, 0]);
  await dialog.locator('[data-zoom="reset"]').click();
  assert.deepEqual(await state(), [1, 0, 0]);
  if (await page.evaluate(() => !!window.axe)) {
    const violations = await page.evaluate(async () => (await axe.run()).violations
      .map(v => [v.id, v.nodes.map(n => n.target)]));
    assert.deepEqual(violations, []);
  }
  // Traverse history while zoomed. Reopening should always start fitted.
  await surface.press("Enter");
}

async function checkImageRetry(page, home, serveLocal) {
  for (const id of ["screen-dialog", "tv-dialog"]) {
    const trigger = page.locator('[data-dialog="' + id + '"]');
    const src = await trigger.evaluate(a => a.href);
    let offline = true;
    let release;
    const blocked = new Promise(resolve => { release = resolve; });
    await page.route(src, async route => {
      if (!offline) return serveLocal(route);
      await blocked;
      await route.fulfill({ status: 503, body: "Unavailable" });
    });
    await page.goto(home + "?fail=" + id, { waitUntil: "domcontentloaded" });
    await trigger.click();
    const dialog = page.locator("#" + id);
    try {
      await dialog.getByText("正在加载图片…").waitFor();
      assert(await dialog.locator('[data-zoom="in"]').isDisabled());
    } finally {
      release();
    }
    const retry = dialog.getByRole("button", { name: "重试" });
    await retry.waitFor();
    assert(await dialog.locator(".preview-original").isVisible());
    offline = false;
    await retry.click();
    await dialog.locator(".preview-image").waitFor();
    assert(await dialog.locator(".preview-status").isHidden());
    assert(await dialog.locator('[data-zoom="in"]').isEnabled());
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.body.style.overflow);
    await page.unroute(src);
  }
}

module.exports = { checkImageControls, checkImageRetry };
