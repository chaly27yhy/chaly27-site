function updateCopyrightYear() {
  const year = document.getElementById("copyright-year");
  if (!year) return;
  const now = new Date();
  year.textContent = now.getFullYear();
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  setTimeout(updateCopyrightYear, midnight - now);
}
updateCopyrightYear();

const menu = document.querySelector("#site-nav");
const menuButton = document.querySelector(".menu-toggle");
const mast = document.querySelector(".mast");
const biliLink = mast.querySelector(".bili-link");
const navigation = Array.from(menu.querySelectorAll("a"));
const destinations = navigation.map(link => document.querySelector(link.hash));
const contactSection = document.getElementById("contact");
const tvExhibit = document.getElementById("tv");
const interests = document.getElementById("interests");
const interestItems = interests.querySelectorAll("h3, h4, li, .interests-intro, .anime-more");
let preferredSection = location.hash.slice(1);
let currentSection;
let pinnedAtEnd;
let viewWidth = window.innerWidth;
let landscape = viewWidth > window.innerHeight;
let readingPosition;
let revealedPoster;

function anchorInset() {
  return parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || mast.offsetHeight;
}

function setMenu(open) {
  menu.classList.toggle("is-open", open);
  menuButton.setAttribute("aria-expanded", String(open));
  menuButton.setAttribute("aria-label", open ? "收起导航" : "展开导航");
}

function markSection(id) {
  if (id === currentSection) return;
  currentSection = id;
  for (const link of navigation) {
    if (link.hash === "#" + id) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  }
}

function selectSection() {
  if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 3) {
    // Several anchors can share the same final scroll position on tall screens.
    const requested = destinations.find(section => section.id === preferredSection);
    pinnedAtEnd = requested?.getBoundingClientRect().top >= anchorInset() - 3 ? requested.id : null;
    markSection(pinnedAtEnd || destinations.at(-1).id);
    return;
  }
  // Revealing a contact can move the bottom of the page below the viewport.
  if (preferredSection === contactSection.id) {
    const { top, height } = contactSection.getBoundingClientRect();
    if (top <= window.innerHeight - Math.min(height, window.innerHeight) / 2) {
      markSection(contactSection.id);
      return;
    }
  }
  if (pinnedAtEnd === preferredSection) preferredSection = "";
  pinnedAtEnd = null;
  const limit = mast.offsetHeight + 70;
  let selected = destinations[0];
  let rowTop = -Infinity;
  for (const section of destinations) {
    const top = section.getBoundingClientRect().top;
    if (top > limit) continue;
    if (top > rowTop + 2 || (Math.abs(top - rowTop) <= 2 && section.id === preferredSection)) {
      selected = section;
      rowTop = top;
    }
  }
  markSection(selected.id);
}

// The two shelves can be stacked or side by side. Follow a real row through
// that change, favouring the focused card and then the shelf already in view.
function interestAt(inset) {
  // Expansion can leave the new row near the bottom. Keep it as the anchor
  // until the reader scrolls elsewhere, even if focus is still on its link.
  if (revealedPoster && Math.abs(window.scrollY - revealedPoster.scrollY) <= 2) return revealedPoster.item;
  revealedPoster = null;
  const previous = readingPosition?.item;
  const focus = document.activeElement.closest("#interests li, #interests h3, #interests h4, .anime-more");
  const shelf = previous?.closest("section");
  let nearest;
  let best = Infinity;
  for (const item of interestItems) {
    const { top, bottom, height } = item.getBoundingClientRect();
    if (!height || bottom <= inset || top > inset + 48) continue;
    if (item === focus && (item.id || document.activeElement.matches(":focus-visible"))) return item;
    const distance = Math.max(0, top - inset - 2);
    const score = distance + (item === previous ? 0 : shelf?.contains(item) ? 1 : 2);
    if (score < best) {
      best = score;
      nearest = item;
    }
  }
  return nearest;
}

