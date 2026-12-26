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
  getRoom,
  getRoomName,
  getRoomStyle,
  getStatusLabel,
  isDateInStay,
  matchesQuickFilter,
  parseIsoDate,
  parseNightlyPrice,
  pluralize,
  sumAmounts,
} from "../utils.js";
import { icon } from "../icons.js";
import { renderContactLinks } from "./stay-sheet.js";
import { getBookingRequestStatusLabel, getReservationsForDate, sameDay, getReservationsForMonth, getReservationsForYear, getActiveReservations, getTotalNights, buildPlatformBreakdown, attachPhotoDragHandlers, createComparisonCard, renderBreakdownCard, renderPlatformCard, renderEmptyBreakdown, renderSimpleMetricCard, buildTopRooms, formatAverageNights } from "./report-utils.js";

export function renderBookingRequests(ctx) {
  const { actions, elements, state } = ctx;
  if (!elements.bookingRequestsList) {
    return;
  }
  const requests = (state.bookingRequests || []).filter((request) => request.status === "new");
  if (!requests.length) {
    elements.bookingRequestsList.innerHTML = `<div class="empty-state"><h3>Aucune demande</h3><p>Les demandes envoyées depuis la vitrine apparaîtront ici.</p></div>`;
    return;
  }
  elements.bookingRequestsList.innerHTML = requests
    .map(
      (request) => {
        const isDraftOpen = state.requestDraftId === request.id;
        return `
          <article class="request-card">
            <header class="request-card-header">
              <div class="request-card-title">
                <h3>${escapeHtml(request.guestName)}</h3>
                <div class="request-card-meta">
                  <span class="room-tag custom-color" ${getRoomStyle(state, request.roomId)}>${escapeHtml(getRoomName(state, request.roomId))}</span>
                  <span class="status-tag status-${escapeHtml(request.status)}">${getBookingRequestStatusLabel(request.status)}</span>
                  <span>${formatDate(request.arrivalDate)} au ${formatDate(request.departureDate)}</span>
                </div>
              </div>
              <span class="request-guest-count">${pluralize(request.guestCount, "voyageur")}</span>
            </header>
            <div class="request-summary-grid">
              <div>
                <strong>Séjour</strong>
                <span>${pluralize(calculateNights(request.arrivalDate, request.departureDate), "nuit")}</span>
              </div>
              <div>
                <strong>Contact</strong>
                <span>${escapeHtml(request.guestContact)}</span>
                ${renderContactLinks(request.guestContact, request.guestName)}
              </div>
              <div>
                <strong>Créée</strong>
                <span>${formatDateTime(request.createdAt)}</span>
              </div>
              <div>
                <strong>Message</strong>
                <span>${escapeHtml(request.message || "Aucun message")}</span>
              </div>
            </div>
            ${
              isDraftOpen
                ? renderRequestDraftPanel(state, request)
                : `<div class="request-action-row">
                    <button class="btn btn-positive btn-md" type="button" data-request-action="prepare-accept" data-request-id="${escapeHtml(request.id)}">Accepter</button>
                    <button class="btn btn-secondary btn-md" type="button" data-request-action="prepare-edit" data-request-id="${escapeHtml(request.id)}">Modifier avant d'accepter</button>
                    <button class="btn btn-danger btn-md" type="button" data-request-action="reject" data-request-id="${escapeHtml(request.id)}">Refuser</button>
                  </div>`
            }
          </article>
        `;
      },
    )
    .join("");
  const amountInput = elements.bookingRequestsList.querySelector("[data-request-amount]");
  if (amountInput) {
    // Le montant suit la chambre et les dates tant qu'il n'a pas été corrigé à la main.
    let isEstimate = amountInput.value === estimateStayAmount(state, readDraftStay(amountInput, state));
    amountInput.addEventListener("input", () => {
      isEstimate = false;
    });
    amountInput
      .closest("[data-request-edit-form]")
      .querySelectorAll("[data-request-room-id], [data-request-arrival-date], [data-request-departure-date]")
      .forEach((field) => {
        field.addEventListener("change", () => {
          if (isEstimate) amountInput.value = estimateStayAmount(state, readDraftStay(amountInput, state));
        });
      });
  }
  elements.bookingRequestsList.querySelectorAll("[data-request-action]").forEach((button) => {
    button.addEventListener("click", () => actions.handleBookingRequestAction(button.dataset.requestId, button.dataset.requestAction));
  });
}

