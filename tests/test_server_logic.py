import copy
import json
import sqlite3
import unittest
import uuid
from datetime import datetime, timedelta
from http import HTTPStatus
from pathlib import Path

from server import (
    ADMIN_APP_PATH,
    ADMIN_LOGIN_PATH,
    AppHandler,
    DEFAULT_SETTINGS,
    DIRECT_BOOKING_PLATFORM,
    build_room_availability,
    build_seo_description,
    build_seo_title,
    build_structured_data,
    build_reservation_payload_from_request,
    build_reservations,
    delete_reservation_db,
    delete_reservations_by_group_db,
    fetch_reservations,
    fetch_settings,
    insert_booking_request_db,
    is_admin_root_path,
    is_reachable_contact,
    with_time_zone,
    is_room_available,
    initialize_meta,
    initialize_site_settings,
    migrate_database,
    normalize_amenity_groups,
    normalize_booking_links,
    normalize_photos,
    normalize_site_settings,
    publication_errors,
    render_public_page,
    rebuild_reservations,
    sync_platforms_db,
    sync_rooms_db,
    sync_site_settings_db,
    validate_booking_request,
    upsert_settings_db,
    upsert_reservations_db,
    validate_reservation,
    validate_settings,
    validate_public_url,
)


def make_settings():
    return validate_settings(DEFAULT_SETTINGS)


def make_published_settings():
    payload = copy.deepcopy(DEFAULT_SETTINGS)
    payload["propertyName"] = "Maison des Érables"
    payload["site"]["intro"] = (
        "Bienvenue dans notre maison de campagne pleine de charme, entourée d’arbres, "
        "d’oiseaux et de lumière douce, à proximité de Nantes."
    )
    payload["site"]["addressDetails"] = {
        "streetAddress": "12 chemin des Érables",
        "postalCode": "12345",
        "addressLocality": "Belle-Rive",
        "addressRegion": "Pays de la Loire",
        "addressCountry": "FR",
    }
    payload["site"]["seo"] = {
        "publicUrl": "https://maison-des-erables.example/",
        "published": True,
        "titleOverride": "",
        "descriptionOverride": "",
    }
    payload["rooms"][0]["name"] = "Églantine"
    payload["rooms"][1]["name"] = "Horizon"
    payload["rooms"][2]["name"] = "Verger"
    return validate_settings(payload)


class SeoSettingsTests(unittest.TestCase):
    def test_legacy_address_is_preserved_until_structured_address_is_complete(self):
        site = normalize_site_settings(
            {
                "address": "12 chemin des Érables, 12345 Belle-Rive",
                "addressDetails": {"addressLocality": "Belle-Rive"},
            }
        )

        self.assertEqual(site["address"], "12 chemin des Érables, 12345 Belle-Rive")
        self.assertEqual(site["addressDetails"]["addressCountry"], "FR")

    def test_public_url_requires_https_and_domain_root(self):
        self.assertEqual(validate_public_url("https://example.fr"), "https://example.fr/")
        self.assertEqual(validate_public_url("http://localhost:8080/"), "http://localhost:8080/")
        with self.assertRaisesRegex(ValueError, "HTTPS"):
            validate_public_url("http://example.fr/")
        with self.assertRaisesRegex(ValueError, "racine"):
            validate_public_url("https://example.fr/gite")

    def test_public_media_and_booking_urls_reject_unsafe_schemes(self):
        site = normalize_site_settings(
            {"logoUrl": "javascript:alert(1)", "heroImageUrl": "/uploads/hero.webp"}
        )

        self.assertEqual(site["logoUrl"], "")
        self.assertEqual(site["heroImageUrl"], "/uploads/hero.webp")
        self.assertEqual(normalize_photos([{"url": "data:text/html,bad"}]), [])
        self.assertEqual(normalize_booking_links([{"label": "Piège", "url": "javascript:alert(1)"}]), [])

    def test_publication_validation_and_generated_metadata(self):
        settings = make_published_settings()

        self.assertEqual(publication_errors(settings), [])
        self.assertEqual(
            build_seo_title(settings),
            "Chambres d’hôtes à Belle-Rive | Maison des Érables",
        )
        self.assertIn("maison de campagne", build_seo_description(settings))
        self.assertLessEqual(len(build_seo_description(settings)), 160)

    def test_publishing_incomplete_new_site_is_rejected(self):
        payload = copy.deepcopy(DEFAULT_SETTINGS)
        payload["site"]["seo"]["published"] = True

        with self.assertRaisesRegex(ValueError, "Publication impossible"):
            validate_settings(payload)

    def test_historical_published_state_can_be_restored_before_seo_completion(self):
        payload = copy.deepcopy(DEFAULT_SETTINGS)
        payload["site"]["seo"]["published"] = True

        restored = validate_settings(payload, previous_settings=payload)

        self.assertTrue(restored["site"]["seo"]["published"])

    def test_structured_data_contains_only_real_lodging_data(self):
        settings = make_published_settings()
        settings["site"]["heroImageUrl"] = "/uploads/hero.webp"
        data = build_structured_data(settings)

        self.assertEqual(data["@graph"][1]["@type"], "BedAndBreakfast")
        self.assertEqual(data["@graph"][1]["address"]["addressLocality"], "Belle-Rive")
        self.assertEqual(data["@graph"][1]["image"], ["https://maison-des-erables.example/uploads/hero.webp"])
        self.assertNotIn("aggregateRating", json.dumps(data))
        self.assertNotIn("availability", json.dumps(data))

    def test_rendered_page_contains_example_fixture_and_escapes_bootstrap(self):
        settings = make_published_settings()
        settings["site"]["giteDescription"] = "Notre ancienne maison en pierre a une âme."
        settings["site"]["intro"] += " </script><script>alert(1)</script>"
        template = (Path(__file__).resolve().parent.parent / "public.html").read_text(encoding="utf-8")

        rendered = render_public_page(template, settings)

        for expected in ["Belle-Rive", "Nantes", "Églantine", "Horizon", "Verger", "ancienne maison"]:
            self.assertIn(expected, rendered)
        self.assertNotIn("</script><script>alert(1)</script>", rendered)
        self.assertIn("\\u003c/script\\u003e", rendered)
        self.assertNotRegex(rendered, r"\{\{[A-Z_]+\}\}")


