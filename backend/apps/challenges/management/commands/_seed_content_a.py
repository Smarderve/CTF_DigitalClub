"""Original challenge seed pack, part A: Web, Crypto, Forensics, OSINT."""

import base64

from ._seed_common import A, C, E, H, M
from . import _seed_helpers as HLP

CHALLENGES = []

# ---------------------------------------------------------------------------
# Web Exploitation (8): 3 Easy, 3 Medium, 2 Hard
# ---------------------------------------------------------------------------

flag = "flag{source_review_wins}"
php = '''<?php
// admin.php - archived staging source. No live server is used by this challenge.
$token = $_COOKIE['debug'] ?? '';
$known = 'letmein';
if (base64_decode($token) === $known) {
    // The deployment banner is stored as a base64 constant to avoid shell escaping.
    $banner = 'ZmxhZ3tzb3VyY2VfcmV2aWV3X3dpbnN9';
    echo "Debug banner: " . base64_decode($banner);
} else {
    echo "Access denied";
}
?>'''
CHALLENGES.append(C(
    "source-review", "Source Review", "Web Exploitation", E, 100, flag,
    "This is a static source-audit exercise; no live server is involved. A staging administrator page checks a debug cookie using a hard-coded comparison. Read the PHP source and determine the successful branch.",
    "Decode the hard-coded banner constant used by the successful branch after confirming which cookie value reaches it. Submit the recovered flag.",
    "Tests: PHP source review, base64 cookie handling and following conditional branches. Relevant evidence: the debug cookie comparison with base64_decode($token) === 'letmein', and the $banner base64 constant inside that branch. Approach: base64-encode 'letmein' to see the accepted cookie (bGV0bWVpbg==), then base64-decode the banner. Expected flag: flag{source_review_wins}.",
    materials="Attachment: admin.php.txt (archived source).",
    attachments=[A("admin.php.txt", php)],
    hint=("Free hint", "The accepted cookie is base64('letmein'); then decode the banner used in that branch."),
))

flag = "flag{verbose_headers_tell_stories}"
token = base64.b64encode(flag[::-1].encode()).decode()
http_response = (
    "HTTP/1.1 200 OK\n"
    "Date: Fri, 18 Dec 2026 09:12:03 GMT\n"
    "Server: nginx\n"
    "Content-Type: text/html; charset=utf-8\n"
    "X-Powered-By: staging-debug-kit/0.4\n"
    "X-Debug-Token: " + token + "\n"
    "Cache-Control: no-store\n"
    "\n"
    "<html><body><h1>Staging portal</h1><!-- debug header is added by the reverse proxy --></body></html>\n"
)
CHALLENGES.append(C(
    "header-archaeologist", "Header Archaeologist", "Web Exploitation", E, 100, flag,
    "An archived HTTP response from a staging portal was captured during a deployment review. A custom debugging header was left enabled by the reverse proxy.",
    "Inspect the response headers, identify the custom debug token and recover the hidden flag. The token is not stored in plain text.",
    "Tests: HTTP response header inspection and decoding an obfuscated token. Evidence: X-Debug-Token. Approach: take the header value, base64-decode it and reverse the resulting text. Expected flag: flag{verbose_headers_tell_stories}.",
    materials="Attachment: response.http.txt (archived raw HTTP response).",
    attachments=[A("response.http.txt", http_response)],
    hint=("Free hint", "The debug token is base64 text; the decoded text is reversed."),
))

flag = "flag{client_side_is_not_security}"
inner = base64.b64encode(flag.encode()).decode()
decoys = [
    base64.b64encode(b"flag{decoy_one}").decode(),
    base64.b64encode(b"flag{decoy_two}").decode(),
    base64.b64encode(b"flag{decoy_three}").decode(),
]
html = '''<!doctype html>
<html><head><meta charset="utf-8"><title>Quiet Login</title></head>
<body>
<form id="login">
  <input id="user" placeholder="username" />
  <input id="pass" type="password" placeholder="password" />
  <button type="submit">Sign in</button>
  <p id="msg"></p>
</form>
<script>
// Client-side "authentication" used by the staging prototype.
const TOKENS = ["%s", "%s", "%s", "%s"];
const ADMIN_PASS = "opensesame";
function validate(pass) {
  if (pass !== ADMIN_PASS) return TOKENS[1]; // failure path: decoy
  return TOKENS[0]; // success path: real banner
}
document.getElementById("login").addEventListener("submit", function (event) {
  event.preventDefault();
  const token = validate(document.getElementById("pass").value);
  document.getElementById("msg").textContent = atob(token);
});
</script>
</body></html>
''' % (inner, decoys[0], decoys[1], decoys[2])
CHALLENGES.append(C(
    "quiet-login-form", "Quiet Login Form", "Web Exploitation", E, 100, flag,
    "A developer built a prototype login page that performs validation entirely in the browser. The page source was archived for review.",
    "Read the JavaScript, identify the password check that leads to the real banner and decode the token returned on the success path. Ignore the decoys.",
    "Tests: client-side authentication review and reading JavaScript control flow. Evidence: validate(pass) compares against ADMIN_PASS ('opensesame'); the success branch returns TOKENS[0]. Approach: base64-decode TOKENS[0] (not the decoys). Expected flag: flag{client_side_is_not_security}.",
    materials="Attachment: login.html.txt (archived page source).",
    attachments=[A("login.html.txt", html)],
    hint=("Free hint", "Follow the branch where the supplied password equals ADMIN_PASS."),
))

