const assert = require("node:assert/strict");
const { existsSync, readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright-core");

const home = "https://local.test/chaly27-site/";
const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const executablePath = process.env.BROWSER_PATH || (existsSync(edge) ? edge : undefined);

// Keep real values out of browser errors, assertion diffs, and CI artifacts.
const fixtures = { primary: "first@example.invalid", gmail: "second@example.invalid", qq: "00000000" };
const contactSource = readFileSync(resolve(__dirname, "../contact.js"), "utf8");
const contactScript = contactSource.replace(/const contacts = \{[^}]*\};/, () => {
  const encoded = Object.fromEntries(Object.entries(fixtures).map(([key, value]) =>
    [key, Buffer.from(value).toString("base64")]));
  return "const contacts = " + JSON.stringify(encoded) + ";";
});
assert(contactScript !== contactSource, "Could not substitute contact test fixtures");

// Serve the checkout under the same subpath as Pages, without live network access.
async function serveLocal(route) {
  const url = route.request().url();
  if (!url.startsWith(home)) return route.abort();
  const file = new URL(url).pathname.slice(new URL(home).pathname.length) || "index.html";
  if (file === "contact.js") return route.fulfill({ contentType: "text/javascript", body: contactScript });
  if (!/^[\w/-]+\.(html|js|css|webp|png|jpe?g|avif|xml)$/i.test(file)) return route.abort();
  await route.fulfill({ path: resolve(__dirname, "..", file) });
}

async function assertContactsHidden(page) {
  assert(await page.evaluate(() => {
    const values = document.querySelectorAll(".contact-value");
    return values.length === 3 && [...values].every(el => el.hidden && !el.hasChildNodes()) &&
      !document.querySelector('a[href^="mailto:"], .contact-toggle[aria-expanded="true"]');
  }), "Screenshot blocked because contacts are not fully hidden");
}

async function safeScreenshot(page, path) {
  await assertContactsHidden(page);
  await page.screenshot({ path, style: '.contact-value, a[href^="mailto:"] {visibility:hidden !important}' });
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
  await assertContactsHidden(page);
  for (const toggle of await rows.locator(".contact-toggle").all()) await toggle.click();
  await assert.rejects(assertContactsHidden(page), /Screenshot blocked/);
  await page.evaluate(() => scrollBy(0, 4));
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  assert.equal(await page.locator("#site-nav [aria-current]").getAttribute("href"), "#contact");
  for (const toggle of await rows.locator(".contact-toggle").all()) await toggle.click();
  for (const row of await rows.all()) {
    const value = row.locator(".contact-value");
    const toggle = row.locator(".contact-toggle");
    assert(await value.evaluate(el => el.hidden && !el.hasChildNodes()), "Contact should be hidden");
    await row.locator(".contact-copy").click();
    assert(await value.evaluate(el => el.hidden && !el.hasChildNodes()), "Copy exposed a contact");
    await toggle.click();
    assert(await value.evaluate((el, expected) => {
      const text = el.textContent;
      if (text !== expected[el.parentElement.dataset.contact] || text !== window.copied) return false;
      return el.parentElement.dataset.contact === "qq" ? /^\d{5,12}$/.test(text) :
        el.querySelector("a")?.href === "mailto:" + text && text.includes("@");
    }, fixtures), "Revealed contact and clipboard do not match");
    await toggle.click();
    assert(await value.evaluate(el => el.hidden && !el.hasChildNodes()), "Contact did not clear");
  }
  await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw Error("Denied"); }; });
  for (const row of await rows.all()) {
    await row.locator(".contact-copy").click();
    assert(await row.locator(".contact-value").evaluate(el =>
      el.textContent.length > 0 && getSelection().toString() === el.textContent));
    await row.locator(".contact-toggle").click();
  }
  await assertContactsHidden(page);
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => new Promise((_, reject) => { window.failCopy = reject; });
    document.querySelector(".contact-copy").click();
    document.querySelector(".contact-toggle").click();
    window.dispatchEvent(new Event("pagehide"));
    window.failCopy(new Error("Denied after leaving"));
  });
  await assertContactsHidden(page);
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
    await trigger.click();
    const dialog = page.locator("#" + id + "[open]");
    await dialog.locator("img").evaluate(img => img.decode());
    assert(await dialog.evaluate(el => {
      el.scrollTop = el.scrollHeight;
      const close = el.querySelector("[data-close]");
      const r = close.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      return r.top >= box.top && r.bottom <= box.bottom &&
        close.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
    }), "Close control should stay usable at the bottom of " + id);
    await dialog.locator("[data-close]").click();
    await page.waitForFunction(() => !document.body.style.overflow && !document.querySelector("dialog[open]"));
    assert(await trigger.evaluate(el => document.activeElement === el));
  }
}

