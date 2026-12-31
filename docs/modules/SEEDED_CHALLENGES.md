# Seeded static challenges

The `seed_challenges` management command creates a small, real, solvable set of static challenges for an event. It follows **D-09** (static challenges only): every challenge is self-contained text, a downloadable or displayed material, and a flag. No live target, container or external service is used.

## Seed command

The event must exist before the command runs:

```bash
cd backend
python manage.py seed_challenges --event kiut-cyber-competition
```

`--event` defaults to `CONFIGURED_COMPETITION_SLUG` (fallback `kiut-cyber-competition`). By default the command is idempotent: it updates existing built-in challenges by `(event, slug)` and refreshes hints without duplicating them.

Use `--create-only` for deployment. In this mode the command creates only missing built-in challenges and skips records that already exist by `(event, slug)`. It does not update existing flags, states, hints or attachments, preserves custom challenges, and does not retire stale built-in records. The Render build runs `python manage.py seed_challenges --create-only` after `initialize_competition`, so missing built-in challenges are created in the deployed database without overwriting existing production records.

Flags live only in this server-side command and in the database as HMAC hashes. Challenge list, detail, hint, result and metadata endpoints never return a flag or flag hash. Normalized flags are case-insensitive and trimmed.

## Seeded challenges

| Title | Slug | Category | Difficulty | Points |
|---|---|---|---|---|
| Layers of Welcome | `layers-of-welcome` | Crypto | Easy | 100 |
| Base64 Warm-up | `base64-warm-up` | Crypto | Easy | 100 |
| Caesar's Gate | `caesars-gate` | Crypto | Easy | 120 |
| Source Review | `source-review` | Web | Easy | 120 |
| Tiny Check | `tiny-check` | Reversing | Medium | 260 |
| Log Signal | `log-signal` | Forensic | Easy | 130 |

All 50 seeded challenges use the eight official categories. Quantum exists in the official category list with zero seeded challenges; no fake Quantum challenge is published.

| Official category | Slug | Seeded challenges |
|---|---|---|
| Crypto | `crypto` | 7 |
| Web | `web` | 9 |
| Pwn | `pwn` | 4 |
| Forensic | `forensic` | 18 |
| OSINT | `osint` | 5 |
| Reversing | `reversing` | 6 |
| Quantum | `quantum` | 0 |
| Blockchain | `blockchain` | 1 |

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

The tests verify idempotent seeding, approved categories, no flag or hash leakage in list/detail/hint/metadata responses, correct flag acceptance, duplicate submission rejection, concurrent duplicate protection (`tests_concurrency.py`), and leaderboard point/solve updates. The global backend suite (`manage.py test`, 96 tests at the time of this change) covers the related scoring, privacy, ticket and profile behaviour.

The local development SQLite database was migrated and seeded with `seed_challenges --event kiut-cyber-competition`. Browser verification used a temporary SQLite copy of that seeded database, set to an active event, with approved competitor registrations, unverified email addresses (to prove tickets do not gate on email verification), a profile photograph and a solved challenge:

1. Sign in as a competitor.
2. Open **Challenges**; all six static challenges appear. Search, category and difficulty filters work, and detail pages never expose the flag.
3. Submit a wrong flag; it is rejected with no points. Submit a correct flag; the page changes to **Solved** and a duplicate submission is rejected with zero extra points.
4. Open **Leaderboard**; the table is visible before results and after the solve, points and solved count come from backend data, and the own row is highlighted. Avatar and username link to the public profile.
5. Open the public participant profile from the leaderboard; no email, phone or registration number is exposed.
6. Open **Tickets**; the digital ticket shows name, username, university, email, phone, photo/default avatar and QR without an email-verification gate. **Download QR code** and **Download ticket PDF** produce a PNG and a valid `%PDF-` file.
7. Open **Certificates**; sample previews stay marked SAMPLE, and the official tab has no explanatory paragraphs.
8. Open **Settings**; General, Appearance, Account, Privacy and Security are separate sections. Profile fields and photo render and save, the university can be changed (listed or Other), and the change propagates to leaderboard, ticket, search and public profile. Appearance offers three theme previews, accent colour, text size, motion and contrast with one persistent preference store. Privacy exposes the public-listing opt-out; Security exposes the password form and current session.
9. Open header **Search**, find a participant; only avatar, name, username, university and points are shown, and selecting the result opens the public profile. Page results navigate directly to real pages.
10. Sign in as a guest; **Challenges** shows metadata only (title, category, difficulty).

Screenshots from this verification are in `screenshots/corrective-verification/`.
