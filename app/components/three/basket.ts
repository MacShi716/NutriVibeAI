/**
 * Flies a small chip from an element into the shopping basket with the Web
 * Animations API. Pure DOM and CSS transforms, no WebGL. Skipped when the
 * user prefers reduced motion or the basket is not on screen.
 */
export function flyToBasket(from: Element, label: string, color = "#2f9e6e"): void {
  if (typeof window === "undefined") return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  const basket = document.querySelector("[data-basket]");
  if (!basket) return;
  const a = from.getBoundingClientRect();
  const b = basket.getBoundingClientRect();
  if (b.bottom < 0 || b.top > window.innerHeight) return;
  const chip = document.createElement("span");
  chip.className = "nv-fly-chip";
  chip.textContent = label.length > 10 ? `${label.slice(0, 9)}…` : label;
  chip.style.setProperty("--chip-color", color);
  chip.style.left = `${a.left + 8}px`;
  chip.style.top = `${a.top + a.height / 2 - 12}px`;
  document.body.appendChild(chip);
  const dx = b.left + b.width / 2 - (a.left + 8) - 30;
  const dy = b.top + b.height * 0.35 - (a.top + a.height / 2 - 12);
  const anim = chip.animate(
    [
      { transform: "translate3d(0,0,0) scale(1) rotate(0deg)", opacity: 1 },
      { transform: `translate3d(${dx * 0.5}px, ${dy * 0.5 - 90}px, 0) scale(1.1) rotate(-12deg)`, opacity: 1, offset: 0.5 },
      { transform: `translate3d(${dx}px, ${dy}px, 0) scale(0.35) rotate(20deg)`, opacity: 0.2 },
    ],
    { duration: 720, easing: "cubic-bezier(.3,.7,.4,1)" }
  );
  const done = () => {
    chip.remove();
    basket.classList.remove("is-bump");
    void (basket as HTMLElement).offsetWidth;
    basket.classList.add("is-bump");
  };
  anim.onfinish = done;
  anim.oncancel = () => chip.remove();
}
