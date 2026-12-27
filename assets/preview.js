// Both exhibits use the same image controls. The plain link still opens the
// original if dialogs or scripting are unavailable.
function prepareImage(dialog, trigger) {
  const frame = dialog.querySelector(".preview-frame");
  const surface = frame.querySelector(".preview-image");
  const image = surface.querySelector("img");
  const close = dialog.querySelector("[data-close]");
  const controls = document.getElementById("preview-actions").content.cloneNode(true);
  const status = controls.querySelector(".preview-status");
  const retry = status.querySelector("button");
  const less = controls.querySelector('[data-zoom="out"]');
  const more = controls.querySelector('[data-zoom="in"]');
  const fit = controls.querySelector('[data-zoom="reset"]');
  const hint = controls.querySelector(".preview-hint");
  controls.querySelector(".preview-original").href = trigger.href;
  hint.id = dialog.id + "-hint";
  surface.setAttribute("aria-describedby", hint.id);
  frame.append(status);
  frame.after(controls);

  const maxScale = 5;
  let scale = 1, x = 0, y = 0;
  const pointers = new Map();
  let moved = false;
  let lastTap;
  let ignoreClick = false;

  // Disabling or hiding a focused button would leave focus on the document.
  function moveFocusFrom(button) {
    if (document.activeElement === button) {
      (button === surface || surface.disabled ? close : surface).focus();
    }
  }

  function render() {
    const limit = (value, size) => {
      const bound = size * (scale - 1) / 2;
      return Math.min(bound, Math.max(-bound, value));
    };
    x = limit(x, surface.clientWidth);
    y = limit(y, surface.clientHeight);
    image.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    surface.classList.toggle("is-zoomed", scale > 1);
    surface.title = scale > 1 ? "还原大小" : "放大图片";
    const percent = Math.round(scale * 100) + "%";
    if (fit.textContent !== percent) fit.textContent = percent;
    fit.setAttribute("aria-label", "还原大小，当前缩放 " + percent);
    const atMin = surface.disabled || scale === 1;
    const atMax = surface.disabled || scale === maxScale;
    if (atMin) {
      moveFocusFrom(less);
      moveFocusFrom(fit);
    }
    if (atMax) moveFocusFrom(more);
    fit.disabled = less.disabled = atMin;
    more.disabled = atMax;
  }

  function reset() {
    pointers.clear();
    lastTap = null;
    scale = 1;
    x = y = 0;
    render();
  }

  // Screen coordinates relative to the unscaled image centre. Preserve the
  // point under the cursor or the midpoint between two moving fingers.
  function point(event) {
    const rect = surface.getBoundingClientRect();
    return { x: event.clientX - rect.left - rect.width / 2,
      y: event.clientY - rect.top - rect.height / 2 };
  }

  function zoom(next, from = { x: 0, y: 0 }, to = from) {
    const clamped = Math.max(1, Math.min(maxScale, next));
    x = to.x + (x - from.x) * clamped / scale;
    y = to.y + (y - from.y) * clamped / scale;
    scale = clamped;
    render();
  }

  function toggle(at) {
    if (scale > 1) reset();
    else zoom(2, at);
  }
  more.addEventListener("click", () => zoom(scale + .5));
  less.addEventListener("click", () => zoom(scale - .5));
  fit.addEventListener("click", reset);
  surface.addEventListener("click", event => {
    if (!event.detail) toggle();
    else if (!ignoreClick && !moved) toggle(point(event));
  });
  surface.addEventListener("keydown", event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const step = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] }[event.key];
    if (event.key === "+" || event.key === "=") zoom(scale + .5);
    else if (event.key === "-") zoom(scale - .5);
    else if (event.key === "0") reset();
    else if (scale > 1 && step) {
      x += step[0];
      y += step[1];
      render();
    } else return;
    event.preventDefault();
  });

  function gesture() {
    const [a, b = a] = pointers.values();
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) };
  }
  surface.addEventListener("pointerdown", event => {
    if (event.button !== 0 || pointers.size >= 2) return;
    ignoreClick = event.pointerType === "touch";
    moved = pointers.size > 0;
    if (moved) lastTap = null;
    pointers.set(event.pointerId, point(event));
    surface.setPointerCapture(event.pointerId);
  });
  surface.addEventListener("pointermove", event => {
    if (!pointers.has(event.pointerId)) return;
    const from = gesture();
    const pos = point(event);
    if (!moved && Math.hypot(pos.x - from.x, pos.y - from.y) < 5) return;
    moved = true;
    lastTap = null;
    pointers.set(event.pointerId, pos);
    const to = gesture();
    zoom(from.distance ? scale * to.distance / from.distance : scale, from, to);
  });
  surface.addEventListener("pointerup", event => {
    if (!pointers.delete(event.pointerId) || moved || event.pointerType !== "touch") return;
    const pos = point(event);
    if (lastTap && event.timeStamp - lastTap.time < 350 &&
        Math.hypot(pos.x - lastTap.x, pos.y - lastTap.y) < 32) {
      lastTap = null;
      toggle(pos);
    } else {
      lastTap = { ...pos, time: event.timeStamp };
    }
  });
  surface.addEventListener("lostpointercapture", event => {
    if (pointers.delete(event.pointerId)) {
      moved = true;
      lastTap = null;
    }
  });

  function imageState() {
    const ready = image.complete && image.naturalWidth > 0;
    const hideRetry = !image.complete || ready;
    if (!ready) moveFocusFrom(surface);
    surface.disabled = !ready;
    if (hideRetry) moveFocusFrom(retry);
    status.hidden = ready;
    retry.hidden = hideRetry;
    status.querySelector("span").textContent = ready ? "" :
      image.complete ? "图片没加载出来" : "正在加载图片…";
    render();
  }
  retry.addEventListener("click", () => {
    image.src = trigger.href;
    imageState();
  });
  image.addEventListener("load", imageState);
  image.addEventListener("error", imageState);
  window.addEventListener("resize", () => {
    if (dialog.open) render();
  });
  return () => {
    reset();
    image.loading = "eager";
    imageState();
  };
}

document.querySelectorAll("[data-dialog]").forEach(trigger => {
  const dialog = document.getElementById(trigger.dataset.dialog);
  if (typeof dialog?.showModal !== "function") return;
  function isPlainClick(event) {
    return event.button === 0 && !event.defaultPrevented && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
  }
  trigger.setAttribute("aria-haspopup", "dialog");
  const openImage = prepareImage(dialog, trigger);
  let backdropPressed = false;
  let openedAt;
  let closing = false;
  function showPreview() {
    openedAt = { hash: location.hash, top: window.scrollY, width: window.innerWidth };
    closing = false;
    dialog.showModal();
    dialog.scrollTop = 0;
    openImage();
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
});
