import {
  changeAdminPassword,
  deleteReservationRequest,
  fetchBackup,
  fetchState,
  logoutAdmin,
  restoreBackup,
  saveReservationPayload,
  saveSettingsPayload,
  setApiVersions,
  updateBookingRequest,
  uploadImage,
} from "../api.js";
import { askConfirmation, isConfirmDialogOpen } from "../confirm-dialog.js";
import { phoneLayout } from "../layout.js";
import { createPhoneReservationForm } from "../phone-reservation-form.js";
import { initializeReportControls, renderApp, renderPhoneTitle, renderReservationFormOptions, renderSeoPanel, scrollPlanningToToday } from "../render.js";
import { attachSheetDrag } from "../sheet-drag.js";
import {
  downloadTextFile,
  dateToIso,
  formatCurrency,
  formatDate,
  getDefaultRoomColor,
  getEntryType,
  getReservationsByType,
  getRoomName,
  getStatusLabel,
  hasDuplicates,
  parseIsoDate,
  readJsonFile,
  showToast,
} from "../utils.js";

const LOGIN_PATH = "/gestion/";

// Un seul filtre par groupe : une réservation n'a qu'un statut à la fois.
const QUICK_FILTER_GROUPS = [
  ["today", "upcoming", "month"],
  ["pending", "to-pay", "paid"],
];

