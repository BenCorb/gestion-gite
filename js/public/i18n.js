// Le français est la langue source et sert de clé ; un texte absent d'ici reste en français.
export const EN = {
  "Impossible de charger la vitrine.": "The website could not be loaded.",
  "Connexion impossible. Vérifiez votre réseau puis réessayez.": "Unable to connect. Check your network and try again.",
  "Chambres d'hôtes": "Bed & breakfast",
  "Fermer": "Close",
  "Photo précédente": "Previous photo",
  "Photo suivante": "Next photo",
  "Photo {index} sur {total}": "Photo {index} of {total}",
  "Aucune chambre disponible": "No rooms available",
  "Revenez bientôt pour découvrir nos hébergements.": "Please come back soon to discover our rooms.",
  "Tout est complet sur ces dates": "Fully booked on these dates",
  "Essayez d'autres dates ou contactez-nous directement.": "Try other dates or contact us directly.",
  "Modifier les dates": "Change dates",
  "Disponible": "Available",
  "Complet": "Fully booked",
  "Voir d'autres dates": "See other dates",
  "Demander cette chambre": "Request this room",
  "Voir les équipements": "See amenities",
  "Aussi disponible sur": "Also available on",
  "Réserver": "Book",
  "jusqu'à {capacity} pers": "sleeps up to {capacity}",
  "la nuit": "per night",
  "Le gîte": "The guesthouse",
  "Contactez-nous via une demande de réservation.": "Get in touch by sending a booking request.",
  "Carte {name}": "Map of {name}",
  "Choisissez une arrivée.": "Choose a check-in date.",
  "Choisissez un départ après l'arrivée.": "Choose a check-out date after check-in.",
  "Dates sélectionnées.": "Dates selected.",
  "Cette date est déjà passée.": "This date is in the past.",
  "Choisir une date": "Choose a date",
  "Choisir l'arrivée": "Check-in",
  "Choisir le départ": "Check-out",
  "Recherche impossible.": "Search failed.",
  "{n} nuit": "{n} night",
  "{n} nuits": "{n} nights",
  "{n} voyageur": "{n} guest",
  "{n} voyageurs": "{n} guests",
  "{n} chambre disponible sur {total}": "{n} of {total} rooms available",
  "{n} chambres disponibles sur {total}": "{n} of {total} rooms available",
  "capacité max : {max}": "sleeps up to {max}",
  "Disponibilités impossibles.": "Availability could not be loaded.",
  "Chargement des disponibilités...": "Loading availability...",
  "Choisissez une arrivée disponible.": "Choose an available check-in date.",
  "Séjour sélectionné.": "Stay selected.",
  "Cette nuit n'est pas disponible pour cette chambre.": "This room is not available that night.",
  "Cette nuit n'est pas disponible pour une arrivée.": "Check-in is not available on that date.",
  "Cette plage contient une nuit indisponible. Nouvelle arrivée sélectionnée.": "Those dates include an unavailable night. New check-in date selected.",
  "Équipements": "Amenities",
  "Choisissez vos dates d'arrivée et de départ.": "Choose your check-in and check-out dates.",
  "La date d'arrivée ne peut pas être passée.": "The check-in date cannot be in the past.",
  "Indiquez votre nom.": "Enter your name.",
  "Indiquez un email (jean@email.fr) ou un numéro de téléphone complet.": "Enter an email (jane@email.com) or a full phone number.",
  "Demande impossible.": "Your request could not be sent.",
  // Erreurs renvoyées par le serveur
  "La chambre sélectionnée n'est pas disponible à la demande.": "The selected room is not open to booking requests.",
  "Nom et contact sont requis pour envoyer une demande.": "Name and contact details are required to send a request.",
  "Indiquez un email ou un numéro de téléphone complet.": "Enter an email or a full phone number.",
  "Dates invalides.": "Invalid dates.",
  "La date de départ doit être après la date d'arrivée.": "Check-out must be after check-in.",
  "Cette chambre n'est plus disponible pour ces dates.": "This room is no longer available for these dates.",
};

export const lang = document.documentElement.lang === "en" ? "en" : "fr";
export const locale = lang === "en" ? "en-GB" : "fr-FR";

export function t(text, values = {}) {
  const translated = (lang === "en" && EN[text]) || text;
  return translated.replace(/\{(\w+)\}/g, (marker, key) => values[key] ?? marker);
}

export function plural(n, one, many, values = {}) {
  return t(n > 1 ? many : one, { n, ...values });
}
