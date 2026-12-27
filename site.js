function updateCopyrightYear() {
  const year = document.getElementById("copyright-year");
  if (!year) return;
  const now = new Date();
  year.textContent = now.getFullYear();
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  setTimeout(updateCopyrightYear, midnight - now);
}
updateCopyrightYear();

function initTheme() {
  const root = document.documentElement;
  const button = document.querySelector(".theme-toggle");
  const color = document.querySelector('meta[name="theme-color"]');
  function render() {
    const dark = root.dataset.theme === "dark";
    color.content = dark ? "#0e1422" : "#fbf8f6";
    button.setAttribute("aria-pressed", String(dark));
    button.title = dark ? "切换到浅色樱花" : "切换到海特洛之夜";
    button.querySelector("use").setAttribute("href", dark ? "#i-sun" : "#i-moon");
  }
  button.addEventListener("click", () => {
    root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
    render();
    try {
      localStorage.setItem("chaly27-theme", root.dataset.theme);
    } catch { /* A private browsing session can still switch themes. */ }
  });
  render();
  button.hidden = false;
}
initTheme();

const menu = document.querySelector("#site-nav");
const menuButton = document.querySelector(".menu-toggle");
const mast = document.querySelector(".mast");
const mastActions = mast.querySelector(".mast-actions");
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
  const focused = document.activeElement;
  // Keep both actions in visual Tab order when the navigation collapses.
  if (expandedLayout) {
    setMenu(false);
    if (menu.nextElementSibling !== mastActions) menu.after(mastActions);
  } else if (mastActions.nextElementSibling !== menuButton) {
    menuButton.before(mastActions);
  }
  if (mastActions.contains(focused) && document.activeElement !== focused) focused.focus({ preventScroll: true });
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

