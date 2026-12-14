# Deploying MCX DataEdge to GitHub (Live PC + Mobile Access)

Because **MCX DataEdge** is built as a **100% static web application** (`index.html` + `css/` + `js/` + `data/data_bundle.js`) with **zero backend servers and zero API keys in the browser**, you can host it live for **₹0 (Free)** and open it from both your Windows PC and your mobile phone anywhere.

---

## Option A: GitHub Pages (100% Free — Recommended)
*(Note: On a Free GitHub account, GitHub Pages requires a **Public** repository. Because this folder contains **zero API keys or passwords** — only public market prices — making it public is safe, and `.gitignore` automatically blocks any secret files. Your Paper Trade Journal stays strictly private inside your own browser's `localStorage`.)*

1. Go to [github.com/new](https://github.com/new) and create a new repository named **`mcx-dataedge`** (select **Public**).
2. Extract this ZIP folder on your PC, open Command Prompt / PowerShell inside the extracted folder, and run:
   ```bash
   git init
   git add .
   git commit -m "Initial live MCX DataEdge dashboard"
   git branch -M main
   git remote add origin https://github.com/<YOUR_USERNAME>/mcx-dataedge.git
   git push -u origin main
   ```
3. On GitHub, go to **Settings → Pages → Build and deployment → Source** and select **GitHub Actions**.
4. Within ~30 seconds, your live dashboard URL will be active at:
   `https://<YOUR_USERNAME>.github.io/mcx-dataedge/`

---

## Option B: Private Repository + Free Hosting (Cloudflare Pages / Vercel)
If you prefer your GitHub repository to be **Private**:
1. Create a **Private** repository on GitHub and push this folder (`git push`).
2. Sign in with GitHub at [pages.cloudflare.com](https://pages.cloudflare.com) or [vercel.com](https://vercel.com) (both have ₹0 free tiers for private repos).
3. Select your private `mcx-dataedge` repository and click **Deploy** (leave Build Command blank, Output Directory = `.`).

---

## How Daily Updates Work Once Deployed
- Whenever you pull fresh Kite MCP data in Gemini (or upload new official MCX Bhavcopy CSVs), simply replace the `data/` folder and run:
  ```bash
  git add data/
  git commit -m "Update MCX prices"
  git push
  ```
- GitHub Pages / Cloudflare Pages automatically updates your live link in ~20 seconds!
