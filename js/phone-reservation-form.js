import { updateGlide } from "./glide.js";
import { icon } from "./icons.js";
import {
  calculateNights,
  dateToIso,
  escapeHtml,
  formatCurrency,
  getEntryType,
  getRoomName,
  getRoomStyle,
  parseIsoDate,
  pluralize,
} from "./utils.js";

/**
 * Habillage téléphone du formulaire de réservation : boutons à toucher et calendrier.
 * Les champs du formulaire restent la seule source de vérité ; ici, on les lit et on les remplit.
 */
export function createPhoneReservationForm({ elements, state, getSelectedBlockRoomIds, onDatesChange }) {
  const form = elements.reservationForm;
  const choices = [...form.querySelectorAll("[data-choice]")];
  const picker = form.querySelector("#phone-date-picker");
  const summary = form.querySelector("#phone-form-summary");
  const title = document.getElementById("reservation-modal-phone-title");
  const amountHint = form.querySelector("#amount-per-night");
  let month = new Date();
  let picking = "arrival";
  let errors = {};

  const isBlock = () => elements.bookingType.value === "block";
  const getRoomIds = () => (isBlock() ? getSelectedBlockRoomIds() : [elements.roomId.value].filter(Boolean));
  const getArrival = () => elements.arrivalDate.value;
  const getDeparture = () => elements.departureDate.value;

  // Séjours qui occupent les chambres choisies, hors celui qu'on modifie.
  function getOccupiedStays() {
    if (!isBlock() && elements.reservationStatus.value === "cancelled") {
      return [];
    }
    const roomIds = getRoomIds();
    return state.reservations.filter(
      (item) =>
        roomIds.includes(item.roomId) &&
        !(getEntryType(item) === "reservation" && item.status === "cancelled") &&
        item.id !== elements.reservationId.value &&
        !(item.groupId && item.groupId === elements.reservationGroupId.value),
    );
  }

  const overlaps = (stays, from, to) => stays.some((stay) => from < stay.departureDate && to > stay.arrivalDate);
  const isOccupied = (stays, iso) => stays.some((stay) => iso >= stay.arrivalDate && iso < stay.departureDate);

  function open({ arrivalDate = "" } = {}) {
    errors = {};
    picking = "arrival";
    if (arrivalDate) {
      const freeRoom = state.settings.rooms.find((room) => {
        elements.roomId.value = room.id;
        return !isOccupied(getOccupiedStays(), arrivalDate);
      });
      if (freeRoom) {
        elements.arrivalDate.value = arrivalDate;
        picking = "departure";
      } else {
        elements.roomId.value = state.settings.rooms[0]?.id || "";
      }
    }
    const reference = getArrival() || arrivalDate;
    month = reference ? parseIsoDate(reference) : new Date();
    sync({ animate: false });
  }

  function sync({ animate = true } = {}) {
    renderChoices(animate);
    renderPicker();
    renderSummary();
    renderErrors();
  }

  function renderChoices(animate) {
    choices.forEach((container) => {
      const select = document.getElementById(container.dataset.choice);
      const options = [...select.options];
      const signature = JSON.stringify([
        options.map((option) => [option.value, option.text]),
        select === elements.roomId ? state.settings.rooms.map((room) => room.color) : "",
      ]);
      if (container.dataset.signature !== signature) {
        container.dataset.signature = signature;
        container.innerHTML = options
          .map(
            (option) => `
              <button type="button" data-value="${escapeHtml(option.value)}">
                <span>${
                  select === elements.roomId
                    ? `<i class="room-swatch" ${getRoomStyle(state, option.value)} aria-hidden="true"></i>`
                    : ""
                }${escapeHtml(option.text)}</span>
              </button>`,
          )
          .join("");
      }
      container.querySelectorAll("button").forEach((button) => {
        button.setAttribute("aria-pressed", String(button.dataset.value === select.value));
      });
      updateGlide(container, { animate });
    });
  }

  function renderPicker() {
    const arrival = getArrival();
    const departure = getDeparture();
    const stays = getOccupiedStays();
    const year = month.getFullYear();
    const monthIndex = month.getMonth();
    const offset = (new Date(year, monthIndex, 1).getDay() + 6) % 7;
    const dayCount = new Date(year, monthIndex + 1, 0).getDate();
    const choosesDeparture = picking === "departure" && arrival;

    const days = Array.from({ length: dayCount }, (_, index) => {
      const date = new Date(year, monthIndex, index + 1);
      const iso = dateToIso(date);
      const isFree = choosesDeparture && iso > arrival ? !overlaps(stays, arrival, iso) : !isOccupied(stays, iso);
      const classes = [];
      if (iso === arrival) {
        classes.push("is-arrival", departure ? "" : "is-alone");
      } else if (iso === departure) {
        classes.push("is-departure");
      } else if (arrival && departure && iso > arrival && iso < departure) {
        classes.push("is-between");
      }
      const isEdge = iso === arrival || iso === departure;
      const label = date.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
      return `<button type="button" data-date="${iso}" class="${classes.join(" ")}" ${isFree || isEdge ? "" : "disabled"} aria-label="${label}${
        iso === arrival ? ", arrivée" : iso === departure ? ", départ" : isFree ? "" : ", occupé"
      }">${index + 1}</button>`;
    }).join("");

    const cell = (field, label, value) => `
      <button type="button" data-pick="${field}" class="${picking === field ? "is-active" : ""}">
        ${label}<b>${
          value
            ? parseIsoDate(value).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" })
            : "À choisir"
        }</b>
      </button>`;
    const hint = !arrival
      ? "Touchez le jour d'arrivée, puis le jour de départ."
      : choosesDeparture
        ? "Touchez maintenant le jour de départ."
        : "Les jours barrés sont déjà occupés.";

    picker.innerHTML = `
      <div class="phone-dates">${cell("arrival", "Arrivée", arrival)}${cell("departure", "Départ", departure)}</div>
      <div class="phone-month">
        <button type="button" data-month="-1" aria-label="Mois précédent">${icon("chevronLeft", 22)}</button>
        <span aria-live="polite">${month.toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}</span>
        <button type="button" data-month="1" aria-label="Mois suivant">${icon("chevronRight", 22)}</button>
      </div>
      <div class="phone-days">${"<span></span>".repeat(offset)}${days}</div>
      <p class="phone-dates-hint">${hint}</p>
    `;
  }

  function renderSummary() {
    const arrival = getArrival();
    const departure = getDeparture();
    const nights = arrival && departure ? calculateNights(arrival, departure) : 0;
    const shortDate = (iso) => parseIsoDate(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
    summary.textContent = [
      getRoomIds()
        .map((roomId) => getRoomName(state, roomId))
        .join(", ") || "Aucune chambre",
      nights > 0 ? `${shortDate(arrival)} au ${shortDate(departure)}` : "dates à choisir",
      nights > 0 ? pluralize(nights, "nuit") : "",
    ]
      .filter(Boolean)
      .join(" · ");
    const amount = Number(elements.amount.value);
    const symbol = formatCurrency(state, 0).replace(/[\d\s.,]/g, "");
    amountHint.textContent =
      nights > 0 && amount > 0 ? `${symbol}, soit ${formatCurrency(state, amount / nights)} par nuit` : symbol;

    const isEdit = Boolean(elements.reservationId.value);
    title.textContent = `${isEdit ? "Modifier le" : "Nouveau"} ${isBlock() ? "blocage" : "séjour"}`;
  }

  function findErrors() {
    const found = {};
    const arrival = getArrival();
    const departure = getDeparture();
    if (isBlock() && !getRoomIds().length) {
      found.rooms = "Choisissez au moins une chambre.";
    }
    if (!arrival || !departure || departure <= arrival) {
      found.dates = "Choisissez l'arrivée et le départ.";
    } else if (overlaps(getOccupiedStays(), arrival, departure)) {
      found.dates = isBlock()
        ? "Une des chambres est déjà occupée à ces dates."
        : "Cette chambre est déjà occupée à ces dates.";
    }
    if (!isBlock()) {
      if (!elements.clientName.value.trim() || !elements.clientContact.value.trim()) {
        found.client = "Indiquez le nom et un contact.";
      }
      if (!elements.platform.value) {
        found.platform = "Choisissez une plateforme.";
      }
      if (elements.amount.value === "" || !(Number(elements.amount.value) >= 0)) {
        found.amount = "Indiquez un montant, 0 si le séjour est offert.";
      }
    }
    return found;
  }

  function renderErrors() {
    form.querySelectorAll("[data-error]").forEach((element) => {
      const message = errors[element.dataset.error] || "";
      element.hidden = !message;
      if (element.textContent !== message) {
        element.textContent = message;
      }
    });
  }

  // Une erreur affichée disparaît dès qu'elle est corrigée, sans en ajouter d'autres.
  function clearFixedErrors() {
    const current = findErrors();
    Object.keys(errors).forEach((key) => {
      if (current[key]) {
        errors[key] = current[key];
      } else {
        delete errors[key];
      }
    });
  }

  function validate() {
    errors = findErrors();
    renderErrors();
    const first = [...form.querySelectorAll("[data-error]:not([hidden])")].sort(
      (a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top,
    )[0];
    first?.scrollIntoView({ block: "center" });
    return !first;
  }

  function pickDate(iso) {
    const arrival = getArrival();
    const departure = getDeparture();
    if (picking === "departure" && arrival && iso > arrival) {
      elements.departureDate.value = iso;
      picking = "arrival";
    } else {
      const keepsDeparture = departure > iso && !overlaps(getOccupiedStays(), iso, departure);
      elements.arrivalDate.value = iso;
      if (!keepsDeparture) {
        elements.departureDate.value = "";
      }
      picking = "departure";
    }
    onDatesChange();
  }

  function refresh() {
    clearFixedErrors();
    sync();
  }

  choices.forEach((container) => {
    container.addEventListener("click", (event) => {
      const button = event.target.closest("button");
      if (!button) {
        return;
      }
      const select = document.getElementById(container.dataset.choice);
      select.value = button.dataset.value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
  });

  picker.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) {
      return;
    }
    const { date, month: delta, pick } = button.dataset;
    if (date) {
      pickDate(date);
    } else if (delta) {
      month = new Date(month.getFullYear(), month.getMonth() + Number(delta), 1);
    } else {
      picking = pick === "departure" && !getArrival() ? "arrival" : pick;
      const value = pick === "departure" ? getDeparture() || getArrival() : getArrival();
      month = value ? parseIsoDate(value) : month;
    }
    refresh();
    const [attribute, value] = Object.entries({ date, month: delta, pick }).find(([, item]) => item);
    picker.querySelector(`[data-${attribute}="${value}"]`)?.focus({ preventScroll: true });
  });

  form.addEventListener("change", (event) => {
    const changesRoom = event.target === elements.roomId || elements.blockRoomsSelector.contains(event.target);
    if (changesRoom && getArrival() && getDeparture()) {
      const { dates } = findErrors();
      if (dates) {
        errors.dates = dates;
      }
    }
    if (event.target === elements.bookingType) {
      errors = {};
    }
    refresh();
  });
  form.addEventListener("input", () => {
    clearFixedErrors();
    renderSummary();
    renderErrors();
  });

  return { open, sync, validate };
}
