const assert = require("node:assert/strict");
const { existsSync, readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright-core");
const { checkImageControls, checkImageRetry } = require("./preview-tests.cjs");

const home = "https://local.test/chaly27-site/";
const siteRoot = process.env.SITE_ROOT || resolve(__dirname, "..");
const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const executablePath = process.env.BROWSER_PATH || (existsSync(edge) ? edge : undefined);

// Keep real values out of browser errors, assertion diffs, and CI artifacts.
const fixtures = { primary: "first@example.invalid", gmail: "second@example.invalid", qq: "00000000" };
const contactSource = readFileSync(resolve(siteRoot, "contact.js"), "utf8");
const contactScript = contactSource.replace(/const contacts = \{[^}]*\};/, () => {
  const encoded = Object.fromEntries(Object.entries(fixtures).map(([key, value]) =>
    [key, Buffer.from(value).toString("base64")]));
  return "const contacts = " + JSON.stringify(encoded) + ";";
});
assert(contactScript !== contactSource, "Could not substitute contact test fixtures");

// Serve the selected site under the same subpath as Pages, without live network access.
async function serveLocal(route) {
  const url = route.request().url();
  if (!url.startsWith(home)) return route.abort();
  const file = new URL(url).pathname.slice(new URL(home).pathname.length) || "index.html";
  if (file === "nested/missing") {
    return route.fulfill({ status: 404, path: resolve(siteRoot, "404.html") });
  }
  if (file === "contact.js") return route.fulfill({ contentType: "text/javascript", body: contactScript });
  if (!/^[\w/-]+\.(html|js|css|webp|png|jpe?g|avif|ico|xml)$/i.test(file)) return route.abort();
  await route.fulfill({ path: resolve(siteRoot, file) });
}

async function assertContactsHidden(page) {
  assert(await page.evaluate(() => {
    const values = document.querySelectorAll(".contact-value");
    return values.length === 3 && [...values].every(el => el.hidden && !el.hasChildNodes()) &&
      !document.querySelector('a[href^="mailto:"], .contact-toggle[aria-expanded="true"]');
  }), "Screenshot blocked because contacts are not fully hidden");
}

const mask = '.contact-value, a[href^="mailto:"] {visibility:hidden !important}';
async function safeScreenshot(page, path) {
  await assertContactsHidden(page);
  await page.screenshot({ path, style: mask });
}

async function checkAccessibility(page) {
  await page.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
  const violations = await page.evaluate(async () => (await axe.run()).violations
    .map(rule => [rule.id, rule.nodes.map(n => n.target)]));
  assert.deepEqual(violations, []);
}

// Automated contrast checks often skip text over an illustration. Sample the
// composited background under the actual text runs, without saving the crop.
async function heroContrast(page) {
  await assertContactsHidden(page);
  await page.locator(".hero-art").evaluate(img => img.decode());
  const clip = await page.locator(".hero-copy").boundingBox();
  const png = await page.screenshot({ clip, scale: "css", style: mask + ".hero-copy {visibility:hidden !important}" });
  const ratios = await page.evaluate(async data => {
    const img = new Image();
    img.src = "data:image/png;base64," + data;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0);
    const pixels = ctx.getImageData(0, 0, img.width, img.height).data;
    const root = document.querySelector(".hero-copy").getBoundingClientRect();
    const channel = v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
    const lum = (r, g, b) => .2126 * channel(r / 255) + .7152 * channel(g / 255) + .0722 * channel(b / 255);
    return [".signature", "h1", ".hero-intro"].map(selector => {
      const el = document.querySelector(".hero-copy " + selector);
      const ink = lum(...getComputedStyle(el).color.match(/[0-9]+/g).map(Number));
      let minimum = Infinity;
      const nodes = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let text = nodes.nextNode(); text; text = nodes.nextNode()) {
        const range = document.createRange();
        range.selectNodeContents(text);
        for (const rect of range.getClientRects()) {
          for (let y = Math.ceil(rect.top - root.top); y < rect.bottom - root.top; y++) {
            for (let x = Math.ceil(rect.left - root.left); x < rect.right - root.left; x++) {
              const i = (y * img.width + x) * 4;
              const bg = lum(pixels[i], pixels[i + 1], pixels[i + 2]);
              minimum = Math.min(minimum, (Math.max(ink, bg) + .05) / (Math.min(ink, bg) + .05));
            }
          }
        }
      }
      return [selector, minimum];
    });
  }, png.toString("base64"));
  for (const [selector, ratio] of ratios) {
    assert(Number.isFinite(ratio) && ratio >= (selector === "h1" ? 3 : 4.5),
      selector + " contrast at " + page.viewportSize().width + "px was " + ratio);
  }
  return ratios;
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