def relative_iso(days):
    return (datetime.now().date() + timedelta(days=days)).isoformat()


def make_reservation(
    room_id="chambre-1",
    arrival="2026-05-10",
    departure="2026-05-12",
    status="confirmed",
    booking_type="reservation",
    group_id=None,
    cancellation_fee=0,
):
    reservation_id = uuid.uuid4().hex
    payload = {
        "id": reservation_id,
        "groupId": group_id,
        "bookingType": booking_type,
        "status": status,
        "roomId": room_id,
        "arrivalDate": arrival,
        "departureDate": departure,
        "clientName": "" if booking_type == "block" else "Client Test",
        "clientContact": "" if booking_type == "block" else "client@example.com",
        "platform": "" if booking_type == "block" else "Airbnb",
        "amount": 120 if booking_type == "reservation" else 0,
        "cancellationFee": cancellation_fee,
        "comment": "",
    }
    return validate_reservation(payload, make_settings(), [])


class AdminRoutingTests(unittest.TestCase):
    def make_handler(self, authenticated: bool):
        handler = object.__new__(AppHandler)
        handler.is_authenticated = lambda: authenticated
        handler.redirects = []

        def send_redirect(location: str, status: HTTPStatus = HTTPStatus.FOUND) -> None:
            handler.redirects.append((location, status))

        handler.send_redirect = send_redirect
        return handler

    def test_admin_roots_are_identified(self):
        self.assertTrue(is_admin_root_path("/gestion"))
        self.assertTrue(is_admin_root_path("/gestion/"))
        self.assertFalse(is_admin_root_path(ADMIN_APP_PATH))

    def test_authenticated_admin_root_redirects_to_app(self):
        for path in ("/gestion", "/gestion/"):
            with self.subTest(path=path):
                handler = self.make_handler(authenticated=True)

                redirected = handler.redirect_authenticated_admin_root(path)

                self.assertTrue(redirected)
                self.assertEqual(handler.redirects, [(ADMIN_APP_PATH, HTTPStatus.FOUND)])

    def test_unauthenticated_admin_root_serves_login(self):
        handler = self.make_handler(authenticated=False)

        self.assertFalse(handler.redirect_authenticated_admin_root("/gestion/"))
        self.assertEqual(handler.route_static_page("/gestion/"), "/login.html")

    def test_admin_app_does_not_redirect_to_itself(self):
        handler = self.make_handler(authenticated=True)

        self.assertFalse(handler.redirect_authenticated_admin_root(ADMIN_APP_PATH))
        self.assertEqual(handler.route_static_page(ADMIN_APP_PATH), "/index.html")

    def test_route_static_page_rejects_non_public_files(self):
        handler = self.make_handler(authenticated=False)

        for path in ("/data/reservations.sqlite3", "/.env", "/.git/config", "/gite/app.py", "/index.html", "/css/%2e%2e/server.py", "/css/"):
            with self.subTest(path=path):
                self.assertIsNone(handler.route_static_page(path))
        self.assertEqual(handler.route_static_page("/css/base.css"), "/css/base.css")
        self.assertEqual(handler.route_static_page("/js/public/app.js"), "/js/public/app.js")

    def test_unauthenticated_admin_app_redirects_to_login(self):
        handler = self.make_handler(authenticated=False)

        redirected = handler.redirect_unauthenticated_admin_app(ADMIN_APP_PATH)

        self.assertTrue(redirected)
        self.assertEqual(handler.redirects, [(ADMIN_LOGIN_PATH, HTTPStatus.FOUND)])


