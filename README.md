# Taiyari

Personal placement app: Striver's A2Z sheet with LeetCode matches, a day-wise planner, revision, an AI roadmap with papers and projects, CS topics, a job application tracker with interview drills, hackathons and an agent.

- `public/` is the site. `shim.js` connects it to the server; `app.js` is the screens; `engine.js` is the planner.
- `api/index.js` is the server. `lib/store.js` saves everything in one private file in Vercel Blob. `lib/core.js` reads LeetCode and Devpost and writes the morning reminder.
- `public/data/` holds the study material: Striver's sheet, LeetCode matches, AI topics, papers, projects and CS topics.
- `public/data/campus.json` is the campus list at the top of the Companies tab: the college placement list pasted on 29 Dec 2026, with branch and CGPA checks, extra conditions, role type and a prep path per role. Branch and CGPA picks are saved in the profile (`cbr`, `ccg`).
- `public/data/sd.json` is the System design part of the CS tab: 112 app case studies (requirements, scale, parts, data, trade-offs, a practice question, checked video and blog links) and the best system design playlists. Ticks are saved in `cs.d` and do not change the day plan.
- Every push to `main` goes live.

## Apne laptop par chalao

    node dev.js

Browser khud khulega: http://localhost:3000. Node 18 ya naya chahiye, `npm install` ki zaroorat nahi. Progress `local-data` folder mein save hoti hai.

## Settings

Nebius key: add it in the app under Settings, or as `NEBIUS_API_KEY` in Vercel.
Personal starting data (profile, tasks, projects) is not in this repo. It is read once, at first setup, from the private variable `TAIYARI_SEED` in Vercel.
Forgotten password: put the SHA-256 of a new code in `lib/config.js` as `SETUP`, push, then open `/#setup=<code>`. Saved data stays.
Sheet order, videos and articles: Striver's A2Z sheet at takeuforward.org. Company tags: public GitHub lists (liquidslr, snehasishroy, neenza). Papers link to arXiv, videos to YouTube.
