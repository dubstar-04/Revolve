<div align="center">

<img src="site/favicon.svg" alt="Revolve logo" width="96">

# Revolve

**Turning / Lathe CAM**

[![Tests](https://github.com/dubstar-04/Revolve/actions/workflows/tests.yml/badge.svg)](https://github.com/dubstar-04/Revolve/actions/workflows/tests.yml)
[![Publish](https://github.com/dubstar-04/Revolve/actions/workflows/publish.yml/badge.svg)](https://github.com/dubstar-04/Revolve/actions/workflows/publish.yml)
[![License: LGPL v2.1](https://img.shields.io/badge/license-LGPL%20v2.1-blue.svg)](LICENSE)

[**Open Revolve**](https://revolve-web.uk) · [LibLathe](https://github.com/dubstar-04/LibLathe) · [Report an issue](https://github.com/dubstar-04/Revolve/issues)

</div>

---

## About

Revolve is a simple, browser-based turning CAM app built as a test bed for [LibLathe](https://github.com/dubstar-04/LibLathe).

## Direct profile modelling

Build a turned part from sections. Drag handles to adjust length, diameter, bore or taper.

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

- Define stock and part profiles
- Manage tools and materials
- Generate toolpaths with LibLathe
- Preview and simulate machining
- Post to Gcode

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