class ValidateReservationTests(unittest.TestCase):
    def test_cancelled_reservation_accepts_cancellation_fee(self):
        reservation = make_reservation(status="cancelled", cancellation_fee=35.5)

        self.assertEqual(reservation["amount"], 120)
        self.assertEqual(reservation["cancellationFee"], 35.5)

    def test_rejects_negative_cancellation_fee(self):
        with self.assertRaisesRegex(ValueError, "frais d'annulation"):
            make_reservation(status="cancelled", cancellation_fee=-1)

    def test_active_reservation_clears_cancellation_fee(self):
        reservation = make_reservation(status="confirmed", cancellation_fee=35.5)

        self.assertEqual(reservation["cancellationFee"], 0)

    def test_rejects_overlap_with_active_reservation(self):
        existing = [make_reservation(arrival="2026-05-10", departure="2026-05-14")]
        payload = {
            "bookingType": "reservation",
            "status": "confirmed",
            "roomId": "chambre-1",
            "arrivalDate": "2026-05-12",
            "departureDate": "2026-05-15",
            "clientName": "Autre client",
            "clientContact": "autre@example.com",
            "platform": "Airbnb",
            "amount": 90,
            "comment": "",
        }

        with self.assertRaisesRegex(ValueError, "Chevauchement"):
            validate_reservation(payload, make_settings(), existing)

    def test_allows_overlap_with_cancelled_reservation(self):
        existing = [
            make_reservation(arrival="2026-05-10", departure="2026-05-14", status="cancelled")
        ]
        payload = {
            "bookingType": "reservation",
            "status": "confirmed",
            "roomId": "chambre-1",
            "arrivalDate": "2026-05-12",
            "departureDate": "2026-05-15",
            "clientName": "Autre client",
            "clientContact": "autre@example.com",
            "platform": "Airbnb",
            "amount": 90,
            "comment": "",
        }

        reservation = validate_reservation(payload, make_settings(), existing)

        self.assertEqual(reservation["status"], "confirmed")
        self.assertEqual(reservation["roomId"], "chambre-1")

    def test_allows_cancelled_reservation_to_overlap_active_reservation(self):
        existing = [make_reservation(arrival="2026-05-10", departure="2026-05-14")]
        cancelled = make_reservation(
            arrival="2026-05-12",
            departure="2026-05-15",
            status="cancelled",
            cancellation_fee=25,
        )

        reservation = validate_reservation(cancelled, make_settings(), existing)

        self.assertEqual(reservation["status"], "cancelled")
        self.assertEqual(reservation["cancellationFee"], 25)


