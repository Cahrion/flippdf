# Flippdf

Turn PDF files into books with pages that flip. Upload a PDF, get a link, share it or embed it in your site. Self-hosted, one small Node.js process, no build step.

## What it does

- Realistic page flip with mouse, touch and keyboard, one or two pages at a time
- Zoom with sharp page images, pinch and drag included
- Search inside the book with highlighted matches
- Links and table of contents from the PDF keep working
- Page thumbnails, full screen, page sound, optional PDF download
- Links that open at a given page, embed code, preview image when shared
- Upload many files at once; interrupted uploads continue where they stopped
- English and Turkish interface, easy to extend

The library is protected by a password. Anyone with a book's link can read it while the book is published.

## Requirements

- Node.js 22.13 or newer
- [Poppler](https://poppler.freedesktop.org/) command line tools: `pdfinfo`, `pdftoppm`, `pdftotext`
  (Debian and Ubuntu: `apt install poppler-utils`, macOS: `brew install poppler`)

## Run it

```sh
npm ci --omit=optional
npm start
```

In a second terminal, create a one-time link for choosing your password, then open it:

```sh
npm run setup-link
```

Run the same command if you forget the password.

## Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `5620` | Port to listen on |
| `HOST` | `127.0.0.1` | Address to listen on |
| `FLIPPDF_URL` | `http://localhost:5620` | Public address, used in setup links and previews |
| `FLIPPDF_DATA` | `./data` | Where books and the database are stored |
| `FLIPPDF_LANG` | `en` | Language when the visitor's own is not available |
| `FLIPPDF_MAX_MB` | `300` | Largest PDF accepted |

A book takes roughly 1 to 3 MB of disk per page, mostly for zoom images. Uploads are refused when less than 4 GB would stay free.

## Put it on a server

`deploy/` has a systemd unit, an nginx site and a copy script to start from. Outside `localhost` the app needs HTTPS, because the session cookie is only sent over secure connections.

## Add a language

Copy `lang/en.json` to `lang/<code>.json`, translate the values and restart. The new language appears in the menu. `npm test` reports missing keys. A visitor's language comes from `?lang=`, then their saved choice, then the browser.

## How it works

PDFs are converted on the server, one at a time and at low priority. Poppler renders three image sizes per page and extracts word positions; [PDF.js](https://mozilla.github.io/pdf.js/) reads links and the outline. A book opens as soon as the reading images are ready; zoom images follow in the background. Everything is stored in SQLite and plain files.

## Credits

Page flip by [StPageFlip](https://github.com/Nodlik/StPageFlip) (MIT). Typeface: [Schibsted Grotesk](https://github.com/schibsted/schibsted-grotesk) (OFL).

## License

[MIT](LICENSE)
