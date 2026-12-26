import {
  dateToIso,
  escapeHtml,
  formatDate,
  getCalendarLabel,
  getEntryType,
  getRoomStyle,
  parseIsoDate,
} from "../utils.js";
import { openStaySheet } from "./stay-sheet.js";

const ONE_DAY = 24 * 60 * 60 * 1000;

export function renderPlanning(ctx) {
  const { elements, state } = ctx;
  const year = state.planningDate.getFullYear();
  const month = state.planningDate.getMonth();
  const monthStart = new Date(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const todayIso = dateToIso(new Date());
  elements.planningMonthLabel.textContent = monthStart.toLocaleDateString("fr-FR", {
    month: "long",
    year: "numeric",
  });
  elements.planningGrid.style.setProperty("--planning-days", String(daysInMonth));

  const days = Array.from({ length: daysInMonth }, (_, index) => {
    const date = new Date(year, month, index + 1);
    const classes = [
      dateToIso(date) === todayIso ? "is-today" : "",
      [0, 6].includes(date.getDay()) ? "is-weekend" : "",
    ].join(" ");
    return { number: index + 1, weekday: date.toLocaleDateString("fr-FR", { weekday: "narrow" }), classes };
  });
  // Deux demi-colonnes par jour : une arrivée commence l'après-midi, un départ finit le matin.
  const dayColumn = (day) => `${day * 2} / span 2`;

  const header = `
    <div class="planning-room planning-corner" style="grid-area: 1 / 1">Chambre</div>
    ${days
      .map(
        (day) =>
          `<div class="planning-day ${day.classes}" style="grid-row: 1; grid-column: ${dayColumn(day.number)}"><span>${day.weekday}</span>${day.number}</div>`,
      )
      .join("")}
  `;

  const rows = state.settings.rooms.map((room, index) => {
    const row = index + 2;
    const cells = days
      .map(
        (day) =>
          `<div class="planning-slot ${day.classes}" style="grid-row: ${row}; grid-column: ${dayColumn(day.number)}"></div>`,
      )
      .join("");
    const stays = state.reservations
      .filter((stay) => stay.roomId === room.id && stay.status !== "cancelled")
      .map((stay) => renderPlanningStay(state, stay, { row, monthStart, daysInMonth }))
      .join("");
    return `<div class="planning-room" style="grid-area: ${row} / 1">${escapeHtml(room.name)}</div>${cells}${stays}`;
  });

  elements.planningGrid.innerHTML = header + rows.join("");
  elements.planningGrid.querySelectorAll("[data-stay-id]").forEach((button) => {
    button.addEventListener("click", () => openStaySheet(ctx, button.dataset.stayId));
  });
}

function renderPlanningStay(state, stay, { row, monthStart, daysInMonth }) {
  const dayNumber = (isoDate) => Math.round((parseIsoDate(isoDate) - monthStart) / ONE_DAY) + 1;
  const arrival = dayNumber(stay.arrivalDate);
  const departure = dayNumber(stay.departureDate);
  if (departure < 1 || arrival > daysInMonth) {
    return "";
  }
  const start = arrival < 1 ? 2 : arrival * 2 + 1;
  const end = departure > daysInMonth ? daysInMonth * 2 + 2 : departure * 2 + 1;
  const label = getCalendarLabel(stay);
  const classes = [
    "planning-stay",
    getEntryType(stay) === "block" ? "is-block" : "",
    arrival < 1 ? "continues-before" : "",
    departure > daysInMonth ? "continues-after" : "",
  ].join(" ");
  const description = `${label}, ${formatDate(stay.arrivalDate)} au ${formatDate(stay.departureDate)}`;
  return `<button class="${classes}" type="button" data-stay-id="${escapeHtml(stay.id)}" ${getRoomStyle(
    state,
    stay.roomId,
  ).replace(/"$/, `; grid-row: ${row}; grid-column: ${start} / ${end}"`)} title="${escapeHtml(description)}" aria-label="${escapeHtml(description)}"><span>${escapeHtml(label)}</span></button>`;
}

// Place la journée en cours juste après la colonne des chambres.
export function scrollPlanningToToday(elements) {
  const scroller = elements.planningGrid.parentElement;
  const today = elements.planningGrid.querySelector(".planning-day.is-today");
  const corner = elements.planningGrid.querySelector(".planning-corner");
  scroller.scrollLeft = today ? today.offsetLeft - corner.offsetWidth - today.offsetWidth : 0;
}