class PublicBookingRequestTests(unittest.TestCase):
    def test_room_availability_uses_active_reservations_and_blocks(self):
        reservations = [
            make_reservation(arrival="2026-05-10", departure="2026-05-12"),
            make_reservation(room_id="chambre-2", arrival="2026-05-11", departure="2026-05-13", booking_type="block"),
            make_reservation(room_id="chambre-3", arrival="2026-05-11", departure="2026-05-13", status="cancelled"),
        ]

        self.assertFalse(is_room_available("chambre-1", "2026-05-11", "2026-05-12", reservations))
        self.assertFalse(is_room_available("chambre-2", "2026-05-11", "2026-05-12", reservations))
        self.assertTrue(is_room_available("chambre-3", "2026-05-11", "2026-05-12", reservations))

    def test_validate_booking_request_rejects_unavailable_room(self):
        arrival = relative_iso(7)
        conflicting_departure = relative_iso(9)
        departure = relative_iso(10)
        existing = [make_reservation(arrival=arrival, departure=conflicting_departure)]
        payload = {
            "roomId": "chambre-1",
            "arrivalDate": relative_iso(8),
            "departureDate": departure,
            "guestName": "Client Web",
            "guestContact": "client@example.com",
            "guestCount": 2,
        }

        with self.assertRaisesRegex(ValueError, "plus disponible"):
            validate_booking_request(payload, make_settings(), existing)

    def test_validate_booking_request_rejects_room_with_direct_requests_disabled(self):
        settings = make_settings()
        settings["rooms"][0]["bookingRequestsEnabled"] = False
        payload = {
            "roomId": "chambre-1",
            "arrivalDate": relative_iso(7),
            "departureDate": relative_iso(9),
            "guestName": "Client Web",
            "guestContact": "client@example.com",
            "guestCount": 2,
        }

        with self.assertRaisesRegex(ValueError, "disponible à la demande"):
            validate_booking_request(payload, settings, [])

    def test_timestamps_are_sent_with_their_time_zone(self):
        naive = datetime(2026, 7, 14, 18, 30)
        sent = datetime.fromisoformat(with_time_zone(naive.isoformat()))
        self.assertIsNotNone(sent.tzinfo)
        self.assertEqual(sent, naive.astimezone())
        self.assertEqual(with_time_zone(sent.isoformat()), sent.isoformat())
        self.assertEqual(with_time_zone(""), "")

    def test_reachable_contact_is_an_email_or_a_full_phone_number(self):
        for contact in ("client@example.com", "06 99 00 00 01", "+33 (0)1.99.00.00.01"):
            self.assertTrue(is_reachable_contact(contact), contact)
        for contact in ("abc", "client@example", "06 99", "appelez-moi 0699000001"):
            self.assertFalse(is_reachable_contact(contact), contact)

    def test_validate_booking_request_rejects_past_arrival(self):
        payload = {
            "roomId": "chambre-1",
            "arrivalDate": relative_iso(-1),
            "departureDate": relative_iso(1),
            "guestName": "Client Web",
            "guestContact": "client@example.com",
            "guestCount": 2,
        }

        with self.assertRaisesRegex(ValueError, "ne peut pas être passée"):
            validate_booking_request(payload, make_settings(), [])

    def test_validate_booking_request_allows_today_arrival(self):
        payload = {
            "roomId": "chambre-1",
            "arrivalDate": relative_iso(0),
            "departureDate": relative_iso(1),
            "guestName": "Client Web",
            "guestContact": "client@example.com",
            "guestCount": 2,
        }

        request = validate_booking_request(payload, make_settings(), [])

        self.assertEqual(request["arrivalDate"], relative_iso(0))

    def test_validate_booking_request_creates_new_request_for_available_room(self):
        payload = {
            "roomId": "chambre-1",
            "arrivalDate": relative_iso(7),
            "departureDate": relative_iso(9),
            "guestName": "Client Web",
            "guestContact": "client@example.com",
            "guestCount": 2,
            "message": "Bonjour",
        }

        request = validate_booking_request(payload, make_settings(), [])

        self.assertEqual(request["status"], "new")
        self.assertEqual(request["roomId"], "chambre-1")

    def test_build_reservation_payload_from_request_uses_edits_and_direct_platform(self):
        request = {
            "roomId": "chambre-1",
            "arrivalDate": "2026-07-01",
            "departureDate": "2026-07-03",
            "guestName": "Client Web",
            "guestContact": "client@example.com",
            "message": "Message initial",
        }
        payload = {
            "reservation": {
                "roomId": "chambre-2",
                "arrivalDate": "2026-07-05",
                "departureDate": "2026-07-08",
                "clientName": "Client modifié",
                "clientContact": "client-modifie@example.com",
                "amount": 250,
                "comment": "Commentaire admin",
            }
        }

        reservation_payload = build_reservation_payload_from_request(request, payload, make_settings())

        self.assertEqual(reservation_payload["roomId"], "chambre-2")
        self.assertEqual(reservation_payload["clientName"], "Client modifié")
        self.assertEqual(reservation_payload["platform"], DIRECT_BOOKING_PLATFORM)
        self.assertEqual(reservation_payload["amount"], 250)

    def test_legacy_amenities_are_migrated_to_default_group(self):
        groups = normalize_amenity_groups(None, ["Wifi", "Serviettes"])

        self.assertEqual(groups, [{"name": "Équipements", "items": ["Wifi", "Serviettes"]}])


