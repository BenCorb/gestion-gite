import { icon } from "../icons.js";
import {
  calculateNights,
  escapeHtml,
  formatCurrency,
  formatDate,
  getCalendarLabel,
  getDisplayPlatform,
  getEntryType,
  getRoomName,
  getRoomStyle,
  getStatusLabel,
  parseContact,
  pluralize,
} from "../utils.js";

export function renderContactLinks(contact, name = "") {
  const { phone, email } = parseContact(contact);
  const target = name ? ` ${name}` : "";
  const links = [
    phone && { href: `tel:${phone}`, label: "Appeler", icon: "phone" },
    email && { href: `mailto:${email}`, label: "Écrire", icon: "mail" },
  ].filter(Boolean);
  if (!links.length) {
    return "";
  }
  return `<div class="contact-links">${links
    .map(
      (link) =>
        `<a class="btn btn-secondary btn-sm" href="${escapeHtml(link.href)}" aria-label="${escapeHtml(link.label + target)}">${icon(link.icon, 16)}<span>${link.label}</span></a>`,
    )
    .join("")}</div>`;
}

// Fiche d'un séjour, ouverte depuis le planning ou le calendrier.
export function openStaySheet(ctx, reservationId) {
  const { actions, elements, state } = ctx;
  const reservation = state.reservations.find((item) => String(item.id) === String(reservationId));
  if (!reservation) {
    return;
  }
  const sheet = elements.staySheet;
  const isBlock = getEntryType(reservation) === "block";
  const nights = calculateNights(reservation.arrivalDate, reservation.departureDate);
  const facts = [
    ["Dates", `${formatDate(reservation.arrivalDate)} au ${formatDate(reservation.departureDate)}`],
    ["Durée", pluralize(nights, "nuit")],
    ...(isBlock
      ? []
      : [
          ["Montant", formatCurrency(state, Number(reservation.amount || 0))],
          ["Plateforme", getDisplayPlatform(reservation)],
          ["Contact", reservation.clientContact || "Non renseigné"],
        ]),
    ...(reservation.comment ? [["Commentaire", reservation.comment]] : []),
  ];

  sheet.innerHTML = `
    <header class="stay-sheet-header">
      <h2 id="stay-sheet-title">${escapeHtml(getCalendarLabel(reservation))}</h2>
      <button class="admin-icon-button" type="button" data-stay-close aria-label="Fermer">${icon("close", 18)}</button>
    </header>
    <div class="stay-sheet-tags">
      <span class="room-tag custom-color" ${getRoomStyle(state, reservation.roomId)}>${escapeHtml(getRoomName(state, reservation.roomId))}</span>
      <span class="status-tag status-${escapeHtml(reservation.status || "confirmed")}">${escapeHtml(getStatusLabel(reservation.status))}</span>
    </div>
    <dl class="stay-sheet-facts">
      ${facts.map(([label, value]) => `<div><dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>`).join("")}
    </dl>
    ${isBlock ? "" : renderContactLinks(reservation.clientContact, reservation.clientName)}
    <button class="btn btn-primary btn-full" type="button" data-stay-edit>${icon("edit", 16)}<span>Modifier</span></button>
  `;
  sheet.querySelector("[data-stay-close]").addEventListener("click", () => sheet.close());
  sheet.querySelector("[data-stay-edit]").addEventListener("click", () => {
    sheet.close();
    actions.editReservation(reservation.id);
  });
  sheet.showModal();
}