function updateNavigation() {
  // A scroll event can precede resize. Keep the last position from the old layout.
  if (window.innerWidth !== viewWidth) return;
  selectSection();
  const inset = anchorInset();
  let section = document.getElementById(currentSection);
  // The TV has no navigation entry, but occupies its own row in both layouts.
  if ((section.id === "showcase" || section.id === "workbench") && tvExhibit.getBoundingClientRect().top <= inset + 2) {
    section = tvExhibit;
  }
  if (section !== interests) revealedPoster = null;
  const item = section === interests ? interestAt(inset) : null;
  const { top, height } = (item || section).getBoundingClientRect();
  const progress = Math.min(1, Math.max(0, (inset - top) / height));
  readingPosition = window.scrollY > 0 && { section, item, progress };
}

function isPlainClick(event) {
  return event.button === 0 && !event.defaultPrevented && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
}

menuButton.addEventListener("click", () => setMenu(menuButton.getAttribute("aria-expanded") !== "true"));
contactSection.addEventListener("click", () => {
  preferredSection = contactSection.id;
  updateNavigation();
});
document.addEventListener("click", event => {
  const link = event.target.closest('a[href^="#"]');
  if (link && isPlainClick(event)) {
    preferredSection = link.hash.slice(1);
    if (destinations.some(section => section.id === preferredSection)) markSection(preferredSection);
    setMenu(false);
  } else if (!event.target.closest(".mast")) {
    setMenu(false);
  }
});
mast.addEventListener("focusout", event => {
  const next = event.relatedTarget;
  if (menu.classList.contains("is-open") && next && next !== menuButton && !menu.contains(next)) setMenu(false);
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && menu.classList.contains("is-open")) {
    setMenu(false);
    menuButton.focus();
  }
});
window.addEventListener("popstate", () => setMenu(false));
window.addEventListener("hashchange", () => {
  setMenu(false);
  preferredSection = location.hash.slice(1);
  updateNavigation();
});
function syncMenuLayout() {
  const expandedLayout = getComputedStyle(menuButton).display === "none";
  const focused = document.activeElement === biliLink;
  // Keep the external link and dropdown in visual Tab order at both widths.
  if (expandedLayout) {
    setMenu(false);
    if (menu.nextElementSibling !== biliLink) menu.after(biliLink);
  } else if (biliLink.nextElementSibling !== menuButton) {
    menuButton.before(biliLink);
  }
  if (focused && document.activeElement !== biliLink) biliLink.focus({ preventScroll: true });
}

window.addEventListener("scroll", updateNavigation, { passive: true });
window.addEventListener("resize", () => {
  const rotated = viewWidth !== window.innerWidth && landscape !== (window.innerWidth > window.innerHeight);
  viewWidth = window.innerWidth;
  landscape = viewWidth > window.innerHeight;
  syncMenuLayout();
  if (rotated && readingPosition && !document.querySelector("dialog[open]")) {
    const { section, item, progress } = readingPosition;
    const anchor = item?.offsetHeight ? item : section;
    const { top, height } = anchor.getBoundingClientRect();
    // A manually scrolled section can differ from the last hash in the URL.
    preferredSection = section.id;
    pinnedAtEnd = null;
    window.scrollTo({ top: window.scrollY + top + progress * height - anchorInset(), behavior: "instant" });
  }
  updateNavigation();
});
mast.classList.add("nav-ready");
menuButton.hidden = false;
syncMenuLayout();
updateNavigation();

const permalink = document.querySelector(".tv-permalink");
const linkStatus = document.querySelector(".tv-link-status");
permalink.textContent = "复制链接";
permalink.setAttribute("aria-label", "复制链接，分享我的小电视");
let linkTimer;
permalink.addEventListener("click", async event => {
  if (!isPlainClick(event)) return;
  event.preventDefault();
  const url = new URL(permalink.hash, document.querySelector('link[rel="canonical"]').href).href;
  clearTimeout(linkTimer);
  try {
    await navigator.clipboard.writeText(url);
    linkStatus.textContent = "已复制小电视链接";
    linkTimer = setTimeout(() => { linkStatus.textContent = ""; }, 3000);
  } catch {
    const input = document.createElement("input");
    input.readOnly = true;
    input.value = url;
    input.setAttribute("aria-label", "我的小电视直达链接");
    linkStatus.textContent = "链接已选中，可以手动复制";
    linkStatus.append(input);
    input.focus();
    input.select();
    input.addEventListener("blur", () => { linkStatus.textContent = ""; }, { once: true });
  }
});