async function previews(page, gestures = false) {
  await navigate(page, "workbench");
  for (const id of ["screen-dialog", "tv-dialog"]) {
    const trigger = page.locator('[data-dialog="' + id + '"]');
    await trigger.evaluate(el => el.scrollIntoView({ block: "center" }));
    const top = await page.evaluate(() => scrollY);
    await trigger.click();
    assert(await page.locator("#" + id + "[open]").isVisible());
    if (gestures) await checkImageControls(page, id, trigger);
    await page.goBack();
    await page.waitForFunction(() => !document.body.style.overflow && !document.querySelector("dialog[open]"));
    assert.equal(new URL(page.url()).hash, "#workbench");
    assert.equal(await page.evaluate(() => scrollY), top);
    assert(await trigger.evaluate(el => document.activeElement === el));
    await page.goForward();
    await page.locator("#" + id + "[open]").waitFor();
    assert.equal(await page.locator("#" + id + ' [data-zoom="reset"]').textContent(), "100%");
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

async function automaticReplies(browser, touch) {
  const viewport = touch ? { width: 390, height: 844 } : { width: 1366, height: 768 };
  const page = await browser.newPage({ viewport, isMobile: touch, hasTouch: touch, reducedMotion: "reduce" });
  page.setDefaultTimeout(5000);
  await page.route("**/*", serveLocal);
  const start = Date.now();
  await page.clock.install({ time: new Date(start) });
  await page.clock.pauseAt(new Date(start + 60000));
  await page.goto(home);
  const bubble = page.locator(".mascot-bubble");
  const readAfter = async ms => {
    await page.clock.runFor(ms);
    return bubble.textContent();
  };
  // The page clock also pauses window.requestAnimationFrame. Playwright's raf
  // polling follows real frames so late scroll events can reset the greeting timer.
  const waitForStableSection = id => page.waitForFunction(state => {
    const { top, height } = document.getElementById(state.id).getBoundingClientRect();
    if (state.y === scrollY && state.top === top && state.height === height) {
      return ++state.stableFrames >= 2;
    }
    Object.assign(state, { y: scrollY, top, height, stableFrames: 0 });
    return false;
  }, { id }, { polling: "raf" });
  const jump = async id => {
    await page.evaluate(id => new Promise(resolve => {
      if (location.hash === "#" + id) return resolve();
      window.addEventListener("hashchange", () => resolve(), { once: true });
      location.hash = id;
    }), id);
    await waitForStableSection(id);
  };
  const scrollToSection = async id => {
    await page.evaluate(id => document.getElementById(id).scrollIntoView({ behavior: "instant" }), id);
    await waitForStableSection(id);
  };
  const greet = async (id, pattern) => {
    await jump(id);
    assert.equal(await readAfter(1750), "", "No early greeting for " + id);
    assert.match(await readAfter(550), pattern);
    assert(await bubble.evaluate(el => {
      const box = el.getBoundingClientRect();
      const parent = el.parentElement.getBoundingClientRect();
      return el.parentElement.classList.contains("is-automatic") && box.height > 0 &&
        box.top >= parent.top && box.bottom <= parent.bottom && parent.left >= 0 &&
        parent.right <= innerWidth && parent.bottom <= innerHeight;
    }), "Keep the greeting within its bubble");
  };
  assert.equal(await readAfter(1850), "");
  assert.match(await readAfter(250), /路过|我系茶理|直达|樱花|小站|板块/);
  assert.equal(await readAfter(4600), "", "Greeting should time out");
  await jump("showcase");
  assert.equal(await readAfter(1200), "");
  await greet("music", /成都|钢琴|Python|试听|圆盘|便携版/);
  // Scroll without changing the hash. A skipped topic remains eligible.
  await scrollToSection("showcase");
  assert.equal(await readAfter(1000), "");
  assert.match(await readAfter(1200), /车顶|68|纯白 AK|展柜|琴里/);
  await scrollToSection("music");
  assert.equal(await readAfter(2500), "", "Do not repeat a greeting on return");
  const button = page.locator(".mascot-button");
  if (touch) await button.tap();
  else await button.click();
  assert((await bubble.textContent()).trim().length > 0, "Manual click should show a reply");
  assert(await page.locator(".mascot-hint").isVisible());
  await bubble.click();
  await greet("workbench", /薄荷|断了网|薄荷猫|大模型|原文出处|版本时间线|《异环》桌面|资料库/);
  await greet("tv", /小电视|香草|702|27 列/);
  await greet("games-title", /求生|小水怪|《异环》|游戏库|FPS|生化危机/);
  await greet("clips-title", /摸鱼|喵喵卫士|安魂曲|皮善家|影之诗/);
  await greet("anime-title", /海王星|约战|老番|碧蓝之海|JOJO|索菲|慎重勇者/);
  await greet("journal", /茶茶|2018|二西莫夫|入宅作/);
  await greet("contact", /找我|复制|主页/);
  await assertContactsHidden(page);
  assert(await page.evaluate(() => [...document.querySelectorAll(".contact-list button")].every(btn => {
    const r = btn.getBoundingClientRect();
    return btn.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
  })), "Leave contact controls reachable");
  if (touch) {
    // Exercise the overlapping layout before contact.js has created its buttons.
    await page.locator(".contact-list").evaluate(list => {
      list.querySelectorAll("button").forEach(button => button.remove());
      list.style.cssText = "position:fixed; inset:0";
      positionReply();
    });
    await page.goto(home + "?menu");
    const menu = page.locator(".menu-toggle");
    await menu.tap();
    assert.equal(await readAfter(2400), "", "Do not interrupt the open menu");
    await menu.tap();
    assert.match(await readAfter(2300), /路过|我系茶理|直达|樱花|小站|板块/);
    await bubble.tap();
    await jump("music");
    await button.tap();
    assert((await bubble.textContent()).trim().length > 0, "Manual tap should show a reply");
    await bubble.tap();
    assert.equal(await readAfter(2400), "", "An early tap should replace the automatic greeting");
    const session = await page.context().newCDPSession(page);
    for (const [width, height, standard] of [[568, 320, 16], [320, 568, 24], [390, 844, 32]]) {
      await session.send("Page.setFontSizes", { fontSizes: { standard } });
      await page.setViewportSize({ width, height });
      await page.goto(home + "?width=" + width);
      await jump("contact");
      assert.match(await readAfter(2300), /找我/);
      await assertContactsHidden(page);
      assert(await page.evaluate(() => {
        const boxes = [".mascot-button", ".mascot-message"].map(s => document.querySelector(s).getBoundingClientRect());
        const buttons = [...document.querySelectorAll(".contact-list button")].map(el => el.getBoundingClientRect());
        return boxes.every(box => box.left >= 0 && box.right <= innerWidth &&
          box.top >= document.querySelector(".mast").offsetHeight && box.bottom <= innerHeight &&
          buttons.every(r => box.bottom <= r.top || box.top >= r.bottom || box.right <= r.left || box.left >= r.right));
      }), "Keep both mascot and greeting clear of contact buttons at " + width);
    }
  }
  await page.close();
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

async function readingCards(browser) {
  const page = await browser.newPage({ isMobile: true, hasTouch: true, reducedMotion: "reduce" });
  page.setDefaultTimeout(5000);
  await page.route("**/*", serveLocal);
  const settle = () => page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const atReadingLine = selector => page.waitForFunction(selector => {
    const { top } = document.querySelector(selector).getBoundingClientRect();
    const inset = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop);
    return Math.abs(top - inset) <= 2 &&
      document.querySelector("#site-nav [aria-current]")?.hash === "#interests";
  }, selector);
  for (const [width, height] of [[430, 932], [440, 956]]) {
    await page.setViewportSize({ width, height });
    // Leave an unrelated hash behind, then scroll manually to a card.
    await page.goto(home + "?width=" + width + "#journal");
    const items = [[".interests-games li:nth-child(5)"], [".interests-clips li:nth-child(2)"],
      ["#anime-title"], ["#anime-posters li:first-child"]];
    if (await page.locator(".anime-more").isVisible()) {
      // Posters 7 and 9 share a portrait row. Move away and back so this
      // actually scrolls, while keyboard focus remains on the ninth poster.
      items.push(["#anime-posters li:nth-child(9)", true], ["#anime-posters li:first-child"],
        ["#anime-posters li:nth-child(7)"]);
    }
    for (const [selector, expand] of items) {
      if (expand) await page.locator(".anime-more").tap();
      else await page.locator(selector).evaluate(item => item.scrollIntoView({ block: "start" }));
      await settle();
      if (!expand) await atReadingLine(selector);
      for (const viewport of [{ width: height, height: width }, { width, height }]) {
        await page.setViewportSize(viewport);
        await settle();
        await atReadingLine(selector);
      }
    }
  }
  await page.close();
  console.log("Cards stay in view across one- and two-column layouts OK");
}

async function shortcuts(page) {
  assert(await page.evaluate(() => {
    const links = [...document.querySelectorAll("#site-nav a")].slice(1);
    const actions = [...document.querySelectorAll(".hero-action")];
    return links.length === actions.length && links.every((a, i) => actions[i].hash === a.hash) &&
      document.querySelectorAll('a[href="#journal"]').length === 2 &&
      [...document.querySelectorAll('a[href="#journal"], #journal-title')].every(x => x.textContent.trim() === "以前的茶茶") &&
      document.querySelector(".work-project").href === document.querySelector(".screen-dialog > a").href;
  }));
  const button = page.locator(".mascot-button");
  const bubble = page.locator(".mascot-bubble");
  for (const id of [
    "workbench", "tv", "music", "games-title", "clips-title", "anime-title", "journal", "contact"
  ]) {
    if (id.endsWith("-title")) {
      await navigate(page, "interests");
      await page.locator('.interests-nav a[href="#' + id + '"]').click();
      await page.waitForFunction(id => document.activeElement.id === id &&
        document.querySelector("#site-nav [aria-current]")?.hash === "#interests", id);
    } else if (id === "tv") {
      await page.goto(home + "#tv");
    } else {
      await navigate(page, id);
    }
    await page.waitForFunction(id => {
      const target = document.getElementById(id).getBoundingClientRect();
      return target.top >= document.querySelector(".mast").offsetHeight - 1 && target.top < innerHeight;
    }, id);
    assert.equal(await bubble.textContent(), "", "Do not greet before the visitor settles on a section");
    await button.click();
    assert((await bubble.textContent()).trim().length > 0, "Manual click should speak a reply on " + id);
    assert(await page.locator(".mascot-hint").isVisible());
    await bubble.click();
  }
  // Clicking repeatedly from #home should draw from the global pool without immediate repeats.
  await navigate(page, "home");
  const seen = new Set();
  let previous = "";
  for (let i = 0; i < 12; i++) {
    await button.click();
    const text = (await bubble.textContent()).trim();
    assert(text.length > 0 && text !== previous, "Manual clicks should not immediately repeat");
    previous = text;
    seen.add(text);
    await bubble.click();
  }
  assert(seen.size >= 8, "Global click pool should vary across clicks");
  assert([...seen].some(text => !/路过|我系茶理|直达|樱花|小站|板块/.test(text)),
    "Manual clicks on #home should include lines from other sections");
}

async function checkLayout(page) {
  const result = await page.evaluate(() => {
    const header = [...document.querySelectorAll(".brand, .bili-link, .theme-toggle, .menu-toggle, #site-nav a")]
      .filter(el => el.offsetWidth);
    const boxes = header.map(el => el.getBoundingClientRect()).sort((a, b) => a.left - b.left);
    const targets = document.querySelectorAll(
      ".mast-inner, .brand, .ch-tool-card, .ch-tool-link, .ch-demo, .ch-demo button, .demo-bar, " +
      ".demo-steps, .demo-steps li, .demo-panel, .demo-keys, .demo-guitar, .demo-cue");
    return {
      size: [innerWidth, getComputedStyle(document.documentElement).fontSize, document.documentElement.dataset.theme],
      overflow: document.documentElement.scrollWidth - innerWidth,
      headerFits: boxes.every((box, i) => box.left >= 0 && box.right <= innerWidth &&
        (!i || boxes[i - 1].right <= box.left + .5)) &&
        header.every(el => {
          const r = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
        }),
      clipped: [...targets].filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className || el.id)
    };
  });
  assert.equal(result.overflow, 0, "Page overflow at " + result.size);
  assert(result.headerFits, "Overlapping or unreachable mast controls at " + result.size);
  assert.deepEqual(result.clipped, [], "Clipped controls at " + result.size);
}

async function checkTheme(page, theme, saved) {
  const dark = theme === "dark";
  assert.deepEqual(await page.evaluate(() => ({
    theme: document.documentElement.dataset.theme,
    color: document.querySelector('meta[name="theme-color"]').content,
    pressed: document.querySelector(".theme-toggle").getAttribute("aria-pressed"),
    icon: document.querySelector(".theme-toggle use").getAttribute("href"),
    saved: localStorage.getItem("chaly27-theme")
  })), { theme, color: dark ? "#0e1422" : "#fbf8f6", pressed: String(dark), icon: dark ? "#i-sun" : "#i-moon", saved });
  await checkLayout(page);
}

async function themes(browser) {
  const errors = [];
  for (const [width, height] of [[320,568], [390,844], [1366,768], [1920,1080]]) {
    const page = await browser.newPage({ viewport: { width, height }, colorScheme: "dark", reducedMotion: "reduce" });
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", serveLocal);
    // This event fires before deferred site.js. Check the head script independently.
    await page.addInitScript(() => document.addEventListener("readystatechange", () => {
      if (document.readyState === "interactive") window.earlyTheme = document.documentElement.dataset.theme;
    }));
    await page.goto(home);
    const button = page.locator(".theme-toggle");
    assert(await button.isVisible());
    await checkTheme(page, "light", null);
    await button.click();
    await checkTheme(page, "dark", "dark");
    await page.reload();
    assert.equal(await page.evaluate(() => window.earlyTheme), "dark");
    await checkTheme(page, "dark", "dark");
    await page.mouse.move(0, 0);
    if ([390,1366].includes(width)) await safeScreenshot(page, "test-results/home-dark-" + width + ".png");
    await checkAccessibility(page);
    await button.click();
    await checkTheme(page, "light", "light");
    await page.reload();
    assert.equal(await page.evaluate(() => window.earlyTheme), "light");
    await checkTheme(page, "light", "light");
    await page.close();
  }

  const page = await browser.newPage({ viewport: { width: 320, height: 568 }, reducedMotion: "reduce" });
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", serveLocal);
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", { get() { throw new DOMException("Storage blocked", "SecurityError"); } });
    window.AudioContext = window.webkitAudioContext = undefined;
  });
  await page.goto(home);
  await page.locator(".theme-toggle").click();
  assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
  await navigate(page, "music");
  await page.locator(".ch-score-note summary").click();
  assert(await page.locator(".demo-sound").isHidden());
  await page.locator(".demo-step").click();
  assert.equal(await page.locator(".demo-keys .is-active").textContent(), "A");
  await checkLayout(page);
  await page.goto(home + "404.html");
  await checkNotFoundTheme(page, "light");
  await page.close();
  assert.deepEqual(errors, []);
  console.log("Light default, theme persistence, dark accessibility and restricted browser settings OK");
}