const mascot = document.querySelector(".mascot");
const mascotButton = mascot.querySelector(".mascot-button");
const mascotReset = mascot.querySelector(".mascot-reset");
const message = mascot.querySelector(".mascot-message");
const speech = mascot.querySelector(".mascot-bubble");
const wink = mascot.querySelector(".mascot-wink");
const replies = {
  home: [
    "路过就坐会儿 ( ´ ▽ ` )ﾉ",
    "我系茶理，叫我茶茶也行～",
    "想看游戏、小工具还是追番？点上面直达就行～",
    "樱花瓣落下来的时候，记得摸摸我呀～",
    "欢迎来茶理的小站，慢慢逛不用客气～",
    "上面一排按钮都可以直接跳到想看的板块哦"
  ],
  showcase: [
    "求生那 68 块钱，我到现在还记得呢",
    "仔细看，车顶上还有一位～",
    "那把纯白 AK 真的是当年贴图卡出来的，绝版纪念",
    "展柜里放的都是我最喜欢翻出来回忆的截图和录像",
    "下面还收着《约战：精灵再临》里琴里和四糸乃的录像",
    "点展柜卡片可以直接跳去 Steam 截图或 B 站原视频～"
  ],
  workbench: [
    "点开示例，能看到薄荷的生日和图鉴来源～",
    "断了网也能查资料、比角色属性哦～",
    "薄荷猫趴在天台上看书，旁边那盏暖灯超治愈对吧～",
    "不想配大模型 API 也没关系，本地直查照样好用",
    "每条回答都会附上原文出处，还能多源并排对照～",
    "想查卡池截止时间？翻翻工具里的版本时间线就行",
    "这是和 AI 一起做的《异环》桌面查资料工具，免安装打开就能用",
    "点薄荷猫那张封面图，可以直接放大看工具的完整运行界面",
    "薄荷的生日是 6 月 1 日，正好和儿童节是同一天哦",
    "资料库支持一键增量更新，官网出新公告也能很快跟上～"
  ],
  tv: [
    "小电视一共拼了 702 枚表情，干杯 🍻",
    "放大看看，能认出香草和巧克力嘛？",
    "27 列 26 行，当年摆这个 Steam 展柜花了好多心思～",
    "白发的是香草，黑发的是巧克力，点图就能放大数哦",
    "这台像素风 B 站小电视，在我的 Steam 主页也挂着呢"
  ],
  music: [
    "《成都》里那把吉他，是程序替我弹的",
    "先说好，钢琴可不是我亲手弹的哦",
    "纯 Python 写的自动弹奏工具，试听模式下不会乱按键哦",
    "钢琴 36 键和吉他圆盘都能跑，想试的话去下面看工具～",
    "《海阔天空》和《成都》都是让程序照着谱子实录出来的",
    "现在可以直接点「下载便携版」，解压双击就能打开工具箱～"
  ],
  games: [
    "有空一起打局求生？",
    "说起来，我的 Steam 号还是为了求生注册的～",
    "Apex 那张小水怪封面，是不是比以前清爽好多？",
    "新入坑的《异环》也放进游戏库啦，还有配套小工具～",
    "游戏库里的封面点一下就能直达 Steam 商店或官网哦",
    "从求生、CS、彩六到战地 1，FPS 的坑我踩得可深了",
    "生化危机和 GTA 也都在常玩列表里，偶尔会翻出来重温～"
  ],
  clips: [
    "这几段都是摸鱼时录下来的～",
    "要不要翻翻这些摸鱼录屏？",
    "把喵喵卫士放上风扇那段，我每次看都想笑",
    "家里那只安魂曲好像真的被我养死了……",
    "第五人格那局一口气遇到四个「皮善家」，场面太欢乐了",
    "影之诗入坑第三天就顺手录了场对局留作纪念～"
  ],
  anime: [
    "在游戏展柜和番单里都能找到海王星",
    "看过琴里和四糸乃，应该猜到我追过《约战》了吧～",
    "点「展开片单」还能看到后面几部补过的老番哦",
    "《碧蓝之海》是真的笑到肚子疼，强烈安利！",
    "《JOJO 星尘远征军》和《龙与虎》也是百看不厌的经典",
    "想轻松一下的话，《邻家索菲》和《甘城光辉游乐园》都很棒",
    "《慎重勇者》和《OVERLORD》也在片单里，展开就能看到～"
  ],
  journal: [
    "我以前发的视频，署名还是「茶茶」",
    "翻翻 2018 年的旧录像，感觉时间过得好快呀",
    "卡出纯白 AK 之前，我还遇见过纯黑的二西莫夫呢",
    "《求生之路 2》算是我的游戏入宅作，估计很难真正弃坑啦"
  ],
  contact: [
    "来找我玩的话，记得说是从小站来的呀～",
    "也可以顺手逛逛我的 B 站、Steam 和 GitHub 主页～",
    "QQ 和邮箱默认藏着防爬虫，点一下就能显示或复制"
  ]
};
const greetings = [
  "慢慢逛，我在这儿陪你～",
  "又被你戳了一下 (｡･ω･｡)ﾉ",
  "我是茶理的小看板娘，无聊可以多点我几下～",
  "拖我去别的地方逛逛也行，点「回到原位」就能回来～",
  "今天的你也在摸鱼吗？",
  "逛累了就歇会儿，这里随时欢迎回来～"
];
const allReplies = [...new Set([...Object.values(replies).flat(), ...greetings])];
let remainingAutoReplies = [];
let remainingGlobalReplies = [];
let lastTopic;
let lastReply = "";
let winkTimer;
let speechTimer;
let greetingTimer;
const greetedTopics = new Set();