const mascot = document.querySelector(".mascot");
const mascotButton = mascot.querySelector(".mascot-button");
const mascotReset = mascot.querySelector(".mascot-reset");
const message = mascot.querySelector(".mascot-message");
const speech = mascot.querySelector(".mascot-bubble");
const wink = mascot.querySelector(".mascot-wink");
const replies = {
  home: ["路过就坐会儿 ( ´ ▽ ` )ﾉ", "我系茶理，叫我茶茶也行～"],
  showcase: ["求生那 68 块钱，我到现在还记得233", "仔细看，车顶上还有一位～"],
  workbench: ["薄荷和娜娜莉谁初始攻击高？先猜猜再点答案～", "2.0 断了网也能查资料、比角色属性哦～"],
  tv: ["小电视一共拼了 702 枚表情，干杯 🍻", "放大看看，能认出香草和巧克力嘛？"],
  music: ["《成都》里那把吉他，是程序替我弹的", "先说好，钢琴可不是我亲手弹的233"],
  games: ["有空一起打局求生？", "说起来，我的 Steam 号还是为了求生注册的～"],
  clips: ["这几段都是摸鱼时录下来的～", "要不要翻翻以前的手游录屏？"],
  anime: ["在游戏展柜和番单里都能找到海王星", "看过琴里和四糸乃，应该猜到我追过《约战》了吧～"],
  journal: ["我以前发的视频，署名还是「茶茶」", "这里是以前的茶茶，轻点翻哈233"],
  contact: ["来找我玩的话，记得说是从小站来的呀～", "点「复制」就行，不用先点「查看」哦～"]
};
const greetings = ["慢慢逛，我在这儿陪你～", "又被你戳了一下 (｡･ω･｡)ﾉ"];
let remainingReplies = [];
let lastTopic;
let lastReply = "";
let winkTimer;
let speechTimer;
let greetingTimer;
const greetedTopics = new Set();

function replyTopic() {
  if (readingPosition?.section === tvExhibit) return "tv";
  if (currentSection !== "interests") return currentSection;
  const item = readingPosition?.item;
  if (item?.closest(".anime-shelf")) return "anime";
  if (item?.closest("#clips-title, .interests-clips")) return "clips";
  return "games";
}

function nextReply(automatic) {
  const topic = replyTopic();
  const specific = replies[topic];
  // Start each new section with its own line, then mix in the general greetings.
  if (topic !== lastTopic || !remainingReplies.length) {
    remainingReplies = [...specific, ...greetings];
  }
  // Keep the invitation short. The longer tips are available on tap.
  if (automatic && topic === "contact") {
    lastTopic = topic;
    lastReply = "来找我玩呀～";
    return lastReply;
  }
  const pool = topic === lastTopic ? remainingReplies : specific;
  const choices = pool.filter(reply => reply !== lastReply);
  lastTopic = topic;
  lastReply = choices[Math.floor(Math.random() * choices.length)];
  remainingReplies.splice(remainingReplies.indexOf(lastReply), 1);
  return lastReply;
}

function loadWink() {
  if (!wink.hasAttribute("src")) wink.src = wink.dataset.src;
}

mascot.hidden = false;
wink.addEventListener("load", () => mascot.classList.add("wink-ready"));
function queueWink() {
  if (window.requestIdleCallback) window.requestIdleCallback(loadWink, { timeout: 1500 });
  else setTimeout(loadWink, 250);
}
if (document.readyState === "complete") queueWink();
else window.addEventListener("load", queueWink, { once: true });

function clearReply() {
  clearTimeout(speechTimer);
  message.classList.remove("is-automatic");
  speech.textContent = "";
}