function readDraftStay(amountInput, state) {
  const form = amountInput.closest("[data-request-edit-form]");
  const request = state.bookingRequests.find((item) => item.id === form.dataset.requestEditForm);
  const draft = { ...request, ...(state.requestDraftValues || {}) };
  return {
    roomId: form.querySelector("[data-request-room-id]")?.value || draft.roomId,
    arrivalDate: form.querySelector("[data-request-arrival-date]")?.value || draft.arrivalDate,
    departureDate: form.querySelector("[data-request-departure-date]")?.value || draft.departureDate,
  };
}

// Montant proposé : nuits × prix de la chambre, vide si le prix n'est pas renseigné.
export function estimateStayAmount(state, { roomId, arrivalDate, departureDate }) {
  const price = parseNightlyPrice(getRoom(state, roomId)?.price);
  const nights = calculateNights(arrivalDate, departureDate);
  return price !== null && nights > 0 ? String(Math.round(price * nights * 100) / 100) : "";
}

function renderRequestDraftPanel(state, request) {
  const isEditMode = state.requestDraftMode === "edit";
  const draft = {
    roomId: request.roomId,
    arrivalDate: request.arrivalDate,
    departureDate: request.departureDate,
    clientName: request.guestName,
    clientContact: request.guestContact,
    amount: estimateStayAmount(state, request),
    comment: request.message || "",
    ...(state.requestDraftValues || {}),
  };
  const roomOptions = state.settings.rooms
    .map(
      (room) =>
        `<option value="${room.id}" ${room.id === draft.roomId ? "selected" : ""}>${escapeHtml(room.name)}</option>`,
    )
    .join("");

  return `
    <div class="request-decision-panel" data-request-edit-form="${escapeHtml(request.id)}">
      <div class="request-decision-header">
        <div>
          <h4>Créer la réservation</h4>
          <p>${escapeHtml(getRoomName(state, draft.roomId))}, ${formatDate(draft.arrivalDate)} au ${formatDate(draft.departureDate)}</p>
        </div>
        <button class="btn btn-secondary btn-sm" type="button" data-request-action="${isEditMode ? "prepare-accept" : "prepare-edit"}" data-request-id="${escapeHtml(request.id)}">
          ${isEditMode ? "Mode simple" : "Modifier les détails"}
        </button>
      </div>
      <div class="request-draft-grid ${isEditMode ? "is-edit-mode" : ""}">
        ${
          isEditMode
            ? `<label>
                <span>Chambre</span>
                <select data-request-room-id>${roomOptions}</select>
              </label>
              <label>
                <span>Arrivée</span>
                <input data-request-arrival-date type="date" value="${escapeHtml(draft.arrivalDate)}" />
              </label>
              <label>
                <span>Départ</span>
                <input data-request-departure-date type="date" value="${escapeHtml(draft.departureDate)}" />
              </label>
              <label>
                <span>Client</span>
                <input data-request-client-name type="text" value="${escapeHtml(draft.clientName)}" />
              </label>
              <label>
                <span>Contact</span>
                <input data-request-client-contact type="text" value="${escapeHtml(draft.clientContact)}" />
              </label>`
            : ""
        }
        <label>
          <span>Montant</span>
          <input data-request-amount type="number" min="0" step="0.01" value="${escapeHtml(draft.amount)}" />
        </label>
        <label class="full-width">
          <span>Commentaire réservation</span>
          <textarea data-request-comment rows="2">${escapeHtml(draft.comment)}</textarea>
        </label>
      </div>
      <div class="request-action-row request-action-row-final">
        <button class="btn btn-positive btn-md" type="button" data-request-action="accept" data-request-id="${escapeHtml(request.id)}">Créer la réservation</button>
        <button class="btn btn-secondary btn-md" type="button" data-request-action="cancel-draft" data-request-id="${escapeHtml(request.id)}">Annuler</button>
        <button class="btn btn-danger btn-md" type="button" data-request-action="reject" data-request-id="${escapeHtml(request.id)}">Refuser</button>
      </div>
    </div>
  `;
}
