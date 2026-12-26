const CLOSE_DISTANCE = 130;
const FLICK_DISTANCE = 30;
const FLICK_SPEED = 0.5; // px par ms

/**
 * Ferme un panneau en le glissant vers le bas, depuis son en-tête (`handle`) ou
 * depuis son contenu (`scroller`) quand celui-ci est tout en haut.
 * `onClose` reçoit le décalage atteint et peut refuser : le panneau revient alors en place.
 */
export function attachSheetDrag({ sheet, handle, scroller, backdrop, isEnabled = () => true, onClose }) {
  let drag = null;

  const getScroller = () => (scroller ? sheet.querySelector(scroller) : sheet);

  function start(x, y, fromHandle) {
    drag = { x, y, fromHandle, active: false, offset: 0, lastY: y, lastTime: performance.now(), speed: 0 };
  }

  function move(x, y) {
    if (!drag) {
      return false;
    }
    const deltaX = x - drag.x;
    const deltaY = y - drag.y;
    if (!drag.active) {
      if (Math.hypot(deltaX, deltaY) < 4) {
        return false;
      }
      const isScroll = !drag.fromHandle && (deltaY <= 0 || getScroller().scrollTop > 0);
      if (isScroll || Math.abs(deltaX) > Math.abs(deltaY)) {
        drag = null;
        return false;
      }
      drag.active = true;
      backdrop.classList.add("is-dragging");
      if (sheet.contains(document.activeElement)) {
        document.activeElement.blur();
      }
    }
    const now = performance.now();
    if (now > drag.lastTime) {
      drag.speed = (0.6 * (y - drag.lastY)) / (now - drag.lastTime) + 0.4 * drag.speed;
    }
    drag.lastY = y;
    drag.lastTime = now;
    drag.offset = Math.max(0, deltaY);
    sheet.style.transform = `translateY(${drag.offset}px)`;
    backdrop.style.setProperty("--sheet-dim", Math.max(0, 1 - drag.offset / sheet.offsetHeight));
    return true;
  }

  function end({ cancelled = false } = {}) {
    if (!drag) {
      return;
    }
    const { active, offset } = drag;
    const speed = performance.now() - drag.lastTime > 90 ? 0 : drag.speed;
    drag = null;
    if (!active) {
      return;
    }
    // Repart de la position du doigt : la transition CSS du panneau fait le reste.
    void sheet.offsetWidth;
    backdrop.classList.remove("is-dragging");
    sheet.style.transform = "";
    backdrop.style.removeProperty("--sheet-dim");
    if (!cancelled && (offset > CLOSE_DISTANCE || (offset > FLICK_DISTANCE && speed > FLICK_SPEED))) {
      onClose(offset);
    }
  }

  sheet.addEventListener(
    "touchstart",
    (event) => {
      if (event.touches.length > 1) {
        end({ cancelled: true });
        return;
      }
      if (!isEnabled()) {
        return;
      }
      const fromHandle = Boolean(event.target.closest(handle));
      const content = getScroller();
      const fromTop = content.contains(event.target) && content.scrollTop <= 0 && !event.target.closest("textarea");
      if (fromHandle || fromTop) {
        start(event.touches[0].clientX, event.touches[0].clientY, fromHandle);
      }
    },
    { passive: true },
  );
  sheet.addEventListener(
    "touchmove",
    (event) => {
      if (move(event.touches[0].clientX, event.touches[0].clientY) && event.cancelable) {
        event.preventDefault();
      }
    },
    { passive: false },
  );
  sheet.addEventListener("touchend", () => end());
  sheet.addEventListener("touchcancel", () => end({ cancelled: true }));

  sheet.addEventListener("mousedown", (event) => {
    if (event.button !== 0 || !isEnabled() || !event.target.closest(handle) || event.target.closest("button")) {
      return;
    }
    event.preventDefault();
    start(event.clientX, event.clientY, true);
    const handleMove = (moveEvent) => move(moveEvent.clientX, moveEvent.clientY);
    window.addEventListener("mousemove", handleMove);
    window.addEventListener(
      "mouseup",
      () => {
        window.removeEventListener("mousemove", handleMove);
        end();
      },
      { once: true },
    );
  });
}