async function animeList(page) {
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
}

async function bubbleOverContact(page) {
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  const button = page.locator(".mascot-button");
  await button.click();
  // Aim directly at the underlying control. Locator.click() would wait for the bubble to disappear.
  const point = await page.evaluate(() => {
    const control = document.querySelector('[data-contact="qq"] .contact-toggle');
    const r = control.getBoundingClientRect();
    const bubble = document.querySelector(".mascot-message").getBoundingClientRect();
    const x = (Math.max(r.left, bubble.left) + Math.min(r.right, bubble.right)) / 2;
    const y = (Math.max(r.top, bubble.top) + Math.min(r.bottom, bubble.bottom)) / 2;
    return r.left < x && x < r.right && r.top < y && y < r.bottom &&
      document.elementFromPoint(x, y)?.closest(".mascot-message") ? { x, y } : null;
  });
  assert(point, "The reply should shield the contact under it");
  await page.touchscreen.tap(point.x, point.y);
  await assertContactsHidden(page);
  assert(await page.evaluate(({ x, y }) =>
    !!document.elementFromPoint(x, y)?.closest(".contact-toggle"), point), "Dismissed reply blocked the control");
  await button.tap();
  assert(await page.locator(".mascot-hint").isVisible(), "Keep showing the drag hint at the default position");
  await page.locator(".mascot-hint").tap();
}

