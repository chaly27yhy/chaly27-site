const assert = require("node:assert/strict");
const { existsSync } = require("node:fs");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright-core");

const home = "https://local.test/chaly27-site/";
const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const executablePath = process.env.BROWSER_PATH || (existsSync(edge) ? edge : undefined);

// Serve the checkout under the same subpath as Pages, without live network access.
async function serveLocal(route) {
  const url = route.request().url();
  if (!url.startsWith(home)) return route.abort();
  const file = new URL(url).pathname.slice(new URL(home).pathname.length) || "index.html";
  if (!/^[\w/-]+\.(html|js|css|webp|png|jpe?g|avif|xml)$/i.test(file)) return route.abort();
  await route.fulfill({ path: resolve(__dirname, "..", file) });
}

async function navigate(page, id) {
  const toggle = page.locator(".menu-toggle");
  if (await toggle.isVisible()) await toggle.click();
  await page.locator('#site-nav a[href="#' + id + '"]').click();
  // Check the final scroll handler's decision, not just the synchronous click state.
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  await page.waitForFunction(id => location.hash === "#" + id &&
    document.querySelector("#site-nav [aria-current]")?.hash === location.hash, id);
}

async function contacts(page) {
  // No real clipboard writes and no contact values in output, screenshots or test data.
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", {
    value: { writeText: async value => { window.copied = value; } }, configurable: true
  }));
  const rows = page.locator('[data-contact="primary"], [data-contact="gmail"], [data-contact="qq"]');
  assert.equal(await rows.count(), 3);
  await navigate(page, "contact");
  for (const toggle of await rows.locator(".contact-toggle").all()) await toggle.click();
  await page.evaluate(() => scrollBy(0, 4));
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  assert.equal(await page.locator("#site-nav [aria-current]").getAttribute("href"), "#contact");
  for (const toggle of await rows.locator(".contact-toggle").all()) await toggle.click();
  for (const row of await rows.all()) {
    const value = row.locator(".contact-value");
    const toggle = row.locator(".contact-toggle");
    assert.equal(await value.textContent(), "");
    await row.locator(".contact-copy").click();
    assert.equal(await value.textContent(), "");
    await toggle.click();
    assert(await value.evaluate(el => {
      const text = el.textContent;
      if (!text || text !== window.copied) return false;
      return el.parentElement.dataset.contact === "qq" ? /^\d{5,12}$/.test(text) :
        el.querySelector("a")?.href === "mailto:" + text && text.includes("@");
    }));
    await toggle.click();
    assert.equal(await value.innerHTML(), "");
  }
  await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw Error("Denied"); }; });
  for (const row of await rows.all()) {
    await row.locator(".contact-copy").click();
    assert(await row.locator(".contact-value").evaluate(el =>
      el.textContent.length > 0 && getSelection().toString() === el.textContent));
    await row.locator(".contact-toggle").click();
  }
  assert.equal(await page.locator('a[href^="mailto:"]').count(), 0);
}

async function previews(page) {
  await navigate(page, "workbench");
  for (const id of ["screen-dialog", "tv-dialog"]) {
    const trigger = page.locator('[data-dialog="' + id + '"]');
    await trigger.evaluate(el => el.scrollIntoView({ block: "center" }));
    const top = await page.evaluate(() => scrollY);
    await trigger.click();
    assert(await page.locator("#" + id + "[open]").isVisible());
    await page.goBack();
    await page.waitForFunction(() => !document.body.style.overflow && !document.querySelector("dialog[open]"));
    assert.equal(new URL(page.url()).hash, "#workbench");
    assert.equal(await page.evaluate(() => scrollY), top);
    assert(await trigger.evaluate(el => document.activeElement === el));
    await page.goForward();
    await page.locator("#" + id + "[open]").waitFor();
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.body.style.overflow && !document.querySelector("dialog[open]"));
    assert(await trigger.evaluate(el => document.activeElement === el));
  }
}

