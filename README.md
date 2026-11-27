# Northlight Studio website

A plain HTML website for Northlight Studio, a 25-person design studio.

There are no frameworks, no dependencies and no build step. The site is a single static page.

## Structure

- `index.html` is the whole site (HTML with inline CSS).
- `.github/workflows/deploy.yml` is the GitHub Actions workflow that deploys the site.

## Local preview

Open `index.html` in a browser. No server is needed.

## Deployment

Every push to `main` deploys the repository contents to GitHub Pages through the workflow in `.github/workflows/deploy.yml`. You can also run it manually from the Actions tab.

One-time setup: in the repository on GitHub, go to **Settings → Pages** and set **Source** to **GitHub Actions**.

The site is then published at `https://byrtuskubus-collab.github.io/northlight-JB/`.
