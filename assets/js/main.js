// Self-hosted GSAP core and ScrollTrigger are pinned to 3.13.0.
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
if(hasIO)document.querySelectorAll(".band").forEach(b=>{b.classList.add("is-offscreen");new IntersectionObserver(([e])=>b.classList.toggle("is-offscreen",!e.isIntersecting)).observe(b)});
const a=document.querySelector(".mobile-action"),s=document.querySelector(".hero"),b=document.querySelector("#comprar"),f=document.querySelector("footer");
if(a&&s&&b&&f&&hasIO){const o=new IntersectionObserver(e=>e.forEach(x=>a.classList.toggle(x.target===s?"passed":x.target===b?"buy-near":"footer-near",x.target===s?!x.isIntersecting&&x.boundingClientRect.bottom<=0:x.isIntersecting)));o.observe(s);o.observe(b);o.observe(f)}

document.querySelectorAll(".faq details").forEach(d=>d.querySelector("summary").addEventListener("click",e=>{if(!d.open||reduce.matches)return;e.preventDefault();d.classList.add("closing");setTimeout(()=>{d.open=false;d.classList.remove("closing")},180)}));

if (!window.gsap || !window.ScrollTrigger) {
  console.error("No se pudieron cargar GSAP y ScrollTrigger; la página permanece visible sin animaciones.");
} else {
  const { gsap, ScrollTrigger } = window;
  gsap.registerPlugin(ScrollTrigger);
  ScrollTrigger.config({ ignoreMobileResize: true });

  const root = document.documentElement;
  const header = document.querySelector("header");
  const heroSlide = document.querySelector(".exploded-hero");
  const explodedArt = document.querySelector(".exploded-art");
  const layers = gsap.utils.toArray(".exploded-layer");
  const layerByName = new Map(layers.map((layer) => [layer.dataset.layer, layer]));

  // Physical top-to-bottom order of the stack, so layers never cross each other.
  const spreadOrder = ["cream", "coconut", "almond", "cornstarch", "bicarbonate", "beeswax", "jar"];
  const REVEAL_FROM = { autoAlpha: 0, y: 24 };
  const REVEAL_TO = { autoAlpha: 1, y: 0, duration: 0.65, ease: "power2.out" };

  const delayOf = (element, index) => {
    const delay = Number.parseFloat(getComputedStyle(element).getPropertyValue("--d"));
    return Number.isFinite(delay) ? delay : index * 0.08;
  };

  const media = gsap.matchMedia();
  media.add(
    {
      reduceMotion: "(prefers-reduced-motion: reduce)",
      desktop: "(min-width: 1001px)",
      mobile: "(max-width: 1000px)",
    },
    (context) => {
      const { reduceMotion, desktop, mobile } = context.conditions;
      const reveals = gsap.utils.toArray(".rv");

      if (reduceMotion) {
        root.classList.remove("motion-ready", "exploded-motion");
        gsap.set([...reveals, ...layers], { clearProps: "transform,opacity,visibility" });
        return;
      }

      root.classList.add("motion-ready");
      if (desktop) root.classList.add("exploded-motion");

      // 1) Pinned exploded view FIRST: ScrollTriggers must be created in page
      //    order so everything below the hero accounts for the pin spacing.
      if (desktop && heroSlide && explodedArt) {
        gsap.set(layers, { y: 0, rotation: 0, autoAlpha: 1 });

        const lid = layerByName.get("lid");
        const lidRotation =
          Number.parseFloat(getComputedStyle(lid).getPropertyValue("--static-rotation")) || -6;
        const spreadY = (layer) => () =>
          explodedArt.offsetHeight * Number(layer.dataset.spread);

        const timeline = gsap.timeline({
          defaults: { ease: "power1.inOut" },
          scrollTrigger: {
            trigger: heroSlide,
            start: () =>
              Math.max(
                0,
                heroSlide.getBoundingClientRect().top + window.scrollY - header.offsetHeight,
              ),
            end: () => `+=${Math.round(window.innerHeight * 2)}`,
            pin: true,
            pinSpacing: true,
            scrub: 0.6,
            anticipatePin: 1,
            invalidateOnRefresh: true,
            refreshPriority: 1,
          },
        });

        timeline.to(lid, { y: spreadY(lid), rotation: lidRotation, duration: 0.6 }, 0);
        spreadOrder.forEach((name, index) => {
          const layer = layerByName.get(name);
          if (layer) timeline.to(layer, { y: spreadY(layer), duration: 0.6 }, 0.25 + index * 0.2);
        });
        // Hold the finished composition while the visitor reads it.
        timeline.to({}, { duration: 0.6 });
      }

      // 2) Reveals: hero plays on load, everything else per element when it
      //    actually enters the viewport (not when its parent does).
      const heroReveals = reveals.filter((el) => heroSlide && heroSlide.contains(el));
      const sectionReveals = reveals.filter((el) => !heroSlide || !heroSlide.contains(el));

      gsap.fromTo(heroReveals, REVEAL_FROM, {
        ...REVEAL_TO,
        delay: (index, element) => delayOf(element, index),
      });

      gsap.set(sectionReveals, REVEAL_FROM);
      ScrollTrigger.batch(sectionReveals, {
        start: "top 90%",
        once: true,
        interval: 0.1,
        batchMax: 6,
        onEnter: (batch) => gsap.to(batch, { ...REVEAL_TO, stagger: 0.08 }),
      });

      // 3) Mobile / tablet: no pin. Layers fade in and settle into the same
      //    final spread the desktop timeline ends on.
      if (mobile && explodedArt) {
        const staticOffset = (layer) =>
          (layer.offsetHeight *
            Number.parseFloat(getComputedStyle(layer).getPropertyValue("--static-y"))) /
          100;
        const mobileTimeline = gsap.timeline({
          scrollTrigger: {
            trigger: explodedArt,
            start: "top 82%",
            toggleActions: "play none none none",
            invalidateOnRefresh: true,
          },
        });

        layers.forEach((layer, index) => {
          mobileTimeline.fromTo(
            layer,
            { autoAlpha: 0, y: () => staticOffset(layer) + 22 },
            { autoAlpha: 1, y: () => staticOffset(layer), duration: 0.3, ease: "power2.out" },
            index * 0.15,
          );
        });
      }

      // Cleanup when a media condition changes (GSAP does not undo class
      // changes or observers by itself).
      return () => {
        root.classList.remove("motion-ready", "exploded-motion");
      };
    },
  );

  const eagerImagesDecoded = Promise.all(
    Array.from(document.images)
      .filter((image) => image.loading !== "lazy")
      .map((image) =>
        image.decode().catch((error) => {
          console.error(`No se pudo decodificar la imagen ${image.currentSrc}.`, error);
        }),
      ),
  );

  Promise.all([document.fonts.ready, eagerImagesDecoded]).then(() =>
    ScrollTrigger.refresh(),
  );
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) ScrollTrigger.refresh();
  });
}