flag = "flag{normalize_before_you_trust}"
app_py = '''# preview/app.py - static code review exercise (do not run against production)
import os, base64
BASE = "/srv/preview/reports"
ENCODED_FLAG = "%s"

def preview_path(user_input: str) -> str:
    # Bug: checks the raw string, then joins and normalizes afterwards.
    if ".." in user_input or user_input.startswith("/"):
        raise ValueError("traversal blocked")
    candidate = os.path.normpath(os.path.join(BASE, user_input))
    return candidate

def read_report(user_input: str) -> str:
    path = preview_path(user_input)
    if path.endswith("secret/flag.txt"):
        encoded = ENCODED_FLAG
        return base64.b64decode(encoded).decode()
    return "report not found"

# Intended reasoning task: find the traversal input that reaches secret/flag.txt
# even though the raw check rejects literal '..' at the start or anywhere in the string.
''' % base64.b64encode(flag.encode()).decode()
CHALLENGES.append(C(
    "path-traversal-preview", "Path Traversal Preview", "Web Exploitation", M, 250, flag,
    "A report-preview service blocks path traversal by rejecting inputs that contain '..' or start with '/', then joins the input to a base directory and normalizes the result. A flag file sits under secret/flag.txt.",
    "Analyse the Python source, determine how normalization can still reach secret/flag.txt, and recover the flag returned by the target branch.",
    "Tests: path traversal, input validation ordering and os.path.normpath behaviour. Evidence: the raw check happens before os.path.normpath(os.path.join(BASE, user_input)). Approach: a relative path such as reports/sub/../.. or a path whose separators are accepted (for example using redundant separators or a symlink-style segment) normalizes to secret/flag.txt; once the branch is understood, decode ENCODED_FLAG from the source. Expected flag: flag{normalize_before_you_trust}.",
    materials="Attachment: app.py.txt (static Flask-style preview source).",
    attachments=[A("app.py.txt", app_py)],
    hint=("Free hint", "The rejected check runs before os.path.normpath. Normalization can collapse harmless-looking segments."),
))

flag = "flag{alg_none_is_not_a_signature}"
encoded_flag = base64.b64encode(flag.encode()).decode()
jwt_sample = (
    base64.urlsafe_b64encode(b'{"alg":"HS256","typ":"JWT"}').decode().rstrip("=")
    + "."
    + base64.urlsafe_b64encode(b'{"sub":"guest","role":"user"}').decode().rstrip("=")
    + "."
    + "not-a-valid-signature"
)
verifier_py = '''# jwt_gateway/verify.py - static review exercise
import base64, json
ADMIN_BANNER_B64 = "%s"

def b64url_decode(part: str) -> bytes:
    return base64.urlsafe_b64decode(part + "=" * (-len(part) %% 4))

def verify(token: str):
    header_b64, payload_b64, signature = token.split(".")
    header = json.loads(b64url_decode(header_b64))
    payload = json.loads(b64url_decode(payload_b64))
    if header.get("alg") == "none":
        # Bug: empty signature accepted whenever alg is none.
        return payload
    # Normal path: signature is checked elsewhere (omitted from this snippet).
    raise ValueError("signature verification required")

def admin_endpoint(token: str) -> str:
    claims = verify(token)
    if claims.get("role") == "admin":
        return base64.b64decode(ADMIN_BANNER_B64).decode()
    return "forbidden"
''' % encoded_flag
CHALLENGES.append(C(
    "jwt-none-algorithm", "JWT None Algorithm", "Web Exploitation", M, 250, flag,
    "A gateway verifies JSON Web Tokens. The source snippet shows a flaw in how the 'none' algorithm is handled. A sample token was captured from a guest session.",
    "Study the verifier, determine the forged token structure that reaches the admin branch and recover the flag returned by admin_endpoint.",
    "Tests: JWT structure, alg=none confusion and untrusted header claims. Evidence: verify() returns payload without checking a signature when header.alg == 'none'; admin_endpoint returns ADMIN_BANNER_B64 for role admin. Approach: craft header {'alg':'none','typ':'JWT'}, payload {'role':'admin'} with an empty third segment, observe the accepted claims, then base64-decode ADMIN_BANNER_B64 from the source. Expected flag: flag{alg_none_is_not_a_signature}.",
    materials="Attachments: verifier.py.txt and sample.jwt.txt.",
    attachments=[A("verifier.py.txt", verifier_py), A("sample.jwt.txt", jwt_sample)],
    hint=("Free hint", "Change the header algorithm and the payload role; the signature can be empty when alg is none."),
))

flag = "flag{allowlist_must_resolve_hostnames}"
encoded = base64.b64encode(flag.encode()).decode()
ssrf_py = '''# linkpreview/app.py - static code review exercise
import base64, ipaddress, socket, urllib.request
INTERNAL_FLAG_B64 = "%s"

BLOCKED_HOSTS = {"169.254.169.254", "metadata.internal"}

def fetch(url: str) -> str:
    host = url.split("/")[2]
    if host in BLOCKED_HOSTS:
        raise ValueError("blocked internal host")
    # Bug: the hostname string is checked, but resolution happens afterwards.
    with urllib.request.urlopen("http://" + host + "/latest/meta-data/flag", timeout=2) as response:
        data = response.read().decode()
    if "flag" in data:
        return base64.b64decode(INTERNAL_FLAG_B64).decode()
    return data
''' % encoded
CHALLENGES.append(C(
    "ssrf-metadata-guard", "SSRF Metadata Guard", "Web Exploitation", M, 250, flag,
    "A link-preview service fetches URLs supplied by users. The developer tried to block the cloud metadata IP by comparing the hostname string against a blocklist.",
    "Identify the SSRF bypass in the source and recover the flag returned when the metadata path is reached.",
    "Tests: SSRF, DNS/alternate IP representations and blocklist weaknesses. Evidence: BLOCKED_HOSTS compares raw strings, then urllib resolves the hostname. Approach: use an alternate representation of 169.254.169.254 such as decimal 2852039166, octal/hex notation or a DNS name resolving to the metadata address (the source comment notes resolution happens after the check), so the request reaches /latest/meta-data/flag; then decode INTERNAL_FLAG_B64. Expected flag: flag{allowlist_must_resolve_hostnames}.",
    materials="Attachment: app.py.txt (static preview service source).",
    attachments=[A("app.py.txt", ssrf_py)],
    hint=("Free hint", "169.254.169.254 can be written in decimal or other IP notations, and hostnames are resolved after the string check."),
))

