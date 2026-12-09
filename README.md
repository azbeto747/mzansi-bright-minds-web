# Mzansi Bright Minds — Savanna Ochre Website

Official static website for **Mzansi Bright Minds (Pty) Ltd** — *Savanna Ochre: Mzansi IQ Focus & Pen Control* (32 wipe-clean pages / 16 double-sided A4 cards, Grades R–3 CAPS-aligned).

## Structure
- `index.html` — 5-tab storefront & school-procurement app (Home with Box Front/Back flip, 13-sheet Peek Inside + interactive dry-erase marker canvas, Schools & CAPS matrix, Packs & Pricing + Classroom Estimator, Order & Contact with live Web3Forms).
- `iq-guide/index.html` — Companion landing page for the Back Panel QR code (`https://www.mzansibrightminds.co.za/iq-guide`).
- `styles.css` — Bespoke Vanilla CSS Savanna Ochre design system (zero external framework dependencies).
- `app.js` — Interactive navigation, live Web3Forms submission, dry-erase canvas, cart drawer, and estimator logic.
- `assets/*.webp` — Optimized WebP artwork previews of the Outer Packaging and workbook sheets.

## Deploying on Cloudflare Pages
1. In [Cloudflare Dashboard](https://dash.cloudflare.com) → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
2. Select `azbeto747/mzansi-bright-minds-web`.
3. Settings:
   - **Production branch:** `main`
   - **Framework preset:** `None`
   - **Build command:** *(empty)*
   - **Build output directory:** `.`
4. Click **Save and Deploy**, then add `mzansibrightminds.co.za` and `www.mzansibrightminds.co.za` under **Custom domains**.

## Forms (Web3Forms)
Form submissions in `app.js` post directly to `https://api.web3forms.com/submit` using the configured Web3Forms Access Key and forward inquiries to `orders@mzansibrightminds.co.za`.