async function pendingAudio(browser) {
  const page = await browser.newPage();
  await page.route("**/*", serveLocal);
  await page.addInitScript(() => {
    window.resumeCalls = 0;
    window.AudioContext = class {
      state = "suspended";
      resume() {
        window.resumeCalls++;
        return new Promise((resolve, reject) => {
          window.finishResume = ok => {
            if (!ok) return reject(new Error("Resume blocked"));
            this.state = "running";
            resolve();
          };
        });
      }
    };
  });
  await page.goto(home);
  const sound = page.locator(".demo-sound");
  const burst = (clicks, ok) => sound.evaluate(async (button, { clicks, ok }) => {
    for (let i = 0; i < clicks; i++) button.click();
    window.finishResume(ok);
    await Promise.resolve();
    return [window.resumeCalls, button.hidden, button.getAttribute("aria-pressed"), button.querySelector("span").textContent];
  }, { clicks, ok });
  assert.deepEqual(await burst(2, false), [1, false, "false", "静音"]);
  assert.deepEqual(await burst(2, true), [2, false, "false", "静音"]);
  await page.reload();
  assert.deepEqual(await burst(3, true), [1, false, "true", "发声"]);
  await page.close();
}

async function musicDemo(browser) {
  await pendingAudio(browser);
  const errors = [];
  for (const [width, height] of [[390,844], [1366,768]]) {
    const mobile = width === 390;
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: mobile, reducedMotion: "reduce" });
    page.setDefaultTimeout(7000);
    page.on("pageerror", error => errors.push(error.message));
    page.on("requestfailed", request => errors.push(request.url()));
    await page.route("**/*", serveLocal);
    await page.addInitScript(() => {
      window.oscillators = 0;
      window.AudioContext = class extends AudioContext {
        createOscillator() {
          window.oscillators++;
          return super.createOscillator();
        }
      };
    });
    await page.goto(home + "#music");
    if (!mobile) await page.locator(".theme-toggle").click();
    const summary = page.locator(".ch-score-note summary");
    const play = page.locator(".demo-play");
    const step = page.locator(".demo-step");
    const sound = page.locator(".demo-sound");
    const piano = page.locator("#piano-panel");
    const guitar = page.locator("#guitar-panel");
    const currentKey = piano.locator(".demo-keys .is-active");
    const sector = guitar.locator(".demo-wheel .is-active text");
    const screenshot = async name => {
      // Include the beginner links, explanation and whole instrument above the mascot.
      if (mobile) await page.setViewportSize({ width, height: 1040 });
      await page.locator(".ch-tool-card").evaluate(el => el.scrollIntoView({ block: "start", behavior: "instant" }));
      await page.mouse.move(0, 0);
      await safeScreenshot(page, "test-results/music-demo-" + name + "-" + width + ".png");
      if (mobile) await page.setViewportSize({ width, height });
    };
    assert.match(await page.locator(".ch-tool-meta small").textContent(), /Windows x64.*无需 Python.*试听不按键/);
    const tutorial = page.getByRole("link", { name: "零基础教程" });
    assert.equal(await tutorial.getAttribute("href"),
      "https://github.com/chaly27yhy/nte-auto-music/blob/main/docs/quickstart.md");
    assert(await page.locator(".ch-demo").isHidden());
    await summary.click();
    assert(await piano.isVisible() && await guitar.isHidden());
    assert.equal(await sound.getAttribute("aria-pressed"), "false");
    assert.deepEqual(await piano.locator("li").allTextContents(), ["1", "1", "5", "5", "6", "6", "5"]);
    assert.equal(await piano.locator(".demo-keys").textContent(), "ASDFGHJ");
    await step.click();
    assert.equal(await piano.locator('[aria-current="step"]').textContent(), "1");
    assert.equal(await currentKey.textContent(), "A");
    await play.click();
    assert.equal(await play.innerText(), "暂停");
    await page.waitForFunction(() => document.querySelector(".demo-keys .is-active")?.textContent === "G");
    await play.click();
    assert.equal(await play.innerText(), "播放");
    assert.equal(await piano.locator('[aria-current="step"]').textContent(), "5");
    assert.equal(await page.evaluate(() => window.oscillators), 0, "Muted playback started an oscillator");
    await checkLayout(page);
    if (mobile) await screenshot("light");
    await checkAccessibility(page);
    assert.equal(await currentKey.textContent(), "G", "Pause should hold the current key");
    await page.locator(".demo-reset").click();
    assert.equal(await piano.locator(".is-active, [aria-current]").count(), 0);

    // Changing modes during playback should cancel the timer and reset the score.
    await play.click();
    await page.locator("#guitar-tab").click();
    assert.equal(await play.innerText(), "播放");
    assert(await guitar.isVisible() && await piano.isHidden());
    await step.click();
    assert.equal(await guitar.locator(".demo-wheel").getAttribute("data-page"), "1");
    assert.equal(await sector.textContent(), "C");
    assert.equal(await guitar.locator(".demo-strum").getAttribute("data-direction"), "down");
    await step.click();
    assert.equal(await guitar.locator(".demo-wheel").getAttribute("data-page"), "2");
    assert.equal(await sector.textContent(), "G7");
    assert.equal(await guitar.locator(".demo-strum").getAttribute("data-direction"), "up");
    assert.match(await guitar.locator(".demo-cue").textContent(), /T 翻页.*第 2 页.*G7/);
    assert.equal(await guitar.evaluate(el => el.getAnimations({ subtree: true }).length), 0);
    await checkLayout(page);
    if (!mobile) await screenshot("dark");
    if (!mobile) await tutorial.hover();
    await checkAccessibility(page);
    assert.equal(await sector.textContent(), "G7", "Old piano timer advanced the guitar");
    await sound.click();
    await page.locator('.demo-sound[aria-pressed="true"]').waitFor();
    await step.click();
    assert.equal(await sector.textContent(), "Am");
    assert.match(await guitar.locator(".demo-cue").textContent(), /R 翻页.*第 1 页/);
    assert.equal(await page.evaluate(() => window.oscillators), 3);
    await sound.click();
    await play.click();
    await page.waitForFunction(() => document.querySelector(".demo-play span").textContent === "播放");
    assert.equal(await sector.textContent(), "G");
    assert.equal(await page.evaluate(() => window.oscillators), 3);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    assert(await page.evaluate(() => {
      const step = document.querySelector(".demo-step");
      step.click(); // Wrap from G to C on the first page.
      step.click();
      return document.querySelector(".demo-wheel").getAnimations().length === 1;
    }), "A page change should animate when motion is allowed");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.locator("#guitar-tab").press("ArrowLeft");
    assert(await page.locator('#piano-tab[aria-selected="true"]:focus').isVisible());
    assert.equal(await currentKey.count(), 0);
    await play.click();
    await summary.click();
    await summary.click();
    assert.equal(await play.innerText(), "播放", "Closing the disclosure should pause playback");
    assert.equal(page.url(), home + "#music");
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log("Music quickstart, piano playback, guitar page flips, sound and keyboard controls OK");
}

