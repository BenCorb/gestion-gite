import {
  calculateNights,
  countBy,
  dateToIso,
  escapeHtml,
  formatCurrency,
  formatDate,
  formatDateTime,
  getCalendarLabel,
  getDisplayPlatform,
  getEntryType,
  getEntryTypeLabel,
  getReservationsByType,
  getRoomColorOptions,
  getRoomName,
  getRoomStyle,
  getStatusLabel,
  isDateInStay,
  matchesQuickFilters,
  parseIsoDate,
  pluralize,
  sumAmounts,
} from "../utils.js";
import { updateGlide } from "../glide.js";
import { icon } from "../icons.js";
import { renderContactLinks } from "./stay-sheet.js";
import { getBookingRequestStatusLabel, getReservationsForDate, sameDay, getReservationsForMonth, getReservationsForYear, getActiveReservations, getTotalNights, buildPlatformBreakdown, attachPhotoDragHandlers, createComparisonCard, renderBreakdownCard, renderPlatformCard, renderEmptyBreakdown, renderSimpleMetricCard, buildTopRooms, formatAverageNights } from "./report-utils.js";

const RESERVATIONS_PAGE_SIZE = 30;

export function renderReservationFormOptions(ctx) {
  const { actions, elements, state } = ctx;
  const selectedRoomId = elements.roomId.value;
  const selectedPlatform = elements.platform.value;
  const selectedFilterRoom = elements.reservationFilterRoom.value;
  const selectedBlockRoomIds = actions.getSelectedBlockRoomIds();

  elements.roomId.innerHTML = state.settings.rooms
    .map((room) => `<option value="${room.id}">${escapeHtml(room.name)}</option>`)
    .join("");

  elements.platform.innerHTML = state.settings.platforms
    .map((platform) => `<option value="${escapeHtml(platform)}">${escapeHtml(platform)}</option>`)
    .join("");

  const roomFilterOptions = [
    `<option value="">Toutes</option>`,
    ...state.settings.rooms.map((room) => `<option value="${room.id}">${escapeHtml(room.name)}</option>`),
  ];
  elements.reservationFilterRoom.innerHTML = roomFilterOptions.join("");

  elements.blockRoomsSelector.innerHTML = state.settings.rooms
    .map(
      (room) => `
        <label class="checkbox-card" ${getRoomStyle(state, room.id)}>
          <input type="checkbox" value="${room.id}" ${selectedBlockRoomIds.includes(room.id) ? "checked" : ""} />
          <span>${escapeHtml(room.name)}</span>
        </label>
      `,
    )
    .join("");

  if (selectedRoomId && state.settings.rooms.some((room) => room.id === selectedRoomId)) {
    elements.roomId.value = selectedRoomId;
  } else if (state.settings.rooms[0]) {
    elements.roomId.value = state.settings.rooms[0].id;
  }

  if (selectedPlatform && state.settings.platforms.includes(selectedPlatform)) {
    elements.platform.value = selectedPlatform;
  } else if (state.settings.platforms[0]) {
    elements.platform.value = state.settings.platforms[0];
  }

  if (selectedFilterRoom && state.settings.rooms.some((room) => room.id === selectedFilterRoom)) {
    elements.reservationFilterRoom.value = selectedFilterRoom;
  }
}