function positionReply() {
  const rect = mascot.getBoundingClientRect();
  const center = rect.left + rect.width / 2;
  const { clientWidth, clientHeight } = document.documentElement;
  message.classList.remove("beside", "vertical");
  message.style.top = "";
  let beside = message.classList.contains("is-automatic") && !mascot.classList.contains("is-moved");
  let edge = rect.left;
  // When the contact buttons reach the mascot, stack the short invitation
  // in the same gutter. Very short screens only have room to the left.
  if (beside && lastTopic === "contact") {
    const list = contactSection.querySelector(".contact-list").getBoundingClientRect();
    if (list.top < rect.bottom && list.bottom > rect.top) {
      message.classList.add("vertical");
      if (list.right <= rect.left && rect.top - mast.offsetHeight >= message.offsetHeight + 14) {
        beside = false;
      } else {
        message.classList.remove("vertical");
        edge = Math.min(edge, contactSection.querySelector(".contact-toggle").getBoundingClientRect().left);
      }
    }
  }
  const needed = message.offsetHeight + 14;
  const below = rect.top - mast.offsetHeight < needed;
  message.classList.toggle("below", below);
  // In a short landscape viewport neither vertical direction may fit.
  if (beside || (below && clientHeight - rect.bottom < needed)) {
    const right = center < clientWidth / 2;
    message.classList.add("beside");
    message.style.setProperty("--room", (right ? clientWidth - rect.right : edge) - 18 + "px");
    message.style.left = (right ? rect.width + 10 : edge - rect.left - message.offsetWidth - 10) + "px";
    const aligned = beside ? rect.top + (rect.height - message.offsetHeight) / 2 : rect.top;
    const top = Math.min(aligned, clientHeight - message.offsetHeight - 8);
    message.style.top = Math.max(mast.offsetHeight + 8, top) - rect.top + "px";
    return;
  }
  const width = message.offsetWidth;
  const left = Math.max(8, Math.min(center - width / 2, clientWidth - width - 8));
  message.style.left = left - rect.left + "px";
  message.style.setProperty("--tail", center - left + "px");
}

function moveMascot(left, top) {
  const { width, height } = mascot.getBoundingClientRect();
  const maxLeft = document.documentElement.clientWidth - width - 8;
  const maxTop = document.documentElement.clientHeight - height - 8;
  mascot.classList.add("is-moved");
  mascot.style.left = Math.max(8, Math.min(left, maxLeft)) + "px";
  mascot.style.top = Math.min(maxTop, Math.max(mast.offsetHeight + 8, top)) + "px";
}

function resetMascot() {
  clearReply();
  mascot.classList.remove("is-moved");
  mascot.style.left = mascot.style.top = "";
  mascotButton.focus({ preventScroll: true });
}

let drag;
let suppressClick = false;
mascotButton.addEventListener("pointerdown", event => {
  if (!event.isPrimary || event.button !== 0 || drag) return;
  const { left, top } = mascot.getBoundingClientRect();
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left, top, moved: false };
  suppressClick = false;
  mascotButton.setPointerCapture(event.pointerId);
});
mascotButton.addEventListener("pointermove", event => {
  if (event.pointerId !== drag?.id) return;
  const dx = event.clientX - drag.x;
  const dy = event.clientY - drag.y;
  if (!drag.moved) {
    if (Math.hypot(dx, dy) < 6) return;
    drag.moved = true;
    clearReply();
  }
  moveMascot(drag.left + dx, drag.top + dy);
});
mascotButton.addEventListener("pointerup", event => {
  if (event.pointerId !== drag?.id) return;
  // A touch tap immediately after dragging may not generate a click.
  suppressClick = drag.moved || event.pointerType === "touch";
  if (!drag.moved && event.pointerType === "touch") showReply();
  drag = null;
});
// Capture also ends on cancellation, e.g. when the OS interrupts a gesture.
mascotButton.addEventListener("lostpointercapture", event => {
  if (event.pointerId === drag?.id) drag = null;
});
mascotButton.addEventListener("keydown", event => {
  if (event.altKey || event.ctrlKey || event.metaKey || drag) return;
  if (event.key === "Home") {
    event.preventDefault();
    resetMascot();
    return;
  }
  const step = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[event.key];
  if (!step) return;
  event.preventDefault();
  clearReply();
  const { left, top } = mascot.getBoundingClientRect();
  moveMascot(left + step[0], top + step[1]);
});
window.addEventListener("resize", () => {
  if (mascot.classList.contains("is-moved")) {
    const { left, top } = mascot.getBoundingClientRect();
    moveMascot(left, top);
  }
  if (speech.textContent) positionReply();
});
mascotReset.addEventListener("click", resetMascot);
message.addEventListener("click", event => {
  if (!mascotReset.contains(event.target)) clearReply();
});
mascotReset.addEventListener("focus", () => clearTimeout(speechTimer));
mascotReset.addEventListener("blur", () => { speechTimer = setTimeout(clearReply, 4500); });
function showReply(automatic = false) {
  loadWink();
  clearTimeout(greetingTimer);
  clearTimeout(winkTimer);
  clearTimeout(speechTimer);
  mascot.classList.add("is-winking");
  message.classList.toggle("is-automatic", automatic);
  speech.textContent = nextReply(automatic);
  // An early tap counts as the greeting too. Never interrupt it with a timer.
  greetedTopics.add(lastTopic);
  positionReply();
  winkTimer = setTimeout(() => mascot.classList.remove("is-winking"), 650);
  speechTimer = setTimeout(clearReply, 4500);
}
mascotButton.addEventListener("click", event => {
  if (!suppressClick || !event.detail) showReply();
});

