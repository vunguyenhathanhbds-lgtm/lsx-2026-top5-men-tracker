# LSX 2026 — TOP 5 MEN TRACKER

## Requirements
- Node.js 18+
- A valid 1Vote Bearer token authorized to read the Làn Sóng Xanh event API.

## Setup
1. Extract the ZIP.
2. Copy `.env.example` to `.env`.
3. Put a fresh token in `VOTE_API_TOKEN` in `.env`.
4. Run:

   ```bash
   npm install
   npm start
   ```

5. Open http://localhost:3000

## Automatic updates
The server fetches the candidates endpoint once at startup and then at minute 00 of every hour, using `Asia/Ho_Chi_Minh`.
The browser refreshes the dashboard every minute but does not call the vote API directly.

## History
Hourly snapshots are stored in `history.json`. Back up this file if you deploy to a host with ephemeral storage.

## Security
- Do not commit `.env`.
- Do not paste the Bearer token into `public/index.html`.
- The token shown in any previously shared screenshot should be considered exposed. Obtain a fresh token before deployment.
- Token renewal is not implemented because the supplied screenshots do not show an official refresh-token endpoint or login flow.

## Data source
`GET https://eventista-platform-api.1vote.vn/v2/tenants/nlm2rm/events/EVENT_WigVk/candidates`

The server expects the response shape shown in the supplied DevTools screenshot:
`{ errorCode: 0, data: [{ eventId, candidates: [{ id, name, avatar, points }] }] }`.