export function renderReservationsList(ctx) {
  const { actions, elements, state } = ctx;
  const roomFilter = elements.reservationFilterRoom.value;
  const search = elements.reservationSearch.value.trim().toLowerCase();
  const focus = state.reservationFocus;
  const quickFilters = focus ? [] : getQuickFilters(state.quickFilters);
  const reservationSort = getReservationSortValue(state.reservationSort, quickFilters);
  elements.reservationSort.value = reservationSort;
  const allReservationIds = new Set(state.reservations.map((reservation) => String(reservation.id)));
  state.expandedReservationIds = (state.expandedReservationIds || []).filter((id) => allReservationIds.has(String(id)));

  elements.quickFilters.forEach((button) => {
    const isActive = button.dataset.filter === "all" ? !quickFilters.length && !focus : quickFilters.includes(button.dataset.filter);
    button.classList.toggle("active", isActive);
    button.classList.toggle("is-active", isActive);
    button.setAttribute("aria-pressed", String(isActive));
  });
  updateGlide(elements.quickFiltersBar);

  elements.reservationsFocus.classList.toggle("is-hidden", !focus);
  elements.reservationsFocus.querySelector("span").textContent = focus?.label || "";

  const filtered = [...state.reservations]
    .filter((reservation) => !focus || focus.ids.includes(String(reservation.id)))
    .filter((reservation) => !roomFilter || reservation.roomId === roomFilter)
    .filter((reservation) => matchesQuickFilters(quickFilters, reservation))
    .filter((reservation) => {
      if (!search) {
        return true;
      }
      const haystack = [
        reservation.bookingName,
        reservation.clientName,
        reservation.clientContact,
        reservation.comment,
        reservation.status,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(search);
    })
    .sort((a, b) => compareReservations(a, b, reservationSort));

  if (!filtered.length) {
    elements.reservationsList.innerHTML = document.getElementById("empty-state-template").innerHTML;
    elements.reservationsList.querySelector("[data-show-all]").addEventListener("click", actions.showAllReservations);
    return;
  }

  const limit = Math.max(state.reservationLimit, RESERVATIONS_PAGE_SIZE);
  const remaining = filtered.length - limit;
  const cards = filtered
    .slice(0, limit)
    .map((reservation) => {
      const reservationId = String(reservation.id);
      const roomName = getRoomName(state, reservation.roomId);
      const detailsId = `reservation-details-${escapeHtml(reservation.id)}`;
      const cardTitle = getReservationCardTitle(reservation);
      const isExpanded = state.expandedReservationIds.includes(reservationId);
      return `
        <article class="reservation-card ${isExpanded ? "is-expanded" : "is-collapsed"}">
          <div
            class="reservation-card-summary"
            role="button"
            tabindex="0"
            aria-expanded="${String(isExpanded)}"
            aria-controls="${detailsId}"
            data-action="toggle-details"
            data-id="${escapeHtml(reservationId)}"
          >
            <div class="reservation-summary-main">
              <h3>${escapeHtml(cardTitle)}</h3>
              <div class="reservation-meta">
                <span class="room-tag custom-color" ${getRoomStyle(state, reservation.roomId)}>${escapeHtml(roomName)}</span>
                <span class="type-tag ${getEntryType(reservation) === "block" ? "block" : ""}">${getEntryTypeLabel(reservation)}</span>
                <span class="status-tag status-${escapeHtml(reservation.status || "confirmed")}">${getStatusLabel(reservation.status)}</span>
                <span class="platform-tag">${escapeHtml(getDisplayPlatform(reservation))}</span>
              </div>
              <div class="reservation-summary-facts">
                <span>${formatDate(reservation.arrivalDate)} au ${formatDate(reservation.departureDate)}</span>
                <span>${pluralize(calculateNights(reservation.arrivalDate, reservation.departureDate), "nuit")}</span>
              </div>
            </div>
            <div class="reservation-summary-end">
              ${
                getEntryType(reservation) === "reservation"
                  ? reservation.status === "cancelled"
                    ? `<strong class="reservation-summary-amount">Frais encaissés : ${formatCurrency(state, Number(reservation.cancellationFee || 0))}</strong>`
                    : `<strong class="reservation-summary-amount">${formatCurrency(state, Number(reservation.amount || 0))}</strong>`
                  : `<strong class="reservation-summary-amount">Blocage</strong>`
              }
              <span class="reservation-toggle-text">Détails</span>
              <span class="reservation-toggle-indicator" aria-hidden="true">${icon("chevronDown", 18)}</span>
            </div>
          </div>
          <div class="reservation-collapsible ${isExpanded ? "" : "is-hidden"}" id="${detailsId}">
            <div class="reservation-details">
              <div>
                <strong>Client</strong>
                <span>${escapeHtml(reservation.clientName || "Indisponibilité manuelle")}</span>
              </div>
              <div>
                <strong>Contact</strong>
                <span>${escapeHtml(reservation.clientContact || "-")}</span>
                ${renderContactLinks(reservation.clientContact, reservation.clientName)}
              </div>
              <div>
                <strong>Montant du séjour</strong>
                <span>${formatCurrency(state, Number(reservation.amount || 0))}</span>
              </div>
              ${
                getEntryType(reservation) === "reservation" && reservation.status === "cancelled"
                  ? `<div>
                      <strong>Frais d'annulation encaissés</strong>
                      <span>${formatCurrency(state, Number(reservation.cancellationFee || 0))}</span>
                    </div>`
                  : ""
              }
              <div>
                <strong>Nuits</strong>
                <span>${calculateNights(reservation.arrivalDate, reservation.departureDate)}</span>
              </div>
              <div class="full-width">
                <strong>Commentaire</strong>
                <span>${escapeHtml(reservation.comment || "Aucun commentaire")}</span>
              </div>
            </div>
            <div class="reservation-footer">
              <span>Mise à jour : ${formatDateTime(reservation.updatedAt || reservation.createdAt)}</span>
              <div class="form-actions">
                <button class="secondary-button" type="button" data-action="edit" data-id="${escapeHtml(reservation.id)}">
                  Modifier
                </button>
                <button class="danger-button" type="button" data-action="delete" data-id="${escapeHtml(reservation.id)}">
                  Supprimer
                </button>
              </div>
            </div>
          </div>
        </article>
      `;
    })
    .join("");
  elements.reservationsList.innerHTML =
    cards +
    (remaining > 0
      ? `<button class="btn btn-secondary btn-full" type="button" data-show-more>Afficher la suite (${remaining})</button>`
      : "");
  elements.reservationsList.querySelector("[data-show-more]")?.addEventListener("click", () => {
    state.reservationLimit = limit + RESERVATIONS_PAGE_SIZE;
    renderReservationsList(ctx);
    elements.reservationsList.querySelectorAll("[data-action='toggle-details']")[limit]?.focus({ preventScroll: true });
  });

  elements.reservationsList.querySelectorAll("[data-action='toggle-details']").forEach((summary) => {
    const card = summary.closest(".reservation-card");
    const toggleDetails = () => {
      const details = card.querySelector(".reservation-collapsible");
      const reservationId = String(summary.dataset.id || "");
      const isExpanded = summary.getAttribute("aria-expanded") === "true";
      if (reservationId) {
        if (isExpanded) {
          state.expandedReservationIds = (state.expandedReservationIds || []).filter((id) => String(id) !== reservationId);
        } else if (!state.expandedReservationIds.includes(reservationId)) {
          state.expandedReservationIds = [...(state.expandedReservationIds || []), reservationId];
        }
      }
      card.classList.toggle("is-collapsed", isExpanded);
      card.classList.toggle("is-expanded", !isExpanded);
      summary.setAttribute("aria-expanded", String(!isExpanded));
      details.classList.toggle("is-hidden", isExpanded);
    };

    summary.addEventListener("click", toggleDetails);
    summary.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") {
        return;
      }
      event.preventDefault();
      toggleDetails();
    });
  });

  elements.reservationsList.querySelectorAll("[data-action='edit']").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      actions.editReservation(button.dataset.id, button);
    });
  });

  elements.reservationsList.querySelectorAll("[data-action='delete']").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      actions.deleteReservation(button.dataset.id);
    });
  });
}