export function createActions(ctx) {
  const { elements, setBookingRequests, setReservations, setSettings, setVersions, state } = ctx;
  let autoRefreshIntervalId = null;
  let settingsDirty = false;
  let reservationModalTrigger = null;
  let reservationModalCloseTimer = null;
  let reservationFormSnapshot = "";
  const phoneReservationForm = createPhoneReservationForm({
    elements,
    state,
    getSelectedBlockRoomIds,
    onDatesChange: () => syncDepartureDate(),
  });

  function setSettingsDirty(isDirty) {
    settingsDirty = isDirty;
    elements.settingsSaveStatus.textContent = isDirty ? "Modifications non enregistrées" : "";
  }

  function reportError(error) {
    if (error?.status !== 401) {
      showToast(elements, error.message, true);
      return;
    }
    if (window.confirm("Votre session a expiré. Ouvrir la connexion dans un nouvel onglet pour garder votre saisie ?")) {
      window.open(LOGIN_PATH, "_blank", "noopener");
    }
  }

  function rerender() {
    initializeReportControls(state, elements);
    renderApp({ ...ctx, actions });
  }

  function refreshSeoPreviewFromForm() {
    if (!state.settings) return;
    renderSeoPanel(elements, {
      ...state.settings,
      propertyName: elements.propertyNameInput.value.trim(),
      site: {
        ...state.settings.site,
        intro: elements.siteIntroInput.value.trim(),
        giteDescription: elements.siteGiteDescriptionInput.value.trim(),
        phone: elements.sitePhoneInput.value.trim(),
        email: elements.siteEmailInput.value.trim(),
        addressDetails: {
          streetAddress: elements.siteAddressStreetInput.value.trim(),
          postalCode: elements.siteAddressPostalCodeInput.value.trim(),
          addressLocality: elements.siteAddressLocalityInput.value.trim(),
          addressRegion: elements.siteAddressRegionInput.value.trim(),
          addressCountry: elements.siteAddressCountryInput.value.trim().toUpperCase() || "FR",
        },
        seo: {
          publicUrl: elements.seoPublicUrlInput.value.trim(),
          published: elements.seoPublishedInput.value === "true",
          titleOverride: elements.seoTitleOverrideInput.value.trim(),
          descriptionOverride: elements.seoDescriptionOverrideInput.value.trim(),
        },
      },
    });
  }

  async function loadState(syncFeedbackMode = "silent") {
    try {
      const previousReservationsVersion = state.versions.reservationsVersion;
      const previousSettingsVersion = state.versions.settingsVersion;
      const payload = await fetchState();
      const changed =
        (previousReservationsVersion && previousReservationsVersion !== payload.versions.reservationsVersion) ||
        (previousSettingsVersion && previousSettingsVersion !== payload.versions.settingsVersion);
      const settingsChangedElsewhere = previousSettingsVersion !== payload.versions.settingsVersion;
      const keepDraft =
        settingsDirty &&
        (!settingsChangedElsewhere ||
          !window.confirm(
            "Les paramètres ont été modifiés sur un autre appareil. Les charger et perdre vos modifications en cours ?",
          ));
      if (!keepDraft) {
        setSettings(payload.settings);
        setSettingsDirty(false);
      }
      setReservations(payload.reservations);
      setBookingRequests(payload.bookingRequests);
      setVersions(payload.versions);
      setApiVersions(payload.versions);
      rerender();
      setActiveTab(state.activeTab);
      if (syncFeedbackMode === "manual") {
        showToast(
          elements,
          changed ? "Les données ont été synchronisées avec un autre appareil." : "Les données sont déjà à jour.",
        );
      } else if (syncFeedbackMode === "auto" && changed) {
        showToast(elements, "Les données ont été synchronisées avec un autre appareil.");
      }
    } catch (error) {
      if (error?.status === 401 && !settingsDirty && !isReservationModalOpen()) {
        window.location.assign(LOGIN_PATH);
        return;
      }
      reportError(error);
    }
  }

  function bindEvents() {
    elements.tabButtons.forEach((button) => {
      button.addEventListener("click", () => setActiveTab(button.dataset.tab));
    });
    window.addEventListener("hashchange", () => setActiveTab(getTabFromAddress()));
    bindMobileTabBar();
    bindSheetDrag();
    phoneLayout.addEventListener("change", handleLayoutChange);
    handleLayoutChange();
    state.activeTab = getTabFromAddress();

    elements.quickFilters.forEach((button) => {
      button.addEventListener("click", () => {
        state.quickFilters = getNextQuickFilters(
          state.reservationFocus ? [] : state.quickFilters,
          button.dataset.filter,
        );
        resetReservationList();
      });
    });
    elements.reservationsFocus.querySelector("button").addEventListener("click", () => resetReservationList());
    elements.staySheet.addEventListener("click", (event) => {
      if (event.target === elements.staySheet) {
        elements.staySheet.close();
      }
    });

    elements.refreshButton.addEventListener("click", () => loadState("manual"));
    elements.headerLogoutButton.addEventListener("click", handleLogout);
    elements.openReservationModalButton.addEventListener("click", (event) => {
      openReservationModal({ resetForm: true, trigger: event.currentTarget });
    });
    elements.phoneNewButton.addEventListener("click", (event) => {
      openReservationModal({
        resetForm: true,
        trigger: event.currentTarget,
        arrivalDate: state.activeTab === "calendar" ? state.calendarSelectedDate : "",
      });
    });
    elements.phoneRefreshButton.addEventListener("click", () => loadState("manual"));
    elements.phoneLogoutButton.addEventListener("click", handleLogout);
    elements.closeReservationModalButton.addEventListener("click", () => closeReservationModal());
    elements.reservationModal.addEventListener("click", (event) => {
      if (event.target === elements.reservationModal) {
        closeReservationModal();
      }
    });
    document.addEventListener("keydown", handleReservationModalKeydown);
    elements.bookingType.addEventListener("change", handleBookingTypeChange);
    elements.reservationStatus.addEventListener("change", handleReservationStatusChange);
    elements.reservationForm.addEventListener("submit", handleReservationSubmit);
    elements.cancelFormButton.addEventListener("click", () => closeReservationModal());
    elements.arrivalDate.addEventListener("change", () => syncDepartureDate({ suggest: true }));
    elements.reservationSearch.addEventListener("input", handleReservationSearch);
    elements.reservationFilterRoom.addEventListener("change", () => {
      state.reservationLimit = 0;
      rerender();
    });
    elements.reservationSort.addEventListener("change", () => {
      state.reservationSort = elements.reservationSort.value;
      rerender();
    });
    elements.calendarPrev.addEventListener("click", () => changeCalendarMonth(-1));
    elements.calendarToday.addEventListener("click", goToCurrentMonth);
    elements.calendarNext.addEventListener("click", () => changeCalendarMonth(1));
    elements.planningPrev.addEventListener("click", () => changePlanningMonth(-1));
    elements.planningToday.addEventListener("click", goToCurrentPlanningMonth);
    elements.planningNext.addEventListener("click", () => changePlanningMonth(1));
    elements.reportMonth.addEventListener("change", rerender);
    elements.reportYear.addEventListener("change", rerender);
    elements.exportCsvButton.addEventListener("click", exportCsv);
    elements.settingsForm.addEventListener("submit", handleSettingsSubmit);
    elements.settingsForm.addEventListener("input", handleSettingsEdit);
    elements.settingsForm.addEventListener("change", handleSettingsEdit);
    // Un champ invalide dans une rubrique repliée bloquerait l'envoi sans explication.
    elements.settingsForm.addEventListener("invalid", (event) => openParentSections(event.target), true);
    window.addEventListener("beforeunload", (event) => {
      if (settingsDirty) {
        event.preventDefault();
      }
    });
    elements.seoPublishButton.addEventListener("click", () => {
      const isPublished = elements.seoPublishedInput.value === "true";
      elements.seoPublishedInput.value = isPublished ? "false" : "true";
      elements.settingsForm.requestSubmit();
    });
    elements.siteLogoUpload.addEventListener("change", (event) => handleMediaUpload(event, elements.siteLogoUrl));
    elements.siteHeroUpload.addEventListener("change", (event) => handleMediaUpload(event, elements.siteHeroUrl));
    elements.siteGitePhotoUpload.addEventListener("change", handleGitePhotoUpload);
    elements.addRoomButton.addEventListener("click", () => addInlineItem("room"));
    elements.addPlatformButton.addEventListener("click", () => addInlineItem("platform"));
    elements.exportBackupButton.addEventListener("click", exportBackup);
    elements.importBackupInput.addEventListener("change", importBackup);
    elements.changePasswordButton.addEventListener("click", handlePasswordChange);
    elements.logoutButton.addEventListener("click", handleLogout);
    startAutoRefresh();
  }

  function handleSettingsEdit(event) {
    // Mot de passe administrateur et fichiers ont leur propre traitement.
    if ([elements.currentPasswordInput, elements.newPasswordInput].includes(event.target) || event.target.type === "file") {
      return;
    }
    setSettingsDirty(true);
    syncSettingsDraft();
    refreshSeoPreviewFromForm();
  }

  function getNextQuickFilters(currentFilters, selectedFilter) {
    if (selectedFilter === "all") {
      return [];
    }

    const filters = Array.isArray(currentFilters) ? currentFilters : [];
    if (filters.includes(selectedFilter)) {
      return filters.filter((filter) => filter !== selectedFilter);
    }
    const group = QUICK_FILTER_GROUPS.find((items) => items.includes(selectedFilter));
    if (!group) {
      return [selectedFilter];
    }
    const compatible = QUICK_FILTER_GROUPS.flat().filter((filter) => !group.includes(filter));
    return [...filters.filter((filter) => compatible.includes(filter)), selectedFilter];
  }

  function resetReservationList() {
    state.reservationFocus = null;
    state.reservationLimit = 0;
    rerender();
  }

  // Une recherche porte sur tous les séjours, pas seulement sur la période affichée.
  function handleReservationSearch() {
    if (elements.reservationSearch.value.trim()) {
      state.quickFilters = [];
    }
    resetReservationList();
  }

  function clearReservationFields() {
    elements.reservationSearch.value = "";
    elements.reservationFilterRoom.value = "";
    state.quickFilters = [];
    state.reservationLimit = 0;
  }

  function showAllReservations() {
    clearReservationFields();
    resetReservationList();
  }

  function focusReservations(focus) {
    clearReservationFields();
    state.reservationFocus = focus;
    rerender();
    setActiveTab("reservations");
  }

  function openParentSections(element) {
    for (let node = element.closest("details"); node; node = node.parentElement.closest("details")) {
      node.open = true;
    }
  }

  async function handleReservationSubmit(event) {
    event.preventDefault();
    if (phoneLayout.matches && !phoneReservationForm.validate()) {
      return;
    }
    const bookingType = elements.bookingType.value;
    const isBlock = bookingType === "block";
    const blockRoomIds = isBlock ? getSelectedBlockRoomIds() : [];
    const payload = {
      id: elements.reservationId.value || undefined,
      groupId: elements.reservationGroupId.value || undefined,
      bookingType,
      bookingName: isBlock ? elements.blockTitle.value.trim() : undefined,
      status: isBlock ? "blocked" : elements.reservationStatus.value,
      roomId: elements.roomId.value,
      roomIds: blockRoomIds,
      arrivalDate: elements.arrivalDate.value,
      departureDate: elements.departureDate.value,
      clientName: isBlock ? "" : elements.clientName.value.trim(),
      clientContact: isBlock ? "" : elements.clientContact.value.trim(),
      platform: isBlock ? "" : elements.platform.value,
      amount: isBlock ? 0 : Number(elements.amount.value),
      cancellationFee:
        !isBlock && elements.reservationStatus.value === "cancelled"
          ? Number(elements.cancellationFee.value || 0)
          : 0,
      comment: elements.comment.value.trim(),
      _versions: state.versions,
    };

    if (parseIsoDate(payload.departureDate) <= parseIsoDate(payload.arrivalDate)) {
      showToast(elements, "La date de départ doit être après la date d'arrivée.", true);
      return;
    }

    if (isBlock && !blockRoomIds.length) {
      showToast(elements, "Sélectionne au moins une chambre à bloquer.", true);
      return;
    }

    const targetRoomIds = isBlock ? blockRoomIds : [payload.roomId];
    const ignoredGroupId = payload.groupId || "";
    const conflictingReservation =
      !isBlock && payload.status === "cancelled"
        ? null
        : state.reservations.find((reservation) => {
            if (!targetRoomIds.includes(reservation.roomId)) {
              return false;
            }
            if (getEntryType(reservation) === "reservation" && reservation.status === "cancelled") {
              return false;
            }
            if (payload.id && reservation.id === payload.id) {
              return false;
            }
            if (ignoredGroupId && reservation.groupId === ignoredGroupId) {
              return false;
            }
            return (
              parseIsoDate(payload.arrivalDate) < parseIsoDate(reservation.departureDate) &&
              parseIsoDate(payload.departureDate) > parseIsoDate(reservation.arrivalDate)
            );
          });

    if (conflictingReservation) {
      showToast(
        elements,
        `Chevauchement détecté avec "${conflictingReservation.bookingName}" dans ${getRoomName(state, conflictingReservation.roomId)}.`,
        true,
      );
      return;
    }

    try {
      const data = await saveReservationPayload(payload);
      setReservations(data.reservations);
      setVersions(data.versions);
      setApiVersions(data.versions);
      rerender();
      closeReservationModal({ force: true });
      showToast(elements, isBlock ? "Blocage enregistré." : "Réservation enregistrée.");
    } catch (error) {
      if (await handleConflict(error)) {
        return;
      }
      reportError(error);
    }
  }

  function resetReservationForm() {
    elements.reservationForm.reset();
    elements.reservationId.value = "";
    elements.reservationGroupId.value = "";
    elements.formModeBadge.textContent = "Nouveau";
    elements.bookingType.value = "reservation";
    elements.reservationStatus.value = "confirmed";
    elements.cancellationFee.value = "0";
    renderReservationFormOptions({ ...ctx, actions });
    applyBookingTypeFormState("reservation");
    syncDepartureDate();
  }

  // Le départ est au plus tôt le lendemain de l'arrivée.
  function syncDepartureDate({ suggest = false } = {}) {
    if (!elements.arrivalDate.value) {
      elements.departureDate.min = "";
      return;
    }
    const nextDay = parseIsoDate(elements.arrivalDate.value);
    nextDay.setDate(nextDay.getDate() + 1);
    const earliest = dateToIso(nextDay);
    elements.departureDate.min = earliest;
    if (suggest && elements.departureDate.value < earliest) {
      elements.departureDate.value = earliest;
    }
  }

  function readReservationFormSnapshot() {
    return JSON.stringify([
      ...[...elements.reservationForm.elements]
        .filter((field) => field.type !== "button" && field.type !== "submit")
        .map((field) => (field.type === "checkbox" ? field.checked : field.value)),
    ]);
  }

  function openReservationModal({ resetForm = false, trigger = null, arrivalDate = "" } = {}) {
    window.clearTimeout(reservationModalCloseTimer);
    reservationModalTrigger = trigger || document.activeElement;
    if (resetForm) {
      resetReservationForm();
    }
    elements.reservationModal.classList.remove("is-visible");
    elements.reservationModal.classList.remove("is-hidden");
    if (phoneLayout.matches) {
      phoneReservationForm.open({ arrivalDate });
      elements.reservationModal.querySelector(".modal-panel").scrollTop = 0;
    }
    reservationFormSnapshot = readReservationFormSnapshot();
    elements.reservationModal.setAttribute("aria-hidden", "false");
    document.documentElement.classList.add("modal-open");
    document.body.classList.add("modal-open");
    void elements.reservationModal.offsetWidth;
    requestAnimationFrame(() => {
      elements.reservationModal.classList.add("is-visible");
      requestAnimationFrame(() => {
        (phoneLayout.matches ? elements.reservationModal.querySelector(".modal-panel") : elements.bookingType).focus();
      });
    });
  }

  async function closeReservationModal({ force = false } = {}) {
    if (!elements.reservationModal.classList.contains("is-visible") || isConfirmDialogOpen()) {
      return;
    }
    if (
      !force &&
      readReservationFormSnapshot() !== reservationFormSnapshot &&
      !(await askConfirmation({
        title: "Abandonner cette saisie ?",
        text: "Ce que vous avez rempli sera perdu.",
        confirmLabel: "Abandonner",
        cancelLabel: "Continuer la saisie",
      }))
    ) {
      return;
    }
    window.clearTimeout(reservationModalCloseTimer);
    elements.reservationModal.classList.remove("is-visible");
    elements.reservationModal.setAttribute("aria-hidden", "true");
    reservationModalCloseTimer = window.setTimeout(() => {
      elements.reservationModal.classList.add("is-hidden");
      document.documentElement.classList.remove("modal-open");
      document.body.classList.remove("modal-open");
      resetReservationForm();
      if (reservationModalTrigger && document.contains(reservationModalTrigger)) {
        reservationModalTrigger.focus();
      }
      reservationModalTrigger = null;
    }, 260);
  }

  function handleReservationModalKeydown(event) {
    if (elements.reservationModal.classList.contains("is-hidden") || isConfirmDialogOpen()) {
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      closeReservationModal();
      return;
    }
    if (event.key !== "Tab") {
      return;
    }

    const focusableElements = [
      ...elements.reservationModal.querySelectorAll(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      ),
    ].filter((element) => !element.disabled && element.offsetParent !== null);
    const firstElement = focusableElements[0];
    const lastElement = focusableElements[focusableElements.length - 1];
    if (!firstElement || !lastElement) {
      return;
    }
    if (event.shiftKey && document.activeElement === firstElement) {
      event.preventDefault();
      lastElement.focus();
    } else if (!event.shiftKey && document.activeElement === lastElement) {
      event.preventDefault();
      firstElement.focus();
    }
  }

  function editReservation(id, trigger = null) {
    const reservation = state.reservations.find((item) => item.id === id);
    if (!reservation) {
      return;
    }

    elements.reservationId.value = reservation.id;
    elements.reservationGroupId.value = reservation.groupId || "";
    elements.bookingType.value = getEntryType(reservation);
    elements.blockTitle.value = getEntryType(reservation) === "block" ? reservation.bookingName || "" : "";
    renderReservationFormOptions({ ...ctx, actions });
    elements.roomId.value = reservation.roomId;

    if (getEntryType(reservation) === "block") {
      const groupReservations = reservation.groupId
        ? state.reservations.filter((item) => item.groupId === reservation.groupId)
        : [reservation];
      groupReservations.forEach((groupReservation) => {
        const checkbox = elements.blockRoomsSelector.querySelector(`input[value="${groupReservation.roomId}"]`);
        if (checkbox) {
          checkbox.checked = true;
        }
      });
    }

    elements.arrivalDate.value = reservation.arrivalDate;
    elements.departureDate.value = reservation.departureDate;
    syncDepartureDate();
    elements.clientName.value = reservation.clientName;
    elements.clientContact.value = reservation.clientContact;
    elements.platform.value = reservation.platform;
    elements.reservationStatus.value = reservation.status || "confirmed";
    elements.amount.value = reservation.amount;
    elements.cancellationFee.value = reservation.cancellationFee || 0;
    elements.comment.value = reservation.comment || "";
    elements.formModeBadge.textContent = "Édition";
    applyBookingTypeFormState(elements.bookingType.value);
    openReservationModal({ trigger });
  }

  async function deleteReservation(id) {
    const reservation = state.reservations.find((item) => item.id === id);
    if (!reservation) {
      return;
    }

    const groupReservationCount = reservation.groupId
      ? state.reservations.filter((item) => item.groupId === reservation.groupId).length
      : 1;
    const message =
      groupReservationCount > 1
        ? `Supprimer le blocage groupe (${groupReservationCount} chambres) ?`
        : `Supprimer la réservation "${reservation.bookingName}" ?`;
    if (!window.confirm(message)) {
      return;
    }

    try {
      const data = await deleteReservationRequest(id);
      setReservations(data.reservations);
      setVersions(data.versions);
      setApiVersions(data.versions);
      rerender();
      showToast(elements, groupReservationCount > 1 ? "Blocage groupe supprimé." : "Réservation supprimée.");
    } catch (error) {
      if (await handleConflict(error)) {
        return;
      }
      reportError(error);
    }
  }

  function readEnglishTexts() {
    const texts = { rooms: {}, terms: {} };
    elements.settingsForm.querySelectorAll("[data-en-field]").forEach((input) => {
      texts[input.dataset.enField] = input.value.trim();
    });
    elements.settingsForm.querySelectorAll("[data-en-room]").forEach((input) => {
      (texts.rooms[input.dataset.enRoom] ||= {})[input.dataset.enKey] = input.value.trim();
    });
    elements.settingsForm.querySelectorAll("[data-en-term]").forEach((input) => {
      texts.terms[input.dataset.enTerm] = input.value.trim();
    });
    return texts;
  }

  // Contenu actuel du formulaire, lignes incomplètes comprises.
  function readSettingsForm() {
    const rooms = [...elements.roomsEditor.querySelectorAll("[data-room-name]")]
      .map((input) => ({
        id: input.dataset.roomName,
        name: input.value.trim(),
        color:
          elements.roomsEditor.querySelector(`[data-room-color="${input.dataset.roomName}"]`)?.value || "#98c7a3",
        publicVisible: elements.roomsEditor.querySelector(`[data-room-visible="${input.dataset.roomName}"]`)?.checked ?? true,
        bookingRequestsEnabled:
          elements.roomsEditor.querySelector(`[data-room-booking-requests="${input.dataset.roomName}"]`)?.checked ?? true,
        summary: elements.roomsEditor.querySelector(`[data-room-summary="${input.dataset.roomName}"]`)?.value.trim() || "",
        description: elements.roomsEditor.querySelector(`[data-room-description="${input.dataset.roomName}"]`)?.value.trim() || "",
        capacity: Number(elements.roomsEditor.querySelector(`[data-room-capacity="${input.dataset.roomName}"]`)?.value || 2),
        price: elements.roomsEditor.querySelector(`[data-room-price="${input.dataset.roomName}"]`)?.value.trim() || "",
        amenityGroups: getRoomAmenityGroups(input.dataset.roomName),
        amenities: getRoomAmenityGroups(input.dataset.roomName).flatMap((group) => group.items),
        bookingLinks: getRoomBookingLinks(input.dataset.roomName),
        photos: JSON.parse(elements.roomsEditor.querySelector(`[data-room-photos="${input.dataset.roomName}"]`)?.value || "[]"),
      }));

    const platforms = [...elements.platformsEditor.querySelectorAll("[data-platform-index]")].map((input) =>
      input.value.trim(),
    );

    return {
      propertyName: elements.propertyNameInput.value.trim(),
      description: state.settings.description || "",
      currency: elements.currencyInput.value.trim().toUpperCase(),
      site: {
        ...state.settings.site,
        logoUrl: elements.siteLogoUrl.value,
        heroImageUrl: elements.siteHeroUrl.value,
        headline: elements.siteHeadlineInput.value.trim(),
        subtitle: elements.siteSubtitleInput.value.trim(),
        intro: elements.siteIntroInput.value.trim(),
        giteTitle: elements.siteGiteTitleInput.value.trim(),
        giteDescription: elements.siteGiteDescriptionInput.value.trim(),
        translations: { en: readEnglishTexts() },
        gitePhotos: state.settings.site.gitePhotos || [],
        address: state.settings.site.address || "",
        addressDetails: {
          streetAddress: elements.siteAddressStreetInput.value.trim(),
          postalCode: elements.siteAddressPostalCodeInput.value.trim(),
          addressLocality: elements.siteAddressLocalityInput.value.trim(),
          addressRegion: elements.siteAddressRegionInput.value.trim(),
          addressCountry: elements.siteAddressCountryInput.value.trim().toUpperCase() || "FR",
        },
        phone: elements.sitePhoneInput.value.trim(),
        email: elements.siteEmailInput.value.trim(),
        bodyFont: elements.siteBodyFontSelect.value || "lato",
        headingFont: elements.siteHeadingFontSelect.value || "playfair",
        seo: {
          publicUrl: elements.seoPublicUrlInput.value.trim(),
          published: elements.seoPublishedInput.value === "true",
          titleOverride: elements.seoTitleOverrideInput.value.trim(),
          descriptionOverride: elements.seoDescriptionOverrideInput.value.trim(),
        },
      },
      rooms,
      platforms,
      notifications: {
        notifyEmail:  elements.notifyEmailInput.value.trim(),
        smtpHost:     elements.smtpHostInput.value.trim(),
        smtpPort:     elements.smtpPortInput.value.trim() || "587",
        smtpUser:     elements.smtpUserInput.value.trim(),
        smtpPassword: elements.smtpPasswordInput.value,
      },
    };
  }

  // Tout réaffichage repart de state.settings : y reporter la saisie évite de la perdre.
  function syncSettingsDraft() {
    const draft = readSettingsForm();
    state.settings = {
      ...state.settings,
      ...draft,
      notifications: { ...state.settings.notifications, ...draft.notifications },
    };
  }

  async function handleSettingsSubmit(event) {
    event.preventDefault();

    const draft = readSettingsForm();
    const rooms = draft.rooms
      .map((room) => {
        const amenityGroups = room.amenityGroups.filter((group) => group.name && group.items.length);
        return {
          ...room,
          amenityGroups,
          amenities: amenityGroups.flatMap((group) => group.items),
          bookingLinks: room.bookingLinks
            .filter((link) => link.url)
            .map((link) => ({ ...link, label: link.label || "Réserver" })),
        };
      })
      .filter((room) => room.name);
    const platforms = draft.platforms.filter(Boolean);

    if (!rooms.length) {
      showToast(elements, "Ajoutez au moins une chambre.", true);
      return;
    }
    if (!platforms.length) {
      showToast(elements, "Ajoutez au moins une plateforme.", true);
      return;
    }
    if (hasDuplicates(rooms.map((room) => room.name.toLowerCase()))) {
      showToast(elements, "Chaque chambre doit avoir un nom unique.", true);
      return;
    }
    if (hasDuplicates(platforms.map((platform) => platform.toLowerCase()))) {
      showToast(elements, "Chaque plateforme doit être unique.", true);
      return;
    }

    const payload = { ...draft, rooms, platforms, _versions: state.versions };

    try {
      const data = await saveSettingsPayload(payload);
      setSettings(data.settings);
      setVersions(data.versions);
      setApiVersions(data.versions);
      setSettingsDirty(false);
      rerender();
      resetReservationForm();
      showToast(elements, "Paramètres sauvegardés.");
    } catch (error) {
      elements.seoPublishedInput.value = state.settings.site?.seo?.published ? "true" : "false";
      if (await handleConflict(error)) {
        return;
      }
      reportError(error);
    }
  }

  async function exportBackup() {
    try {
      const backup = await fetchBackup();
      downloadTextFile(
        `sauvegarde-reservations-${new Date().toISOString().slice(0, 10)}.json`,
        JSON.stringify(backup, null, 2),
        "application/json;charset=utf-8",
      );
      showToast(elements, "Sauvegarde exportée.");
    } catch (error) {
      reportError(error);
    }
  }

  async function importBackup(event) {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    try {
      const payload = await readJsonFile(file);
      const data = await restoreBackup(payload);
      setSettings(data.settings);
      setSettingsDirty(false);
      setReservations(data.reservations);
      setBookingRequests(data.bookingRequests || state.bookingRequests);
      setVersions(data.versions);
      setApiVersions(data.versions);
      rerender();
      showToast(elements, "Sauvegarde restaurée.");
    } catch (error) {
      reportError(error);
    } finally {
      event.target.value = "";
    }
  }

  function exportCsv() {
    const year = Number(elements.reportYear.value);
    const reservations = getReservationsByType(state, "reservation").filter(
      (reservation) => parseIsoDate(reservation.arrivalDate).getFullYear() === year,
    );
    const header = [
      "Numéro",
      "Statut",
      "Chambre",
      "Arrivée",
      "Départ",
      "Client",
      "Contact",
      "Plateforme",
      "Montant",
      "Frais d'annulation encaissés",
      "Commentaire",
    ];
    const rows = reservations.map((reservation) => [
      reservation.bookingName,
      getStatusLabel(reservation.status),
      getRoomName(state, reservation.roomId),
      reservation.arrivalDate,
      reservation.departureDate,
      reservation.clientName,
      reservation.clientContact,
      reservation.platform,
      String(reservation.amount ?? 0),
      String(reservation.cancellationFee ?? 0),
      reservation.comment || "",
    ]);
    const csv = [header, ...rows]
      .map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(";"))
      .join("\n");
    downloadTextFile(`bilans-${year}.csv`, csv, "text/csv;charset=utf-8");
    showToast(elements, "Export CSV créé.");
  }

  async function handleConflict(error) {
    if (error?.status !== 409) {
      return false;
    }
    showToast(elements, "Les données ont changé sur un autre appareil. Rechargement...", true);
    await loadState("auto");
    return true;
  }

  function addInlineItem(type) {
    if (type === "room") {
      state.settings.rooms.push({
        id: `room-${Date.now()}`,
        name: `Nouvelle chambre ${state.settings.rooms.length + 1}`,
        color: getDefaultRoomColor(state.settings.rooms.length),
        publicVisible: true,
        bookingRequestsEnabled: true,
        summary: "",
        description: "",
        capacity: 2,
        price: "",
        amenities: [],
        amenityGroups: [],
        bookingLinks: [],
        photos: [],
      });
    } else {
      state.settings.platforms.push(`Nouvelle plateforme ${state.settings.platforms.length + 1}`);
    }
    setSettingsDirty(true);
    renderApp({ ...ctx, actions });
  }

  async function handleMediaUpload(event, targetInput) {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    try {
      const data = await uploadImage(file);
      targetInput.value = data.url;
      if (targetInput === elements.siteLogoUrl) {
        state.settings.site.logoUrl = data.url;
      }
      if (targetInput === elements.siteHeroUrl) {
        state.settings.site.heroImageUrl = data.url;
      }
      setSettingsDirty(true);
      rerender();
      showToast(elements, "Image ajoutée.");
    } catch (error) {
      reportError(error);
    } finally {
      event.target.value = "";
    }
  }

  async function uploadRoomPhoto(roomId, file) {
    if (!file) {
      return;
    }
    try {
      const data = await uploadImage(file);
      const room = state.settings.rooms.find((item) => item.id === roomId);
      if (room) {
        room.photos = [...(room.photos || []), { url: data.url, alt: room.name }];
      }
      setSettingsDirty(true);
      rerender();
      showToast(elements, "Photo de chambre ajoutée.");
    } catch (error) {
      reportError(error);
    }
  }

  async function handleGitePhotoUpload(event) {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    try {
      const data = await uploadImage(file);
      state.settings.site.gitePhotos = [
        ...(state.settings.site.gitePhotos || []),
        { url: data.url, alt: state.settings.propertyName || "Le gîte" },
      ];
      setSettingsDirty(true);
      rerender();
      showToast(elements, "Photo du gîte ajoutée.");
    } catch (error) {
      reportError(error);
    } finally {
      event.target.value = "";
    }
  }

  function removeGitePhoto(photoIndex) {
    state.settings.site.gitePhotos = (state.settings.site.gitePhotos || []).filter((_, index) => index !== photoIndex);
    setSettingsDirty(true);
    rerender();
  }

  function removeRoomPhoto(roomId, photoIndex) {
    const room = state.settings.rooms.find((item) => item.id === roomId);
    if (!room) {
      return;
    }
    room.photos = (room.photos || []).filter((_, index) => index !== photoIndex);
    setSettingsDirty(true);
    rerender();
  }

  function reorderRoomPhoto(roomId, fromIndex, toIndex) {
    if (fromIndex === toIndex) return;
    const room = state.settings.rooms.find((item) => item.id === roomId);
    if (!room) return;
    const photos = [...(room.photos || [])];
    const [moved] = photos.splice(fromIndex, 1);
    photos.splice(toIndex, 0, moved);
    room.photos = photos;
    setSettingsDirty(true);
    rerender();
  }

  function reorderGitePhoto(fromIndex, toIndex) {
    if (fromIndex === toIndex) return;
    const photos = [...(state.settings.site.gitePhotos || [])];
    const [moved] = photos.splice(fromIndex, 1);
    photos.splice(toIndex, 0, moved);
    state.settings.site.gitePhotos = photos;
    setSettingsDirty(true);
    rerender();
  }

  function getRoomBookingLinks(roomId) {
    return [...elements.roomsEditor.querySelectorAll(`[data-booking-link-room="${roomId}"]`)]
      .map((row) => ({
        label: row.querySelector("[data-booking-link-label]")?.value.trim() || "",
        url: row.querySelector("[data-booking-link-url]")?.value.trim() || "",
      }));
  }

  function getRoomAmenityGroups(roomId) {
    return [...elements.roomsEditor.querySelectorAll(`[data-amenity-group-room="${roomId}"]`)]
      .map((row) => ({
        name: row.querySelector("[data-amenity-group-name]")?.value.trim() || "",
        items: (row.querySelector("[data-amenity-group-items]")?.value || "")
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean),
      }));
  }

  function addRoomAmenityGroup(roomId) {
    const room = state.settings.rooms.find((item) => item.id === roomId);
    if (!room) {
      return;
    }
    room.amenityGroups = getRoomAmenityGroups(roomId);
    room.amenityGroups.push({ name: "Équipements", items: [] });
    setSettingsDirty(true);
    rerender();
  }

  function removeRoomAmenityGroup(roomId, indexToRemove) {
    const room = state.settings.rooms.find((item) => item.id === roomId);
    if (!room) {
      return;
    }
    room.amenityGroups = getRoomAmenityGroups(roomId).filter((_, index) => index !== indexToRemove);
    setSettingsDirty(true);
    rerender();
  }

  function addRoomBookingLink(roomId) {
    const room = state.settings.rooms.find((item) => item.id === roomId);
    if (!room) {
      return;
    }
    room.bookingLinks = getRoomBookingLinks(roomId);
    room.bookingLinks.push({ label: "Réserver", url: "" });
    setSettingsDirty(true);
    rerender();
  }

  function removeRoomBookingLink(roomId, indexToRemove) {
    const room = state.settings.rooms.find((item) => item.id === roomId);
    if (!room) {
      return;
    }
    room.bookingLinks = getRoomBookingLinks(roomId).filter((_, index) => index !== indexToRemove);
    setSettingsDirty(true);
    rerender();
  }

  async function handleBookingRequestAction(id, action) {
    if (action === "prepare-accept" || action === "prepare-edit") {
      // Changer de mode redessine le panneau : garder ce qui a déjà été saisi.
      state.requestDraftValues = state.requestDraftId === id ? readRequestDraftValues(id) : null;
      state.requestDraftId = id;
      state.requestDraftMode = action === "prepare-edit" ? "edit" : "quick";
      rerender();
      return;
    }

    if (action === "cancel-draft") {
      state.requestDraftId = "";
      state.requestDraftMode = "quick";
      state.requestDraftValues = null;
      rerender();
      return;
    }

    if (action === "reject") {
      const request = state.bookingRequests.find((item) => item.id === id);
      const stay = request
        ? ` de ${request.guestName} (${formatDate(request.arrivalDate)} au ${formatDate(request.departureDate)})`
        : "";
      if (!window.confirm(`Refuser la demande${stay} ?`)) {
        return;
      }
    }

    try {
      const data = await updateBookingRequest(id, action, action === "accept" ? getEditedRequestReservation(id) : undefined);
      if (data.reservations) {
        setReservations(data.reservations);
      }
      setBookingRequests(data.bookingRequests);
      setVersions(data.versions);
      setApiVersions(data.versions);
      state.requestDraftId = "";
      state.requestDraftMode = "quick";
      state.requestDraftValues = null;
      rerender();
      showToast(elements, action === "accept" ? "Demande acceptée." : "Demande refusée.");
    } catch (error) {
      reportError(error);
    }
  }

  function readRequestDraftValues(id) {
    const request = state.bookingRequests.find((item) => item.id === id);
    const form = elements.bookingRequestsList.querySelector(`[data-request-edit-form="${id}"]`);
    if (!form || !request) {
      return null;
    }
    const previous = {
      roomId: request.roomId,
      arrivalDate: request.arrivalDate,
      departureDate: request.departureDate,
      clientName: request.guestName,
      clientContact: request.guestContact,
      ...(state.requestDraftValues || {}),
    };
    return {
      roomId: form.querySelector("[data-request-room-id]")?.value || previous.roomId,
      arrivalDate: form.querySelector("[data-request-arrival-date]")?.value || previous.arrivalDate,
      departureDate: form.querySelector("[data-request-departure-date]")?.value || previous.departureDate,
      clientName: form.querySelector("[data-request-client-name]")?.value.trim() || previous.clientName,
      clientContact: form.querySelector("[data-request-client-contact]")?.value.trim() || previous.clientContact,
      amount: form.querySelector("[data-request-amount]")?.value ?? "",
      comment: form.querySelector("[data-request-comment]")?.value.trim() ?? "",
    };
  }

  function getEditedRequestReservation(id) {
    const values = readRequestDraftValues(id);
    return values ? { ...values, amount: Number(values.amount || 0) } : undefined;
  }

  async function handlePasswordChange() {
    try {
      await changeAdminPassword({
        currentPassword: elements.currentPasswordInput.value,
        newPassword: elements.newPasswordInput.value,
      });
      showToast(elements, "Mot de passe modifié. Reconnecte-toi.");
      window.setTimeout(() => {
        window.location.href = "/gestion/";
      }, 900);
    } catch (error) {
      reportError(error);
    }
  }

  async function handleLogout() {
    await logoutAdmin();
    window.location.href = "/gestion/";
  }

  function removeRoom(roomId) {
    const linkedReservations = state.reservations.filter((reservation) => reservation.roomId === roomId).length;
    if (linkedReservations > 0) {
      showToast(elements, "Supprimez ou réattribuez d'abord les réservations de cette chambre.", true);
      return;
    }
    state.settings.rooms = state.settings.rooms.filter((room) => room.id !== roomId);
    setSettingsDirty(true);
    renderApp({ ...ctx, actions });
  }

  function removePlatform(index) {
    const platform = state.settings.platforms[index];
    const linkedReservations = getReservationsByType(state, "reservation").filter(
      (reservation) => reservation.platform === platform,
    ).length;
    if (linkedReservations > 0) {
      showToast(elements, "Cette plateforme est utilisée dans des réservations existantes.", true);
      return;
    }
    state.settings.platforms.splice(index, 1);
    setSettingsDirty(true);
    renderApp({ ...ctx, actions });
  }

  function getTabFromAddress() {
    const tabName = window.location.hash.slice(1);
    return elements.tabButtons.some((button) => button.dataset.tab === tabName) ? tabName : "alerts";
  }

  function bindMobileTabBar() {
    const tabBar = document.querySelector(".admin-tabs");
    const moreMenu = document.querySelector(".admin-mobile-more");
    if (!tabBar || !moreMenu) {
      return;
    }

    let lastScroll = window.scrollY;
    window.addEventListener(
      "scroll",
      () => {
        const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
        // Ignore le rebond élastique de Safari en haut et en bas de page.
        const scroll = Math.max(0, Math.min(window.scrollY, maxScroll));
        elements.phoneTopbar.classList.toggle("is-scrolled", scroll > 34);
        if (Math.abs(scroll - lastScroll) < 6) {
          return;
        }
        tabBar.classList.toggle("is-compact", scroll > lastScroll && scroll > 40);
        lastScroll = scroll;
      },
      { passive: true },
    );

    document.addEventListener("click", (event) => {
      if (moreMenu.open && (!moreMenu.contains(event.target) || event.target.closest(".admin-more-action"))) {
        moreMenu.open = false;
      }
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && moreMenu.open) {
        moreMenu.open = false;
        moreMenu.querySelector("summary").focus();
      }
    });
  }

  function handleLayoutChange() {
    // Sur téléphone, les champs natifs sont masqués : les erreurs s'affichent dans le formulaire.
    elements.reservationForm.noValidate = phoneLayout.matches;
    if (state.settings) {
      renderApp({ ...ctx, actions });
    }
  }

  function bindSheetDrag() {
    attachSheetDrag({
      sheet: elements.reservationModal.querySelector(".modal-panel"),
      handle: ".reservation-modal-heading, .modal-close-button",
      backdrop: elements.reservationModal,
      isEnabled: () => phoneLayout.matches,
      onClose: () => closeReservationModal(),
    });
    attachSheetDrag({
      sheet: elements.staySheet,
      handle: ".stay-sheet-header",
      backdrop: elements.staySheet,
      isEnabled: () => phoneLayout.matches,
      onClose: async (offset) => {
        const animation = elements.staySheet.animate(
          [{ transform: `translateY(${offset}px)` }, { transform: "translateY(100%)" }],
          { duration: 200, easing: "ease-out" },
        );
        await animation.finished.catch(() => {});
        elements.staySheet.close();
      },
    });
  }

  function setActiveTab(tabName) {
    const previousTab = document.querySelector(".tab-panel.active")?.id;
    state.activeTab = tabName;
    if (getTabFromAddress() !== tabName) {
      window.history.pushState(null, "", `#${tabName}`);
    }
    elements.tabButtons.forEach((button) => {
      button.classList.toggle("active", button.dataset.tab === tabName);
      if (button.dataset.tab === tabName) {
        button.setAttribute("aria-current", "page");
      } else {
        button.removeAttribute("aria-current");
      }
    });
    elements.tabPanels.forEach((panel) => {
      panel.classList.toggle("active", panel.id === `tab-${tabName}`);
    });
    const barTabs = [...document.querySelectorAll(".admin-tabs-bar .tab-button")];
    const barIndex = barTabs.findIndex((button) => button.dataset.tab === tabName);
    const tabBar = document.querySelector(".admin-tabs");
    if (barIndex >= 0) {
      tabBar?.style.setProperty("--active-tab", barIndex);
    }
    document.querySelectorAll(".admin-mobile-more").forEach((details) => {
      details.classList.toggle("has-active-tab", Boolean(details.querySelector(`.tab-button[data-tab="${tabName}"]`)));
    });
    document.querySelectorAll(".admin-mobile-more[open]").forEach((details) => {
      details.removeAttribute("open");
    });
    renderPhoneTitle(state, elements);
    if (previousTab !== `tab-${tabName}`) {
      elements.phoneTopbar.classList.remove("is-scrolled");
      tabBar?.classList.remove("is-compact");
      window.scrollTo({ top: 0, behavior: "instant" });
      if (tabName === "planning") {
        scrollPlanningToToday(elements);
      }
    }
  }

  function handleBookingTypeChange() {
    applyBookingTypeFormState(elements.bookingType.value);
  }

  function handleReservationStatusChange() {
    applyCancellationFeeFormState({ clearWhenHidden: true });
  }

  function applyBookingTypeFormState(type) {
    const isBlock = type === "block";
    elements.reservationOnlyFields.forEach((field) => {
      field.classList.toggle("is-hidden", isBlock);
    });
    elements.blockOnlyFields.forEach((field) => {
      field.classList.toggle("is-hidden", !isBlock);
    });

    elements.clientName.required = !isBlock;
    elements.clientContact.required = !isBlock;
    elements.platform.required = !isBlock;
    elements.amount.required = !isBlock;
    elements.roomId.required = !isBlock;
    elements.roomId.closest("label").classList.toggle("is-hidden", isBlock);

    if (isBlock) {
      elements.clientName.value = "";
      elements.clientContact.value = "";
      elements.amount.value = "";
      elements.platform.value = "";
    } else if (!elements.platform.value && state.settings?.platforms?.[0]) {
      elements.platform.value = state.settings.platforms[0];
    }

    applyCancellationFeeFormState({ clearWhenHidden: isBlock });
    if (phoneLayout.matches && isReservationModalOpen()) {
      phoneReservationForm.sync();
    }
  }

  function applyCancellationFeeFormState({ clearWhenHidden = false } = {}) {
    const isCancelled =
      elements.bookingType.value === "reservation" && elements.reservationStatus.value === "cancelled";
    elements.cancelledOnlyFields.forEach((field) => {
      field.classList.toggle("is-hidden", !isCancelled);
    });
    elements.cancellationFee.disabled = !isCancelled;
    if (!isCancelled && clearWhenHidden) {
      elements.cancellationFee.value = "0";
    } else if (isCancelled && elements.cancellationFee.value === "") {
      elements.cancellationFee.value = "0";
    }
  }

  function getSelectedBlockRoomIds() {
    return [...elements.blockRoomsSelector.querySelectorAll("input:checked")].map((input) => input.value);
  }

  function changeCalendarMonth(delta) {
    const nextDate = new Date(state.calendarDate.getFullYear(), state.calendarDate.getMonth() + delta, 1);
    state.calendarDate = nextDate;
    state.calendarSelectedDate = dateToIso(getDefaultCalendarSelectedDate(nextDate));
    rerender();
  }

  function goToCurrentMonth() {
    const today = new Date();
    state.calendarDate = new Date(today.getFullYear(), today.getMonth(), 1);
    state.calendarSelectedDate = dateToIso(today);
    rerender();
  }

  function getDefaultCalendarSelectedDate(monthDate) {
    const today = new Date();
    if (today.getFullYear() === monthDate.getFullYear() && today.getMonth() === monthDate.getMonth()) {
      return today;
    }
    return monthDate;
  }

  function changePlanningMonth(delta) {
    state.planningDate = new Date(state.planningDate.getFullYear(), state.planningDate.getMonth() + delta, 1);
    rerender();
    scrollPlanningToToday(elements);
  }

  function goToCurrentPlanningMonth() {
    const today = new Date();
    state.planningDate = new Date(today.getFullYear(), today.getMonth(), 1);
    rerender();
    scrollPlanningToToday(elements);
  }

  function startAutoRefresh() {
    window.clearInterval(autoRefreshIntervalId);
    autoRefreshIntervalId = window.setInterval(() => {
      if (shouldPauseAutoRefresh()) {
        return;
      }
      loadState("auto");
    }, 30000);
  }

  function shouldPauseAutoRefresh() {
    return state.activeTab !== "alerts" || settingsDirty || isReservationModalOpen() || Boolean(state.requestDraftId);
  }

  function isReservationModalOpen() {
    return !elements.reservationModal.classList.contains("is-hidden");
  }

  const actions = {
    addInlineItem,
    addRoomAmenityGroup,
    addRoomBookingLink,
    applyBookingTypeFormState,
    bindEvents,
    changeCalendarMonth,
    changePlanningMonth,
    deleteReservation,
    editReservation,
    exportBackup,
    exportCsv,
    focusReservations,
    getSelectedBlockRoomIds,
    goToCurrentMonth,
    goToCurrentPlanningMonth,
    handleBookingTypeChange,
    handleReservationSubmit,
    handleSettingsSubmit,
    openReservationModal,
    importBackup,
    handleBookingRequestAction,
    removeRoomPhoto,
    reorderRoomPhoto,
    reorderGitePhoto,
    uploadRoomPhoto,
    loadState,
    removePlatform,
    removeGitePhoto,
    removeRoom,
    removeRoomAmenityGroup,
    removeRoomBookingLink,
    rerender,
    resetReservationForm,
    setActiveTab,
    showAllReservations,
  };

  return actions;
}
