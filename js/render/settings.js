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
  sumAmounts,
} from "../utils.js";
import { icon } from "../icons.js";
import { getBookingRequestStatusLabel, getReservationsForDate, sameDay, getReservationsForMonth, getReservationsForYear, getActiveReservations, getTotalNights, buildPlatformBreakdown, attachPhotoDragHandlers, createComparisonCard, renderBreakdownCard, renderPlatformCard, renderEmptyBreakdown, renderSimpleMetricCard, buildTopRooms, formatAverageNights } from "./report-utils.js";

function collapseSeoText(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function shortenSeoDescription(value, limit = 160) {
  const text = collapseSeoText(value);
  if (text.length <= limit) return text;
  const words = text.slice(0, limit - 1).replace(/[ ,;:-]+$/, "").split(" ");
  if (words.length > 1) words.pop();
  return `${words.join(" ")}…`;
}

function getSeoPresentation(settings) {
  const site = settings.site || {};
  const seo = site.seo || {};
  const address = site.addressDetails || {};
  const locality = collapseSeoText(address.addressLocality);
  const automaticTitle = `${locality ? `Chambres d’hôtes à ${locality}` : "Chambres d’hôtes"} | ${settings.propertyName || "Mon gîte"}`;
  return {
    title: collapseSeoText(seo.titleOverride) || automaticTitle,
    description: shortenSeoDescription(
      seo.descriptionOverride || site.intro || site.giteDescription || settings.description || "",
    ),
  };
}

function getSeoReadiness(settings) {
  const site = settings.site || {};
  const seo = site.seo || {};
  const address = site.addressDetails || {};
  const presentation = getSeoPresentation(settings);
  const errors = [];
  const warnings = [];
  let validUrl = false;
  try {
    const url = new URL(seo.publicUrl || "");
    const isLocal = ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
    validUrl = (url.protocol === "https:" || (isLocal && url.protocol === "http:"))
      && url.pathname === "/" && !url.search && !url.hash;
  } catch (_) {
    validUrl = false;
  }
  if (!validUrl) errors.push("URL publique HTTPS à la racine du domaine");
  if (["", "mon gîte", "mon gite"].includes(collapseSeoText(settings.propertyName).toLowerCase())) errors.push("nom du gîte personnalisé");
  if (!address.streetAddress || !address.postalCode || !address.addressLocality || !address.addressCountry) errors.push("adresse structurée complète");
  if (!presentation.description) errors.push("introduction ou présentation");
  if (!(settings.rooms || []).some((room) => room.publicVisible !== false)) errors.push("au moins une chambre publique");
  const publicRooms = (settings.rooms || []).filter((room) => room.publicVisible !== false);
  if (!site.heroImageUrl && !(site.gitePhotos || []).length && !publicRooms.some((room) => (room.photos || []).length)) warnings.push("image sociale manquante");
  if (!site.phone) warnings.push("téléphone public manquant");
  if (!site.email) warnings.push("email public manquant");
  if (publicRooms.some((room) => !room.description)) warnings.push("description détaillée manquante pour certaines chambres");
  return { errors, warnings, presentation };
}

export function renderSeoPanel(elements, settings) {
  const seo = settings.site?.seo || {};
  const readiness = getSeoReadiness(settings);
  elements.seoTitlePreview.textContent = readiness.presentation.title;
  elements.seoUrlPreview.textContent = seo.publicUrl || "https://votre-domaine.fr/";
  elements.seoDescriptionPreview.textContent = readiness.presentation.description || "La description apparaîtra ici.";
  elements.seoPublishButton.textContent = seo.published ? "Dépublier des moteurs" : "Publier la vitrine";
  elements.seoPublishButton.className = seo.published ? "danger-button" : "primary-button";
  elements.seoReadiness.innerHTML = `
    <strong>${seo.published ? "Vitrine indexable" : "Vitrine non publiée"}</strong>
    ${readiness.errors.length ? `<p>${seo.published ? "Configuration historique à compléter" : "Avant publication"} : ${readiness.errors.map(escapeHtml).join(" · ")}</p>` : "<p>Les informations obligatoires sont prêtes.</p>"}
    ${readiness.warnings.length ? `<p class="meta">Conseils : ${readiness.warnings.map(escapeHtml).join(" · ")}</p>` : ""}
  `;
  elements.seoReadiness.dataset.state = seo.published ? (readiness.errors.length ? "legacy" : "published") : "draft";
  elements.seoChecklist.classList.toggle("is-hidden", !seo.published);
  try {
    elements.seoSitemapLink.href = new URL("sitemap.xml", seo.publicUrl).href;
  } catch (_) {
    elements.seoSitemapLink.href = "/sitemap.xml";
  }
}

// Chaque équipement n'est à traduire qu'une fois, même s'il sert dans plusieurs chambres.
function getAmenityTerms(rooms) {
  const terms = rooms.flatMap((room) => (room.amenityGroups || []).flatMap((group) => [group.name, ...(group.items || [])]));
  return [...new Set(terms.filter(Boolean))];
}

function renderAmenityTerms(settings) {
  const terms = getAmenityTerms(settings.rooms || []);
  if (!terms.length) return "";
  const translations = settings.site?.translations?.en?.terms || {};
  return `
    <div class="full-width">
      <h3>Équipements en anglais</h3>
      <p class="meta">Chaque mot se traduit une seule fois pour toutes les chambres. Un nouvel équipement apparaît ici après la sauvegarde.</p>
    </div>
    ${terms.map((term) => `
      <label>
        <span>${escapeHtml(term)}</span>
        <input type="text" lang="en" data-en-term="${escapeHtml(term)}" value="${escapeHtml(translations[term] || "")}" />
      </label>
    `).join("")}
  `;
}

export function renderSettingsForm(ctx) {
  const { actions, elements, state } = ctx;
  elements.propertyNameInput.value = state.settings.propertyName;
  elements.currencyInput.value = state.settings.currency || "EUR";
  elements.siteHeadlineInput.value = state.settings.site?.headline || "";
  elements.siteSubtitleInput.value = state.settings.site?.subtitle || "";
  elements.siteIntroInput.value = state.settings.site?.intro || "";
  elements.siteGiteTitleInput.value = state.settings.site?.giteTitle || "Le gîte";
  elements.siteGiteDescriptionInput.value = state.settings.site?.giteDescription || "";
  const address = state.settings.site?.addressDetails || {};
  const seo = state.settings.site?.seo || {};
  elements.siteAddressStreetInput.value = address.streetAddress || "";
  elements.siteAddressPostalCodeInput.value = address.postalCode || "";
  elements.siteAddressLocalityInput.value = address.addressLocality || "";
  elements.siteAddressRegionInput.value = address.addressRegion || "";
  elements.siteAddressCountryInput.value = address.addressCountry || "FR";
  elements.seoPublicUrlInput.value = seo.publicUrl || "";
  elements.seoTitleOverrideInput.value = seo.titleOverride || "";
  elements.seoDescriptionOverrideInput.value = seo.descriptionOverride || "";
  elements.seoPublishedInput.value = seo.published ? "true" : "false";
  elements.sitePhoneInput.value = state.settings.site?.phone || "";
  elements.siteEmailInput.value = state.settings.site?.email || "";
  elements.notifyEmailInput.value  = state.settings.notifications?.notifyEmail  || "";
  elements.smtpHostInput.value     = state.settings.notifications?.smtpHost     || "";
  elements.smtpPortInput.value     = state.settings.notifications?.smtpPort     || "587";
  elements.smtpUserInput.value     = state.settings.notifications?.smtpUser     || "";
  elements.smtpPasswordInput.value = state.settings.notifications?.smtpPassword || "";
  elements.smtpPasswordInput.placeholder = state.settings.notifications?.smtpConfigured
    ? "•••••••• (laisser vide pour conserver)"
    : "Mot de passe SMTP";
  elements.siteBodyFontSelect.value = state.settings.site?.bodyFont || "lato";
  elements.siteHeadingFontSelect.value = state.settings.site?.headingFont || "playfair";
  elements.siteLogoUrl.value = state.settings.site?.logoUrl || "";
  elements.siteHeroUrl.value = state.settings.site?.heroImageUrl || "";
  const english = state.settings.site?.translations?.en || {};
  elements.settingsForm.querySelectorAll("[data-en-field]").forEach((input) => {
    input.value = english[input.dataset.enField] || "";
  });
  elements.amenityTermsEditor.innerHTML = renderAmenityTerms(state.settings);
  renderSeoPanel(elements, state.settings);
  elements.siteMediaPreview.innerHTML = [
    state.settings.site?.logoUrl ? `<img src="${escapeHtml(state.settings.site.logoUrl)}" alt="Logo" />` : "",
    state.settings.site?.heroImageUrl ? `<img src="${escapeHtml(state.settings.site.heroImageUrl)}" alt="Photo principale" />` : "",
  ].join("");
  elements.siteGitePhotosPreview.innerHTML = (state.settings.site?.gitePhotos || [])
    .map(
      (photo, index) => `
        <figure draggable="true" data-drag-index="${index}">
          <img src="${escapeHtml(photo.url)}" alt="${escapeHtml(photo.alt || "Le gîte")}" />
          <button class="danger-button" type="button" data-remove-gite-photo="${index}">Retirer</button>
        </figure>
      `,
    )
    .join("");
  attachPhotoDragHandlers(elements.siteGitePhotosPreview, "gite", actions);

  const previousRooms = [...elements.roomsEditor.querySelectorAll("[data-room-editor]")];
  const knownRoomIds = previousRooms.map((editor) => editor.dataset.roomEditor);
  const openRoomIds = previousRooms.filter((editor) => editor.open).map((editor) => editor.dataset.roomEditor);
  // Une chambre qui vient d'être ajoutée s'ouvre directement.
  const isRoomOpen = (room) =>
    openRoomIds.includes(room.id) || (previousRooms.length > 0 && !knownRoomIds.includes(room.id));

  elements.roomsEditor.innerHTML = state.settings.rooms
    .map(
      (room) => `
        <details class="room-editor" data-room-editor="${room.id}" ${isRoomOpen(room) ? "open" : ""}>
          <summary class="settings-summary">
            <span class="room-editor-name" ${getRoomStyle(state, room.id)}>${escapeHtml(room.name)}</span>
            ${icon("chevronDown", 18)}
          </summary>
          <div class="room-editor-main">
            <label>
              <span>Nom de la chambre</span>
              <input type="text" data-room-name="${room.id}" value="${escapeHtml(room.name)}" />
            </label>
            <label>
              <span>Couleur</span>
              <select class="color-select" data-room-color="${room.id}">
                ${getRoomColorOptions(room.color)}
              </select>
            </label>
            <label class="checkbox-card compact-checkbox">
              <input type="checkbox" data-room-visible="${room.id}" ${room.publicVisible !== false ? "checked" : ""} />
              <span>Visible vitrine</span>
            </label>
            <label class="checkbox-card compact-checkbox">
              <input type="checkbox" data-room-booking-requests="${room.id}" ${room.bookingRequestsEnabled !== false ? "checked" : ""} />
              <span>Demandes directes</span>
            </label>
          </div>
          <div class="form-grid">
            <label>
              <span>Résumé vitrine · français</span>
              <input type="text" data-room-summary="${room.id}" value="${escapeHtml(room.summary || "")}" />
            </label>
            <label>
              <span>Résumé vitrine · anglais</span>
              <input type="text" lang="en" data-en-room="${room.id}" data-en-key="summary" value="${escapeHtml(english.rooms?.[room.id]?.summary || "")}" />
            </label>
            <label>
              <span>Capacité</span>
              <input type="number" min="1" data-room-capacity="${room.id}" value="${escapeHtml(room.capacity || 2)}" />
            </label>
            <label>
              <span>Prix indicatif par nuit</span>
              <input type="text" data-room-price="${room.id}" value="${escapeHtml(room.price || "")}" />
            </label>
            <div class="full-width settings-section nested-settings-section">
              <div class="section-header">
                <h3>Équipements</h3>
                <button class="secondary-button" type="button" data-add-amenity-group="${room.id}">Ajouter une catégorie</button>
              </div>
              <div class="stack-list">
                ${(room.amenityGroups || [])
                  .map(
                    (group, index) => `
                      <div class="inline-editor amenity-group-row" data-amenity-group-room="${room.id}">
                        <input type="text" data-amenity-group-name value="${escapeHtml(group.name || "")}" placeholder="Salle de bain, Cuisine..." />
                        <input type="text" data-amenity-group-items value="${escapeHtml((group.items || []).join(", "))}" placeholder="Douche, Serviettes..." />
                        <button class="danger-button" type="button" data-remove-amenity-group="${room.id}" data-amenity-group-index="${index}">Retirer</button>
                      </div>
                    `,
                  )
                  .join("")}
              </div>
            </div>
            <div class="full-width settings-section nested-settings-section">
              <div class="section-header">
                <h3>Liens de réservation</h3>
                <button class="secondary-button" type="button" data-add-booking-link="${room.id}">Ajouter un lien</button>
              </div>
              <div class="stack-list">
                ${(room.bookingLinks || [])
                  .map(
                    (link, index) => `
                      <div class="inline-editor booking-link-row" data-booking-link-room="${room.id}">
                        <input type="text" data-booking-link-label value="${escapeHtml(link.label || "")}" placeholder="Airbnb, Booking..." />
                        <input type="url" data-booking-link-url value="${escapeHtml(link.url || "")}" placeholder="https://..." />
                        <button class="danger-button" type="button" data-remove-booking-link="${room.id}" data-booking-link-index="${index}">Retirer</button>
                      </div>
                    `,
                  )
                  .join("")}
              </div>
            </div>
            <label>
              <span>Description vitrine · français</span>
              <textarea rows="3" data-room-description="${room.id}">${escapeHtml(room.description || "")}</textarea>
            </label>
            <label>
              <span>Description vitrine · anglais</span>
              <textarea rows="3" lang="en" data-en-room="${room.id}" data-en-key="description">${escapeHtml(english.rooms?.[room.id]?.description || "")}</textarea>
            </label>
            <label>
              <span>Ajouter une photo</span>
              <input type="file" accept="image/*" data-room-photo-upload="${room.id}" />
            </label>
            <input type="hidden" data-room-photos="${room.id}" value="${escapeHtml(JSON.stringify(room.photos || []))}" />
            <div class="media-preview full-width">
              ${(room.photos || [])
                .map(
                  (photo, index) => `
                    <figure draggable="true" data-drag-room="${room.id}" data-drag-index="${index}">
                      <img src="${escapeHtml(photo.url)}" alt="${escapeHtml(photo.alt || room.name)}" />
                      <button class="danger-button" type="button" data-remove-room-photo="${room.id}" data-photo-index="${index}">Retirer</button>
                    </figure>
                  `,
                )
                .join("")}
            </div>
            <button class="danger-button full-width" type="button" data-delete-room="${room.id}">Supprimer cette chambre</button>
          </div>
        </details>
      `,
    )
    .join("");

  elements.platformsEditor.innerHTML = state.settings.platforms
    .map(
      (platform, index) => `
        <div class="inline-editor">
          <input type="text" aria-label="Plateforme ${index + 1}" data-platform-index="${index}" value="${escapeHtml(platform)}" />
          <button class="danger-button" type="button" data-delete-platform="${index}">Supprimer</button>
        </div>
      `,
    )
    .join("");

  elements.roomsEditor.querySelectorAll("[data-delete-room]").forEach((button) => {
    button.addEventListener("click", () => actions.removeRoom(button.dataset.deleteRoom));
  });
  elements.siteGitePhotosPreview.querySelectorAll("[data-remove-gite-photo]").forEach((button) => {
    button.addEventListener("click", () => actions.removeGitePhoto(Number(button.dataset.removeGitePhoto)));
  });
  elements.roomsEditor.querySelectorAll("[data-room-photo-upload]").forEach((input) => {
    input.addEventListener("change", () => actions.uploadRoomPhoto(input.dataset.roomPhotoUpload, input.files?.[0]));
  });
  elements.roomsEditor.querySelectorAll("[data-add-booking-link]").forEach((button) => {
    button.addEventListener("click", () => actions.addRoomBookingLink(button.dataset.addBookingLink));
  });
  elements.roomsEditor.querySelectorAll("[data-add-amenity-group]").forEach((button) => {
    button.addEventListener("click", () => actions.addRoomAmenityGroup(button.dataset.addAmenityGroup));
  });
  elements.roomsEditor.querySelectorAll("[data-remove-amenity-group]").forEach((button) => {
    button.addEventListener("click", () =>
      actions.removeRoomAmenityGroup(button.dataset.removeAmenityGroup, Number(button.dataset.amenityGroupIndex)),
    );
  });
  elements.roomsEditor.querySelectorAll("[data-remove-booking-link]").forEach((button) => {
    button.addEventListener("click", () =>
      actions.removeRoomBookingLink(button.dataset.removeBookingLink, Number(button.dataset.bookingLinkIndex)),
    );
  });
  elements.roomsEditor.querySelectorAll("[data-remove-room-photo]").forEach((button) => {
    button.addEventListener("click", () => actions.removeRoomPhoto(button.dataset.removeRoomPhoto, Number(button.dataset.photoIndex)));
  });
  attachPhotoDragHandlers(elements.roomsEditor, "room", actions);
  elements.platformsEditor.querySelectorAll("[data-delete-platform]").forEach((button) => {
    button.addEventListener("click", () => actions.removePlatform(Number(button.dataset.deletePlatform)));
  });
}