async function responsiveAssets(browser) {
  for (const density of [1, 2, 3]) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: density });
    page.setDefaultTimeout(6000);
    await page.route("**/*", serveLocal);
    await page.goto(home);
    assert(await page.evaluate(async density => {
      const images = [...document.querySelectorAll(".showcase-voices img, .ch-record img")];
      images.forEach(img => { img.loading = "eager"; });
      await Promise.all(images.map(img => img.decode()));
      return images.length === 5 && images.every(img => {
        const url = new URL(img.currentSrc);
        return url.pathname.endsWith("-" + density + "x.webp") && /^[a-f0-9]{12}$/.test(url.searchParams.get("v"));
      });
    }, density), "Expected matching thumbnail density " + density);
    if (density === 1) {
      for (const width of [320, 390, 581, 600, 768, 781, 844, 932, 1025, 1366, 1920]) {
        await page.setViewportSize({ width, height: 800 });
        await heroContrast(page);
        await page.locator(".theme-toggle").click();
        await heroContrast(page);
        await page.locator(".theme-toggle").click();
      }
    }
    await page.close();
  }
  console.log("Thumbnail densities and hero text contrast in both themes OK");
}

async function largeText(browser) {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  await page.route("**/*", serveLocal);
  const session = await page.context().newCDPSession(page);
  for (const [width, standard] of [
    [360,20], [320,24], [390,24], [320,32], [360,32], [390,32], [901,24],
    [1920,20], [1537,24], [1920,27], [1535,30], [1161,32], [1366,32], [1920,32], [1440,24]
  ]) {
    await session.send("Page.setFontSizes", { fontSizes: { standard } });
    await page.setViewportSize({ width, height: width > 1024 ? 1400 : 800 });
    await page.goto(home);
    await page.evaluate(() => { document.querySelector(".ch-score-note").open = true; });
    await checkLayout(page);
    if (width > 1024) await heroContrast(page);
    await page.locator(".theme-toggle").click();
    await checkLayout(page);
    if (width > 1024) await heroContrast(page);
    await page.evaluate(() => document.querySelector("#guitar-tab").click());
    await checkLayout(page);
    await page.locator(".theme-toggle").click();
    await checkLayout(page);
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
  const tv = page.locator(".tv-print");
  await tv.evaluate(el => el.scrollIntoView({ block: "center" }));
  await tv.click();
  await page.locator("#tv-dialog .preview-image").waitFor();
  assert(await page.locator("#tv-dialog").evaluate(dialog => {
    const bounds = dialog.getBoundingClientRect();
    const head = dialog.querySelector(".dialog-head").getBoundingClientRect();
    const image = dialog.querySelector(".preview-image").getBoundingClientRect();
    return head.height < bounds.height / 2 && image.bottom <= bounds.bottom &&
      dialog.scrollWidth <= dialog.clientWidth + 1;
  }), "Large landscape text should leave room for the TV image");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.body.style.overflow);
  const button = page.locator(".mascot-button");
  await button.press("ArrowUp");
  await button.press("Enter");
  assert(await page.locator(".mascot-message").evaluate(el => {
    const r = el.getBoundingClientRect();
    return r.top >= document.querySelector(".mast").offsetHeight && r.bottom <= innerHeight &&
      r.left >= 0 && r.right <= innerWidth;
  }), "Mascot controls should fit in landscape with large text");
  await page.close();

  // A root font override changes rem-based content without changing media queries.
  const enlarged = await browser.newPage({ reducedMotion: "reduce" });
  await enlarged.route("**/*", serveLocal);
  await enlarged.goto(home);
  await enlarged.addStyleTag({ content: "html { font-size: 32px }" });
  await enlarged.evaluate(() => { document.querySelector(".ch-score-note").open = true; });
  for (const width of [320, 390, 480, 640, 800, 1366, 1920]) {
    await enlarged.setViewportSize({ width, height: 900 });
    await checkLayout(enlarged);
  }
  await enlarged.close();
  console.log("Large text OK");
}

