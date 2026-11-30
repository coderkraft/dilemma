# Academic Dilemmas

This repository builds a printable Polish card deck and a static website with a searchable card catalogue and a game tracking sheet. Both use the same card data from `data/`. The print artwork is in `graphics/`, and the HTML templates, styles and JavaScript are in `web/`. The deck is based on Erasmus University Rotterdam’s [Dilemma Game](https://www.eur.nl/en/about-university/policy-and-regulations/integrity/research-integrity/dilemma-game).

## Build

- `/usr/bin/python3 export.py` generates the print-ready PDF at `dist/downloads/Dilemma_PL_89x127.pdf`.
- `/usr/bin/python3 build.py --base-url "<url>"` runs the PDF export and builds the complete site in `dist/`. Replace `<url>` with the site's public base URL, including any project path. Shared links and the tracking sheet QR code use this URL.

The [GitHub Pages workflow](.github/workflows/pages.yml) lists the build dependencies, checks the PDF and deploys the site.
