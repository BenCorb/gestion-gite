import re
import unittest

from gite import app as srv
from gite.i18n import MESSAGES, normalize_translations


def js_strings(source: str) -> set[str]:
    found = set(re.findall(r'\bt\("([^"]+)"', source))
    for one, many in re.findall(r'\bplural\([^"]*"([^"]+)", "([^"]+)"', source):
        found.update((one, many))
    return found


class TranslationCoverageTest(unittest.TestCase):
    def test_every_template_text_has_an_english_version(self):
        template = srv.PUBLIC_TEMPLATE_PATH.read_text(encoding="utf-8")
        texts = set(re.findall(r"\{\{T:(.+?)\}\}", template))
        self.assertTrue(texts)
        self.assertEqual(texts - set(MESSAGES["en"]), set())

    def test_every_script_text_has_an_english_version(self):
        folder = srv.BASE_DIR / "js" / "public"
        translated = set(re.findall(r'^  "([^"]+)": "', (folder / "i18n.js").read_text(encoding="utf-8"), re.MULTILINE))
        used = js_strings((folder / "app.js").read_text(encoding="utf-8"))
        used |= js_strings((folder / "api.js").read_text(encoding="utf-8"))
        self.assertIn("{n} nuits", used)
        self.assertEqual(used - translated, set())

    def test_normalize_translations_ignores_invalid_data(self):
        for value in (None, [], "en", {"en": []}, {"en": {"rooms": [], "terms": "x", "intro": 3}}):
            with self.subTest(value=value):
                english = normalize_translations(value)["en"]
                self.assertEqual((english["intro"], english["rooms"], english["terms"]), ("", {}, {}))


if __name__ == "__main__":
    unittest.main()