async function checkNotFoundTheme(page, theme) {
  const dark = theme === "dark";
  assert.deepEqual(await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    const meta = [...document.querySelectorAll('meta[name="theme-color"]')]
      .find(tag => !tag.media || matchMedia(tag.media).matches);
    return [style.colorScheme, style.backgroundColor, meta?.content];
  }), [theme, dark ? "rgb(14, 20, 34)" : "rgb(252, 249, 247)", dark ? "#0e1422" : "#fbf8f6"]);
}

async function notFoundPage(browser) {
  const errors = [];
  for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 1366, height: 768 }]) {
    const page = await browser.newPage({ viewport });
    page.setDefaultTimeout(5000);
    await page.route("**/*", serveLocal);
    page.on("pageerror", error => errors.push(error.message));
    page.on("requestfailed", request => errors.push(request.url()));
    page.on("response", response => {
      if (!response.ok() && !response.request().isNavigationRequest()) {
        errors.push(response.status() + " " + response.url());
      }
    });
    for (const [path, status, theme] of [["404.html", 200, "light"], ["nested/missing", 404, "dark"]]) {
      // Explicit choices and the site's light default override the system scheme.
      if (theme === "dark") await page.evaluate(() => localStorage.setItem("chaly27-theme", "dark"));
      await page.emulateMedia({ colorScheme: theme === "light" ? "dark" : "light" });
      const response = await page.goto(home + path);
      assert.equal(response.status(), status);
      assert.equal(page.url(), home + path);
      assert.equal(await page.locator('meta[name="robots"]').getAttribute("content"), "noindex");
      assert.equal(await page.locator('script[src], link[rel="stylesheet"]').count(), 0);
      await checkNotFoundTheme(page, theme);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        "404 page overflow at width " + viewport.width);
      assert(await page.locator("main img").evaluate(img => img.complete && img.naturalWidth > 0));
      assert(await page.locator('main a[href="/chaly27-site/"]').isVisible());
      assert.deepEqual(await page.locator("main nav a").evaluateAll(links => links.map(a => a.href)),
        ["#showcase", "#workbench", "#interests"].map(hash => home + hash));

      // Headless browsers may skip icons, so explicitly load both at the current URL.
      const icons = await page.evaluate(() =>
        Promise.all(["icon", "apple-touch-icon"].map(async rel => {
          const image = new Image();
          image.src = document.querySelector('link[rel="' + rel + '"]').href;
          await image.decode();
          return image.src;
        })));
      assert.deepEqual(icons, [home + "assets/web/avatar.webp", home + "assets/web/apple-touch-icon.png"]);
      await checkAccessibility(page);
    }
    await page.evaluate(() => localStorage.setItem("chaly27-theme", "light"));
    await page.emulateMedia({ colorScheme: "dark" });
    await page.reload();
    await checkNotFoundTheme(page, "light");
    await page.close();
  }
  const plain = await browser.newPage({ javaScriptEnabled: false, colorScheme: "dark" });
  await plain.route("**/*", serveLocal);
  await plain.goto(home + "nested/missing");
  await checkNotFoundTheme(plain, "dark");
  await plain.emulateMedia({ colorScheme: "light" });
  await checkNotFoundTheme(plain, "light");
  await plain.close();
  assert.deepEqual(errors, []);
  console.log("404 page, saved and no-script themes, nested paths, icons and accessibility OK");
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
      await checkLayout(page);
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
        await checkAccessibility(page);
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
      if ([390,1366].includes(width)) await shortcuts(page);
      if ([390,640,1366].includes(width)) await previews(page, true);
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
    await themes(browser);
    await musicDemo(browser);
    await largeText(browser);
    await readingPosition(browser);
    await readingCards(browser);
    await automaticReplies(browser, true);
    await automaticReplies(browser, false);
    console.log("Idle greetings and repeat visits OK");
    await responsiveAssets(browser);
    const retryPage = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
    retryPage.setDefaultTimeout(6000);
    await retryPage.route("**/*", serveLocal);
    // A failed site.js load must not break either dialog.
    await retryPage.route(home + "site.js?*", route => route.abort());
    await retryPage.goto(home);
    assert.equal(await retryPage.evaluate(() => typeof window.isPlainClick), "undefined");
    await checkImageRetry(retryPage, home, serveLocal);
    console.log("Preview ratios, zoom limits, keyboard focus and standalone image retry OK");
    await retryPage.close();
    await notFoundPage(browser);
    assert.deepEqual(errors, []);
    const plain = await browser.newPage({ javaScriptEnabled: false });
    await plain.goto(pathToFileURL(resolve(siteRoot, "index.html")).href);
    assert.equal(await plain.locator("#anime-posters li[hidden], a[href^='mailto:']").count(), 0);
    assert(await plain.locator(".contact-list").isHidden());
    assert(await plain.locator(".contact-social a").first().isVisible());
    assert.equal(await plain.locator(".interests-nav a").count(), 3);
    assert(await plain.evaluate(() => [...document.querySelectorAll("[data-count]")].every(el =>
      Number(el.textContent) === document.querySelectorAll(".interests-" +
        (el.dataset.count === "anime" ? "posters" : el.dataset.count) + " li").length)));
    assert(await plain.locator(".work-project").isVisible());
    assert(await plain.locator(".theme-toggle").isHidden());
    assert(await plain.locator(".ch-tool-card a[href$='/docs/quickstart.md']").isVisible());
    await plain.locator(".ch-score-note summary").click();
    assert(await plain.locator(".ch-score-note > p").isVisible());
    assert(await plain.locator(".ch-demo").isHidden());
    assert(await plain.locator(".demo-invite").isHidden());
    for (const [width, size] of [[320,16], [390,32], [1366,32], [1920,24]]) {
      await plain.setViewportSize({ width, height: 844 });
      await plain.evaluate(size => { document.documentElement.style.fontSize = size + "px"; }, size);
      assert(await plain.evaluate(() => {
        const header = document.querySelector(".mast");
        const inset = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop);
        return document.documentElement.scrollWidth <= innerWidth &&
          (getComputedStyle(header).position !== "sticky" || header.offsetHeight <= inset + 1);
      }), "No-script navigation at " + width + "px / " + size + "px");
    }
    await plain.close();
    console.log("JavaScript-disabled content and music explanation OK");
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
