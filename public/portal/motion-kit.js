/**
 * Motion (motion.dev) press/tap + Anime.js timelines for the Field Atlas.
 * Soft-fails if a library is unavailable so the atlas still works.
 */
const reduced =
  typeof matchMedia === "function" &&
  matchMedia("(prefers-reduced-motion: reduce)").matches;

let motionPress = null;
let motionAnimate = null;
let anime = window.anime || null;

async function loadMotion() {
  if (reduced) return;
  try {
    const mod = await import("https://cdn.jsdelivr.net/npm/motion@12.23.12/+esm");
    motionPress = mod.press || mod.default?.press || null;
    motionAnimate = mod.animate || mod.default?.animate || null;
  } catch {
    motionPress = null;
    motionAnimate = null;
  }
}

function fallbackTap(node) {
  node.addEventListener(
    "pointerdown",
    () => {
      node.style.transform = "scale(0.97)";
    },
    { passive: true },
  );
  const reset = () => {
    node.style.transform = "";
  };
  node.addEventListener("pointerup", reset, { passive: true });
  node.addEventListener("pointerleave", reset, { passive: true });
  node.addEventListener("pointercancel", reset, { passive: true });
}

function tapTarget(node) {
  if (!node || reduced) return;
  if (motionPress && motionAnimate) {
    try {
      motionPress(node, (element) => {
        motionAnimate(element, { scale: 0.97 }, { duration: 0.14 });
        return () => motionAnimate(element, { scale: 1 }, { duration: 0.16 });
      });
      return;
    } catch {
      /* fall through */
    }
  }
  fallbackTap(node);
}

export function bindTap(root = document) {
  if (reduced) return;
  const nodes = root.querySelectorAll(
    "button, .inspire-row, .iaa-check, .atlas-pin, .pin-card, #tabs button, .explore-tasks button",
  );
  nodes.forEach((node) => {
    if (node.dataset.tapBound) return;
    node.dataset.tapBound = "1";
    tapTarget(node);
  });
}

export function riseIn(selector, opts = {}) {
  const nodes = [...document.querySelectorAll(selector)];
  if (!nodes.length || reduced || !anime) {
    nodes.forEach((n) => {
      n.style.opacity = "1";
      n.style.transform = "none";
    });
    return;
  }
  nodes.forEach((n) => {
    n.style.opacity = "0";
    n.style.transform = "translateY(12px)";
  });
  anime({
    targets: nodes,
    opacity: [0, 1],
    translateY: [12, 0],
    delay: anime.stagger(opts.stagger ?? 45),
    duration: opts.duration ?? 420,
    easing: "easeOutCubic",
  });
}

export function popDialog(dialog) {
  if (!dialog || reduced || !anime) return;
  const sheet = dialog.querySelector(".detail-sheet, #record-content, h1");
  anime({
    targets: sheet || dialog,
    opacity: [0, 1],
    scale: [0.96, 1],
    translateY: [16, 0],
    duration: 320,
    easing: "easeOutCubic",
  });
}

export function pulsePin(node) {
  if (!node || reduced || !anime) return;
  anime({
    targets: node,
    scale: [1, 1.14, 1],
    duration: 420,
    easing: "easeOutElastic(1, .7)",
  });
}

export async function initMotionKit() {
  anime = window.anime || anime;
  await loadMotion();
  bindTap(document);
  riseIn("#location-context, #map-shell, #panel, #tabs button", {
    stagger: 35,
  });
  const observer = new MutationObserver(() => bindTap(document));
  observer.observe(document.body, { childList: true, subtree: true });
  document.addEventListener("atlas:list-updated", () =>
    riseIn(".inspire-row, .iaa-check, .atlas-chart-card", { stagger: 40 }),
  );
  document.addEventListener("atlas:dialog-open", (event) =>
    popDialog(event.detail || document.getElementById("record-dialog")),
  );
  document.addEventListener("atlas:pin-hot", (event) =>
    pulsePin(event.detail),
  );
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => initMotionKit());
} else {
  initMotionKit();
}