async function moveMascot(page, touch) {
  const button = page.locator(".mascot-button");
  const bubble = page.locator(".mascot-bubble");
  const viewport = page.viewportSize();
  const initial = await button.boundingBox();
  const x = initial.x + initial.width / 2;
  const y = initial.y + initial.height / 2;
  await page.evaluate(() => scrollBy(0, 120));
  assert.deepEqual(await button.boundingBox(), initial, "Default position should stay fixed on scroll");
  await page.evaluate(() => scrollTo(0, 0));
  if (touch) await button.tap();
  else await button.click();
  assert(await page.locator(".mascot-hint").isVisible());
  assert(await page.locator(".mascot-reset").isHidden());
  if (touch) {
    // Browser-generated touch input exercises pointer capture and native scrolling.
    const session = await page.context().newCDPSession(page);
    const send = (type, ...touchPoints) => session.send("Input.dispatchTouchEvent", { type, touchPoints });
    await send("touchStart", { x, y });
    await send("touchCancel");
    await send("touchStart", { x, y });
    await send("touchMove", { x: 180, y: 500 });
    await send("touchMove", { x: 1, y: 1 });
    await send("touchEnd");
    await session.detach();
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(1, 1, { steps: 5 });
    await page.mouse.up();
  }
  const moved = await button.boundingBox();
  assert(moved.x < 60 && Math.abs(moved.y - initial.y) > 100, "Drag should move the mascot to the edge");
  assert.equal(await page.evaluate(() => scrollY), 0);
  assert.equal(await bubble.textContent(), "", "Dragging should dismiss the previous reply without triggering another");
  if (touch) {
    const session = await page.context().newCDPSession(page);
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 120, y: 620 }] });
    await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 120, y: 480 }] });
    await session.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
    await session.detach();
    await page.waitForFunction(() => scrollY > 0);
  }
  await page.evaluate(() => scrollTo(0, 120));
  assert.deepEqual(await button.boundingBox(), moved, "Dragged mascot should stay in the viewport");
  if (touch) await button.tap();
  else await button.click();
  assert(await bubble.textContent());
  assert(await bubble.evaluate(el => {
    const r = el.parentElement.getBoundingClientRect();
    return r.left >= 0 && r.right <= innerWidth && r.top >= document.querySelector(".mast").offsetHeight && r.bottom <= innerHeight;
  }), "Reply should fit at the edge");
  const reset = page.locator(".mascot-reset");
  if (touch) await reset.tap();
  else await reset.click();
  assert.deepEqual(await button.boundingBox(), initial, "Reset should restore the bottom-right position");
  assert.equal(await page.evaluate(() => scrollY), 120);
  await button.press("ArrowUp");
  await page.setViewportSize({ width: 640, height: 360 });
  await page.waitForFunction(() => {
    const r = document.querySelector(".mascot-button").getBoundingClientRect();
    return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight;
  });
  await page.setViewportSize(viewport);
  await page.evaluate(() => scrollTo(0, 0));
  await button.press("Home");
  assert.deepEqual(await button.boundingBox(), initial);
  await button.press("ArrowLeft");
  assert((await button.boundingBox()).x < initial.x);
  await button.press("Enter");
  assert(await reset.isVisible(), "Keyboard activation should open the reply");
  await page.evaluate(() => localStorage.setItem("chaly27-site:mascot-hidden", "1"));
  await page.reload();
  await page.locator(".mascot.wink-ready").waitFor();
  assert.deepEqual(await button.boundingBox(), initial, "Reload should ignore the legacy hidden preference");
  assert.equal(await page.locator(".mascot-toggle").count(), 0);
}

async function readingPosition(browser) {
  const portrait = { width: 390, height: 844 };
  const landscape = { width: 844, height: 390 };
  const page = await browser.newPage({ viewport: portrait, isMobile: true, hasTouch: true });
  page.setDefaultTimeout(7000);
  await page.route("**/*", serveLocal);
  const atSection = id => page.waitForFunction(id => {
    const el = document.getElementById(id);
    const root = document.documentElement;
    const inset = parseFloat(getComputedStyle(root).scrollPaddingTop);
    const top = el.getBoundingClientRect().top;
    const bottom = scrollY + innerHeight >= root.scrollHeight - 2;
    return location.hash === "#" + id && document.querySelector("#site-nav [aria-current]")?.hash === location.hash &&
      top < innerHeight && (id === "home" ? scrollY === 0 : Math.abs(top - inset) < 2 || bottom);
  }, id);
  for (const id of ["home", "showcase", "workbench", "music", "interests", "journal", "contact"]) {
    await page.goto(home + "?entry=" + id + "#" + id);
    await atSection(id);
  }
  // Leave normal smooth scrolling enabled. Rotate only after reaching the target.
  for (const id of ["workbench", "contact", "music", "journal"]) {
    await page.locator(".menu-toggle").tap();
    await page.locator('#site-nav a[href="#' + id + '"]').tap();
    await atSection(id);
    await page.setViewportSize(page.viewportSize().width === portrait.width ? landscape : portrait);
    await atSection(id);
  }
  // The hash still says journal after manually scrolling into the middle of the list.
  await page.evaluate(() => {
    const list = document.querySelector("#interests").getBoundingClientRect();
    scrollTo({ top: scrollY + list.top + list.height / 2, behavior: "instant" });
  });
  await page.waitForFunction(() => document.querySelector("#site-nav [aria-current]")?.hash === "#interests");
  await page.setViewportSize(landscape);
  await page.waitForFunction(() => {
    const list = document.querySelector("#interests").getBoundingClientRect();
    return innerWidth > innerHeight && list.top < 0 && list.bottom > innerHeight / 2;
  });
  const trigger = page.locator('[data-dialog="screen-dialog"]');
  await trigger.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
  await trigger.tap();
  await page.locator("#screen-dialog[open]").waitFor();
  await page.setViewportSize(portrait);
  await page.goBack();
  await page.waitForFunction(() => {
    const rect = document.querySelector(".work-preview").getBoundingClientRect();
    return !document.body.style.overflow && !document.querySelector("dialog[open]") &&
      rect.top >= document.querySelector(".mast").offsetHeight && rect.bottom <= innerHeight;
  });
  await page.close();
  console.log("Deep links, smooth scrolling and orientation changes OK");
}