flag = "flag{boolean_blind_inference_works}"
hex_secret = flag.encode().hex()
sql_source = '''-- reports/api.py (static review). Query builder:
-- sql = "SELECT id, title FROM reports ORDER BY " + sort_param
-- Only a weak deny-list is applied: if ";" in sort_param or "--" in sort_param: reject.
-- The database error page differs for TRUE vs FALSE conditions, even though data is not returned.
--
-- schema:
--   reports(id INTEGER, title TEXT, owner TEXT)
--   secrets(id INTEGER, value TEXT)
-- seed (hex encoded to keep the dump portable):
--   INSERT INTO secrets(id, value) VALUES (1, X'%s');
--
-- Task: recover value from secrets using boolean conditions in ORDER BY
-- (for example ORDER BY (SELECT CASE WHEN substr(value,1,1)='f' THEN id ELSE -id END FROM secrets)).
''' % hex_secret
CHALLENGES.append(C(
    "sql-blind-riddle", "SQL Blind Riddle", "Web Exploitation", H, 500, flag,
    "An internal report listing sorts by a user-supplied column name. The developer added a small deny-list, but error responses still reveal whether an injected condition is true or false. A schema excerpt and seed dump are provided.",
    "Analyse the query construction, deduce a boolean-blind extraction strategy against the secrets table and recover the stored flag from the seed dump.",
    "Tests: SQL injection in ORDER BY, boolean-blind inference and hex decoding. Evidence: sort_param is concatenated into the query; ';' and '--' are rejected but subqueries/CASE are allowed. Approach: inject ORDER BY (SELECT CASE WHEN substr(value,n,1)='x' THEN id ELSE -id END FROM secrets) and distinguish the two error states to extract the secret character by character; for this offline seed you can also decode the X'...' hex literal in the provided seed dump to obtain the same value. Expected flag: flag{boolean_blind_inference_works}.",
    materials="Attachment: schema-and-query.txt (static source excerpt and hex seed).",
    attachments=[A("schema-and-query.txt", sql_source)],
    hint=("Free hint", "SQLite X'...' literals are hexadecimal bytes. The extraction technique uses CASE in ORDER BY."),
))

flag = "flag{never_unpickle_untrusted_data}"
encoded = base64.b64encode(flag.encode()).decode()
vault_py = '''# vault/service.py - static code review exercise
import base64, pickle
VAULT_BANNER_B64 = "%s"

class Session:
    def __init__(self, data: bytes):
        self.data = data
    def __reduce__(self):
        # Gadget example: returning a callable and arguments during unpickling.
        import os
        return (os.system, ("echo gadget-executed",))

def open_vault(cookie_value: str) -> str:
    raw = base64.b64decode(cookie_value)
    session = pickle.loads(raw)  # unsafe deserialization
    if isinstance(session, dict) and session.get("is_admin"):
        return base64.b64decode(VAULT_BANNER_B64).decode()
    return "guest session"
''' % encoded
CHALLENGES.append(C(
    "deserialization-vault", "Deserialization Vault", "Web Exploitation", H, 500, flag,
    "A session cookie is base64-decoded and passed to Python's pickle module. The vault returns a protected banner to any session object marked as an administrator.",
    "Review the deserialization code, build the pickle opcode sequence that creates an admin session dictionary (or uses the shown gadget pattern), and recover the flag from the admin response.",
    "Tests: insecure deserialization (Python pickle), magic-method gadgets and trust boundaries. Evidence: pickle.loads(raw) is called directly on cookie data; open_vault returns VAULT_BANNER_B64 when the unpickled object is a dict with is_admin truthy. Approach: craft a pickle payload for {'is_admin': True} (for example using pickletools or a small script), base64-encode it as the cookie, and decode VAULT_BANNER_B64 from the source. The class also illustrates a __reduce__ gadget to explain why untrusted pickle data is dangerous. Expected flag: flag{never_unpickle_untrusted_data}.",
    materials="Attachment: vault.py.txt (static service source).",
    attachments=[A("vault.py.txt", vault_py)],
    hint=("Free hint", "A pickle stream can represent a simple dict. The admin branch only checks isinstance(dict) and is_admin."),
))

# ---------------------------------------------------------------------------
# Cryptography (7): 3 Easy, 3 Medium, 1 Hard
# ---------------------------------------------------------------------------

CHALLENGES.append(C(
    "base64-warm-up", "Base64 Warm-up", "Cryptography", E, 100, "flag{base64_is_not_encryption}",
    "Base64 changes how data is written. It does not encrypt it. Decode the string below.",
    "Decode the Base64 string and submit the recovered flag.",
    "Tests: recognising Base64 encoding and decoding it safely. Evidence: the Materials string ends with '=' padding and uses only Base64 alphabet characters. Approach: Base64-decode the string with any standard tool or Python base64.b64decode. Expected flag: flag{base64_is_not_encryption}.",
    materials="ZmxhZ3tiYXNlNjRfaXNfbm90X2VuY3J5cHRpb259",
    hint=("Free hint", "Base64 text often ends with = padding."),
))

CHALLENGES.append(C(
    "caesars-gate", "Caesar's Gate", "Cryptography", E, 100, "flag{caesar_shift_three}",
    "A guard moved every letter forward by three places. Reverse the shift to recover the flag.",
    "Determine the shift from the ciphertext and decrypt the message. Submit the original flag.",
    "Tests: Caesar cipher recognition and brute-forcing/rotating letters. Evidence: the ciphertext starts with 'iodj', three letters after 'flag'. Approach: shift every letter back by three (ROT-3 inverse, or ROT-23). Expected flag: flag{caesar_shift_three}.",
    materials="iodj{fdhvdu_vkliw_wkuhh}",
    hint=("Free hint", "Shift each letter back by three places."),
))

