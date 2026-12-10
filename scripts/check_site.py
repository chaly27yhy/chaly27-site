"""Check the static page offline. Use --links to also probe public pages."""

import argparse
import re
from base64 import b64decode
from collections import Counter
from html import unescape
from html.parser import HTMLParser
from http.client import HTTPSConnection, HTTPException
from pathlib import Path
from urllib.parse import unquote, urldefrag, urljoin, urlsplit

ROOT = Path(__file__).resolve().parents[1]
VOID = set("area base br col embed hr img input link meta param source track wbr".split())
# Only probe known public destinations, including on redirects.
HOSTS = {
    "chaly27yhy.github.io", "github.com", "m.wywyx.com", "www.wywyx.com",
    "space.bilibili.com", "www.bilibili.com", "steamcommunity.com", "store.steampowered.com",
}


def contact_pattern():
    """Check only the three contacts already hidden by the page."""
    source = (ROOT / "contact.js").read_text(encoding="utf-8")
    entries = re.findall(r"""^\s*['"]?(primary|gmail|qq)['"]?\s*:\s*['"]([^'"]+)['"]""", source, re.M)
    values = {key: b64decode(data, validate=True).decode("ascii") for key, data in entries}
    emails = "|".join(re.escape(values[key]) for key in ("primary", "gmail"))
    qq = re.escape(values["qq"])
    return re.compile(
        rf"(?<![\w.%+-])(?:{emails})(?![\w-]|\.\w)|(?<!\d){qq}(?!\d)",
        re.ASCII | re.I,
    )


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.stack, self.refs, self.errors = [], [], []
        self.ids, self.links = set(), set()
        self.counts = Counter()
        self.canonical = self.share_image = ""

    def resource(self, value, source):
        url = urlsplit(value)
        if url.scheme or url.netloc:
            return
        path = Path(unquote(url.path))
        # Check spelling on case-insensitive machines too. Pages runs on Linux.
        current = ROOT
        for part in path.parts:
            if part == ".." or not current.is_dir() or part not in {p.name for p in current.iterdir()}:
                self.errors.append(f"{source}: missing or mis-cased path {path}")
                return
            current /= part
        if url.path and not current.is_file():
            self.errors.append(f"{source}: expected a file at {path}")
        if url.fragment and current in (ROOT, ROOT / "index.html"):
            self.refs.append((source, unquote(url.fragment)))

    def handle_starttag(self, tag, attrs):
        source = f"index.html:{self.getpos()[0]}"
        self.counts[tag] += 1
        if tag not in VOID:
            self.stack.append((tag, source))
        fields = dict(attrs)
        if "id" in fields:
            key = fields["id"]
            if not key or key in self.ids:
                self.errors.append(f"{source}: duplicate or empty id {key!r}")
            self.ids.add(key)
        for name, value in attrs:
            if not value:
                continue
            if name in ("aria-controls", "aria-labelledby", "aria-describedby", "data-dialog", "for"):
                self.refs.extend((source, key) for key in value.split())
            elif name in ("href", "src", "poster", "data-src"):
                self.resource(value, source)
                if tag == "a" and name == "href" and value.startswith("https://"):
                    self.links.add(urldefrag(value).url)
            elif name in ("srcset", "imagesrcset") and not value.startswith("data:"):
                for candidate in value.split(","):
                    if candidate.strip():
                        self.resource(candidate.split()[0], source)
        if tag == "link" and fields.get("rel") == "canonical":
            self.canonical = fields.get("href", "")
        if tag == "meta" and fields.get("property") == "og:image":
            self.share_image = fields.get("content", "")

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in VOID:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        if not self.stack or self.stack[-1][0] != tag:
            self.errors.append(f"index.html:{self.getpos()[0]}: unexpected </{tag}>")
        else:
            self.stack.pop()

    def check(self, html):
        # Stop before any path or link diagnostics could print a private value.
        try:
            protected = contact_pattern()
        except (KeyError, ValueError, OSError):
            self.errors.append("contact.js: cannot read the three configured contacts")
            return
        for number, line in enumerate(html.splitlines(), 1):
            if protected.search(unquote(unescape(line))):
                self.errors.append(f"index.html:{number}: configured contact exposed")
        if self.errors:
            return
        self.feed(html)
        self.close()
        for tag in ("html", "head", "title", "body", "h1"):
            if self.counts[tag] != 1:
                self.errors.append(f"index.html: expected one <{tag}>, got {self.counts[tag]}")
        for tag, source in self.stack:
            self.errors.append(f"{source}: unclosed <{tag}>")
        for source, key in self.refs:
            if key not in self.ids:
                self.errors.append(f"{source}: missing id {key!r}")
        if self.canonical and self.share_image.startswith(self.canonical):
            self.resource(self.share_image.removeprefix(self.canonical), "og:image")
        for css in ROOT.glob("*.css"):
            for value in re.findall(r"""url\(\s*['"]?([^'")]+)""", css.read_text(encoding="utf-8")):
                self.resource(value.strip(), css.name)


def probe(url):
    """Read status and headers only. Some Steam pages return 404 for HEAD."""
    for _ in range(5):
        target = urlsplit(url)
        if target.scheme != "https" or target.netloc not in HOSTS:
            return "host outside the approved list"
        path = target._replace(scheme="", netloc="", fragment="").geturl() or "/"
        for method in ("HEAD", "GET"):
            connection = HTTPSConnection(target.hostname, timeout=8)
            try:
                connection.request(method, path, headers={"User-Agent": "ChalySiteLinkCheck/1.0"})
                response = connection.getresponse()
                status, location = response.status, response.getheader("Location")
                response.close()
            except (OSError, HTTPException, UnicodeError) as exc:
                return type(exc).__name__
            finally:
                connection.close()
            if status not in (404, 405, 410, 501):
                break
        if not (300 <= status < 400 and location):
            return status
        url = urljoin(url, location)
    return "too many redirects"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--links", action="store_true", help="also check external HTTPS links")
    args = parser.parse_args()
    page = Page()
    page.check((ROOT / "index.html").read_text(encoding="utf-8"))
    if args.links and not page.errors:
        for url in sorted(page.links):
            result = probe(url)
            if result in (404, 410):
                page.errors.append(f"broken link ({result}): {url}")
            elif not isinstance(result, int) or not 200 <= result < 300:
                print(f"Warning: unverified ({result}): {url}")
    for error in page.errors:
        print(f"Error: {error}")
    print(f"{len(page.ids)} IDs, {len(page.links)} external URLs, {len(page.errors)} errors")
    return int(bool(page.errors))


if __name__ == "__main__":
    raise SystemExit(main())
