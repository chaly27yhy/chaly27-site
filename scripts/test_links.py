"""Offline regression tests for the site and link checks."""

import gzip
import unittest
from base64 import b64encode
from io import StringIO
from unittest.mock import MagicMock, patch

import check_site

URL = "https://www.bilibili.com/video/example/"


class PrivacyTests(unittest.TestCase):
    def setUp(self):
        self.email = "fixture@example.invalid"
        self.qq = "0" * 10
        values = {"primary": self.email, "gmail": "second@example.invalid", "qq": self.qq}
        fields = [f"  {key}: '{b64encode(value.encode()).decode()}'" for key, value in values.items()]
        self.source = "const contacts = {\n" + ",\n".join(fields) + "\n};\n"
        with patch("check_site.Path.read_text", return_value=self.source):
            self.protected = check_site.contact_pattern()

    def test_contact_script_comments_and_other_code_are_scanned(self):
        script = self.source.replace(",\n", ", // " + self.qq + "\n", 1)
        script += "const other = '" + self.email + "';"
        self.assertEqual(check_site.scan_contacts("contact.js", script.encode(), self.protected), [
            "contact.js:2: plaintext-qq", "contact.js:6: plaintext-email",
        ])

    def test_text_without_extension_and_encoded_values_report_only_rules(self):
        text = "header\n" + self.email.upper().replace("@", "%40") + "\n" + self.qq + " second&#64;example.invalid"
        for encoding in ("utf-8", "utf-16", "utf-32"):
            with self.subTest(encoding=encoding):
                self.assertEqual(check_site.scan_contacts("notes", text.encode(encoding), self.protected), [
                    "notes:2: plaintext-email", "notes:3: plaintext-email", "notes:3: plaintext-qq",
                ])

    def test_private_file_is_rejected_without_reading_it(self):
        name = check_site.PRIVATE_FILE
        with (patch("check_site.subprocess.check_output", return_value=(name + "\0").encode()),
              patch("check_site.Path.read_bytes") as read):
            self.assertEqual(check_site.check_public_files(check_site.ROOT, packaged=False),
                             [f"{name}:0: private-file-tracked"])
            read.assert_not_called()


def response(status=200, title="示例视频", location=None):
    reply = MagicMock(status=status)
    reply.__enter__.return_value = reply
    reply.getheader.return_value = location
    reply.read.return_value = f"<title>{title}</title><script>验证码</script>".encode()
    return reply


class LinkTests(unittest.TestCase):
    def setUp(self):
        self.connection = self.enterContext(patch("check_site.HTTPSConnection"))
        self.sleep = self.enterContext(patch("check_site.time.sleep"))
        self.enterContext(patch("check_site.time.monotonic", return_value=10))
        self.checker = check_site.LinkChecker()

    def probe(self, *responses, url=URL):
        self.connection.return_value.getresponse.side_effect = responses
        return self.checker.probe(url)[0]

    def test_limited_get_and_pacing_across_subdomains(self):
        reply = response()
        self.assertEqual(self.probe(reply), "ok")
        reply.read.assert_called_once_with(check_site.TITLE_LIMIT)
        self.assertEqual(self.probe(response(), url="https://space.bilibili.com/example"), "ok")
        self.sleep.assert_called_once_with(check_site.REQUEST_INTERVAL)

    def test_verification_pages_and_network_errors_are_not_broken(self):
        for reply in (response(title="验证码_哔哩哔哩"), response(title="Just a moment..."),
                      response(title=""), response(403), response(503), TimeoutError()):
            self.assertEqual(self.probe(reply), "review")

    def test_compressed_titles_are_also_bounded(self):
        reply = response()
        reply.read.return_value = gzip.compress(b"<title>Example</title>")
        self.assertEqual(self.probe(reply), "ok")
        reply.read.return_value = gzip.compress(b" " * check_site.TITLE_LIMIT + b"<title>Example</title>")
        self.assertEqual(self.probe(reply), "review")
        reply.read.return_value = b"\x1f\x8b" + b"not gzip" * 10
        self.assertEqual(self.probe(reply), "review")

    def test_rate_limit_stops_further_requests_to_that_platform(self):
        self.assertEqual(self.probe(response(429)), "review")
        self.assertEqual(self.probe(url="https://space.bilibili.com/example"), "review")
        self.connection.assert_called_once()
        self.assertEqual(self.probe(response(), url="https://github.com/example"), "ok")

    def test_missing_requires_confirmation(self):
        for status in (404, 410):
            self.assertEqual(self.probe(response(status), response(status)), "missing")
            self.assertEqual(self.probe(response(status), response()), "review")
        self.assertEqual(self.probe(response(404), TimeoutError()), "review")
        self.assertEqual(self.probe(response(title="页面不存在"), response(title="页面不存在")), "missing")
        self.assertEqual(self.probe(response(title="教你调试页面不存在的问题")), "ok")

    def test_redirects_are_checked_before_the_next_request(self):
        for location in ("http://github.com/example", "//example.invalid/path", URL, "/", "/login", "//[bad"):
            with self.subTest(location=location):
                self.connection.reset_mock()
                self.assertEqual(self.probe(response(302, location=location)), "review")
                self.connection.assert_called_once()
        self.assertEqual(self.probe(response(301, location="/video/new/"), response()), "ok")

    def test_only_confirmed_failures_change_exit_code(self):
        for status, expected in ((429, 0), (404, 1)):
            with (
                self.subTest(status=status),
                patch("check_site.Page") as page,
                patch("sys.argv", ["check_site.py", "--links"]),
                patch("sys.stdout", new_callable=StringIO) as output,
            ):
                page.return_value.links = {URL}
                page.return_value.errors = []
                self.connection.return_value.getresponse.return_value = response(status)
                self.assertEqual(check_site.main(), expected)
                self.assertIn(f"确认失效 {expected}", output.getvalue())


if __name__ == "__main__":
    unittest.main()