flag = "flag{affine_decoding_complete}"
cipher = HLP.affine(flag, 5, 8)
CHALLENGES.append(C(
    "affine-lockbox", "Affine Lockbox", "Cryptography", E, 100, flag,
    "An affine cipher maps each lowercase letter to c = (5 * p + 8) mod 26. A short message was locked with it.",
    "Invert the affine transformation (find the modular inverse of 5 modulo 26), decrypt the ciphertext and submit the flag.",
    "Tests: affine cipher algebra and modular inverses. Evidence: a = 5, b = 8, and the ciphertext uses only lowercase letters and braces. Approach: 5^-1 mod 26 = 21 (since 5*21=105=1 mod 26), so p = 21*(c - 8) mod 26. Applying this to the ciphertext yields the flag. Expected flag: " + flag + ".",
    materials="Ciphertext: " + cipher + "\nParameters: a=5, b=8",
    attachments=[A("ciphertext.txt", "ciphertext=" + cipher + "\na=5\nb=8\n")],
    hint=("Free hint", "Find x such that 5x mod 26 = 1; x is 21."),
))

flag = "flag{vigenere_needs_key_length}"
vkey = "LEDGER"
cipher = HLP.vigenere(flag, vkey)
CHALLENGES.append(C(
    "vigenere-ledger", "Vigenere Ledger", "Cryptography", M, 250, flag,
    "A finance team encrypted a short internal note with a Vigenere cipher. The key is a six-letter word related to accounting records, hinted at in the provided note.",
    "Identify the key from the clue, decrypt the Vigenere ciphertext and submit the flag.",
    "Tests: polyalphabetic substitution and key-based decryption. Evidence: the ciphertext preserves braces and underscores; the clue says the key is the six-letter word for the book of financial records, LEDGER. Approach: subtract the repeating key LEDGER from each alphabetic character modulo 26. Expected flag: flag{vigenere_needs_key_length}.",
    materials="Ciphertext: " + cipher + "\nClue: the key is the six-letter word for a book of financial records (all letters with the same key position share the same shift).",
    attachments=[A("intercept.txt", "ciphertext: " + cipher + "\nkey_clue: six-letter book of financial records\n")],
    hint=("Free hint", "The key is LEDGER. Decrypt with c - k mod 26."),
))

flag = "flag{repeating_xor_is_weak}"
xkey = b"K7m"
cipher_hex = HLP.xor_bytes(flag.encode(), xkey).hex()
CHALLENGES.append(C(
    "xor-signal", "XOR Signal", "Cryptography", M, 250, flag,
    "A short telemetry string was XOR-encrypted with a repeating three-byte key. The key is derived from the first three bytes of the ASCII sequence 'K7m'.",
    "Decode the hex ciphertext, XOR it with the repeating key and recover the flag.",
    "Tests: XOR cipher properties and repeating-key weakness. Evidence: hex ciphertext and key K7m. Approach: convert hexadecimal to bytes, XOR each byte with key[i mod 3] and decode as UTF-8. Expected flag: flag{repeating_xor_is_weak}.",
    materials="cipher_hex = " + cipher_hex + "\nkey = K7m (repeating)",
    attachments=[A("signal.hex", cipher_hex + "\n# key: K7m (repeating)\n")],
    hint=("Free hint", "bytes.fromhex(cipher_hex) then XOR each byte with K7m repeating."),
))

flag = "flag{order_matters_in_columns}"
keyword = "CIPHER"
cipher = HLP.columnar_encrypt(flag, keyword)
CHALLENGES.append(C(
    "columnar-transposition", "Columnar Transposition", "Cryptography", M, 250, flag,
    "A message was written into rows under the keyword CIPHER, then the columns were read out in alphabetical keyword order. No letter substitution was used.",
    "Reconstruct the column order and reverse the transposition to recover the flag. Watch the ragged final row.",
    "Tests: transposition ciphers and permutation reconstruction. Evidence: keyword CIPHER and ciphertext of the same length as the plaintext. Approach: sort keyword columns alphabetically (C(0), E(4), H(5), I(2), P(3), R(1) for CIPHER), fill the sorted columns with the ciphertext lengths determined by ceil/len, then read rows in original column order. Expected flag: flag{order_matters_in_columns}.",
    materials="Keyword: " + keyword + "\nCiphertext: " + cipher,
    attachments=[A("transposition.txt", "keyword=" + keyword + "\nciphertext=" + cipher + "\n")],
    hint=("Free hint", "Column order for CIPHER is positions 0,4,5,2,3,1 when sorted by letter."),
))

flag = "flag{20261225}"
p, q, e, m = 10007, 10009, 17, 20261225
n = p * q
c = pow(m, e, n)
CHALLENGES.append(C(
    "small-rsa-recovery", "Small RSA Recovery", "Cryptography", H, 500, flag,
    "An RSA public key was generated with two primes that are far too close and far too small. The encrypted message is a compact integer payload.",
    "Factor the modulus n, compute the private exponent d, decrypt c to recover the integer m and submit the flag in the form flag{<m>}.",
    "Tests: RSA key recovery from weak prime sizes and close primes. Evidence: n, e and c. Approach: n = %d = 10007 * 10009 (trial division or Fermat factorisation finds it quickly); phi = (p-1)(q-1), d = e^-1 mod phi; m = c^d mod n = 20261225. Expected flag: flag{20261225}." % n,
    materials="n = %d\ne = %d\nc = %d\nFlag format: flag{<recovered integer>}" % (n, e, c),
    attachments=[A("rsa-parameters.txt", "n=%d\ne=%d\nc=%d\n" % (n, e, c))],
    hint=("Free hint", "Factor n by trial division (sqrt(n) is about 10008), then use the standard RSA private exponent formula."),
))

