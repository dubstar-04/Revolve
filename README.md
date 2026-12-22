<div align="center">

<img src="site/favicon.svg" alt="Revolve logo" width="96">

# Revolve

**Turning CAM made simple**

[![Tests](https://github.com/dubstar-04/Revolve/actions/workflows/tests.yml/badge.svg)](https://github.com/dubstar-04/Revolve/actions/workflows/tests.yml)
[![Publish](https://github.com/dubstar-04/Revolve/actions/workflows/publish.yml/badge.svg)](https://github.com/dubstar-04/Revolve/actions/workflows/publish.yml)
[![License: LGPL v2.1](https://img.shields.io/badge/license-LGPL%20v2.1-blue.svg)](LICENSE)

[**Open Revolve**](https://revolve-web.uk) · [LibLathe](https://github.com/dubstar-04/LibLathe) · [Report an issue](https://github.com/dubstar-04/Revolve/issues)

</div>

---

## About

Revolve is a simplified turning CAM application that runs entirely in the browser. There is nothing to install.

It was created as a test bed for [LibLathe](https://github.com/dubstar-04/LibLathe), an open-source library for generating lathe toolpaths. Revolve provides a practical, interactive way to exercise LibLathe and see its results.

## Direct profile modelling

A turned part is symmetrical around its axis, so Revolve models it as a 2D half profile. The profile is built from a row of sections along Z. Each section has a length, a start and end diameter, and an optional bore.

Select a section and drag its handles to shape the part.

<table>
  <tr>
    <td align="center"><img src="docs/images/section-length.svg" alt="Changing section length" width="320"><br><b>Length</b></td>
    <td align="center"><img src="docs/images/section-diameter.svg" alt="Changing outside diameter" width="320"><br><b>Diameter</b></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/images/section-bore.svg" alt="Changing bore diameter" width="320"><br><b>Bore</b></td>
    <td align="center"><img src="docs/images/section-taper.svg" alt="Tapering a section" width="320"><br><b>Taper</b></td>
  </tr>
</table>

## Features

- Sketch stock and part profiles
- Set up tools and materials
- Generate toolpaths with LibLathe
- Preview and simulate machining
- Save and reopen projects

## Getting started

Use Revolve online at **[revolve-web.uk](https://revolve-web.uk)**.

To run it locally, install [Node.js](https://nodejs.org/) and start the development server:

```sh
node serve.mjs
```

Then open <http://127.0.0.1:8000> in your browser.

## Running tests

```sh
node --test tests/*.test.mjs
```

## Built with

- [LibLathe](https://github.com/dubstar-04/LibLathe) for toolpath generation
- [Pyodide](https://pyodide.org/) to run Python in the browser

## License

Revolve is released under the [GNU Lesser General Public License v2.1](LICENSE).
