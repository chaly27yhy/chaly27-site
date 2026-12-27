"""Check the tracked site sources or a packaged site offline."""

import argparse
import re
import subprocess
import time
import zlib
from base64 import b64decode
from collections import Counter
from html import unescape
from html.parser import HTMLParser
from http.client import HTTPSConnection, HTTPException
from pathlib import Path
from urllib.parse import unquote, urldefrag, urljoin, urlsplit

ROOT = Path(__file__).resolve().parents[1]
PRIVATE_FILE = "SITE-MAINTENANCE.local.md"
REQUIRED = {
    "index.html", "404.html", "robots.txt", "sitemap.xml", "site.css", "site.js",
    "contact.css", "contact.js", "preview.css", "assets/preview.js", "stories.css",
    "interests.css", "showcase.css", "tv.css",
}
SITE_PATH = "/chaly27-site/"
SITEMAP = "Sitemap: https://chaly27yhy.github.io/chaly27-site/sitemap.xml"
VOID = set("area base br col embed hr img input link meta param source track wbr".split())
# Only probe known public destinations, including on redirects.
HOSTS = {
    "chaly27yhy.github.io", "github.com", "m.wywyx.com", "www.wywyx.com",
    "space.bilibili.com", "www.bilibili.com", "steamcommunity.com", "store.steampowered.com",
    "yh.wanmei.com",
}
CONTACTS = re.compile(r"\bconst\s+contacts\s*=\s*\{([^{}]*)\}\s*;")
ENTRY = re.compile(r"""['"]?\b(primary|gmail|qq)\b['"]?[ \t]*:[ \t]*['"]([A-Za-z0-9+/]+={0,2})['"]""")


def configured_contacts(source):
    definition = CONTACTS.search(source)
    if not definition:
        raise ValueError("missing contacts")
    entries = ENTRY.findall(definition[1])
    values = {key: b64decode(data, validate=True).decode("ascii") for key, data in entries}
    if (len(entries) != 3 or len(values) != 3 or not values["qq"].isdigit()
            or any("@" not in values[key] for key in ("primary", "gmail"))):
        raise ValueError("invalid contacts")
    return values


def contact_pattern(root=ROOT):
    # A different contact.js in a package must not mask leaks of the source values.
    contacts = []
    for directory in {ROOT, root}:
        path = directory / "contact.js"
        if path.is_symlink():
            raise ValueError("unexpected symlink")
        contacts.append(configured_contacts(path.read_text(encoding="utf-8")))
    emails = "|".join({re.escape(row[key]) for row in contacts for key in ("primary", "gmail")})
    qq = "|".join({re.escape(row["qq"]) for row in contacts})
    return re.compile(rf"(?P<email>{emails})|(?P<qq>(?<!\d)(?:{qq})(?!\d))", re.ASCII | re.I)


def scan_contacts(name, data, protected):
    if data.startswith((b"\xff\xfe\0\0", b"\0\0\xfe\xff")):
        text = data.decode("utf-32")
    elif data.startswith((b"\xff\xfe", b"\xfe\xff")):
        text = data.decode("utf-16")
    else:
        try:
            text = data.decode("utf-8-sig")
        except UnicodeDecodeError:
            if b"\0" in data:
                return []  # Binary asset. Do not rely on the file extension.
            text = data.decode("utf-8", errors="replace")
    if name == "contact.js":
        # Exempt only the encoded fields, preserving line numbers and comments.
        text = CONTACTS.sub(lambda match: ENTRY.sub("", match[0]), text, count=1)
    errors = []
    for number, line in enumerate(text.splitlines(), 1):
        rules = {match.lastgroup for match in protected.finditer(unquote(unescape(line)))}
        errors.extend(f"{name}:{number}: plaintext-{rule}" for rule in sorted(rules))
    return errors


def check_public_files(root, *, packaged):
    try:
        tracked = subprocess.check_output(
            ["git", "ls-files", "-z"], cwd=ROOT, stderr=subprocess.PIPE,
        ).decode("utf-8").split("\0")
    except (OSError, subprocess.CalledProcessError, UnicodeError):
        return [".git:0: tracked-files-unavailable"]
    if any(Path(name).name.casefold() == PRIVATE_FILE.casefold() for name in tracked):
        return [f"{PRIVATE_FILE}:0: private-file-tracked"]
    if packaged:
        if not root.is_dir():
            return [".:0: missing-site-directory"]
        paths = sorted(root.rglob("*"))
    else:
        paths = [root / name for name in tracked if name]
    try:
        protected = contact_pattern(root)
    except (KeyError, ValueError, OSError):
        return ["contact.js:0: invalid-contact-definition"]
    errors = []
    found = set()
    for path in paths:
        name = path.relative_to(root).as_posix()
        if path.name.casefold() == PRIVATE_FILE.casefold():
            errors.append(f"{PRIVATE_FILE}:0: private-file-packaged")
            continue
        if protected.search(unquote(unescape(name))):
            errors.append("[redacted]:0: plaintext-filename")
            continue
        if path.is_symlink():
            errors.append(f"{name}:0: unexpected-symlink")
            continue
        if packaged and path.is_dir():
            continue
        try:
            data = path.read_bytes()
            errors.extend(scan_contacts(name, data, protected))
            if name in REQUIRED and data:
                found.add(name)
        except (OSError, UnicodeError):
            errors.append(f"{name}:0: unreadable-file")
    errors.extend(f"{name}:0: missing-or-empty" for name in sorted(REQUIRED - found))
    return errors