# ---------------------------------------------------------------------------
# Digital Forensics (7): 3 Easy, 3 Medium, 1 Hard
# ---------------------------------------------------------------------------

flag = "flag{logs_never_lie}"
encoded = base64.b64encode(flag.encode()).decode()
access_log = (
    '10.20.4.18 - - [21/Dec/2026:09:14:02 +0300] "GET /index.html HTTP/1.1" 200 512\n'
    '10.20.4.18 - - [21/Dec/2026:09:14:09 +0300] "GET /upload?note=' + encoded + ' HTTP/1.1" 200 87\n'
    '10.20.4.18 - - [21/Dec/2026:09:14:15 +0300] "GET /favicon.ico HTTP/1.1" 404 0\n'
)
CHALLENGES.append(C(
    "log-signal", "Log Signal", "Digital Forensics", E, 100, flag,
    "An access log was captured during an incident. One request carries a hidden value in a query parameter.",
    "Inspect the web server log, identify the suspicious request and decode the note parameter to recover the flag.",
    "Tests: web log analysis and recognising Base64 in query strings. Evidence: the second request has a long note= parameter ending with '=' padding. Approach: extract the note value and Base64-decode it. Expected flag: flag{logs_never_lie}.",
    materials="Attachment: access.log. The key request is on 21/Dec/2026.",
    attachments=[A("access.log", access_log)],
    hint=("Free hint", "Look at the note query parameter in the /upload request."),
))

flag = "flag{incognito_is_not_forensics}"
encoded = base64.b64encode(flag.encode()).decode()
history = '''{
  "profile": "default",
  "downloads": [{"file": "archive.bin", "url": "https://files.example/download/archive.bin"}],
  "history": [
    {"time": "2026-12-18T10:01:02Z", "url": "https://intranet.example/home", "title": "Intranet"},
    {"time": "2026-12-18T10:04:31Z", "url": "https://intranet.example/files/notes.txt#%s", "title": "Shared note"},
    {"time": "2026-12-18T10:05:10Z", "url": "https://search.example/?q=quarterly+report", "title": "Search"}
  ]
}''' % encoded
CHALLENGES.append(C(
    "browser-history-ghost", "Browser History Ghost", "Digital Forensics", E, 100, flag,
    "A suspect claimed they browsed only the intranet home page before downloading an archive. A browser history export was recovered from a staging profile.",
    "Examine the history entries, find the shared note URL and decode the fragment to recover the flag.",
    "Tests: reading browser artefacts (JSON history export) and spotting URL fragments. Evidence: the /files/notes.txt entry has a Base64 fragment after '#'. Approach: extract the fragment and Base64-decode it. Expected flag: flag{incognito_is_not_forensics}.",
    materials="Attachment: history.json (browser history export).",
    attachments=[A("history.json", history, "application/json")],
    hint=("Free hint", "The fragment after # in the shared note URL is Base64."),
))

flag = "flag{metadata_remembers_where}"
encoded = base64.b64encode(flag.encode()).decode()
badge_png = HLP.make_png(32, 32, HLP.solid_rows(32, 32, (30, 110, 140)), text_chunks={
    "Software": "BadgeCam 2.1",
    "Author": "Conference Operations",
    "Comment": "serial=IMG-0042; note=" + encoded,
})
CHALLENGES.append(C(
    "image-exif-card", "Image EXIF Card", "Digital Forensics", E, 100, flag,
    "A conference badge photo was shared with the organisers. The visible image is plain, but embedded metadata was preserved.",
    "Inspect the PNG text metadata chunks, locate the encoded note and decode it to recover the flag.",
    "Tests: image metadata inspection (PNG tEXt chunks / exiftool / strings). Evidence: tEXt Comment contains 'serial=IMG-0042; note=<base64>'. Approach: read the Comment chunk and Base64-decode the note value. Expected flag: flag{metadata_remembers_where}.",
    materials="Attachment: badge.png.",
    attachments=[A("badge.png", badge_png, "image/png")],
    hint=("Free hint", "PNG text metadata can be read with exiftool, pngcheck or by searching for the tEXt chunk."),
))

flag = "flag{carve_between_boundaries}"
flag_bytes = flag.encode()
# A fake deleted region: ASCII hex dump where the flag bytes appear as hex only.
hex_line = " ".join(f"{b:02x}" for b in flag_bytes)
lines = []
for i in range(0, 64):
    if i == 0:
        data = " ".join(f"{b:02x}" for b in b"PK\x03\x04deleted invoice header")
        lines.append(f"00000000  {data}")
    elif i == 12:
        lines.append(f"000000c0  {hex_line}")
    elif i == 40:
        data = " ".join(f"{b:02x}" for b in b"PK\x05\x06end of central dir")
        lines.append(f"00000280  {data}")
    else:
        lines.append(f"{i * 16:08x}  " + " ".join("00" for _ in range(16)))
heap_txt = "\n".join(lines) + "\n"
CHALLENGES.append(C(
    "deleted-invoice-filecarve", "Deleted Invoice File Carve", "Digital Forensics", M, 250, flag,
    "A small filesystem image excerpt was recovered. An invoice archive was deleted, leaving a ZIP local header and an end-of-central-directory record. Between them, a hex dump shows remnants of the deleted data.",
    "Locate the boundaries of the deleted ZIP region, decode the hexadecimal payload bytes between them and recover the flag.",
    "Tests: file carving, ZIP header/footer recognition and hex decoding. Evidence: PK\\x03\\x04 header at offset 0, PK\\x05\\x06 footer at 0x280, and a non-zero hex line at 0xc0. Approach: convert the hex bytes on the line between the boundaries to ASCII (or search for the hex-encoded flag) to recover the deleted content. Expected flag: flag{carve_between_boundaries}.",
    materials="Attachment: disk-excerpt.txt (hex dump excerpt).",
    attachments=[A("disk-excerpt.txt", heap_txt)],
    hint=("Free hint", "The bytes of interest sit between the PK local file header and the PK end-of-central-directory record."),
))

