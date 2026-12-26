# Taiyari

Personal placement app: daily DSA questions, revision, CS topics, projects, hackathons and an agent.

- `public/` is the site. `shim.js` connects it to the server; `app.js` is the screens; `engine.js` is the planner.
- `api/index.js` is the server. `lib/store.js` saves everything in one private file in Vercel Blob. `lib/core.js` reads LeetCode and Devpost and writes the morning reminder.
- Every push to `main` goes live.

## Apne laptop par chalao

    node dev.js

Browser khud khulega: http://localhost:3000. Node 18 ya naya chahiye, `npm install` ki zaroorat nahi. Progress `local-data` folder mein save hoti hai.

## Settings

Nebius key: add it in the app under Settings, or as `NEBIUS_API_KEY` in Vercel.
Personal starting data (profile, tasks, projects) is not in this repo. It is read once, at first setup, from the private variable `TAIYARI_SEED` in Vercel.
Forgotten password: put the SHA-256 of a new code in `lib/config.js` as `SETUP`, push, then open `/#setup=<code>`. Saved data stays.
Question and company lists come from public GitHub lists (liquidslr, snehasishroy, neenza).
