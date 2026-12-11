# Screamer tools

Browser tools for the 1995 DOS racing game *Screamer*: look at the game's files, drive its circuits, and edit its cars and circuits.

This is an unofficial hobby project. **It contains no game data.** You need your own copy of the game: either the installed game
folder or an image of the CD.

**[Open Screamer tools on GitHub Pages](https://www.decompile.tools/re-screamer/)** in a desktop browser with WebGL2.
Choose your game folder or drop your CD image onto the page. The tools read the files locally in your browser.
From the asset viewer, choose **Drive**, **Circuit workshop** or **Car workshop**.

## What is in it

| Page | What it does |
|---|---|
| Asset viewer (`index.html`) | Shows the game's pictures, models, circuits, sounds, texts and tables |
| Drive (`play.html`) | Lets you drive the circuits in the browser. It is a reconstruction, not the original program, so it does not match it exactly |
| Circuit workshop (`track-editor.html`) | Edits the original circuits or makes new ones, and exports them for the original game |
| Car workshop (`car-editor.html`) | Edits the original cars or makes new ones, and exports them for the original game |

## Run locally

- Your own copy of *Screamer*
- [Node.js](https://nodejs.org) 20.19 or later, or 22.12 or later
- A current desktop browser with WebGL2. Chrome or Edge can remember where your game is; other browsers ask each time.

```
git clone https://github.com/VorticonCmdr/re-screamer.git
cd re-screamer/viewer
npm install
npm run dev
```

Then open <http://localhost:5173>. If that port is taken, use the address shown in the terminal. The asset viewer opens first; the
other pages are linked at the top of its menu.

## Open your game

The first page asks for the game. Choose one of these:

- **Open game folder…** — the folder that contains `GFX`, `DATA` and `CONFIG`, or any folder above it.
- **Open CD image…** — select the `.bin` and `.cue` files together. An `.iso` also works, but without the music.
- Drop the folder or the files onto the page.

To open it without being asked, put your copy in a folder named `game` next to `viewer`, or name another folder when starting:

```
SCREAMER_GAME=/path/to/game npm run dev
```

The game is read again at every page load, which takes a few seconds. Your files stay on your computer, and opening them changes nothing.

To choose a different game, use "Open another…" at the bottom of the asset viewer's menu, or add `?pick` to the address of the Drive page.

## Drive

Choose the circuit, car and type of game, then press **DRIVE**. Sound and music start off; turn them on in the menu.
Music needs a CD image with its `.cue` file.

| Key | Action |
|---|---|
| ↑ / ↓ | Throttle / brake |
| ← / → | Steer |
| A / Z | Gear up / down (manual cars) |
| C | Change camera |
| M | Map size, or off |
| P | Pause and CD player |
| R | Put the car back on the track |
| V | Switch between enhanced and classic graphics |
| 1–9, 0, G | Switch single graphics enhancements on or off (G = real reflections) |
| Esc | End the race |

Driving keys can be changed under **Controls** in the menu. A game pad works as soon as you press one of its buttons.

Classic graphics follow the original's drawing. Enhanced graphics add things it did not have, such as skid marks, different light on each circuit,
smoother textures and real reflections in the car windows (press **G**) — the surroundings, mirrored live in the glass, in place of the game's fixed
reflection picture. They do not affect the driving. If the picture stutters, try classic, or switch off single items.

## Use your own cars and circuits in the original game

The workshops export a ZIP file. Extract it into a **copy** of the game's `SCREAMER` folder, never into your only one, because it
replaces game files. A new car takes the place of the Shadow and a new circuit that of the first one. Edited originals keep their own place.
If you want both, export the second from the copy that already contains the first.

Save your project before closing the page.

## More

[viewer/README.md](viewer/README.md) has the full workshop instructions and the technical notes: file formats, how the original
program works, and what the reconstruction leaves out.

## License

The code in this repository is under the [MIT License](LICENSE). *Screamer* and its data belong to their respective owners and are
not covered by it.