class Page(HTMLParser):
    def __init__(self, filename="index.html", *, home_ids=(), root=ROOT):
        super().__init__()
        self.root = root
        self.filename = filename
        self.home_ids = home_ids
        self.stack, self.refs, self.errors = [], [], []
        self.ids, self.links = set(), set()
        self.counts = Counter()
        self.canonical = self.share_image = ""

    def resource(self, value, source):
        # Pages serves the 404 document at the missing URL, at any nesting depth.
        if self.filename == "404.html" and not value.startswith(SITE_PATH):
            self.errors.append(f"{source}: expected a path under {SITE_PATH}")
            return
        url = urlsplit(value)
        if self.filename == "404.html":
            url = url._replace(path=url.path.removeprefix(SITE_PATH))
            if not url.path:
                if url.fragment and unquote(url.fragment) not in self.home_ids:
                    self.errors.append(f"{source}: missing homepage id {url.fragment!r}")
                return
        if url.scheme or url.netloc:
            return
        path = Path(unquote(url.path))
        # Check spelling on case-insensitive machines too. Pages runs on Linux.
        current = self.root
        for part in path.parts:
            if part == ".." or not current.is_dir() or part not in {p.name for p in current.iterdir()}:
                self.errors.append(f"{source}: missing or mis-cased path {path}")
                return
            current /= part
        if url.path and not current.is_file():
            self.errors.append(f"{source}: expected a file at {path}")
        if url.fragment and current in (self.root, self.root / "index.html"):
            self.refs.append((source, unquote(url.fragment)))

    def handle_starttag(self, tag, attrs):
        source = f"{self.filename}:{self.getpos()[0]}"
        self.counts[tag] += 1
        if tag not in VOID:
            self.stack.append((tag, source))
        fields = dict(attrs)
        if "id" in fields:
            key = fields["id"]
            if not key or key in self.ids or (self.filename == "404.html" and not key.strip()):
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
            self.errors.append(f"{self.filename}:{self.getpos()[0]}: unexpected </{tag}>")
        else:
            self.stack.pop()

    def check(self, html):
        self.feed(html)
        self.close()
        for tag in ("html", "head", "title", "body", "h1"):
            if self.counts[tag] != 1:
                self.errors.append(f"{self.filename}: expected one <{tag}>, got {self.counts[tag]}")
        for tag, source in self.stack:
            self.errors.append(f"{source}: unclosed <{tag}>")
        for source, key in self.refs:
            if key not in self.ids:
                self.errors.append(f"{source}: missing id {key!r}")
        if self.filename == "404.html":
            self.check_css(html, self.filename)
            return
        if self.canonical and self.share_image.startswith(self.canonical):
            self.resource(self.share_image.removeprefix(self.canonical), "og:image")
        for css in self.root.glob("*.css"):
            self.check_css(css.read_text(encoding="utf-8"), css.name)

    def check_css(self, text, source):
        for value in re.findall(r"""url\(\s*['"]?([^'")]+)""", text):
            self.resource(value.strip(), source)


def check_support_files(page, root):
    not_found = root / "404.html"
    if not_found.is_file():
        error_page = Page(not_found.name, home_ids=page.ids, root=root)
        error_page.check(not_found.read_text(encoding="utf-8"))
        page.errors.extend(error_page.errors)
    else:
        page.errors.append("404.html: missing file")

    robots = root / "robots.txt"
    if not robots.is_file():
        page.errors.append("robots.txt: missing file")
    elif SITEMAP not in robots.read_text(encoding="utf-8").splitlines():
        page.errors.append(f"robots.txt: expected {SITEMAP}")


TITLE_LIMIT = 64 * 1024
REQUEST_INTERVAL = 1.5
CHALLENGE = re.compile(
    r"验证码|人机验证|安全验证|访问受限|请求过于频繁|captcha|just a moment|"
    r"too many requests|access denied|verify you are human|steam community\s*::\s*error", re.I,
)
MISSING = re.compile(
    r"^(?:404[\s:：-]*)?(?:page not found|页面不存在|视频已删除|稿件已删除|内容已被删除)"
    r"(?:\s*[-_·|—].*)?$", re.I,
)


