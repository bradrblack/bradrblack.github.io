# Leaderboard

A small Cloudflare Worker that stores initials and times for the terminal on bradster.ca.

Deploy from this folder:

    npx wrangler login
    npx wrangler deploy

Then put the address it prints into the `leaderboard` meta tag in `/index.html`.
Leave that tag empty to switch the leaderboard off.

Remove an entry:

    npx wrangler d1 execute bradster-leaderboard --remote --command "SELECT * FROM scores"
    npx wrangler d1 execute bradster-leaderboard --remote --command "DELETE FROM scores WHERE id = 1"