async function interactions(page) {
  const more = page.locator(".anime-more");
  const posters = page.locator("#anime-posters > li");
  if (await posters.count() > 8) {
    await more.evaluate(el => el.scrollIntoView({block: "start"}));
    await more.click();
    assert(await posters.nth(8).locator("a").evaluate(el => {
      const box = el.getBoundingClientRect();
      return document.activeElement === el && box.top >= document.querySelector(".mast").offsetHeight &&
        box.bottom <= innerHeight + 1;
    }), "First new poster should be visible and focused");
    await more.click();
    assert.equal(await page.locator("#anime-posters li:visible").count(), 8);
  }
  await contacts(page);
  await page.locator(".mascot-toggle").click();
  await page.reload();
  assert(await page.locator(".mascot").isHidden());
  assert.equal(await page.locator(".mascot-wink").getAttribute("src"), null);
  await page.locator(".mascot-toggle").click();
  await page.locator(".mascot.wink-ready").waitFor();
  await page.locator(".mascot-button").click();
  assert(await page.locator(".mascot-bubble").textContent());
}

async function largeText(browser) {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  await page.route("**/*", serveLocal);
  const session = await page.context().newCDPSession(page);
  for (const [width, standard] of [[360,20], [320,24], [390,24], [901,24], [1440,24]]) {
    await session.send("Page.setFontSizes", { fontSizes: { standard } });
    await page.setViewportSize({ width, height: 800 });
    await page.goto(home);
    assert(await page.evaluate(() => {
      const rect = selector => document.querySelector(selector).getBoundingClientRect();
      const brand = rect(".brand span");
      const end = document.elementFromPoint(brand.right - 3, brand.top + brand.height / 2);
      return document.documentElement.scrollWidth <= innerWidth && !!end?.closest(".brand") &&
        rect(".bili-link").right <= innerWidth && [...document.querySelectorAll(".ch-album-copy")].every(el =>
          el.clientWidth >= 70 && el.scrollWidth <= el.clientWidth + 1);
    }), "Large text layout at " + width + "px / " + standard + "px");
  }
  await page.close();
  console.log("Large text OK");
}

async function main() {
  const browser = await chromium.launch({ executablePath });
  try {
    const errors = [];
    for (const [width, height] of [[320,568], [360,640], [390,844], [640,360], [768,1024], [901,800], [1366,768], [1920,1080]]) {
      const page = await browser.newPage({ viewport: { width, height }, reducedMotion: "reduce", hasTouch: width <= 768 });
      page.setDefaultTimeout(5000);
      await page.route("**/*", serveLocal);
      page.on("pageerror", e => errors.push(e.message));
      page.on("requestfailed", req => errors.push(req.url()));
      await page.goto(home);
      await page.locator(".mascot.wink-ready").waitFor();
      assert(await page.evaluate(() => {
        const rect = document.querySelector(".mascot-button").getBoundingClientRect();
        return document.documentElement.scrollWidth <= innerWidth &&
          ![...document.querySelectorAll("main a, main summary, main button:not(.mascot-button), footer button")].some(el => {
            const r = el.getBoundingClientRect();
            return r.width && r.left < rect.right && r.right > rect.left && r.top < rect.bottom && r.bottom > rect.top;
          });
      }), "Layout or mascot overlap at width " + width);
      if ([390,1366].includes(width)) {
        await page.screenshot({ path: "test-results/home-" + width + ".png" });
        await page.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
        const violations = await page.evaluate(async () => (await axe.run()).violations
          .map(rule => [rule.id, rule.nodes.map(n => n.target)]));
        assert.deepEqual(violations, []);
      }
      for (const id of ["showcase", "workbench", "journal", "contact"]) await navigate(page, id);
      await page.goBack();
      await page.waitForFunction(() => document.querySelector("#site-nav [aria-current]")?.hash === "#journal");
      if (width === 1920) {
        await page.evaluate(() => scrollBy(0, -550));
        await page.waitForFunction(() => document.querySelector("#site-nav [aria-current]")?.hash !== "#journal");
        await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
        await page.waitForFunction(() => document.querySelector("#site-nav [aria-current]")?.hash === "#contact");
        await navigate(page, "journal");
      }
      if ([390,640,1366].includes(width)) await previews(page);
      if ([390,1366].includes(width)) {
        await navigate(page, "contact");
        await page.screenshot({ path: "test-results/contact-" + width + ".png" });
        await interactions(page);
      }
      await page.close();
      console.log(width + " × " + height + " OK");
    }
    await largeText(browser);
    assert.deepEqual(errors, []);
    const plain = await browser.newPage({ javaScriptEnabled: false });
    await plain.goto(pathToFileURL(resolve(__dirname, "../index.html")).href);
    assert.equal(await plain.locator("#anime-posters li[hidden], a[href^='mailto:']").count(), 0);
    assert(await plain.locator(".contact-list").isHidden());
    assert(await plain.locator(".contact-social a").first().isVisible());
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
