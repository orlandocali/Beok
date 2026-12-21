document.documentElement.classList.add("js");

const themeToggle = document.querySelector("#theme-toggle");
const themeToggleLabel = document.querySelector("#theme-toggle-label");
const lightThemeColor = document.querySelector("#theme-color-light");
const darkThemeColor = document.querySelector("#theme-color-dark");

function setTheme(theme) {
  const isDark = theme === "dark";
  document.documentElement.dataset.theme = theme;
  themeToggle.setAttribute("aria-pressed", String(isDark));
  themeToggle.setAttribute(
    "aria-label",
    isDark ? themeToggle.dataset.themeDarkAria : themeToggle.dataset.themeLightAria,
  );
  themeToggleLabel.textContent = isDark
    ? themeToggle.dataset.themeDarkLabel
    : themeToggle.dataset.themeLightLabel;
  lightThemeColor.media = isDark ? "not all" : "all";
  darkThemeColor.media = isDark ? "all" : "not all";
}

let savedTheme;
try {
  savedTheme = localStorage.getItem("beok-theme");
} catch (error) {
  console.warn("No se pudo restaurar la preferencia de tema.", error);
}

const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
let hasThemeOverride = savedTheme === "dark" || savedTheme === "light";
setTheme(
  hasThemeOverride ? savedTheme : systemTheme.matches ? "dark" : "light",
);
function listenToMediaChange(media, listener) {
  if (typeof media.addEventListener === "function") {
    media.addEventListener("change", listener);
  } else if (typeof media.addListener === "function") {
    media.addListener(listener);
  }
}

listenToMediaChange(systemTheme, (event) => {
  if (!hasThemeOverride) setTheme(event.matches ? "dark" : "light");
});
themeToggle.addEventListener("click", () => {
  const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  setTheme(theme);
  hasThemeOverride = true;
  try {
    localStorage.setItem("beok-theme", theme);
  } catch (error) {
    console.warn("No se pudo guardar la preferencia de tema.", error);
  }
});

const languageMenu = document.querySelector(".language-menu");
if (languageMenu) {
  document.addEventListener("click", (event) => {
    if (languageMenu.open && event.target instanceof Node && !languageMenu.contains(event.target)) {
      languageMenu.open = false;
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") languageMenu.open = false;
  });
}

const wr=document.querySelectorAll("[data-word-reveal],[data-reveal]"),hasIO="IntersectionObserver"in window,reduce=matchMedia("(prefers-reduced-motion: reduce)");
if(hasIO&&!reduce.matches){
 const io=new IntersectionObserver(e=>e.forEach(x=>{if(x.isIntersecting){x.target.classList.add("is-revealed");io.unobserve(x.target)}}));
 wr.forEach(el=>{if(el.hasAttribute("data-word-reveal"))el.classList.add("word-reveal-ready");io.observe(el)});
}
if (hasIO && !reduce.matches) {
  const revealObserver = new IntersectionObserver((entries) => {
    entries.filter((entry) => entry.isIntersecting).forEach((entry, index) => {
      entry.target.style.transitionDelay = `${Math.min(index, 5) * 0.08}s`;
      entry.target.classList.remove("reveal-pending");
      revealObserver.unobserve(entry.target);
    });
  }, { rootMargin: "0px 0px -10% 0px" });
  document.querySelectorAll(".rv").forEach((element) => {
    revealObserver.observe(element);
    element.classList.add("reveal-pending");
  });
}
if(hasIO)document.querySelectorAll(".band").forEach(b=>{b.classList.add("is-offscreen");new IntersectionObserver(([e])=>b.classList.toggle("is-offscreen",!e.isIntersecting)).observe(b)});
const a=document.querySelector(".mobile-action"),s=document.querySelector(".hero"),b=document.querySelector("#comprar"),f=document.querySelector("footer");
if(a&&s&&b&&f&&hasIO){const o=new IntersectionObserver(e=>e.forEach(x=>a.classList.toggle(x.target===s?"passed":x.target===b?"buy-near":"footer-near",x.target===s?!x.isIntersecting&&x.boundingClientRect.bottom<=0:x.isIntersecting)));o.observe(s);o.observe(b);o.observe(f)}

document.querySelectorAll(".faq details").forEach(d=>d.querySelector("summary").addEventListener("click",e=>{if(!d.open||reduce.matches)return;e.preventDefault();d.classList.add("closing");setTimeout(()=>{d.open=false;d.classList.remove("closing")},180)}));