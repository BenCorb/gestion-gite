import { phoneLayout } from "../layout.js";
import {
  dateToIso,
  escapeHtml,
  formatDate,
  getCalendarLabel,
  getDisplayPlatform,
  getEntryType,
  getRoomName,
  getRoomStyle,
  getStatusLabel,
  parseIsoDate,
  pluralize,
} from "../utils.js";
import { getStaysTouchingDate, renderCalendarBands } from "./calendar-bands.js";
import { renderPhoneTitle } from "./header.js";
import { getReservationsForDate } from "./report-utils.js";
import { openStaySheet } from "./stay-sheet.js";

const MAX_CELL_ENTRIES = 4;

export function renderCalendar(ctx) {
  const { elements, state } = ctx;
  const baseDate = new Date(state.calendarDate.getFullYear(), state.calendarDate.getMonth(), 1);
  elements.calendarMonthLabel.textContent = baseDate.toLocaleDateString("fr-FR", {
    month: "long",
    year: "numeric",
  });
  const selectedDate = getSelectedCalendarDate(state, baseDate);
  const usesBands = phoneLayout.matches;
  renderPhoneTitle(state, elements);

  elements.calendarGrid.className = usesBands ? "calendar-bands" : "calendar-grid";
  elements.calendarGrid.innerHTML = usesBands ? renderCalendarBands(state, baseDate) : renderCalendarGrid(state, baseDate);
  elements.calendarGrid.querySelectorAll("[data-calendar-date]").forEach((button) => {
    button.addEventListener("click", () => {
      const clickedDate = parseIsoDate(button.dataset.calendarDate);
      state.calendarSelectedDate = button.dataset.calendarDate;
      state.calendarDate = new Date(clickedDate.getFullYear(), clickedDate.getMonth(), 1);
      renderCalendar(ctx);
      elements.calendarGrid.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
    });
  });
  if (elements.calendarAgenda) {
    const selectedIso = dateToIso(selectedDate);
    const entries = usesBands ? getStaysTouchingDate(state, selectedIso) : getReservationsForDate(state, selectedIso);
    elements.calendarAgenda.innerHTML = renderCalendarAgenda(state, selectedDate, entries);
    elements.calendarAgenda.querySelectorAll("[data-stay-id]").forEach((button) => {
      button.addEventListener("click", () => openStaySheet(ctx, button.dataset.stayId));
    });
  }
  elements.calendarLegend.innerHTML =
    state.settings.rooms.map((room) => `<li ${getRoomStyle(state, room.id)}>${escapeHtml(room.name)}</li>`).join("") +
    (usesBands ? `<li class="is-pending">En attente</li>` : "");
}

function renderCalendarGrid(state, baseDate) {
  const weekdays = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
  const cells = weekdays.map((weekday) => `<div class="calendar-weekday">${weekday}</div>`).join("");

  const start = new Date(baseDate);
  const startOffset = (baseDate.getDay() + 6) % 7;
  start.setDate(baseDate.getDate() - startOffset);

  const todayIso = dateToIso(new Date());
  let html = cells;

  for (let index = 0; index < 42; index += 1) {
    const current = new Date(start);
    current.setDate(start.getDate() + index);
    const iso = dateToIso(current);
    const inMonth = current.getMonth() === baseDate.getMonth();
    const reservations = getReservationsForDate(state, iso).sort((a, b) =>
      getRoomName(state, a.roomId).localeCompare(getRoomName(state, b.roomId), "fr"),
    );
    const classes = ["calendar-cell"];

    if (!inMonth) {
      classes.push("muted");
    }
    if (iso === todayIso) {
      classes.push("today");
    }
    if (iso === state.calendarSelectedDate) {
      classes.push("selected");
    }

    const visibleReservations = reservations.slice(
      0,
      reservations.length > MAX_CELL_ENTRIES ? MAX_CELL_ENTRIES - 1 : MAX_CELL_ENTRIES,
    );
    const hiddenCount = reservations.length - visibleReservations.length;

    html += `
      <button
        class="${classes.join(" ")}"
        type="button"
        data-calendar-date="${iso}"
        aria-pressed="${iso === state.calendarSelectedDate ? "true" : "false"}"
        aria-label="${current.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}, ${pluralize(reservations.length, "séjour")}"
      >
        <span class="calendar-day">${current.getDate()}</span>
        <span class="calendar-day-entries">
          ${visibleReservations.map((reservation) => renderCalendarCellEntry(state, reservation)).join("")}
          ${hiddenCount > 0 ? `<span class="calendar-chip calendar-chip-more">+${hiddenCount}</span>` : ""}
        </span>
      </button>
    `;
  }

  return html;
}

function renderCalendarCellEntry(state, reservation) {
  return `
    <span
      class="calendar-chip custom-color ${getEntryType(reservation) === "block" ? "block" : ""}"
      ${getRoomStyle(state, reservation.roomId)}
      title="${escapeHtml(getRoomName(state, reservation.roomId))} - ${escapeHtml(getCalendarLabel(reservation))}"
    >
      <strong>${escapeHtml(getCalendarLabel(reservation))}</strong>
    </span>
  `;
}

function getSelectedCalendarDate(state, baseDate) {
  const selected = state.calendarSelectedDate ? parseIsoDate(state.calendarSelectedDate) : null;
  if (
    !selected ||
    Number.isNaN(selected.getTime()) ||
    selected.getFullYear() !== baseDate.getFullYear() ||
    selected.getMonth() !== baseDate.getMonth()
  ) {
    state.calendarSelectedDate = dateToIso(baseDate);
    return baseDate;
  }
  return selected;
}

function renderCalendarAgenda(state, selectedDate, selectedEntries) {
  return `
    <section class="calendar-agenda-section calendar-day-detail">
      <div class="calendar-agenda-heading">
        <h3>${selectedDate.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}</h3>
        <span>${pluralize(selectedEntries.length, "séjour")}</span>
      </div>
      <div class="calendar-agenda-list">
        ${
          selectedEntries.length
            ? selectedEntries.map((reservation) => renderAgendaItem(state, reservation)).join("")
            : `<p class="calendar-agenda-empty">Aucun séjour ce jour-là.</p>`
        }
      </div>
    </section>
  `;
}

function renderAgendaItem(state, reservation) {
  const details =
    getEntryType(reservation) === "block"
      ? ["Blocage"]
      : [getStatusLabel(reservation.status), getDisplayPlatform(reservation)];
  return `
    <button class="calendar-agenda-item" type="button" data-stay-id="${escapeHtml(reservation.id)}" ${getRoomStyle(state, reservation.roomId)}>
      <strong>${escapeHtml(getCalendarLabel(reservation))}</strong>
      <span>${escapeHtml(getRoomName(state, reservation.roomId))}</span>
      <span>${formatDate(reservation.arrivalDate)} au ${formatDate(reservation.departureDate)}</span>
      <span>${escapeHtml(details.filter(Boolean).join(" · "))}</span>
    </button>
  `;
}
