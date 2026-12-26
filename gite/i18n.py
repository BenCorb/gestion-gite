"""Langues de la vitrine publique. Le français est la langue source et sert de clé."""

from __future__ import annotations

import html
import re

DEFAULT_LANGUAGE = "fr"
LANGUAGE_PATHS = {"fr": "/", "en": "/en"}
OG_LOCALES = {"fr": "fr_FR", "en": "en_GB"}

EN_SITE_FIELDS = ("headline", "subtitle", "intro", "giteTitle", "giteDescription", "seoTitle", "seoDescription")
EN_ROOM_FIELDS = ("summary", "description")

MESSAGES = {
    "en": {
        # Gabarit public.html
        "Sections": "Sections",
        "Langue": "Language",
        "Chambres": "Rooms",
        "Le lieu": "The place",
        "Contact": "Contact",
        "Chambres d'hôtes": "Bed & breakfast",
        "Choisir les dates": "Choose your dates",
        "Choisir l'arrivée": "Check-in",
        "Choisir le départ": "Check-out",
        "Rechercher": "Search",
        "Calendrier de recherche": "Search calendar",
        "Mois précédent": "Previous month",
        "Mois suivant": "Next month",
        "Lun": "Mon",
        "Mar": "Tue",
        "Mer": "Wed",
        "Jeu": "Thu",
        "Ven": "Fri",
        "Sam": "Sat",
        "Dim": "Sun",
        "Nos chambres": "Our rooms",
        "Choisissez votre chambre": "Choose your room",
        "Nous trouver": "Find us",
        "Tous droits réservés": "All rights reserved",
        "Retour en haut": "Back to top",
        "Demande de séjour": "Booking request",
        "Chambre sélectionnée": "Selected room",
        "Demande sans paiement immédiat · réponse directe du gîte": "No payment now · we reply to you directly",
        "Fermer": "Close",
        "Arrivée": "Check-in",
        "Départ": "Check-out",
        "Calendrier de disponibilité": "Availability calendar",
        "Voyageurs": "Guests",
        "capacité max : 2": "sleeps up to 2",
        "Diminuer": "Decrease",
        "Augmenter": "Increase",
        "Votre nom": "Your name",
        "Jean Martin": "Jane Smith",
        "Email ou téléphone": "Email or phone",
        "jean@email.fr": "jane@email.com",
        "Message (optionnel)": "Message (optional)",
        "Bonjour, nous serions ravis de séjourner chez vous…": "Hello, we would love to stay with you…",
        "Total estimé": "Estimated total",
        "Envoyer la demande": "Send request",
        "Demande envoyée": "Request sent",
        "Nous vous répondrons dans les meilleurs délais.": "We will get back to you as soon as possible.",
        "Récapitulatif": "Summary",
        "Retour à l'accueil": "Back to home page",
        "Équipements": "Amenities",
        # Rendu serveur
        "Chambres d’hôtes": "Bed and breakfast",
        "Chambres d’hôtes à {locality}": "Bed and breakfast in {locality}",
        "Réserver": "Book",
        "Demander cette chambre": "Request this room",
        "jusqu’à {capacity} pers": "sleeps up to {capacity}",
        "Aucune chambre disponible": "No rooms available",
        "Revenez bientôt pour découvrir nos hébergements.": "Please come back soon to discover our rooms.",
        "Contactez-nous via une demande de réservation.": "Get in touch by sending a booking request.",
        "Carte {name}": "Map of {name}",
        "Le gîte": "The guesthouse",
        # Textes par défaut d'une nouvelle installation
        "Bienvenue dans notre gîte": "Welcome to our guesthouse",
        "Un séjour confortable, simple à réserver.": "A comfortable stay, easy to book.",
        "Découvrez nos chambres et envoyez une demande selon les disponibilités.":
            "Discover our rooms and send us a request for your dates.",
    }
}


def translate(text: str, lang: str = DEFAULT_LANGUAGE, **values) -> str:
    translated = MESSAGES.get(lang, {}).get(text, text)
    return translated.format(**values) if values else translated


def translate_template(template: str, lang: str) -> str:
    """Remplace les marqueurs {{T:texte français}} du gabarit."""
    return re.sub(
        r"\{\{T:(.+?)\}\}",
        lambda match: html.escape(translate(match.group(1), lang), quote=True),
        template,
    )


def _clean(value) -> str:
    return value.strip() if isinstance(value, str) else ""


def _as_dict(value) -> dict:
    return value if isinstance(value, dict) else {}


def normalize_translations(value) -> dict:
    """Traductions saisies en gestion : {"en": {champs, rooms: {id: champs}, terms: {français: anglais}}}."""
    raw = _as_dict(_as_dict(value).get("en"))
    english = {key: _clean(raw.get(key)) for key in EN_SITE_FIELDS}
    english["rooms"] = {}
    for room_id, room in _as_dict(raw.get("rooms")).items():
        fields = {key: _clean(_as_dict(room).get(key)) for key in EN_ROOM_FIELDS}
        if any(fields.values()):
            english["rooms"][str(room_id)] = fields
    english["terms"] = {
        str(term).strip(): _clean(translation)
        for term, translation in _as_dict(raw.get("terms")).items()
        if str(term).strip() and _clean(translation)
    }
    return {"en": english}


def localize_public_site(public_site: dict, lang: str) -> dict:
    """Vitrine dans la langue demandée. Un texte non traduit reste en français."""
    site = dict(public_site["site"])
    translations = normalize_translations(site.pop("translations", None))
    localized = {**public_site, "lang": lang, "site": site}
    if lang == DEFAULT_LANGUAGE:
        return localized

    texts = translations[lang]
    for key in ("headline", "subtitle", "intro", "giteTitle", "giteDescription"):
        site[key] = texts[key] or translate(site.get(key, ""), lang)
    # Sans version anglaise, le titre et la description SEO sont générés plutôt que repris en français.
    site["seo"] = {
        **site.get("seo", {}),
        "titleOverride": texts["seoTitle"],
        "descriptionOverride": texts["seoDescription"],
    }

    def term(value: str) -> str:
        return texts["terms"].get(value) or translate(value, lang)

    localized["rooms"] = []
    for room in public_site["rooms"]:
        room_texts = texts["rooms"].get(room["id"], {})
        localized["rooms"].append(
            {
                **room,
                "summary": room_texts.get("summary") or room["summary"],
                "description": room_texts.get("description") or room["description"],
                "amenities": [term(item) for item in room["amenities"]],
                "amenityGroups": [
                    {"name": term(group["name"]), "items": [term(item) for item in group["items"]]}
                    for group in room["amenityGroups"]
                ],
                "bookingLinks": [{**link, "label": term(link["label"])} for link in room["bookingLinks"]],
            }
        )
    return localized