function pickWithoutRepeat(pool, remaining) {
  let deck = remaining;
  if (!deck.length) deck = [...pool];
  const choices = deck.filter(reply => reply !== lastReply);
  const candidates = choices.length ? choices : pool;
  const chosen = candidates[Math.floor(Math.random() * candidates.length)];
  const index = deck.indexOf(chosen);
  if (index !== -1) deck.splice(index, 1);
  return { chosen, deck };
}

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
  // Manual click picks randomly from the global pool across all sections.
  if (!automatic) {
    const result = pickWithoutRepeat(allReplies, remainingGlobalReplies);
    remainingGlobalReplies = result.deck;
    lastTopic = topic;
    lastReply = result.chosen;
    return lastReply;
  }
  // Keep the invitation short. The longer tips are available on tap.
  if (topic === "contact") {
    lastTopic = topic;
    lastReply = "来找我玩呀～";
    return lastReply;
  }
  const specific = replies[topic];
  if (topic !== lastTopic) remainingAutoReplies = [...specific];
  const result = pickWithoutRepeat(specific, remainingAutoReplies);
  remainingAutoReplies = result.deck;
  lastTopic = topic;
  lastReply = result.chosen;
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
    const list = contactSection.querySelector(".contact-list")?.getBoundingClientRect();
    if (list && list.top < rect.bottom && list.bottom > rect.top) {
      message.classList.add("vertical");
      if (list.right <= rect.left && rect.top - mast.offsetHeight >= message.offsetHeight + 14) {
        beside = false;
      } else {
        message.classList.remove("vertical");
        const toggle = contactSection.querySelector(".contact-toggle");
        if (toggle) edge = Math.min(edge, toggle.getBoundingClientRect().left);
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

// Keep audio opt-in and local. Each beat has a short envelope, including
// staggered notes for the strum. A single gain can silence the whole beat.
function demoAudio(button) {
  const Audio = window.AudioContext || window.webkitAudioContext;
  let context;
  let output;
  let enabled = false;
  let resuming = false;

  function silence() {
    if (output) output.gain.setTargetAtTime(0, context.currentTime, .008);
    output = null;
  }

  if (Audio) {
    button.hidden = false;
    button.addEventListener("click", async () => {
      silence();
      // Share one pending resume. Every click still changes the requested state.
      enabled = !enabled;
      if (resuming) return;
      try {
        context ??= new Audio();
        if (enabled && context.state === "suspended") {
          resuming = true;
          await context.resume();
        }
        button.setAttribute("aria-pressed", String(enabled));
        button.querySelector("span").textContent = enabled ? "发声" : "静音";
        button.title = enabled ? "关闭演示声音" : "开启演示声音";
      } catch {
        if (enabled) {
          enabled = false;
          button.hidden = true;
        }
      } finally {
        resuming = false;
      }
    });
  }

  function play(notes, duration) {
    silence();
    if (!enabled || resuming || context.state !== "running") return;
    output = context.createGain();
    output.connect(context.destination);
    const now = context.currentTime;
    notes.forEach((note, i) => {
      const start = now + i * .035;
      const oscillator = context.createOscillator();
      const envelope = context.createGain();
      oscillator.type = notes.length > 1 ? "triangle" : "sine";
      oscillator.frequency.value = 440 * 2 ** ((note - 69) / 12);
      envelope.gain.setValueAtTime(0, start);
      envelope.gain.linearRampToValueAtTime(.12 / notes.length, start + .012);
      envelope.gain.exponentialRampToValueAtTime(.0001, start + duration);
      oscillator.connect(envelope).connect(output);
      oscillator.start(start);
      oscillator.stop(start + duration);
    });
  }
  return { play, silence };
}

function initMusicDemo() {
  const demo = document.querySelector(".ch-demo");
  const details = demo.closest("details");
  const tabs = [...demo.querySelectorAll('[role="tab"]')];
  const play = demo.querySelector(".demo-play");
  const keys = demo.querySelector(".demo-keys");
  const wheel = demo.querySelector(".demo-wheel");
  const strum = demo.querySelector(".demo-strum");
  const audio = demoAudio(demo.querySelector(".demo-sound"));
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const letters = "ASDFGHJ";
  const pitches = [60, 62, 64, 65, 67, 69, 71];
  const piano = [1, 1, 5, 5, 6, 6, 5].map(n => ({ label: n, notes: [pitches[n - 1]] }));
  // The tool orders the six sectors clockwise from the top of each page.
  const pages = [
    ["G", "Am", "Bm", "C", "D", "Em"],
    ["Cmaj7", "C7", "Cm7", "G7", "C9", "Cm9"]
  ];
  const guitar = [
    { label: "C", page: 1, notes: [48, 52, 55] },
    { label: "G7", page: 2, notes: [53, 50, 47, 43] },
    { label: "Am", page: 1, notes: [45, 48, 52] },
    { label: "G", page: 1, notes: [50, 47, 43] }
  ];
  const panels = tabs.map(tab => document.getElementById(tab.getAttribute("aria-controls")));
  const scores = [piano, guitar];
  let mode = 0;
  let index = -1;
  let timer;

  for (const letter of letters) {
    const key = document.createElement("span");
    key.textContent = letter;
    keys.append(key);
  }
  scores.forEach((score, i) => {
    const list = panels[i].querySelector(".demo-steps");
    for (const beat of score) {
      const item = document.createElement("li");
      item.textContent = beat.label;
      list.append(item);
    }
  });

  function showKeyboard(beat) {
    const active = beat ? beat.label - 1 : -1;
    [...keys.children].forEach((key, i) => key.classList.toggle("is-active", i === active));
    if (!beat) return "点「单步」，看每个音对应哪个键。";
    if (!reducedMotion.matches) {
      keys.children[active].animate?.([{ transform: "translateY(4px)" }, { transform: "none" }], 180);
    }
    return `简谱 ${beat.label} → 按下 ${letters[active]} 键`;
  }

  function showWheel(beat) {
    const page = beat?.page || 1;
    const previous = Number(wheel.dataset.page);
    const labels = pages[page - 1];
    wheel.dataset.page = page;
    wheel.querySelector(".demo-page").textContent = `第 ${page} 页`;
    wheel.setAttribute("aria-label", `和弦圆盘第 ${page} 页，从上方顺时针依次为 ${labels.join("、")}`);
    wheel.querySelectorAll("g").forEach((sector, i) => {
      sector.querySelector("text").textContent = labels[i];
      sector.classList.toggle("is-active", labels[i] === beat?.label);
    });
    if (beat && previous !== page && !reducedMotion.matches) {
      const angle = page > previous ? -65 : 65;
      wheel.animate?.([{ transform: `perspective(24rem) rotateY(${angle}deg)` }, { transform: "none" }], 280);
    }
    const up = index % 2 === 1;
    strum.dataset.direction = !beat ? "" : up ? "up" : "down";
    const direction = up ? "上扫" : "下扫";
    strum.querySelector("span").textContent = beat ? `第 ${index + 1} 拍` : "等待扫弦";
    strum.querySelector("strong").textContent = beat ? (up ? "↑ 上扫" : "↓ 下扫") : "";
    if (!beat) return "点「单步」，看程序怎样翻页选和弦。";
    const action = previous === page ? "" : page > previous ? "T 翻页 → " : "R 翻页 → ";
    return `${action}第 ${page} 页 → ${beat.label} → ${direction}`;
  }

  function render() {
    const panel = panels[mode];
    const score = scores[mode];
    const beat = score[index];
    panel.querySelectorAll("li").forEach((item, i) => {
      if (i === index) item.setAttribute("aria-current", "step");
      else item.removeAttribute("aria-current");
    });
    const cue = score === piano ? showKeyboard(beat) : showWheel(beat);
    panel.querySelector(".demo-cue").textContent = beat ? `${index + 1} / ${score.length}　${cue}` : cue;
  }

  function setPlaying(playing) {
    clearTimeout(timer);
    timer = null;
    if (!playing) audio.silence();
    play.querySelector("span").textContent = playing ? "暂停" : "播放";
    play.querySelector("use").setAttribute("href", playing ? "#i-pause" : "#i-play");
    // Announce individual steps on demand, without queuing a rapid stream of speech.
    panels[mode].querySelector(".demo-cue").setAttribute("aria-live", playing ? "off" : "polite");
  }

  function advance(automatic) {
    const score = scores[mode];
    index = (index + 1) % score.length;
    const last = index === score.length - 1;
    const duration = score === guitar ? 1100 : last ? 1200 : 600;
    render();
    audio.play(score[index].notes, duration / 1000 * .9);
    if (automatic) timer = setTimeout(() => last ? setPlaying(false) : advance(true), duration);
  }

  function reset() {
    setPlaying(false);
    index = -1;
    render();
  }

  function selectTab(i) {
    if (mode === i) return;
    mode = i;
    tabs.forEach((tab, j) => {
      tab.tabIndex = j === mode ? 0 : -1;
      tab.setAttribute("aria-selected", String(j === mode));
      panels[j].hidden = j !== mode;
    });
    reset();
  }
  tabs.forEach((tab, i) => {
    tab.addEventListener("click", () => selectTab(i));
    tab.addEventListener("keydown", event => {
      const next = { ArrowLeft: 1 - i, ArrowRight: 1 - i, Home: 0, End: 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      selectTab(next);
      tabs[next].focus();
    });
  });
  play.addEventListener("click", () => {
    if (timer) return setPlaying(false);
    setPlaying(true);
    advance(true);
  });
  demo.querySelector(".demo-step").addEventListener("click", () => {
    setPlaying(false);
    advance(false);
  });
  demo.querySelector(".demo-reset").addEventListener("click", reset);
  details.addEventListener("toggle", () => { if (!details.open) setPlaying(false); });
  document.addEventListener("visibilitychange", () => { if (document.hidden) setPlaying(false); });
  window.addEventListener("pagehide", () => setPlaying(false));
  reset();
  details.querySelector(".demo-invite").hidden = false;
  demo.hidden = false;
}
initMusicDemo();
