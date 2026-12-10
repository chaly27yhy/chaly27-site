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
const tvExhibit = document.querySelector(".tv-exhibit");
let preferredSection = location.hash.slice(1);
let currentSection;
let pinnedAtEnd;
let viewWidth = window.innerWidth;
let landscape = viewWidth > window.innerHeight;
let readingPosition;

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

function updateNavigation() {
  // A scroll event can precede resize. Keep the last position from the old layout.
  if (window.innerWidth !== viewWidth) return;
  selectSection();
  const inset = anchorInset();
  let section = document.getElementById(currentSection);
  // The TV has no navigation entry, but occupies its own row in both layouts.
  if ((section.id === "showcase" || section.id === "workbench") && tvExhibit.getBoundingClientRect().top <= inset) {
    section = tvExhibit;
  }
  const { top, height } = section.getBoundingClientRect();
  readingPosition = window.scrollY > 0 && { section, progress: Math.min(1, Math.max(0, (inset - top) / height)) };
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
    const { section, progress } = readingPosition;
    const { top, height } = section.getBoundingClientRect();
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
  if (!wink.hasAttribute("src")) wink.src = wink.dataset.src;
}

mascot.hidden = false;
wink.addEventListener("load", () => mascot.classList.add("wink-ready"));
if (document.readyState === "complete") loadWink();
else window.addEventListener("load", loadWink, { once: true });

function clearReply() {
  clearTimeout(speechTimer);
  speech.textContent = "";
}

function positionReply() {
  const rect = mascot.getBoundingClientRect();
  const center = rect.left + rect.width / 2;
  const { clientWidth, clientHeight } = document.documentElement;
  message.classList.remove("beside");
  message.style.top = "";
  const needed = message.offsetHeight + 14;
  const below = rect.top - mast.offsetHeight < needed;
  message.classList.toggle("below", below);
  // In a short landscape viewport neither vertical direction may fit.
  if (below && clientHeight - rect.bottom < needed) {
    const right = center < clientWidth / 2;
    message.classList.add("beside");
    message.style.setProperty("--room", (right ? clientWidth - rect.right : rect.left) - 18 + "px");
    message.style.left = (right ? rect.width + 10 : -message.offsetWidth - 10) + "px";
    const top = Math.min(rect.top, clientHeight - message.offsetHeight - 8);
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
function showReply() {
  loadWink();
  clearTimeout(winkTimer);
  clearTimeout(speechTimer);
  mascot.classList.add("is-winking");
  speech.textContent = nextReply();
  positionReply();
  winkTimer = setTimeout(() => mascot.classList.remove("is-winking"), 650);
  speechTimer = setTimeout(clearReply, 4500);
}
mascotButton.addEventListener("click", event => {
  if (!suppressClick || !event.detail) showReply();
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
      // "nearest" can do nothing while history is still scrolling to the old layout.
      trigger.scrollIntoView({ block: "center", behavior: "instant" });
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