def classify(status, prefix):
    """Match page titles only: normal pages may contain login or error text in scripts."""
    # Some hosts return gzip even when identity was requested. Bound decompressed bytes too.
    if prefix.startswith(b"\x1f\x8b"):
        prefix = zlib.decompressobj(16 + zlib.MAX_WBITS).decompress(prefix, TITLE_LIMIT)
    title = re.search(r"<title\b[^>]*>(.*?)</title\s*>", prefix.decode("utf-8", "replace"), re.I | re.S)
    title = " ".join(unescape(title[1]).split()) if title else ""
    if CHALLENGE.search(title):
        return "review", "验证、限流或平台错误页"
    if status in (404, 410):
        return "missing", f"HTTP {status}"
    if not 200 <= status < 300:
        return "review", f"HTTP {status}"
    if not title:
        return "review", "未读到网页标题"
    if MISSING.fullmatch(title):
        return "missing", "网页标题明确提示内容已失效"
    return "ok", ""


class LinkChecker:
    def __init__(self):
        self.next_request = {}
        self.limited = set()

    def follow(self, url):
        seen = set()
        for _ in range(5):
            target = urlsplit(url)
            if target.scheme != "https" or target.netloc not in HOSTS:
                return "review", "非 HTTPS 或域名未获允许"
            if url in seen:
                return "review", "循环跳转"
            if seen and (target.path in ("", "/") or re.search(r"/(login|signin|captcha)(/|$)", target.path, re.I)):
                return "review", "跳转至首页、登录或验证页"
            seen.add(url)
            # Share the rate limit between subdomains of each approved service.
            platform = ".".join(target.hostname.split(".")[-2:])
            if platform in self.limited:
                return "review", "该平台已限流，本次跳过"
            delay = self.next_request.get(platform, 0) - time.monotonic()
            if delay > 0:
                time.sleep(delay)
            self.next_request[platform] = time.monotonic() + REQUEST_INTERVAL
            path = target._replace(scheme="", netloc="", fragment="").geturl() or "/"
            connection = HTTPSConnection(target.hostname, timeout=8)
            try:
                # HEAD misses verification pages and some hosts reject it. Limit GET to a prefix.
                connection.request("GET", path, headers={"User-Agent": "ChalySiteLinkCheck/1.0"})
                with connection.getresponse() as response:
                    location = response.getheader("Location")
                    if response.status in (301, 302, 303, 307, 308) and location:
                        url = urldefrag(urljoin(url, location)).url
                        continue
                    if response.status == 429:
                        self.limited.add(platform)
                    inspect_title = response.status in (404, 410) or 200 <= response.status < 300
                    return classify(response.status, response.read(TITLE_LIMIT) if inspect_title else b"")
            finally:
                connection.close()
        return "review", "跳转次数过多"

    def probe(self, url):
        try:
            result, reason = self.follow(url)
            if result == "missing":
                # Repeat the original URL, including redirects, before failing the check.
                result, reason = self.follow(url)
                if result == "ok":
                    return "review", "两次检查结果不同"
            return result, reason
        except (OSError, HTTPException, ValueError, zlib.error) as exc:
            return "review", type(exc).__name__


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--links", action="store_true", help="also check external HTTPS links")
    parser.add_argument("--dir", type=Path, help="check all files in a packaged site directory")
    args = parser.parse_args()
    root = args.dir.resolve() if args.dir else ROOT
    # Never emit HTML, path or link diagnostics before the privacy check passes.
    errors = check_public_files(root, packaged=args.dir is not None)
    if errors:
        for error in errors:
            print(error)
        return 1
    page = Page(root=root)
    page.check((root / "index.html").read_text(encoding="utf-8"))
    check_support_files(page, root)
    if args.links and not page.errors:
        checker = LinkChecker()
        totals = Counter()
        for url in sorted(page.links):
            result, reason = checker.probe(url)
            totals[result] += 1
            if result == "missing":
                page.errors.append(f"确认失效（{reason}） {url}")
            elif result == "review":
                print(f"待复查（{reason}） {url}", flush=True)
        print(f"外链检查　正常 {totals['ok']}，待复查 {totals['review']}，确认失效 {totals['missing']}")
    for error in page.errors:
        print(f"Error: {error}")
    print(f"{len(page.ids)} IDs, {len(page.links)} external URLs, {len(page.errors)} errors")
    return int(bool(page.errors))


if __name__ == "__main__":
    raise SystemExit(main())