flag = "flag{received_chain_tells_truth}"
encoded = base64.b64encode(flag.encode()).decode()
email = f'''Received: from mx2.mawimbi.example (mx2.mawimbi.example [198.51.100.20])
        by mailbox.mawimbi.example with ESMTPS id 4Qx2
        for <finance@mawimbi.example>; Fri, 18 Dec 2026 11:42:10 +0300
Received: from relay.unknown.example ([203.0.113.77])
        by mx2.mawimbi.example with ESMTP id 7Kd1
        for <finance@mawimbi.example>; Fri, 18 Dec 2026 11:42:06 +0300
Authentication-Results: mx2.mawimbi.example;
        spf=fail (sender IP is 203.0.113.77) smtp.mailfrom=accounts@mawimbi-payments.example;
        dkim=none; dmarc=fail
From: "Mawimbi Finance" <accounts@mawimbi-payments.example>
Reply-To: accounts@mawimbi-payments.example
To: finance@mawimbi.example
Subject: Urgent payment confirmation
Message-ID: <20261218.7Kd1@unknown.example>
X-Investigation-Ref: {encoded}

Please confirm the attached remittance before 16:00.
'''
CHALLENGES.append(C(
    "mail-header-trail", "Mail Header Trail", "Digital Forensics", M, 250, flag,
    "A finance team received a suspicious payment email. The full message headers were preserved for analysis.",
    "Trace the Received chain, identify the sender IP and authentication failures, and recover the flag from the investigation reference header.",
    "Tests: email header analysis, Received chain order and SPF/DMARC interpretation. Evidence: the earliest Received hop is 203.0.113.77 via relay.unknown.example; SPF and DMARC fail. X-Investigation-Ref is Base64. Approach: base64-decode the investigation reference. Expected flag: flag{received_chain_tells_truth}.",
    materials="Attachment: payment-alert.eml.txt.",
    attachments=[A("payment-alert.eml.txt", email)],
    hint=("Free hint", "Look for X-Investigation-Ref and decode it."),
))

flag = "flag{correlate_logs_not_guess}"
auth_log = (
    "2026-12-18T08:00:01Z auth OK user=j.okello session=web-221\n"
    "2026-12-18T08:03:12Z auth OK user=m.tembo session=web-417\n"
    "2026-12-18T08:07:44Z auth FAIL user=unknown session=-\n"
    "# upload trace note: investigation segment A = flag{correlate_\n"
    "2026-12-18T08:09:02Z auth OK user=m.tembo session=web-417\n"
)
vpn_csv = (
    "timestamp,session,source_ip,note\n"
    "2026-12-18T08:03:12Z,web-417,10.8.0.14,segment B = logs_not_guess}\n"
    "2026-12-18T08:06:00Z,web-221,10.8.0.21,normal access\n"
)
CHALLENGES.append(C(
    "timeline-of-access", "Timeline of Access", "Digital Forensics", M, 250, flag,
    "An authentication log and a VPN session export were collected from two systems during an incident. The evidence marker was split across both sources and must be correlated by timestamp and session ID.",
    "Correlate the auth log with the VPN CSV, find the matching session, combine the two marker fragments and submit the full flag.",
    "Tests: timeline correlation across independent log sources and matching on session/timestamp. Evidence: auth.log shows session web-417 at 08:03:12Z with marker fragment 'flag{correlate_'; vpn.csv shows the same timestamp/session with 'logs_not_guess}'. Approach: join on session web-417 (and timestamp) and concatenate the fragments. Expected flag: flag{correlate_logs_not_guess}.",
    materials="Attachments: auth.log and vpn-sessions.csv.",
    attachments=[A("auth.log", auth_log), A("vpn-sessions.csv", vpn_csv, "text/csv")],
    hint=("Free hint", "Match the session identifier at 08:03:12Z in both files."),
))

flag = "flag{journals_never_forget}"
hex_bytes = flag.encode().hex()
# Journal blocks hold the flag split before the final marker.
mid = len(hex_bytes) // 2
journal_blocks = []
for block in range(1, 9):
    if block == 3:
        journal_blocks.append(f"BLOCK {block}: " + hex_bytes[:mid])
    elif block == 7:
        journal_blocks.append(f"BLOCK {block}: " + hex_bytes[mid:])
    else:
        journal_blocks.append(f"BLOCK {block}: " + ("00" * 16))
journal_txt = "\n".join(journal_blocks) + "\n"
inode_csv = (
    "inode,state,size,first_block,notes\n"
    "12,allocated,4096,1,active journal\n"
    "41,deleted,24,3,unlinked temp note\n"
    "42,deleted,24,5,unlinked temp note\n"
    "57,deleted,48,3,two-block unlinked record (blocks 3 and 7)\n"
    "63,allocated,4096,8,live journal\n"
)
CHALLENGES.append(C(
    "disk-journal-carver", "Disk Journal Carver", "Digital Forensics", H, 500, flag,
    "A journal excerpt from a damaged ext-style filesystem is provided together with a partial inode table. Several deleted inodes reference blocks that still contain stale bytes.",
    "Use the inode table to identify the multi-block deleted record, extract the hexadecimal data from its referenced journal blocks, reassemble it in order and decode it to recover the flag.",
    "Tests: filesystem journal/inode correlation and hex reconstruction. Evidence: inode 57 is deleted, 48 bytes, and references blocks 3 and 7; block 3 holds the first hex half and block 7 the second. Approach: concatenate the hex data from blocks 3 and 7 in order, decode from hex to ASCII. Expected flag: flag{journals_never_forget}.",
    materials="Attachments: journal-blocks.txt and inode-table.csv.",
    attachments=[A("journal-blocks.txt", journal_txt), A("inode-table.csv", inode_csv, "text/csv")],
    hint=("Free hint", "Inode 57 spans two blocks. Concatenate block 3 then block 7."),
))

