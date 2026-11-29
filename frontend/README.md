# Naipunnya NCC Management System — V10 directory repair

Open `index.html` in Chrome for the local browser prototype.

## Directory usability changes in this repair
- Cadet tables now have a dedicated horizontal scroll area with a visible scrollbar.
- The main page is constrained so wide tables do not push the entire page off-screen.
- The directory includes a short instruction explaining horizontal table scrolling and checkbox-based ANO bulk actions.
- Existing row Edit buttons and checkbox-driven bulk actions are retained.

## Important limitations
This is still a localStorage browser prototype, not the production Supabase-connected application. Records and prototype passwords are stored in the browser and do not synchronize between devices. The ANO login and cadet login are demonstration-only. Do not use it as the live college cadet register or issue real passwords from it.

Camera QR scanning requires a supported browser, camera permission, and HTTPS or localhost. QRCode library is loaded from a CDN.
