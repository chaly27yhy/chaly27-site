const menu = document.querySelector("#site-nav");
const menuButton = document.querySelector(".menu-toggle");
const mast = document.querySelector(".mast");
const biliLink = mast.querySelector(".bili-link");
const navigation = Array.from(menu.querySelectorAll("a"));
const destinations = navigation.map(link => document.querySelector(link.hash));
let preferredSection = location.hash.slice(1);
let currentSection;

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
    markSection(destinations.at(-1).id);
    return;
  }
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
window.addEventListener("hashchange", () => {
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
const replies = [
  "路过就坐会儿 ( ´ ▽ ` )ﾉ",
  "有空一起打局求生？",
  "小电视一共拼了 702 枚表情，干杯 🍻",
  "《成都》里那把吉他，是程序替我弹的",
  "我以前发的 CS 录像，署名还是「茶茶」",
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

mascot.querySelector("button").addEventListener("click", () => {
  clearTimeout(winkTimer);
  clearTimeout(speechTimer);
  mascot.classList.add("is-winking");
  speech.textContent = nextReply();
  winkTimer = setTimeout(() => mascot.classList.remove("is-winking"), 650);
  speechTimer = setTimeout(() => { speech.textContent = ""; }, 4500);
});
mascot.hidden = false;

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
      extraPosters[0].querySelector("a").focus({ preventScroll: true });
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
  const isBackdrop = event => {
    if (event.target !== dialog) return false;
    const bounds = dialog.getBoundingClientRect();
    return event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom;
  };
  trigger.addEventListener("click", event => {
    if (!isPlainClick(event)) return;
    dialog.showModal();
    event.preventDefault();
    document.body.style.overflow = "hidden";
  });
  dialog.querySelector("[data-close]").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    backdropPressed = false;
    document.body.style.overflow = "";
    trigger.focus({ preventScroll: true });
  });
  dialog.addEventListener("pointerdown", event => {
    backdropPressed = event.isPrimary && event.button === 0 && isBackdrop(event);
  });
  dialog.addEventListener("pointercancel", () => { backdropPressed = false; });
  dialog.addEventListener("click", event => {
    if (backdropPressed && isBackdrop(event)) dialog.close();
    backdropPressed = false;
  });
}
