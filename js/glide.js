// Fait glisser le fond du choix actif d'un bouton à l'autre.
// Le conteneur porte `data-glide` ; ses boutons actifs, `aria-pressed="true"` ;
// leur texte est dans un <span>, affiché par-dessus l'indicateur.
const resizeObserver = new ResizeObserver((entries) => {
  entries.forEach((entry) => updateGlide(entry.target, { animate: false }));
});
const observed = new WeakSet();
const targets = new WeakMap();

export function updateGlide(container, { animate = true } = {}) {
  if (!observed.has(container)) {
    observed.add(container);
    resizeObserver.observe(container);
  }
  if (!container.offsetWidth) {
    return;
  }

  const pressed = [...container.querySelectorAll('[aria-pressed="true"]')];
  const indicators = [...container.querySelectorAll(":scope > .glide-indicator")];
  // Un indicateur dont le bouton n'est plus actif part vers le nouveau choix.
  const free = indicators.filter((indicator) => !pressed.includes(targets.get(indicator)));

  pressed.forEach((button) => {
    let indicator = indicators.find((item) => targets.get(item) === button) || free.shift();
    const isNew = !indicator;
    if (isNew) {
      indicator = document.createElement("span");
      indicator.className = "glide-indicator";
      container.append(indicator);
    }
    targets.set(indicator, button);
    if (isNew || !animate) {
      indicator.style.transition = "none";
    }
    indicator.style.transform = `translate(${button.offsetLeft}px, ${button.offsetTop}px)`;
    indicator.style.width = `${button.offsetWidth}px`;
    indicator.style.height = `${button.offsetHeight}px`;
    if (isNew || !animate) {
      void indicator.offsetWidth;
      indicator.style.transition = "";
    }
  });
  free.forEach((indicator) => indicator.remove());
}
