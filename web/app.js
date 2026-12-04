const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const SHOTS = [
  {
    src: "img/pvspecial.jpg",
    alt: "YouTube Music playing NewJeans Ditto with NewSync showing synchronized Korean lyrics, romanization, Indonesian translation, and the translation menu.",
    caption: "Player view on YouTube Music: word-by-word timing, romanization, and translation in the lyrics tab."
  },
  {
    src: "img/pv1.jpg",
    alt: "Fullscreen lyrics for Zero by NewJeans over a deep red background taken from the cover.",
    caption: "Fullscreen, Zero by NewJeans. The mesh takes its red from the cover."
  },
  {
    src: "img/pv2.jpg",
    alt: "Fullscreen lyrics for New Jeans over a teal and indigo animated background.",
    caption: "Fullscreen, New Jeans from the Get Up EP. The active word is highlighted mid-line."
  },
  {
    src: "img/pv3.jpg",
    alt: "Fullscreen lyrics for Hype Boy over a slate-blue background, with upcoming Korean lines blurred below the active line.",
    caption: "Fullscreen, Hype Boy by NewJeans. Lines that are not active are blurred."
  },
  {
    src: "img/pv4.jpg",
    alt: "Fullscreen lyrics for How Sweet over a dark amber and green background.",
    caption: "Fullscreen, How Sweet by NewJeans. A darker cover gives a darker mesh."
  }
];

const img = document.getElementById("preview-img");
const caption = document.getElementById("preview-caption");
const chips = Array.from(document.querySelectorAll("#preview-chips md-filter-chip"));

function showShot(index) {
  const shot = SHOTS[index];
  if (!shot || !img) return;
  chips.forEach((chip, i) => { chip.selected = i === index; });
  if (caption) caption.textContent = shot.caption;
  if (img.getAttribute("src") === shot.src) return;

  img.classList.add("is-swapping");
  const next = new Image();
  const apply = () => {
    img.src = shot.src;
    img.alt = shot.alt;
    img.classList.remove("is-swapping");
  };
  next.onload = apply;
  next.onerror = apply;
  next.src = shot.src;
}

chips.forEach((chip, i) => chip.addEventListener("click", () => showShot(i)));

await customElements.whenDefined("md-tabs");

/* Page tabs: scroll to a section, and follow the section in view */
const pageTabs = document.getElementById("page-tabs");
const sectionIds = ["overview", "features", "install", "privacy"];
const sections = sectionIds.map((id) => document.getElementById(id));
let programmatic = false;
let programmaticTimer = 0;

function goTo(index) {
  const target = sections[index];
  if (!target) return;
  programmatic = true;
  clearTimeout(programmaticTimer);
  programmaticTimer = setTimeout(() => { programmatic = false; }, reduceMotion ? 80 : 800);
  target.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
  history.replaceState(null, "", "#" + sectionIds[index]);
}

pageTabs.addEventListener("change", () => goTo(pageTabs.activeTabIndex));

const spy = new IntersectionObserver((entries) => {
  if (programmatic) return;
  for (const entry of entries) {
    if (entry.isIntersecting) pageTabs.activeTabIndex = sections.indexOf(entry.target);
  }
}, { rootMargin: "-30% 0px -60% 0px", threshold: 0 });
sections.forEach((s) => s && spy.observe(s));

document.querySelectorAll('a[href^="#"], md-outlined-button[href^="#"]').forEach((link) => {
  link.addEventListener("click", (e) => {
    const id = link.getAttribute("href").slice(1);
    const index = sectionIds.indexOf(id);
    if (index < 0) return;
    e.preventDefault();
    pageTabs.activeTabIndex = index;
    goTo(index);
  });
});

/* Install tabs: show the panel that belongs to the selected browser */
const installTabs = document.getElementById("install-tabs");
const panels = Array.from(document.querySelectorAll(".install-panel"));

function showPanel() {
  const active = installTabs.querySelectorAll("md-primary-tab")[installTabs.activeTabIndex];
  const targetId = active && active.getAttribute("aria-controls");
  panels.forEach((p) => { p.hidden = p.id !== targetId; });
}

installTabs.addEventListener("change", showPanel);
showPanel();

const hashIndex = sectionIds.indexOf(location.hash.slice(1));
if (hashIndex > 0) {
  pageTabs.activeTabIndex = hashIndex;
  requestAnimationFrame(() => goTo(hashIndex));
}
