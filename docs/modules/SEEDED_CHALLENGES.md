# Seeded static challenges

The `seed_challenges` management command creates a small, real, solvable set of static challenges for an event. It follows **D-09** (static challenges only): every challenge is self-contained text, a downloadable or displayed material, and a flag. No live target, container or external service is used.

## Seed command

The event must exist before the command runs:

```bash
cd backend
python manage.py seed_challenges --event kiut-cyber-competition
```

`--event` defaults to `CONFIGURED_COMPETITION_SLUG` (fallback `kiut-cyber-competition`). The command is idempotent: it updates existing challenges by `(event, slug)` and refreshes hints without duplicating them.

Flags live only in this server-side command and in the database as HMAC hashes. Challenge list, detail, hint, result and metadata endpoints never return a flag or flag hash. Normalized flags are case-insensitive and trimmed.

## Seeded challenges

| Title | Slug | Category | Difficulty | Points |
|---|---|---|---|---|
| Layers of Welcome | `layers-of-welcome` | Miscellaneous | Easy | 50 |
| Base64 Warm-up | `base64-warm-up` | Cryptography | Easy | 100 |
| Caesar's Gate | `caesars-gate` | Cryptography | Easy | 100 |
| Source Review | `source-review` | Web Exploitation | Easy | 100 |
| Tiny Check | `tiny-check` | Reverse Engineering | Medium | 150 |
| Log Signal | `log-signal` | Digital Forensics | Easy | 100 |

All categories are in the approved set: Web Exploitation, Cryptography, Digital Forensics, Reverse Engineering, Binary Exploitation, OSINT, Miscellaneous.

## Solutions

1. **Layers of Welcome** — ROT13-decode `synt{ebg13_vf_abg_rapelcgvba}`.
   Flag: `flag{rot13_is_not_encryption}`
2. **Base64 Warm-up** — Base64-decode `ZmxhZ3tiYXNlNjRfaXNfbm90X2VuY3J5cHRpb259`.
   Flag: `flag{base64_is_not_encryption}`
3. **Caesar's Gate** — Shift each letter back by 3 in `iodj{fdhvdu_vkliw_wkuhh}`.
   Flag: `flag{caesar_shift_three}`
4. **Source Review** — Static PHP audit: set cookie `debug` to `bGV0bWVpbg==` (`base64_decode` gives `letmein`); the branch prints `flag{` + `source_` + `review_` + `wins` + `}`.
   Flag: `flag{source_review_wins}`
5. **Tiny Check** — XOR each target byte with `0x2A`. The 22 target bytes decode to `flag{xor_is_reversible}`.
   Flag: `flag{xor_is_reversible}`
6. **Log Signal** — The upload request's `note` parameter is Base64 for the flag.
   Flag: `flag{logs_never_lie}`

## Verification

Automated coverage lives in `backend/apps/challenges/tests_seed.py`:

```bash
cd backend
DJANGO_SETTINGS_MODULE=config.settings.test ../.venv/Scripts/python.exe manage.py test apps.challenges.tests_seed --verbosity 1
```

The tests verify idempotent seeding, approved categories, no flag or hash leakage in list/detail/hint/metadata responses, correct flag acceptance, duplicate submission rejection, and leaderboard point/solve updates. The global backend suite (`manage.py test`, 94 tests at the time of this change) covers the related scoring, privacy, ticket and profile behaviour.

Manual browser verification was done against a temporary SQLite database with an active event, approved competitor and guest registrations, unverified email addresses (to prove tickets do not gate on email verification), seeded challenges and a solved challenge:

1. Sign in as a competitor.
2. Open **Challenges**, filter and open a challenge detail page.
3. Submit a correct flag; the page changes to solved and the list shows **Solved**.
4. Open **Leaderboard**; points and solved count update from backend data and the own row is highlighted.
5. Open the public participant profile from the leaderboard; no email, phone or registration number is exposed.
6. Open **Tickets**; the digital ticket shows name, username, university, email, phone, photo/default avatar and QR without an email-verification gate. **Download QR code** and **Download ticket PDF** produce a PNG and a valid `%PDF-` file.
7. Open **Certificates**; sample previews stay marked SAMPLE, and the official tab has no explanatory paragraphs.
8. Open **Settings**; profile fields and photo render, saving shows a confirmation, Appearance switches light/dark, Privacy exposes the public-listing opt-out, and Security exposes the password form with eye toggles.
9. Open header **Search**, find a participant; only avatar, name, username, university and points are shown, and selecting the result opens the public profile.
10. Sign in as a guest; **Challenges** shows metadata only (title, category, difficulty).

Screenshots from this verification are in `screenshots/final-verification/`.
