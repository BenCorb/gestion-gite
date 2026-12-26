import {
  dateToIso,
  escapeHtml,
  getCalendarLabel,
  getEntryType,
  getRoomColor,
  pluralize,
} from "../utils.js";

const WEEKDAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];

// Jours comptés en entiers : les changements d'heure ne décalent rien.
const toDayNumber = (iso) => Date.parse(`${iso}T00:00:00Z`) / 86400000;

export function getVisibleStays(state) {
  return state.reservations.filter(
    (item) => !(getEntryType(item) === "reservation" && item.status === "cancelled"),
  );
}

// Séjours présents un jour donné, jour de départ compris puisque la bande s'y termine.
export function getStaysTouchingDate(state, iso) {
  return getVisibleStays(state)
    .filter((item) => item.arrivalDate <= iso && item.departureDate >= iso)
    .sort((a, b) => a.arrivalDate.localeCompare(b.arrivalDate));
}

// Chaque séjour garde la même ligne d'une semaine à l'autre ; un départ et une arrivée le même jour la partagent.
function assignLanes(stays) {
  const laneEnds = [];
  return [...stays]
    .sort((a, b) => a.arrivalDate.localeCompare(b.arrivalDate) || String(a.id).localeCompare(String(b.id)))
    .map((stay) => {
      const start = toDayNumber(stay.arrivalDate);
      const end = toDayNumber(stay.departureDate);
      let lane = laneEnds.findIndex((laneEnd) => laneEnd <= start);
      if (lane < 0) {
        lane = laneEnds.length;
      }
      laneEnds[lane] = end;
      return { stay, start, end, lane };
    });
}

export function renderCalendarBands(state, baseDate) {
  const year = baseDate.getFullYear();
  const month = baseDate.getMonth();
  const offset = (baseDate.getDay() + 6) % 7;
  const weekCount = Math.ceil((offset + new Date(year, month + 1, 0).getDate()) / 7);
  const stays = assignLanes(getVisibleStays(state));
  const todayIso = dateToIso(new Date());

  const weeks = Array.from({ length: weekCount }, (_, week) => {
    const dates = Array.from({ length: 7 }, (_day, index) => new Date(year, month, 1 - offset + week * 7 + index));
    const weekStart = toDayNumber(dateToIso(dates[0]));
    const weekStays = stays.filter((item) => item.start < weekStart + 7 && item.end >= weekStart);
    const laneCount = Math.max(2, ...weekStays.map((item) => item.lane + 1));
    return `
      <div class="band-week" style="--lanes: ${laneCount}">
        ${dates.map((date) => renderDay(state, date, month, todayIso)).join("")}
        ${weekStays.map((item) => renderBand(state, item, weekStart)).join("")}
      </div>
    `;
  }).join("");

  return `
    <div class="band-weekdays" aria-hidden="true">${WEEKDAYS.map((day) => `<span>${day}</span>`).join("")}</div>
    ${weeks}
  `;
}

function renderDay(state, date, month, todayIso) {
  const iso = dateToIso(date);
  const classes = ["band-day"];
  if (date.getMonth() !== month) {
    classes.push("is-outside");
  }
  if (iso === todayIso) {
    classes.push("is-today");
  }
  const label = date.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
  return `
    <button class="${classes.join(" ")}" type="button" data-calendar-date="${iso}"
      aria-pressed="${iso === state.calendarSelectedDate}"
      aria-label="${label}, ${pluralize(getStaysTouchingDate(state, iso).length, "séjour")}"
    ><span>${date.getDate()}</span></button>
  `;
}

// La bande va du milieu du jour d'arrivée au milieu du jour de départ.
function renderBand(state, { stay, start, end, lane }, weekStart) {
  const startsBefore = start < weekStart;
  const endsAfter = end > weekStart + 6;
  const from = startsBefore ? 0 : start - weekStart + 0.5;
  const to = endsAfter ? 7 : end - weekStart + 0.5;
  const classes = [
    "band",
    startsBefore && "starts-before",
    endsAfter && "ends-after",
    getEntryType(stay) === "block" ? "is-block" : stay.status === "pending" && "is-pending",
  ].filter(Boolean);
  const color = `--room-color: ${escapeHtml(getRoomColor(state, stay.roomId))}`;
  return `<span class="${classes.join(" ")}" aria-hidden="true" style="${color}; --lane: ${lane}; --from: ${from}; --span: ${to - from}">${
    to - from >= 1 ? escapeHtml(getCalendarLabel(stay)) : ""
  }</span>`;
}
