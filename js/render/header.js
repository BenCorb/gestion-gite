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
  matchesQuickFilter,
  parseIsoDate,
  sumRecognizedRevenue,
} from "../utils.js";
import { icon } from "../icons.js";
import { getBookingRequestStatusLabel, getReservationsForDate, sameDay, getReservationsForMonth, getReservationsForYear, getActiveReservations, getTotalNights, buildPlatformBreakdown, attachPhotoDragHandlers, createComparisonCard, renderBreakdownCard, renderPlatformCard, renderEmptyBreakdown, renderSimpleMetricCard, buildTopRooms, formatAverageNights } from "./report-utils.js";

export function renderHeader(state, elements) {
  const name = state.settings.propertyName;
  elements.propertyTitle.textContent = name;
  ["property-title-sidebar", "property-title-menu"].forEach((id) => {
    document.getElementById(id).textContent = name;
  });
  document.title = `${name} — Gestion`;
  if (state.lastSyncedAt) {
    const syncText = `Synchronisé à ${state.lastSyncedAt.toLocaleTimeString("fr-FR", {
      hour: "2-digit",
      minute: "2-digit",
    })}`;
    elements.syncStatus.textContent = syncText;
    ["sync-status-sidebar", "sync-status-menu"].forEach((id) => {
      document.getElementById(id).textContent = syncText;
    });
  }
}

const PHONE_TITLES = {
  alerts: "Alertes",
  reservations: "Réservations",
  requests: "Demandes",
  planning: "Planning",
  reports: "Bilans",
  settings: "Paramètres",
};

// Grand titre des écrans sur téléphone, repris en petit dans la barre du haut au défilement.
export function renderPhoneTitle(state, elements) {
  const month = state.calendarDate.toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
  const title = PHONE_TITLES[state.activeTab] || month.charAt(0).toUpperCase() + month.slice(1);
  elements.phoneTitle.textContent = title;
  elements.phoneTopbarTitle.textContent = title;
}

export function renderTabBadges(state) {
  const pendingRequests = (state.bookingRequests || []).filter((r) => r.status === "new").length;
  const updateBadge = (selector, count) => {
    document.querySelectorAll(selector).forEach((el) => {
      el.textContent = count;
      el.classList.toggle("is-hidden", count <= 0);
    });
  };
  updateBadge('[data-tab-badge="requests"]', pendingRequests);
  updateBadge('[data-tab-badge-mobile="requests"]', pendingRequests);
}

export function renderTopStats(state, elements) {
  const today = new Date();
  const reservationsOnly = getReservationsByType(state, "reservation");
  const activeReservations = reservationsOnly.filter(
    (reservation) => reservation.status !== "cancelled",
  );
  const arrivalsToday = activeReservations.filter((r) => sameDay(parseIsoDate(r.arrivalDate), today));
  const pendingRequests = (state.bookingRequests || []).filter((r) => r.status === "new").length;
  const currentMonthKey = `${today.getFullYear()}-${today.getMonth() + 1}`;
  const thisMonth = reservationsOnly.filter((reservation) => {
    const date = parseIsoDate(reservation.arrivalDate);
    return `${date.getFullYear()}-${date.getMonth() + 1}` === currentMonthKey;
  });
  const activeThisMonth = thisMonth.filter((reservation) => reservation.status !== "cancelled");
  const monthRevenue = sumRecognizedRevenue(thisMonth);
  const stats = [
    {
      label: "Arrivées aujourd'hui",
      value: arrivalsToday.length,
      meta: arrivalsToday.length
        ? arrivalsToday.map((r) => escapeHtml(r.clientName || "")).filter(Boolean).slice(0, 2).join(" · ")
        : "Aucune arrivée",
    },
    {
      label: "Demandes à traiter",
      value: pendingRequests,
      meta: pendingRequests ? `Voir l'onglet Demandes` : "Aucune en attente",
      tone: pendingRequests > 0 ? "accent" : null,
    },
    {
      label: "CA du mois",
      value: formatCurrency(state, monthRevenue),
      meta: `${activeThisMonth.length} réservation${activeThisMonth.length > 1 ? "s" : ""}`,
      tone: "positive",
    },
  ];

  elements.topStats.innerHTML = stats
    .map(
      (stat) => `
        <article class="stat-card${stat.tone ? " stat-card--" + stat.tone : ""}">
          <div class="stat-card-label">${escapeHtml(stat.label)}</div>
          <div class="stat-card-value">${stat.value}</div>
          ${stat.meta ? `<div class="stat-card-meta">${stat.meta}</div>` : ""}
        </article>
      `,
    )
    .join("");
}
