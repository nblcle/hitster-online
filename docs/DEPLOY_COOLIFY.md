# Deploy to Coolify (own VPS)

Hitster runs as **one container**: Node serves the API, Socket.io, and the built React app from the same origin. Coolify builds it from the `Dockerfile` in the repo root. No database or volume is needed.

## Prerequisites

- A running Coolify instance with a connected server
- A (sub)domain whose DNS `A` record points to the VPS, e.g. `hitster.example.com`
- Spotify app credentials ([developer.spotify.com/dashboard](https://developer.spotify.com/dashboard))
- The code pushed to GitHub (Coolify deploys what is on the branch, not your local files)

## 1. Create the application

In your Coolify project, select **+ New** and choose the repository:

- Public repository: paste its HTTPS URL
- Private repository: use a GitHub App or a deploy key

Then set:

| Setting | Value |
|---|---|
| Branch | `main` |
| Build pack | `Dockerfile` |
| Base Directory | `/` |
| Dockerfile Location | `/Dockerfile` |
| Ports Exposes | `8080` |
| Domain | `https://hitster.example.com` |

Leave host port mappings empty; the Coolify proxy reaches the container directly. With an `https://` domain, Coolify requests the certificate itself. WebSockets need no extra proxy settings.

## 2. Environment variables

| Variable | Required | Value |
|---|---|---|
| `SPOTIFY_CLIENT_ID` | Yes | From the Spotify dashboard |
| `SPOTIFY_CLIENT_SECRET` | Yes | From the Spotify dashboard |
| `CLIENT_URL` | Yes | The public URL without a trailing slash, e.g. `https://hitster.example.com` |

Set **Build time** to *Not available during build* for all three. Only the running server needs them, and build arguments can stay visible in the image.

Do not set `TEST_MODE` or `VITE_SERVER_URL`. `PORT` and `NODE_ENV` are already set.

## 3. Health check

The `Dockerfile` contains a health check for `/health`. Keep the **Healthcheck** page in Coolify disabled so that it is used.

## 4. Deploy and verify

Select **Deploy**. Afterwards, `https://hitster.example.com/health` should return `{"status":"ok","rooms":0}`.

## Good to know

- **Redeploys and restarts end running games.** Rooms live in memory only. Turn off automatic deployments if you do not want a push to interrupt a game.
- **Run exactly one container.** Several replicas would each have their own rooms.

## Troubleshooting

| Problem | Check |
|---|---|
| "No available server" or 502 | Ports Exposes is `8080` and the container is healthy |
| Container restarts, log says `SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET must be set` | Both variables are set and available in the container (Runtime) |
| Page loads, but a round does not start | The error shown in the lobby; `Spotify-Anmeldung fehlgeschlagen` means the credentials are wrong |
| Certificate error | The DNS record points to the VPS, and ports 80 and 443 are open |
| Build stops without a clear error | The VPS may be out of memory; add swap or use a separate build server |

## Test the image locally

```bash
docker build -t hitster-online .
docker run --rm -p 8080:8080 --env-file server/.env -e PORT=8080 -e CLIENT_URL=http://localhost:8080 hitster-online
```

Then open http://localhost:8080