class RoomAvailabilityCalendarTests(unittest.TestCase):
    def setUp(self):
        self.conn = sqlite3.connect(":memory:")
        self.conn.row_factory = sqlite3.Row
        self.conn.executescript(
            """
            CREATE TABLE settings (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                property_name TEXT NOT NULL,
                description TEXT NOT NULL,
                currency TEXT NOT NULL
            );
            CREATE TABLE rooms (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                color TEXT NOT NULL,
                public_visible INTEGER NOT NULL DEFAULT 1,
                booking_requests_enabled INTEGER NOT NULL DEFAULT 1,
                summary TEXT NOT NULL DEFAULT '',
                description TEXT NOT NULL DEFAULT '',
                capacity INTEGER NOT NULL DEFAULT 2,
                price TEXT NOT NULL DEFAULT '',
                amenities TEXT NOT NULL DEFAULT '[]',
                amenity_groups TEXT NOT NULL DEFAULT '[]',
                booking_links TEXT NOT NULL DEFAULT '[]',
                sort_order INTEGER NOT NULL
            );
            CREATE TABLE room_photos (
                id TEXT PRIMARY KEY,
                room_id TEXT NOT NULL,
                url TEXT NOT NULL,
                alt TEXT NOT NULL,
                sort_order INTEGER NOT NULL
            );
            CREATE TABLE site_settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            CREATE TABLE notification_settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            CREATE TABLE platforms (
                name TEXT PRIMARY KEY,
                sort_order INTEGER NOT NULL
            );
            CREATE TABLE reservations (
                id TEXT PRIMARY KEY,
                group_id TEXT,
                booking_type TEXT NOT NULL,
                status TEXT NOT NULL,
                booking_name TEXT NOT NULL,
                room_id TEXT NOT NULL,
                arrival_date TEXT NOT NULL,
                departure_date TEXT NOT NULL,
                client_name TEXT NOT NULL,
                client_contact TEXT NOT NULL,
                platform TEXT NOT NULL,
                amount REAL NOT NULL,
                cancellation_fee REAL NOT NULL DEFAULT 0,
                comment TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            """
        )
        settings = make_settings()
        upsert_settings_db(self.conn, settings)
        sync_rooms_db(self.conn, settings["rooms"])
        sync_platforms_db(self.conn, settings["platforms"])

    def tearDown(self):
        self.conn.close()

    def day(self, payload, iso):
        return next(item for item in payload["days"] if item["date"] == iso)

    def test_monthly_room_availability_marks_booked_nights(self):
        upsert_reservations_db(
            self.conn,
            [make_reservation(arrival="2026-08-10", departure="2026-08-12")],
        )

        payload = build_room_availability(self.conn, "chambre-1", "2026", "8")

        self.assertEqual(payload["year"], 2026)
        self.assertEqual(payload["month"], 8)
        self.assertFalse(self.day(payload, "2026-08-10")["available"])
        self.assertFalse(self.day(payload, "2026-08-11")["available"])
        self.assertTrue(self.day(payload, "2026-08-12")["available"])

    def test_monthly_room_availability_ignores_cancelled_reservations(self):
        upsert_reservations_db(
            self.conn,
            [make_reservation(arrival="2026-08-10", departure="2026-08-12", status="cancelled")],
        )

        payload = build_room_availability(self.conn, "chambre-1", "2026", "8")

        self.assertTrue(self.day(payload, "2026-08-10")["available"])
        self.assertTrue(self.day(payload, "2026-08-11")["available"])

    def test_monthly_room_availability_rejects_unknown_or_hidden_room(self):
        with self.assertRaisesRegex(ValueError, "Chambre introuvable"):
            build_room_availability(self.conn, "missing-room", "2026", "8")

        settings = make_settings()
        settings["rooms"][0]["publicVisible"] = False
        sync_rooms_db(self.conn, settings["rooms"])

        with self.assertRaisesRegex(ValueError, "Chambre introuvable"):
            build_room_availability(self.conn, "chambre-1", "2026", "8")

    def test_monthly_room_availability_rejects_invalid_month(self):
        with self.assertRaisesRegex(ValueError, "Mois invalide"):
            build_room_availability(self.conn, "chambre-1", "2026", "13")


