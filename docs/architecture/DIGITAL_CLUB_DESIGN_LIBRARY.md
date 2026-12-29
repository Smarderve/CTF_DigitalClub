# KIUT Digital Club Competition Design Library

The design library for the participant dashboard lives in `frontend/src/components/DashboardArt.tsx` and `frontend/src/home.css`. It uses original, scalable SVG artwork on transparent backgrounds.

Reference mood boards are visual direction only. Do not trace, crop, or reuse artwork from reference images.

## Brand assets

- Use the authentic repository logo files in `frontend/public/brand/`:
  - `kiut-digital-club-logo-source.svg` (original official logo, white background)
  - `kiut-digital-club-logo-transparent.svg` (official logo with the separate white background and white letter-counter artifacts removed for transparent surfaces)
- Use the constants in `frontend/src/brand.ts`; do not duplicate logo paths in components.
- Never redraw or approximate the official Digital Club giraffe.
- Preserve logo proportions, silhouette, and official colours.

## Rank insignias

`RankEmblem` renders eight original metallic rank emblems:

| Rank | Metallic grade | Silhouette motif |
| --- | --- | --- |
| Initiate | Silver | Compass diamond with twin ossicone prongs |
| Analyst | Emerald | Six-sided scanner crest with lens |
| Operator | Azure | Forward arrow shield with split wing blades |
| Specialist | Cyan / indigo | Octagonal relay crest with signal traces |
| Expert | Gold | Tall spear crest with sweeping side blades |
| Elite | Aqua | Double-wing crest with three rank bars |
| Master | Rose crimson | Crowned crest with orbital rings |
| Grandmaster | White-gold / blue | Octagonal halo, layered wings, five-spire crown |

Each tier has a unique shape first, not only a colour change. Rank progression thresholds are documented in `DASHBOARD_PROGRESSION.md`.

## Achievement artwork

`AchievementBadge` provides original variants: `first-blood`, `trophy`, `medal`, `star`, `shield`, `crown`, `flag`, and `target`.

`FirstBloodSigil` is an original faceted First Blood crest with a warm crimson core. It is used for the First Blood stat and activity entries.

`SolvedSigil`, `PointsGlyph`, and `DifficultyGlyph` use the same geometric language and scale cleanly at small sizes.

## Category icons

`CategoryGlyph` provides original line glyphs on one 24px grid for all categories used by the competition:

- Web Exploitation
- Cryptography
- Digital Forensics
- OSINT
- Reverse Engineering
- Binary Exploitation (Pwn)
- Steganography
- Miscellaneous
- Mobile Security
- Hardware and IoT
- Network Security
- Cloud Security
- Malware Analysis
- Incident Response / DFIR
- Blockchain Security

## Visual rules

- Use KIUT green `#06AC6A` and Digital Club blue `#13A9E3` for interface meaning.
- Use metallic rank tones only inside rank and achievement insignias.
- Keep glow controlled and local to the artwork or primary focal panel.
- Keep all standalone emblems transparent and vector-based.
- Review every new asset at desktop and mobile sizes in light and dark themes.
