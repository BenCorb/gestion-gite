import { renderAlerts } from "./alerts.js";
import { renderCalendar } from "./calendar.js";
import { renderHeader, renderTabBadges, renderTopStats } from "./header.js";
import { renderPlanning } from "./planning.js";
import { renderReports, initializeReportControls } from "./reports.js";
import { renderBookingRequests } from "./requests.js";
import { renderReservationFormOptions, renderReservationsList } from "./reservations.js";
import { renderSeoPanel, renderSettingsForm } from "./settings.js";

export { renderPhoneTitle } from "./header.js";
export { initializeReportControls } from "./reports.js";
export { scrollPlanningToToday } from "./planning.js";
export { renderReservationFormOptions } from "./reservations.js";
export { renderSeoPanel } from "./settings.js";

export function renderApp(ctx) {
  renderHeader(ctx.state, ctx.elements);
  renderTabBadges(ctx.state);
  renderTopStats(ctx.state, ctx.elements);
  renderAlerts(ctx);
  renderReservationFormOptions(ctx);
  ctx.actions.applyBookingTypeFormState(ctx.elements.bookingType.value || "reservation");
  renderReservationsList(ctx);
  renderCalendar(ctx);
  renderPlanning(ctx);
  renderReports(ctx.state, ctx.elements);
  renderBookingRequests(ctx);
  renderSettingsForm(ctx);
}