class BuildReservationsTests(unittest.TestCase):
    def test_build_block_for_multiple_rooms_shares_group_id(self):
        payload = {
            "bookingType": "block",
            "status": "blocked",
            "roomIds": ["chambre-1", "chambre-2"],
            "arrivalDate": "2026-06-01",
            "departureDate": "2026-06-03",
            "comment": "Maintenance",
        }

        reservations = build_reservations(payload, make_settings(), [])

        self.assertEqual(len(reservations), 2)
        self.assertTrue(all(item["bookingType"] == "block" for item in reservations))
        self.assertTrue(all(item["status"] == "blocked" for item in reservations))
        self.assertEqual({item["roomId"] for item in reservations}, {"chambre-1", "chambre-2"})
        self.assertEqual(len({item["groupId"] for item in reservations}), 1)

    def test_build_block_keeps_custom_booking_name_for_each_room(self):
        payload = {
            "bookingType": "block",
            "status": "blocked",
            "bookingName": "Travaux piscine",
            "roomIds": ["chambre-1", "chambre-2"],
            "arrivalDate": "2026-06-01",
            "departureDate": "2026-06-03",
            "comment": "Maintenance",
        }

        reservations = build_reservations(payload, make_settings(), [])

        self.assertEqual({item["bookingName"] for item in reservations}, {"Travaux piscine"})

    def test_rebuild_reservations_sorts_by_arrival_then_creation(self):
        reservations = [
            make_reservation(room_id="chambre-2", arrival="2026-07-12", departure="2026-07-14"),
            make_reservation(room_id="chambre-1", arrival="2026-07-01", departure="2026-07-03"),
        ]

        rebuilt = rebuild_reservations(reservations, make_settings())

        self.assertEqual(
            [item["arrivalDate"] for item in rebuilt],
            ["2026-07-01", "2026-07-12"],
        )

    def test_rebuild_legacy_cancelled_reservation_defaults_fee_to_zero(self):
        reservation = make_reservation(status="cancelled", cancellation_fee=20)
        reservation.pop("cancellationFee")

        rebuilt = rebuild_reservations([reservation], make_settings())

        self.assertEqual(rebuilt[0]["cancellationFee"], 0)


class ReservationMigrationTests(unittest.TestCase):
    def test_adds_cancellation_fee_to_existing_reservations_table(self):
        conn = sqlite3.connect(":memory:")
        conn.row_factory = sqlite3.Row
        conn.executescript(
            """
            CREATE TABLE rooms (id TEXT PRIMARY KEY);
            CREATE TABLE room_photos (room_id TEXT NOT NULL);
            CREATE TABLE booking_requests (room_id TEXT NOT NULL);
            CREATE TABLE admin_sessions (
                token_hash TEXT PRIMARY KEY,
                session_revision TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE TABLE reservations (
                id TEXT PRIMARY KEY,
                group_id TEXT,
                booking_type TEXT NOT NULL,
                status TEXT NOT NULL,
                booking_name TEXT NOT NULL,
                room_id TEXT NOT NULL,
                arrival_date TEXT NOT NULL,
                departure_date TEXT NOT NULL,
                client_name TEXT NOT NULL,
                client_contact TEXT NOT NULL,
                platform TEXT NOT NULL,
                amount REAL NOT NULL,
                comment TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            """
        )

        migrate_database(conn)

        columns = {row["name"]: row for row in conn.execute("PRAGMA table_info(reservations)")}
        self.assertIn("cancellation_fee", columns)
        self.assertEqual(columns["cancellation_fee"]["dflt_value"], "0")
        conn.close()


class ReservationPersistenceTests(unittest.TestCase):
    def setUp(self):
        self.conn = sqlite3.connect(":memory:")
        self.conn.row_factory = sqlite3.Row
        self.conn.executescript(
            """
            CREATE TABLE meta (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            CREATE TABLE reservations (
                id TEXT PRIMARY KEY,
                group_id TEXT,
                booking_type TEXT NOT NULL,
                status TEXT NOT NULL,
                booking_name TEXT NOT NULL,
                room_id TEXT NOT NULL,
                arrival_date TEXT NOT NULL,
                departure_date TEXT NOT NULL,
                client_name TEXT NOT NULL,
                client_contact TEXT NOT NULL,
                platform TEXT NOT NULL,
                amount REAL NOT NULL,
                cancellation_fee REAL NOT NULL DEFAULT 0,
                comment TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            """
        )
        initialize_meta(self.conn)

    def tearDown(self):
        self.conn.close()

    def test_upsert_updates_existing_reservation_without_rewriting_all_rows(self):
        reservation = make_reservation(arrival="2026-08-01", departure="2026-08-03")
        upsert_reservations_db(self.conn, [reservation])

        updated = dict(reservation)
        updated["status"] = "paid"
        updated["comment"] = "Encaissement reçu"
        upsert_reservations_db(self.conn, [updated])

        stored = fetch_reservations(self.conn)

        self.assertEqual(len(stored), 1)
        self.assertEqual(stored[0]["status"], "paid")
        self.assertEqual(stored[0]["comment"], "Encaissement reçu")

    def test_cancelled_reservation_fee_round_trips(self):
        reservation = make_reservation(status="cancelled", cancellation_fee=42.75)

        upsert_reservations_db(self.conn, [reservation])
        stored = fetch_reservations(self.conn)

        self.assertEqual(stored[0]["cancellationFee"], 42.75)

    def test_delete_group_removes_only_target_group(self):
        group_id = uuid.uuid4().hex
        block_payload = {
            "bookingType": "block",
            "status": "blocked",
            "roomIds": ["chambre-1", "chambre-2"],
            "arrivalDate": "2026-09-01",
            "departureDate": "2026-09-03",
            "comment": "Maintenance",
            "groupId": group_id,
        }
        grouped_reservations = build_reservations(block_payload, make_settings(), [])
        standalone = make_reservation(room_id="chambre-3", arrival="2026-09-05", departure="2026-09-07")

        upsert_reservations_db(self.conn, grouped_reservations + [standalone])
        delete_reservations_by_group_db(self.conn, group_id)

        stored = fetch_reservations(self.conn)

        self.assertEqual(len(stored), 1)
        self.assertEqual(stored[0]["id"], standalone["id"])

    def test_delete_single_reservation_keeps_other_rows(self):
        first = make_reservation(room_id="chambre-1", arrival="2026-10-01", departure="2026-10-03")
        second = make_reservation(room_id="chambre-2", arrival="2026-10-04", departure="2026-10-06")

        upsert_reservations_db(self.conn, [first, second])
        delete_reservation_db(self.conn, first["id"])

        stored = fetch_reservations(self.conn)

        self.assertEqual(len(stored), 1)
        self.assertEqual(stored[0]["id"], second["id"])


