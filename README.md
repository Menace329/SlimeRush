# SlimeRush — Replit Edition

Original .io-style arena with:
- 🤖 Bots (14 by default: Bot1, Bot2, …), auto-respawn
- 🕹️ Mobile joystick
- ⚡ Split & 🍬 Feed actions (buttons on mobile, Space/W on desktop)
- 📦 Replit-ready (`replit.yaml` included)

## Run on Replit
1. Create a new Node.js Repl.
2. Upload the project files.
3. Click **Run** (Replit uses `replit.yaml` to run `npm install && npm start`).
4. Open the public URL Replit shows.

## Run locally
```bash
npm install
npm start
# open http://localhost:3000
```

## Controls
- **PC**: Move with mouse, **Space** = Split, **W** = Feed.
- **Mobile**: On-screen joystick to move, bottom-right buttons to Split/Feed.

## Notes
- Server is authoritative: all eating/physics handled server-side.
- Ejected mass & split chunks are simulated as moving pellets ("ejects").
- Bots do basic chase/flee logic and periodically feed.