# ---------------------------------------------------------------------------
# OSINT (6): 2 Easy, 3 Medium, 1 Hard
# ---------------------------------------------------------------------------
flag = "flag{badge_kiu-0417}"
directory = (
    "staff_id,name,role,department,badge\n"
    "S-101,Juma Bakari,Chief Executive,Executive,KIU-0101\n"
    "S-118,Amina Mwangi,Security Lead,Operations,KIU-0417\n"
    "S-124,Peter Otieno,Field Engineer,Robotics,KIU-0220\n"
    "S-133,Naledi Mushi,Communications,Outreach,KIU-0331\n"
    "S-145,Hassan Mwinyi,Finance Officer,Finance,KIU-0188\n"
)
CHALLENGES.append(C(
    "fictional-directory", "Fictional Directory", "OSINT", E, 100, flag,
    "Mawimbi Rift Robotics is a fictional organisation used for this exercise. A staff directory export from its 2026 planning portal leaked online.",
    "Use the staff directory to find the Security Lead and submit the flag as flag{<badge in lowercase>}.",
    "Tests: structured data triage and identifying a role in a directory. Evidence: staff-directory.csv row for Amina Mwangi lists role Security Lead and badge KIU-0417. Approach: select the Security Lead row and format the badge in lowercase inside flag{...}. Expected flag: flag{badge_kiu-0417}.",
    materials="Attachment: staff-directory.csv.",
    attachments=[A("staff-directory.csv", directory, "text/csv")],
    hint=("Free hint", "Filter the role column for Security Lead."),
))

flag = "flag{swiftwave_registrar}"
whois_txt = '''Domain Name: MAWIMBIRIFT.EXAMPLE
Registry Domain ID: D-991204-X
Registrar: SwiftWave Registrar Ltd.
Registrar WHOIS Server: whois.swiftwave.example
Creation Date: 2024-03-11T08:00:00Z
Registrant Organization: Rift Coast Holdings
Registrant Country: TZ
Name Server: NS1.SWIFTWAVE-DNS.EXAMPLE
Name Server: NS2.SWIFTWAVE-DNS.EXAMPLE
---
Domain Name: PARTNER-ARTS.EXAMPLE
Registrar: Coastline Domains
Creation Date: 2022-07-02T10:30:00Z
Registrant Organization: Bagamoyo Arts Collective
'''
CHALLENGES.append(C(
    "registrar-riddle", "Registrar Riddle", "OSINT", E, 100, flag,
    "A fictional newsletter mentioned that Mawimbi Rift Robotics registered its primary domain through a regional registrar. Two WHOIS excerpts are supplied.",
    "Identify which record belongs to Mawimbi Rift Robotics, find its registrar and submit flag{<registrar first word in lowercase>_registrar>}.",
    "Tests: reading WHOIS records and matching organisation names. Evidence: MAWIMBIRIFT.EXAMPLE lists Registrant Organization Rift Coast Holdings (the holding company named in the briefing) and Registrar SwiftWave Registrar Ltd. Approach: take the first word of the registrar, lowercase it and append _registrar. Expected flag: flag{swiftwave_registrar}.",
    materials="Attachment: whois-excerpts.txt.",
    attachments=[A("whois-excerpts.txt", whois_txt)],
    hint=("Free hint", "Match the holding company mentioned in the challenge to the registrant organization."),
))

flag = "flag{arusha_coordination_hub}"
newsletter = '''MAWIMBI RIFT ROBOTICS - QUARTERLY FIELD NOTE (fictional)
... In 2024 we opened our permanent coordination hub in the city shown in the
field-office opening record. The hub handles all logistics for our coastal pilots.
Our next community demo will be hosted with a local arts partner (see social export).
'''
travel_csv = (
    "date,event,city,country\n"
    "2024-02-10,Field office opening,Arusha,Tanzania\n"
    "2024-05-18,Coastal pilot launch,Bagamoyo,Tanzania\n"
    "2025-01-20,Partner meetup,Arusha,Tanzania\n"
)
CHALLENGES.append(C(
    "coordination-hub", "Coordination Hub", "OSINT", M, 250, flag,
    "A fictional company published a quarterly field note. It says the permanent coordination hub is in the city recorded in the 2024 field-office opening record, and connects that hub to a coastal community demo.",
    "Read both attachments, identify the hub city and submit flag{<city>_coordination_hub} in lowercase.",
    "Tests: cross-referencing narrative text with a structured events log and avoiding decoy rows. Evidence: the newsletter points to the 2024 field-office opening; travel-events.csv lists 2024-02-10 Field office opening in Arusha (the coastal pilot launch in Bagamoyo is a decoy). Approach: combine city arusha with _coordination_hub. Expected flag: flag{arusha_coordination_hub}.",
    materials="Attachments: newsletter.txt and events.csv.",
    attachments=[A("newsletter.txt", newsletter), A("events.csv", travel_csv, "text/csv")],
    hint=("Free hint", "The newsletter says the hub city matches the 2024 field-office opening, not the pilot launch."),
))