function pauseGreeting() {
  clearTimeout(greetingTimer);
  if (message.classList.contains("is-automatic")) clearReply();
}

function scheduleGreeting(event) {
  // Keep the bubble under the pointer until its own click has been handled.
  if (event.type === "pointerup" && message.contains(event.target)) return;
  pauseGreeting();
  const topic = replyTopic();
  if (lastTopic !== topic && speech.textContent) clearReply();
  if (document.hidden || greetedTopics.has(topic)) return;
  greetingTimer = setTimeout(() => {
    if (document.hidden || drag || speech.textContent || topic !== replyTopic() ||
        menu.classList.contains("is-open") || document.querySelector("dialog[open]")) return;
    showReply(true);
  }, 2000);
}

// Wait for scrolling to settle, including smooth links and the initial hash.
// Keep visit state in this document only, including back/forward cache returns.
window.addEventListener("scroll", scheduleGreeting, { passive: true });
for (const event of ["pageshow", "resize", "hashchange"]) {
  window.addEventListener(event, scheduleGreeting);
}
window.addEventListener("pagehide", pauseGreeting);
document.addEventListener("visibilitychange", scheduleGreeting);
document.addEventListener("close", scheduleGreeting, true);
document.addEventListener("pointerdown", () => clearTimeout(greetingTimer), true);
for (const event of ["pointerup", "pointercancel", "keydown", "click"]) {
  document.addEventListener(event, scheduleGreeting);
}

const animePosters = document.getElementById("anime-posters");
const animeToggle = document.querySelector(".anime-more");
const extraPosters = Array.from(animePosters.children).slice(8);

function setAnimeExpanded(expanded) {
  revealedPoster = null;
  for (const poster of extraPosters) poster.hidden = !expanded;
  animeToggle.setAttribute("aria-expanded", String(expanded));
  animeToggle.textContent = expanded ? "收起片单" : `展开全部 ${animePosters.children.length} 部`;
}

if (extraPosters.length) {
  setAnimeExpanded(false);
  animeToggle.hidden = false;
  animeToggle.addEventListener("click", () => {
    const expanding = animeToggle.getAttribute("aria-expanded") === "false";
    setAnimeExpanded(expanding);
    if (expanding) {
      const firstNewPoster = extraPosters[0].querySelector("a");
      firstNewPoster.focus({ preventScroll: true });
      firstNewPoster.scrollIntoView({ block: "nearest", behavior: "instant" });
      revealedPoster = { item: extraPosters[0], scrollY: window.scrollY };
    } else {
      animeToggle.scrollIntoView({ block: "nearest", behavior: "instant" });
    }
    updateNavigation();
  });
}