class SettingsPersistenceTests(unittest.TestCase):
    def setUp(self):
        self.conn = sqlite3.connect(":memory:")
        self.conn.row_factory = sqlite3.Row
        self.conn.executescript(
            """
            CREATE TABLE meta (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            CREATE TABLE settings (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                property_name TEXT NOT NULL,
                description TEXT NOT NULL,
                currency TEXT NOT NULL
            );
            CREATE TABLE rooms (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                color TEXT NOT NULL,
                public_visible INTEGER NOT NULL DEFAULT 1,
                booking_requests_enabled INTEGER NOT NULL DEFAULT 1,
                summary TEXT NOT NULL DEFAULT '',
                description TEXT NOT NULL DEFAULT '',
                capacity INTEGER NOT NULL DEFAULT 2,
                price TEXT NOT NULL DEFAULT '',
                amenities TEXT NOT NULL DEFAULT '[]',
                amenity_groups TEXT NOT NULL DEFAULT '[]',
                booking_links TEXT NOT NULL DEFAULT '[]',
                sort_order INTEGER NOT NULL
            );
            CREATE TABLE room_photos (
                id TEXT PRIMARY KEY,
                room_id TEXT NOT NULL,
                url TEXT NOT NULL,
                alt TEXT NOT NULL,
                sort_order INTEGER NOT NULL
            );
            CREATE TABLE site_settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            CREATE TABLE notification_settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            CREATE TABLE platforms (
                name TEXT PRIMARY KEY,
                sort_order INTEGER NOT NULL
            );
            """
        )
        initialize_meta(self.conn)

    def tearDown(self):
        self.conn.close()

    def test_upsert_settings_updates_single_settings_row(self):
        settings = make_settings()
        upsert_settings_db(self.conn, settings)

        updated = dict(settings)
        updated["propertyName"] = "Maison Test"
        updated["currency"] = "USD"
        upsert_settings_db(self.conn, updated)

        stored = self.conn.execute("SELECT property_name, currency FROM settings").fetchall()

        self.assertEqual(len(stored), 1)
        self.assertEqual(stored[0]["property_name"], "Maison Test")
        self.assertEqual(stored[0]["currency"], "USD")

    def test_existing_site_settings_remain_published_during_seo_migration(self):
        self.conn.execute(
            "INSERT INTO site_settings(key, value) VALUES('headline', ?)",
            (json.dumps("Bienvenue"),),
        )

        initialize_site_settings(self.conn)

        row = self.conn.execute("SELECT value FROM site_settings WHERE key = 'seo'").fetchone()
        self.assertTrue(json.loads(row["value"])["published"])

    def test_sync_rooms_replaces_removed_rows_and_updates_order(self):
        settings = make_settings()
        upsert_settings_db(self.conn, settings)
        sync_rooms_db(self.conn, settings["rooms"])

        updated_rooms = [
            {"id": "chambre-2", "name": "Suite Jardin", "color": "#e6c28b"},
            {"id": "chambre-4", "name": "Loft", "color": "#95c8c0"},
        ]
        sync_rooms_db(self.conn, updated_rooms)

        stored = fetch_settings(self.conn)

        self.assertEqual([room["id"] for room in stored["rooms"]], ["chambre-2", "chambre-4"])
        self.assertEqual(stored["rooms"][0]["name"], "Suite Jardin")
        self.assertTrue(stored["rooms"][0]["bookingRequestsEnabled"])

    def test_validate_settings_defaults_booking_requests_enabled(self):
        settings = validate_settings(
            {
                **DEFAULT_SETTINGS,
                "rooms": [{"id": "test-room", "name": "Chambre Test", "color": "#98c7a3"}],
            }
        )

        self.assertTrue(settings["rooms"][0]["bookingRequestsEnabled"])

    def test_sync_rooms_persists_booking_requests_enabled(self):
        settings = make_settings()
        upsert_settings_db(self.conn, settings)
        updated_rooms = [{**settings["rooms"][0], "bookingRequestsEnabled": False}]

        sync_rooms_db(self.conn, updated_rooms)

        stored = fetch_settings(self.conn)

        self.assertFalse(stored["rooms"][0]["bookingRequestsEnabled"])

    def test_sync_rooms_persists_booking_links(self):
        settings = make_settings()
        upsert_settings_db(self.conn, settings)
        updated_rooms = [
            {
                **settings["rooms"][0],
                "bookingLinks": [
                    {"label": "Airbnb", "url": "https://airbnb.example/chambre-1"},
                    {"label": "Booking", "url": "https://booking.example/chambre-1"},
                ],
            }
        ]

        sync_rooms_db(self.conn, updated_rooms)

        stored = fetch_settings(self.conn)

        self.assertEqual(stored["rooms"][0]["bookingLinks"][0]["label"], "Airbnb")
        self.assertEqual(stored["rooms"][0]["bookingLinks"][1]["url"], "https://booking.example/chambre-1")

    def test_sync_rooms_persists_amenity_groups(self):
        settings = make_settings()
        upsert_settings_db(self.conn, settings)
        updated_rooms = [
            {
                **settings["rooms"][0],
                "amenityGroups": [
                    {"name": "Salle de bain", "items": ["Douche", "Serviettes"]},
                    {"name": "Confort", "items": ["Wifi"]},
                ],
            }
        ]

        sync_rooms_db(self.conn, updated_rooms)

        stored = fetch_settings(self.conn)

        self.assertEqual(stored["rooms"][0]["amenityGroups"][0]["name"], "Salle de bain")
        self.assertEqual(stored["rooms"][0]["amenityGroups"][1]["items"], ["Wifi"])

    def test_sync_platforms_removes_missing_entries(self):
        settings = make_settings()
        upsert_settings_db(self.conn, settings)
        sync_platforms_db(self.conn, settings["platforms"])
        sync_platforms_db(self.conn, ["Booking", "Site direct"])

        stored = fetch_settings(self.conn)

        self.assertEqual(stored["platforms"], ["Booking", "Site direct", DIRECT_BOOKING_PLATFORM])

    def test_sync_site_settings_persists_gite_section(self):
        settings = make_settings()
        upsert_settings_db(self.conn, settings)
        sync_rooms_db(self.conn, settings["rooms"])
        sync_platforms_db(self.conn, settings["platforms"])
        sync_site_settings_db(
            self.conn,
            {
                "giteTitle": "La maison",
                "giteDescription": "Un grand jardin et une terrasse.",
                "gitePhotos": [{"url": "/uploads/gite.jpg", "alt": "Terrasse"}],
            },
        )

        stored = fetch_settings(self.conn)

        self.assertEqual(stored["site"]["giteTitle"], "La maison")
        self.assertEqual(stored["site"]["giteDescription"], "Un grand jardin et une terrasse.")
        self.assertEqual(stored["site"]["gitePhotos"], [{"url": "/uploads/gite.jpg", "alt": "Terrasse"}])

    def test_sync_site_settings_removes_obsolete_gallery_key(self):
        settings = make_settings()
        upsert_settings_db(self.conn, settings)
        sync_rooms_db(self.conn, settings["rooms"])
        sync_platforms_db(self.conn, settings["platforms"])
        self.conn.execute(
            "INSERT INTO site_settings(key, value) VALUES('gallery', '[]')",
        )

        sync_site_settings_db(self.conn, settings["site"])
        keys = {row["key"] for row in self.conn.execute("SELECT key FROM site_settings").fetchall()}
        stored = fetch_settings(self.conn)

        self.assertNotIn("gallery", keys)
        self.assertNotIn("gallery", stored["site"])


if __name__ == "__main__":
    unittest.main()
