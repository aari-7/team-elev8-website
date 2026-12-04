# Team Elev8 7539 — website

The team site, with **Elev8 Live**, a built-in webinar room.

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:5173. The first run prints an **admin code** in the terminal and saves it to `data/host-codes.json`. Keep that file private (it is git-ignored).

For production:

```bash
npm run build
npm start
```

One Node process serves the built site and the live relay on `PORT` (default 8787).

## Hosting a webinar

1. Go to **Elev8 Live → Host**.
2. A team admin enters the admin code, opens "Manage host codes", and creates a code for each person who should be able to host. Send them that code.
3. A host enters their host code, name and a session title, then **Start webinar**. They get a six-letter room code and an invite link.
4. Attendees join with the room code. They can watch, chat and raise a hand; their camera and mic are never used.
5. A second person with a host code can co-present by also filling in the room code (up to 4 presenters).

Hosts can share camera, mic and screen, pause chat, remove attendees, and end the session. Revoke a host code at any time from the same admin panel.

### Hosting on GitHub Pages (current)

The site is live at https://aari-7.github.io/team-elev8-website/. Every push to `main` rebuilds it through `.github/workflows/pages.yml`. GitHub Pages has no server, so this version shows a "not switched on yet" notice for Elev8 Live and the contact form. To build it locally: `STATIC_SITE=1 npx vite build --outDir dist-pages`.

To switch on Elev8 Live and the contact form, host it on Render instead (below).

### Hosting on Render

The repo includes `render.yaml`, so Render can set everything up:

1. On render.com, choose **New → Blueprint**, connect GitHub, and pick this repository.
2. Render builds the site and starts the server. It also generates an `ADMIN_CODE`; find it under the service's **Environment** tab.
3. Optional settings in that tab:
   - `HOST_CODES`: permanent host codes, like `Priya:ABCD-2345, Workshop:WXYZ-6789`. Use these rather than codes made in the admin panel, because the free plan forgets files when the server restarts.
   - `CONTACT_WEBHOOK`: a Discord or Slack webhook URL. Each contact-form message is posted there. Messages also appear in the service's **Logs**.

On the free plan the server sleeps after about 15 minutes without visitors, so the first visit after that takes up to a minute to load. Open the site a few minutes before a webinar.

### What to know before going public

- **HTTPS is required.** Browsers only allow camera, mic and screen share on `https://` (or `localhost`). Deploy behind TLS.
- **It needs a real Node host**, not a static host, because of the WebSocket relay. Render, Railway, Fly.io or a small VPS all work. Mount a persistent disk at `data/` (or set `DATA_DIR`) so host codes and contact messages survive restarts.
- **Audience size.** Video goes directly from each presenter to each attendee, so the presenter's upload speed is the limit. Expect it to work well for roughly 20–30 attendees on a good connection (`MAX_VIEWERS`, default 40, caps it). For hundreds of viewers, swap the media layer for an SFU such as LiveKit.
- **Strict school or office networks** can block direct connections. Add a TURN relay to fix that.

| Variable | Purpose |
| --- | --- |
| `PORT` | Port to listen on (default 8787) |
| `ADMIN_CODE` | Overrides the generated admin code |
| `DATA_DIR` | Where host codes and contact messages are stored |
| `MAX_VIEWERS` | Attendee cap per room (default 40) |
| `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL` | Optional TURN relay |
| `TRUST_PROXY` | Set to `1` behind a reverse proxy so rate limits use the real client IP |

## Editing content

The site has separate pages: `index.html` (Home), `about.html`, `seasons.html`, `outreach.html`, `support.html`, `contact.html`, plus `live.html`, `privacy.html`, `terms.html` and `404.html`.

- **Header and footer** live once in `partials/header.html` and `partials/footer.html`. A small Vite plugin in `vite.config.js` drops them into every page and highlights the current page in the menu. Add a new page to `PAGES` in that file.
- **Each new season:** add a block at the top of `seasons.html`, a year link in its year bar, and update "Most recent season" on the home page.
- **Home page photos:** the hero photo is `public/photos/baskent-2026.jpg`; the "From our seasons" gallery in `index.html` lists the rest. Add a `<figure>` there for each new photo.
- **Supporters:** list them in the "Our supporters" section of `support.html`.
- Contact form messages are saved to `data/messages.json`. Links like `/contact.html?topic=sponsorship` preselect the subject (`sponsorship`, `workshop`, `team`, `join`, `press`).
- Have a mentor review the copy and the legal pages before launch.

## Photos

Team photos live in `public/photos/` (downloaded from the school's robotics page). Replace any file with a higher-resolution version under the same name and it updates everywhere. Check you have permission to publish photos of students before going live.

## Design

Colours are taken from the team's logo: Elev8 blue `#1f4ea0` (the gear 8), logo red `#e7171b` (the small gear, used sparingly) and a deeper shade of the blue for the footer. Pages are mostly white with a blue-tinted grey, matching the white-and-blue team kit. Tokens are at the top of `src/styles/site.css`.