flag = "flag{bagamoyo_art_house}"
social_csv = (
    "post_id,datetime,account,text\n"
    "p-88,2026-11-02 09:10,@mawimbirift,Field test week in Bagamoyo goes live tomorrow!\n"
    "p-91,2026-11-03 14:05,@mawimbirift,Community demo at a coastal art house near -6.443, 38.902. Entry free.\n"
    "p-95,2026-11-04 08:40,@coastalarts,Thank you Mawimbi Rift Robotics for the pop-up at our heritage arts house.\n"
    "p-99,2026-11-07 16:20,@mawimbirift,Back in Arusha for planning next sprint.\n"
)
venue = '''Venue note (fictional):
The cooperative's heritage arts house is the only arts venue in the old coastal town
described by the coordinates on the social post. The town name and venue keyword
are combined for the flag.
'''
CHALLENGES.append(C(
    "popup-geolocation", "Pop-up Geolocation", "OSINT", M, 250, flag,
    "A fictional robotics team posted about a community demo. Their social export gives coordinates and a partner account confirms the venue type, but not the town name.",
    "Geolocate the coordinates, combine the town name with the venue type (art house) in the format flag{<town>_art_house} and submit it.",
    "Tests: geolocation from coordinates and cross-referencing social/partner posts. Evidence: coordinates -6.443, 38.902 map to Bagamoyo, Tanzania; @coastalarts calls the venue a heritage arts house and the task asks for town_art_house. Approach: format bagamoyo_art_house. Expected flag: flag{bagamoyo_art_house}.",
    materials="Attachments: social-export.csv and venue-note.txt.",
    attachments=[A("social-export.csv", social_csv, "text/csv"), A("venue-note.txt", venue)],
    hint=("Free hint", "The coordinates are on the Tanzanian coast north of Dar es Salaam, in Bagamoyo."),
))

flag = "flag{naledi_kiteworks}"
program = '''MAWIMBI RIFT ROBOTICS COMMUNITY DAY - SPEAKERS
09:00 Welcome - Juma Bakari
09:30 Field Robotics - Amina Mwangi
10:15 Community Mapping - Naledi Mushi (@naledi.mushi)
11:00 Closing
'''
profiles = '''[
  {"platform": "code-host", "handle": "naledi.mushi", "display": "Naledi Mushi", "repos": ["community-map-demo"]},
  {"platform": "code-host", "handle": "kite-labs", "display": "Kite Labs", "repos": ["community-map-demo", "internal-pilot-docs"]},
  {"platform": "photo-share", "handle": "naledi_m", "display": "Naledi", "repos": []}
]
'''
commit_log = '''commit 4c1a9e (internal-pilot-docs)
Author: Naledi <naledi@kite-labs.example>
Date: 2026-10-11
    Publish sanitized pilot documentation. NOTE: this personal mirror is used for community demos.
commit 9f20ab (community-map-demo)
Author: Naledi <naledi@kite-labs.example>
'''
CHALLENGES.append(C(
    "username-pivot", "Username Pivot", "OSINT", M, 250, flag,
    "A fictional conference programme lists a speaker with a social handle. A profile export shows several accounts, two of which own the same repository. A commit log reveals which account mirrors internal pilot documentation.",
    "Pivot from the programme handle through the profile export and commit log to find the handle that owns internal-pilot-docs. Submit flag{<first name lowercase>_<handle with hyphen removed>}.",
    "Tests: username pivoting across platforms and linking profiles by repository/email. Evidence: programme gives Naledi Mushi / naledi.mushi; profiles show both naledi.mushi and kite-labs own community-map-demo, but only kite-labs owns internal-pilot-docs; commits use naledi@kite-labs.example. Approach: combine naledi + kiteworks (kite-labs without the hyphen). Expected flag: flag{naledi_kiteworks}.",
    materials="Attachments: programme.txt, profiles.json and commits.txt.",
    attachments=[A("programme.txt", program), A("profiles.json", profiles, "application/json"), A("commits.txt", commit_log)],
    hint=("Free hint", "The target repository is internal-pilot-docs; find which handle owns it."),
))

flag = "flag{swiftwave_edge_sw8841}"
ct_log = (
    "logged_at,domain,issuer,serial\n"
    "2026-08-01T09:00:00Z,cdn.mawimbirift.example,SwiftWave Edge CA,04A1\n"
    "2026-08-01T09:01:00Z,cdn.riftcoast.example,SwiftWave Edge CA,04A1\n"
    "2026-08-01T09:02:00Z,cdn.mawimbirift.example,SwiftWave Edge CA,04A1\n"
    "2026-08-02T11:10:00Z,mail.mawimbirift.example,Public CA,77B2\n"
)
dns_cache = (
    "cdn.mawimbirift.example -> edge-17.swiftwave-edge.example\n"
    "edge-17.swiftwave-edge.example -> 203.0.113.40\n"
    "www.mawimbirift.example -> cdn.mawimbirift.example\n"
    "cdn.riftcoast.example -> edge-04.swiftwave-edge.example\n"
)
invoice = (
    "SwiftWave Cloud - account summary (fictional)\n"
    "Account: SW-8841\n"
    "Customer: Mawimbi Rift Robotics\n"
    "Active service: Edge CDN (shared edge hostname)\n"
    "Note: both cdn.mawimbirift.example and cdn.riftcoast.example share certificate serial 04A1.\n"
    "Support PIN is not included in this export.\n"
)
CHALLENGES.append(C(
    "burner-infrastructure", "Burner Infrastructure", "OSINT", H, 500, flag,
    "A fictional robotics company appears to use a shared content-delivery account. Three artefacts are supplied: a certificate transparency export, a DNS cache and a hosting invoice summary.",
    "Link the certificate serial to both domains, follow the CDN CNAME to the edge provider and combine the edge provider name and account ID into flag{<provider>_edge_<account without hyphen>}.",
    "Tests: infrastructure pivoting across CT logs, DNS CNAME chains and billing records. Evidence: both cdn.mawimbirift.example and cdn.riftcoast.example share serial 04A1 and issuer SwiftWave Edge CA; DNS resolves cdn.mawimbirift.example to edge-17.swiftwave-edge.example; invoice shows Edge CDN account SW-8841. Approach: lower-case the provider 'swiftwave', append '_edge_sw8841'. Expected flag: flag{swiftwave_edge_sw8841}.",
    materials="Attachments: ct-log.csv, dns-cache.txt and invoice-summary.txt.",
    attachments=[A("ct-log.csv", ct_log, "text/csv"), A("dns-cache.txt", dns_cache), A("invoice-summary.txt", invoice)],
    hint=("Free hint", "Remove the hyphen from account SW-8841."),
))