function getReservationCardTitle(reservation) {
  if (getEntryType(reservation) === "block") {
    return reservation.bookingName || "Blocage";
  }
  return reservation.clientName || reservation.bookingName;
}

// Sans choix explicite : prochaines arrivées d'abord pour l'à-venir, plus récentes d'abord sinon.
function getReservationSortValue(value, quickFilters) {
  if (["arrival-asc", "arrival-desc", "created-asc", "created-desc"].includes(value)) {
    return value;
  }
  return quickFilters.some((filter) => ["today", "upcoming", "month"].includes(filter)) ? "arrival-asc" : "arrival-desc";
}

function getQuickFilters(value) {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((filter) => filter && filter !== "all");
}

function compareReservations(a, b, sortValue) {
  const [sortKey, direction] = sortValue.split("-");
  const primaryA = sortKey === "arrival" ? getArrivalTime(a) : getCreatedTime(a);
  const primaryB = sortKey === "arrival" ? getArrivalTime(b) : getCreatedTime(b);
  const primaryResult = primaryA - primaryB;

  if (primaryResult !== 0) {
    return direction === "asc" ? primaryResult : -primaryResult;
  }

  const arrivalResult = getArrivalTime(a) - getArrivalTime(b);
  const labelResult = getReservationSortLabel(a).localeCompare(getReservationSortLabel(b), "fr");

  return arrivalResult || labelResult || String(a.id || "").localeCompare(String(b.id || ""), "fr");
}

function getArrivalTime(reservation) {
  return parseIsoDate(reservation.arrivalDate).getTime();
}

function getCreatedTime(reservation) {
  return new Date(reservation.createdAt || reservation.updatedAt || reservation.arrivalDate).getTime();
}

function getReservationSortLabel(reservation) {
  return getReservationCardTitle(reservation) || "";
}
