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
let preferredSection = location.hash.slice(1);
let currentSection;
let pinnedAtEnd;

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

function updateNavigation() {
  if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 3) {
    // Several anchors can share the same final scroll position on tall screens.
    const requested = destinations.find(section => section.id === preferredSection);
    const anchorInset = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || mast.offsetHeight;
    pinnedAtEnd = requested?.getBoundingClientRect().top >= anchorInset - 3 ? requested.id : null;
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
  syncMenuLayout();
  updateNavigation();
});
mast.classList.add("nav-ready");
menuButton.hidden = false;
syncMenuLayout();
updateNavigation();

const mascot = document.querySelector(".mascot");
const speech = mascot.querySelector(".mascot-bubble");
const mascotToggle = document.querySelector(".mascot-toggle");
const wink = mascot.querySelector(".mascot-wink");
const mascotSetting = "chaly27-site:mascot-hidden";
const replies = [
  "路过就坐会儿 ( ´ ▽ ` )ﾉ",
  "有空一起打局求生？",
  "小电视一共拼了 702 枚表情，干杯 🍻",
  "《成都》里那把吉他，是程序替我弹的",
  "我以前发的视频，署名还是「茶茶」",
  "在游戏展柜和番单里都能找到海王星"
];
let remainingReplies = [];
let lastReply = "";
let winkTimer;
let speechTimer;

function nextReply() {
  if (remainingReplies.length === 0) remainingReplies = [...replies];
  const choices = remainingReplies.filter(reply => reply !== lastReply);
  lastReply = choices[Math.floor(Math.random() * choices.length)];
  remainingReplies.splice(remainingReplies.indexOf(lastReply), 1);
  return lastReply;
}

function loadWink() {
  if (!mascot.hidden && !wink.hasAttribute("src")) wink.src = wink.dataset.src;
}

function setMascotHidden(hidden) {
  mascot.hidden = hidden;
  if (mascotToggle) {
    mascotToggle.textContent = hidden ? "显示看板娘" : "收起看板娘";
    mascotToggle.setAttribute("aria-expanded", String(!hidden));
  }
  if (hidden) speech.textContent = "";
  else if (document.readyState === "complete") loadWink();
}

window.addEventListener("load", loadWink, { once: true });
wink.addEventListener("load", () => mascot.classList.add("wink-ready"));
if (wink.naturalWidth) mascot.classList.add("wink-ready");
if (mascotToggle) {
  let hiddenByChoice = false;
  try {
    hiddenByChoice = localStorage.getItem(mascotSetting) === "1";
  } catch { /* Storage may be disabled in private browsing. */ }
  setMascotHidden(hiddenByChoice);
  mascotToggle.hidden = false;
  mascotToggle.addEventListener("click", () => {
    setMascotHidden(!mascot.hidden);
    try {
      localStorage.setItem(mascotSetting, mascot.hidden ? "1" : "0");
    } catch { /* The control still works for the current page. */ }
  });
} else {
  setMascotHidden(false);
}
mascot.querySelector("button").addEventListener("click", () => {
  loadWink();
  clearTimeout(winkTimer);
  clearTimeout(speechTimer);
  mascot.classList.add("is-winking");
  speech.textContent = nextReply();
  winkTimer = setTimeout(() => mascot.classList.remove("is-winking"), 650);
  speechTimer = setTimeout(() => { speech.textContent = ""; }, 4500);
});

const animePosters = document.getElementById("anime-posters");
const animeToggle = document.querySelector(".anime-more");
const extraPosters = Array.from(animePosters.children).slice(8);

function setAnimeExpanded(expanded) {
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
    } else {
      animeToggle.scrollIntoView({ block: "nearest", behavior: "instant" });
    }
  });
}

for (const trigger of document.querySelectorAll("[data-dialog]")) {
  const dialog = document.getElementById(trigger.dataset.dialog);
  if (typeof dialog?.showModal !== "function") continue;
  trigger.setAttribute("aria-haspopup", "dialog");
  let backdropPressed = false;
  let openedAt;
  let closing = false;
  function showPreview() {
    openedAt = { hash: location.hash, top: window.scrollY, width: window.innerWidth };
    closing = false;
    dialog.showModal();
    document.body.style.overflow = "hidden";
  }
  function dismissPreview() {
    if (closing) return;
    closing = true;
    if (history.state?.chalyPreview === dialog.id) history.back();
    else dialog.close();
  }
  function syncPreview() {
    if (history.state?.chalyPreview === dialog.id) {
      if (!dialog.open) showPreview();
    } else if (dialog.open) {
      dialog.close();
    }
  }
  window.addEventListener("popstate", syncPreview);
  syncPreview();
  const isBackdrop = event => {
    if (event.target !== dialog) return false;
    const bounds = dialog.getBoundingClientRect();
    return event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom;
  };
  trigger.addEventListener("click", event => {
    if (!isPlainClick(event)) return;
    event.preventDefault();
    showPreview();
    // One entry for the preview, with the original anchor and scroll position.
    try {
      history.pushState({ ...history.state, chalyPreview: dialog.id }, "");
    } catch { /* Direct closing still works if history is unavailable. */ }
  });
  dialog.querySelector("[data-close]").addEventListener("click", dismissPreview);
  dialog.addEventListener("cancel", event => {
    event.preventDefault();
    dismissPreview();
  });
  dialog.addEventListener("close", () => {
    backdropPressed = false;
    if (document.querySelector("dialog[open]")) return;
    document.body.style.overflow = "";
    if (location.hash !== openedAt.hash) {
      document.getElementById(location.hash.slice(1) || "home")?.focus({ preventScroll: true });
      return;
    }
    // History traversal may re-align the fragment after popstate, especially in landscape.
    if (window.innerWidth === openedAt.width) {
      window.scrollTo({ top: openedAt.top, behavior: "instant" });
    } else {
      trigger.scrollIntoView({ block: "nearest", behavior: "instant" });
    }
    trigger.focus({ preventScroll: true });
  });
  dialog.addEventListener("pointerdown", event => {
    backdropPressed = event.isPrimary && event.button === 0 && isBackdrop(event);
  });
  dialog.addEventListener("pointercancel", () => { backdropPressed = false; });
  dialog.addEventListener("click", event => {
    if (backdropPressed && isBackdrop(event)) dismissPreview();
    backdropPressed = false;
  });
}