async function largeText(browser) {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  await page.route("**/*", serveLocal);
  const session = await page.context().newCDPSession(page);
  for (const [width, standard] of [[360,20], [320,24], [390,24], [320,32], [360,32], [390,32], [901,24], [1440,24]]) {
    await session.send("Page.setFontSizes", { fontSizes: { standard } });
    await page.setViewportSize({ width, height: 800 });
    await page.goto(home);
    await page.evaluate(() => {
      if (document.querySelector(".anime-more[aria-expanded=false]")) document.querySelector(".anime-more").click();
      for (const toggle of document.querySelectorAll(".contact-toggle")) toggle.click();
    });
    assert(await page.evaluate(() => {
      const rect = selector => document.querySelector(selector).getBoundingClientRect();
      const brand = rect(".brand span");
      const end = document.elementFromPoint(brand.right - 3, brand.top + brand.height / 2);
      return document.documentElement.scrollWidth <= innerWidth && !!end?.closest(".brand") &&
        rect(".bili-link").right <= innerWidth && rect(".contact-copy").right <= innerWidth &&
        [...document.querySelectorAll(".interests-games a,.interests-posters a,.interests-clips a")].every(el =>
          el.scrollWidth <= el.clientWidth + 1) && [...document.querySelectorAll(".ch-album-copy")].every(el =>
          el.clientWidth >= 70 && el.scrollWidth <= el.clientWidth + 1);
    }), "Large text layout at " + width + "px / " + standard + "px");
  }
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto(home);
  await animeList(page);
  await previews(page);
  await page.setViewportSize({ width: 568, height: 320 });
  const button = page.locator(".mascot-button");
  await button.press("ArrowUp");
  await button.press("Enter");
  assert(await page.locator(".mascot-message").evaluate(el => {
    const r = el.getBoundingClientRect();
    return r.top >= document.querySelector(".mast").offsetHeight && r.bottom <= innerHeight &&
      r.left >= 0 && r.right <= innerWidth;
  }), "Mascot controls should fit in landscape with large text");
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
        const mobile = matchMedia("(max-width: 56.25em)").matches;
        return document.documentElement.scrollWidth <= innerWidth &&
          innerWidth - rect.right >= 0 && innerWidth - rect.right < 20 &&
          innerHeight - rect.bottom >= 0 && innerHeight - rect.bottom < 24 &&
          ![...document.querySelectorAll("main a, main summary, main button:not(.mascot-button), footer button")].some(el => {
            const r = el.getBoundingClientRect();
            // On small screens the floating mascot may overlap a card edge. Keep its action reachable.
            if (mobile) return r.width && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest(".mascot");
            return r.width && r.left < rect.right && r.right > rect.left && r.top < rect.bottom && r.bottom > rect.top;
          });
      }), "Layout or mascot overlap at width " + width);
      if ([390,1366].includes(width)) {
        await safeScreenshot(page, "test-results/home-" + width + ".png");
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
        await safeScreenshot(page, "test-results/contact-" + width + ".png");
        await animeList(page);
        await contacts(page);
        if (width === 390) await bubbleOverContact(page);
        await page.evaluate(() => scrollTo(0, 0));
        await moveMascot(page, width === 390);
      }
      await page.close();
      console.log(width + " × " + height + " OK");
    }
    await largeText(browser);
    await readingPosition(browser);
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
