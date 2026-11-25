# Screamer asset viewer

The asset viewer (`index.html`) contains no game data. It reads the original files of your own copy and decodes them in the
browser (`extract.js`); nothing is uploaded, changed or stored.

```
npm install
npm run dev          # http://localhost:5173
```

On the start screen choose one of:

- **Open game folder…** — the installed game: the folder holding `GFX`, `DATA` and `CONFIG`, or any folder above it. If a CD image
  with its `.cue` lies in the same tree, its audio tracks become the CD music.
- **Open CD image…** — select the `.bin` and its `.cue` together (an `.iso` works without music). The game files are read from the
  ISO 9660 track, the music from the audio tracks. The disc has no save file or control set-up, so those pages show defaults only.
- or drop the folder / the files on the page.

In Chromium browsers the choice is remembered (as a file handle, not a copy) and offered again on the next visit; "Open another…"
at the bottom of the menu forgets it. Every page load decodes the game again, which takes a few seconds.

The dev server can also hand a folder to the viewer so that it opens without asking: `SCREAMER_GAME=/path/to/game npm run dev`
(default: `../game`, if it exists). That folder is served read-only under `/game/`.

`index.html` uses plain script tags, so it should also open straight from disk with the folder and CD-image buttons; that has not been tested.

`play.html` and `play-rail.html` use the same loader (their code now lives in `play.js` and `play-rail.js`). They open the
remembered or dev-server game straight away; add `?pick` to the address to choose another folder or CD image.

The Car workshop and the Circuit workshop use the same loader too, so no page reads pre-extracted data and the old
`assets/` folder is gone. `extract.py` (which would write `assets/` again) is kept only as the reference that `extract.js` was checked against.

## Car workshop

Open `car-editor.html` or choose **Car workshop** in the asset viewer. Start with a design from the library. Adjust the body dimensions, cabin and rear wing in the inspector, paint the livery, and tune speed, grip and acceleration. Drag the model to orbit or use the side, top and wireframe views.

Under **Design library → Original Screamer cars**, select a car and transmission, then choose **Load original**. All seven factory models are available, including the Bullet. Original projects use the factory geometry, wheel mounts, textures and handling values. Choose a surface in **Livery** to paint it. Resizing or renaming affects both versions of a model. Handling and paint edits apply to the selected variant.

**Import body OBJ** accepts a Y-up body facing negative Z, with triangles or quads (480 triangles after splitting). Include UVs in the 0–1 range for a custom atlas. The editor fits the body to the current dimensions and supplies the four wheels. **Import PNG** resamples a skin to 128 × 128. You can also paint directly on the atlas and save it as PNG.

**Project** saves or opens the editable design, including imported geometry and pixels. **Export car** builds a ZIP containing native `.3DX` models and palette-indexed `.MLB` textures in the menu and all twelve circuit graphics archives. It also updates the name and handling tables. Opened from disk, the editor asks for the source `SCREAMER` folder. When served from the repository root, it can read the source archives automatically.

Extract the ZIP into a **copy** of that installation. A new design occupies the Shadow slot (`AUTO00`), including its automatic and manual variants, and uses the original cockpit and sounds. A factory edit exports back to the selected car’s own slot. To combine with a custom track, export using the installation that already contains that track.

## Circuit workshop

Open `track-editor.html` directly or choose **Circuit workshop** in the viewer. Drag control points to shape a closed circuit. Set elevation and left or right collision offsets at each point. The add-point tool inserts a point on the nearest stretch. The inspector sets the width, smoothing, scenery, and start line. Switch to **3D scene** to inspect the graded road, materials and scenery. Use the lap slider or play button to follow the circuit.

**Road texture** accepts an image or opens a 64 × 64 pixel painter. The native export maps its colours to the game palette. Under **Scenery & barriers**, choose a model and click **Place object**, then click the plan. The inspector adjusts its coordinates, rotation and height above the nearest road section. **Draw barrier** takes two clicks. The exporter creates a two-metre-wide gap in the driveable surface along the segment and writes the corresponding rebound edge. Barriers are collision geometry and can be paired with scenery for a visible landmark.

**Load original** opens a shipped circuit in its native slot. Orbit the textured 3D scene, choose SVGA or VGA, and select a road or scenery placement to edit its height and rotation. **Edit shared model geometry** changes a vertex everywhere that model is placed in the selected detail level. The plan view edits the selected opponent line. The two graphics variants have independent models and placement lists.

For an original circuit, **Save project** includes the packed members and directory of all four native archives alongside your edits. **Open project** restores these sources for export. **Export track** packages both graphics variants and both race directions under their original filenames. On first save or export from disk, choose the game's `SCREAMER` folder.

For a custom circuit, **Save project** downloads an editable JSON file. **Export track** builds a ZIP with native `GFX/MAP1H.DAT`, `GFX/MAP1L.DAT`, `DATA/MAP1.DAT`, and `DATA/MAP1I.DAT`. When working directly from disk, select the original `game/SCREAMER` folder at the export prompt. A server serving the repository root can read the four source archives automatically.

Extract the ZIP into a **copy** of the installation's `SCREAMER` directory. Choose the first circuit in the game. The slot retains its original menu name and thumbnail. The package includes road meshes, scenery placements, collision edges, start grids, racing lines, and markers for the normal and reverse layouts.

## play.html — drivable reconstruction

**Graphics switch.** `play.html` draws the race either *classic* (the traced renderer, unchanged) or *enhanced* (`play-fx.js`, nothing in it
comes from the game). **V** switches during a race, **1–9**, **0** and **G** switch single enhancements, and the menu has the same switches; they are kept in
the browser (`screamer-gfx`). 1 mipmaps and anisotropic filtering, 2 two depth ranges, 3 sky drawn in WebGL (follows camera roll), 4 one
sorted see-through pass, 5 smoke that stays in the world (in the game it moves with the car, 0x19828), 6 skid marks, 7 speed-dependent field
of view and shake (off by default with reduced motion), 8 light per circuit, 9 headlights, lamps and lit windows on the night circuit,
0 rivals drawn with smoothed sideways moves (the rules shift them by the whole overlap in one tick),
G real reflections. The driving is not affected.

**Real reflections (G).** The game's car windows (type-160 faces) carry a fixed reflection picture mapped as a sphere map
(0xC2270); the classic renderer and enhanced mode with this off reproduce it. With it on, the enhanced renderer instead draws the
scene around the player's car into a small cube map each frame (128², every other frame, the player's own car left out) and samples
it on the glass, falling back to the live sky where the reflection points at open sky, with a moving sun glint. The windows then show
the real surroundings — dark in a tunnel, the city and the sky as the car turns — rather than the same picture everywhere.

`play.html` is a WebGL racer built from the extracted data (track geometry, car models,
textures, sky pictures, sound samples, racing lines, markers, `CARS.DTR` and the
`MAPnX.DTR` difficulty tables). The driving model follows the disassembly:

| Taken from the code | Where |
|---|---|
| Engine and gearbox: rpm ↔ speed, gear factors 5 / 3.5 / 2 / 0.95 / 0.78 / 0.72, torque `(1 + sin(c·90°))/2`, over-rev and coast-down, slope terms, auto shift at 8500 / 4000 rpm, neutral at rest | 0x18DB0 |
| Launch wheelspin (state 5): speed +1000/s up to 2000, steering turns the car on the spot | 0x18FDC, 0x18833 |
| Brakes `0.3 × maxspd`, brake-skid above `grip × 11500`, downshift lock-up | 0x16150, 0x19395 |
| Steering limit `1° + 17°·(1 − √(v/vmax))`, smoothing table, wheelbase from the wheel parts (935 for the Shadow), off-road wobble | 0x1629F, 0x15720, 0x13CCB |
| Cornering slide and spin-out with the markers' skid factors; throttle cut while sliding | 0x17D14, 0x188BC |
| Edge of the track: push back, speed −90 % × impact, rebound `2·v·impact² + 2000` (max 5000), spin impulse, crash flip above `0.3 × maxspd` × misalignment | 0x16CA0, 0x18528 |
| Movement, rebound and drift decay | 0x16F38 |
| Opponents: one racing line each from its start knot (the grid), `max_spd × zone`, `+ skill` when the player is ahead, `accel` / `brakes` | 0x1CEE0, 0x1DC13 |
| Markers: skid zones, checkpoints (type bit 2), laps; clock 15 s, `time ÷ 5 + bonus_time` | 0x1821C, 0x194A0, 0x1960C |
| Chase cameras (1300 or 1700 behind, 300 up, 10.8° / 7.2° down, eased), field of view (focal length 512 on 640 pixels), cars drawn 1:1 | 0x1A3F0, `VIS.TAB` |
| Engine pitch `0.5 + rpm × 14 / 65536` on `AUTOMOTO.RAW` | 0x19442 |

Also from the code: four-wheel ground contact (height, pitch, roll, per-wheel off-road flag) and the
visual suspension wobble (0x11A30, 0x166B0, 0x168BC); the body-corner test against the nearest edge
node (0x11E74, 0x11F98); car-to-car contact with two circles per car (0x17420, 0x17828); obstacles
(0x124C0, 0x205C4); traffic on the `ANM` lines; the speech queue; the in-car camera (0x1A2C0); the
sky picture's size and movement (0x83CA8); and which effect sample is which (`SFXSBASE.DTR` order).
Only the cell's first placement list (flag 1) is ground.

Also traced: the scenery animation phase (0.3 per second, 0x1FCD0), the shade-row textures used for
the car shadow and tyre smoke (type 224), smoke puffs (0x19828), obstacle flight (0x205C4), the car
texture phase for brake lights and wheel blur (0x173A4). The cockpit view uses the `COCKnn?H` picture
with the 3-D view in the top 264 rows; the music is the circuit's CD track from `CD_TRACKS`.

Rivals (0x1C75C–0x1C810): car numbers in order from 0 without the player's (0x14310); rival against rival with two circles each,
the faster one drops to the average speed and the later one of the pair is moved aside (0x1D00C, 0x1D200); a rival that loses more
than 5000 of speed in one frame flips or spins (0x1D1A5, 0x1D834); off the ground above 3000 it stops dead (0x1CCAE); a faster rival
whose nose reaches the player's circles shifts its line (0x1E414); lean = (speed × `sband`)² × heading change on stretches whose knot
has bit 0 set in its third value (0x1DF34); three engine voices for the nearest rivals, pitch 13568 + 2.4 × speed + 9 × closing
distance, out of 65536 (0x1E00C).

Screen (0x23420): `IMPLET_` labels; lap `n/` in font 1 at (16,22) with the total in font 4; position in font 1 at (552,22); countdown
in font 6, centred at y 32; total, lap and best time in font 3 at x 16, y 112 / 144 / 176; map window 144 × 144 at (8,248), zoom
0x30 / 0x60 / 0x90 ÷ 65536, key M (0x23A94, 0x2126D); outside views `IMPRES_` with speed × 0.017 at (542,374), gear at (608,374) and a
rev needle of half a turn from pivot (542,336) (0x2381C); cockpit view needles and gear lamp from `CARS.DTR` list `COCKnnH` (0x236FC);
start lights sprite 0–3, one step every 2 s, green starts the race (0x20D20); result lines for 5 s (0x21058, 0x240C4); then
`PLAY AGAIN?` over a frame darkened three times (0x219EC) — Esc leads there too (0x212BE); P opens the CD player over a frame darkened
twice (0x21338). Text pixels are the font's 4-bit value + 16 × colour number in the track palette (0x25020).

Game modes and extras (all from the code): **Race**, **Time Attack** (ghost), **Cone Carnage**, **Slalom**, and the
**Championship** — four leagues (ROOKIE / AMATEUR / PRO / BULLET) of the six circuits in order over three laps, places 1–3 scoring
9 / 7 / 5, a league won with 42 / 46 / 50 / 54 points and a top-three finish in every race; in the Bullet league every rival drives
car 12 and each race must be won. A lost race is retried with RESUME; progress is kept in the browser (`screamer-champ`) and the menu
offers to resume it (0x1022BC, 0x1021F0, 0x29BAC, 0x293A8, 0x2CF68). The standings screen, promotion and champion messages use
`CHAMP.TXT`. **Cheats** are the nine five-letter codes typed in the menu (0x289BC): TAZOR, VTELO, INVER, ABURN, MONTY, JOINT, CLOCK,
MIRRO, UPDOW — CLOCK stops the clock, MIRRO mirrors the picture and reverses the steering, UPDOW turns it upside down, MONTY / JOINT
pick the obstacle column and clear the other three. The **CD player** (P) has its seven buttons (play, eject, previous, next,
volume −, volume +, MODE over CD / FX / MU), the disc messages and the track list, and fades the other sound while it is open
(0x21338). Simplifications: the reversed circuits (INVER) are not built; the CD player's MU volume and the empty-disc eject have no
disc behind them; the cockpit picture is stretched to the window.

Race order (0x20428): progress = 100 × lap + last marker + whole 20-unit steps towards the next marker (0x1821C, 0x195B7, 0x1DEEA);
once the clock runs the player swaps place with the first rival whose order disagrees, one swap per frame; rivals never swap among
themselves. Speech (0x242BC, 0x247FC, 0x24880): event table 0x101FB4; BACK every 5 s while within 45° of backwards, STOP every 8 s
below speed 1000, HURRY once per stretch at 5 s left, LEAD / LOSLEA after 5 s, BAD (last) after 8 s, LAPPED after 2 s, BEND on a
type-4 marker, SKID after grip × 2.9 s of slide, HITCAR while in contact, CHECK / LAP / NEWLAP / WIN / LOSE / NOTIME / CRASH at their
events; one line at a time, duplicates dropped, lines without a gap jump the queue, helper lines wait 0.7 s of silence.
Sound (SFXSBASE.DTR, 0x1F2E0): volumes skidfx 0.5625, automoto 0.5, autogall 0.617, oppmotor 0.625, the rest 1; the engine switches to
`AUTOGALL` in marker zones with a = 1 (0x1820F); traffic and fixed sources (`ANIMATIONS` column 4 → `SOUND_FX`) loop within 40000
units, loudness (1 − d/40000)², pitch ± 9 × closing distance / 65536 (0x21B9C); traffic only moves within 52000 units of the player
and cannot be hit (its list 0x10F180 is read by no collision routine). Shade tables (`.SMG`, same on all tracks): rows 0–31 mix
towards white, 32–47 towards black, 48–63 towards (255, 203, 40). Smoke offsets = (tick & 63) × (position & 7) from the 100 Hz tick
(0x19828). Wheelspin shows no body shake; the in-car camera jumps 31 units sideways each frame (0x18830, 0x1A354). A crash at the
edge only starts outside the reflection zones (0x16D8B). Sky: the flat colour is only below the picture (0x83CA8).

Racing lines (0x1D55C, 0x22378, 0x1E7B4, 0x222E0): quadratic B-splines over the knots' control points. From knot A to its next
knot B there are two halves with control points C1(A), C2(A), C1(B) and C2(A), C1(B), C2(B); point = 0.5(1−t)²·p0 + (rest)·p1 +
0.5t²·p2; the knot's own point is not used for x/z. The advance divides by the true derivative length, so cars move at their table
speed (checked numerically: Palm Town rival at 14000 laps 499,037 units in 35.6 s). With this curve the rival lines lie on the ground
everywhere on all six tracks.

Player against rival (0x17408, 0x17828, 0x224DC): side and front/behind come from the car positions in one car's frame. Rival behind
the player: it loses 30 % and nothing else. Otherwise: rival pushed at half the player's speed along (rival − player), its nose kicked
by min(speed × 1e-4, π/2) (towards the player's side when hit behind its middle, away when hit ahead of it); player rebounds at
0.21 × speed and turns away from the rival at 0.0002 × speed, and loses 5 % per 1/50 s. If the rival has no ground to move to, the
player is moved instead. Effect 9 (`DOOR`) belongs to Slalom gates only (0x18BA8).

Car reflections (0xC2270): for faces with a type-160 texture, u = 127·r.x + 127 − offX, v = 127·r.z + 127 − offZ with
r = 2(e·n)n − e in camera space (e = line of sight to the vertex, n = the model's vertex normal); the offsets are the whole part,
modulo 256, of the car's camera-space movement × gain (0.002 in the open, 0.03 in reflection zones, 0.008 before the first marker).

Extra games (menu "Game"; all three are one lap, alone, on the last rival's grid place — 0x2A316, 0x12E18, 0x130A0, 0x13120, 0x13DF1):
- Cone Carnage: obstacles from `CNG.SPL`; +1 s whenever the count of cones hit has risen (0x18B60; a cone counts once, 0x124C0);
  checkpoints add the table's `carnage` seconds; `CONES` line after the start line, `ALL` when every cone is hit; finishing shows
  YOU MADE IT!, plus PERFECT! with all cones (0x2401C, 0x24264).
- Slalom: poles from `SLA.SPL`, gates from `MAPnSLA.MRK` (radius 1024, seconds in the type column); a gate counts once, in any
  order, adds its seconds and plays effect 9 `DOOR` (0x18BA8); hit poles only spoil PERFECT! (all gates, no pole; 0x23FC8, 0x2420C).
- Time Attack: the run is recorded (0x231F0) and the best one drives along as a solid car of the recorded type, without collision
  or sound (0x23038, 0x23328, position between samples by the spline at 0x22744); position 1 = ahead of it (0x2055C); beating its
  total time shows YOU MADE IT! and makes this run the new ghost, otherwise TRY AGAIN (0x23F50, 0x241D4, 0x1FDC5). The start place
  alternates with the ghost's. Here the ghost is kept in the browser's storage per circuit, sampled 30 times a second (the game:
  every frame, in `replays\MAPn.ATK`).
Obstacle hit test (0x124C0): within 1500 on each axis, then either body circle within its radius + 200.

Car size for collisions (0x139B2, 0x13C10, 0x1449A, 0x146B6): the four body corners are the wheel positions moved 250 forward
(front) or 150 back (rear); the two circles sit a quarter of that length in from each end and have a quarter of it as radius (333
for the Shadow). Model extents are not used (on Palm Town Night the `fauto` part includes the headlight beam, 4044 long).

Two things that look odd but follow the code as read: (1) the progress fraction is the straight-line distance from the last marker,
and a marker counts as reached anywhere inside its radius (6144 on Sandrock), so progress dips and rises around every marker and
cars within about two radii of each other can be ranked the wrong way round there — about 70 % of all position changes in test
races happened inside a marker's radius, which covers 16–20 % of a lap. (2) A faster rival coming up straight behind the player is
held back by the shift-aside rule (0x1E414): its offset grows backwards until it has slid round, typically 1000–4000 units, and
because the offset is a fixed world vector the next bend can carry the rival off the ground, where it stops dead and flips or spins.

Still open: the left/right sign of the reflection's side axis and how the game wraps it were not traced; contact and scrape samples
restart every frame in the game, here at most four times a second.

Controls: the six actions of `CONTROLS.CFG`, each on a key, pad button or half a pad axis (the game's joystick calibration is not
rebuilt; analogue values go through the same smoothing as the keys). Gear keys default to A / Z; the game's are Alt / Ctrl.

Not rebuilt or uncertain: the CD player's own buttons and display (only the track changes); the roll direction
of the rivals' lean; panning of rival engines; `R` and the lap selector are additions.

Simplified: per-tick effects in the code are applied as if at 30 frames per second; keyboard steering
uses the smoothed path; smoke puffs use random offsets instead of the game's clock; shade rows are
turned into brightness factors measured from one `.SMG` table; the cockpit is stretched to the window.

Nothing here has been checked against the running game. Hardware-era limits such as draw
distance are deliberately not reproduced. `play-rail.html` keeps the first rail-follower build.

## Front end (traced from STARTH.EXE, not rebuilt)

Notes only: none of this is implemented in `play.html`.

**Program flow.** `main` 0x10020 → init 0x127A0 (configs, `CD_TRACKS`, sound, CD, video mode) → loop `while (!quit) { intro 0x27700; menu 0x27F94; }`.
There are no splash screens before the intro. The menu returns to the intro after 30 s without a key on its top level (0x2810F).

**Intro / attract (0x27770, mode word 0x100).** A race of the track's rivals only (no player car, no HUD), on MAP(n+1) where n =
CHOICE.DAT +0x434 and steps 0..5 on every menu entry. Full-screen TV camera (camera table row 4); every 10 s the next car is
requested (0x27F44); the spline camera cuts when the car leaves its `CAM.SPL` segment (0x1A930). Fade in 0.5 s (0x21E6C), fade out
1 s (0x27E08). Space, Enter, Esc or a controller button start the fade-out. Music: CD track `CD_TRACKS[0]`+1 and `MUSIC1.HMP`.
Credits (0x27C34): `ATTR.TXT` without its `*` lines; pages end at a `#` line; line i is drawn at y = 40·i in the `ATTR` font,
colour 2, centred, sliding in from x offset 350 with ease index 0x5A; a page holds 4 s, then slides out to −400; after the last
page the intro ends. Logo sprites (`LOGO.SPR`) on pages 0, 1 and 2–18: #0 at y 8, #1 at y 56, #2 at y 8, eased in from the left.

**Menu (0x26000–0x2E800).** Screen state 0x11FAC4: 0 list (`MENU1`), 2 cars (`MENU4`), 3 tracks (`MENU3`), 4 name (`MENU2`),
5 championship, 6 records (`LOADn`), 8 network. Menu table 0x102DE8, 16-byte records `{text, action, value, max}`:
main (NORMAL GAME, CHAMPIONSHIP, SPECIAL MODES, NETWORK GAME, OPTIONS), options (detail 0–2, difficulty 0–max, laps 0–3 →
{3,5,10,25}, speech, music, VIEW RECORDS), time attack (NEW / RESUME = without / with ghost), special (TIME ATTACK, CONE CARNAGE,
SLALOM), championship (NEW, RESUME), records (six tracks). Enter dispatch 0x28BA4; Esc 0x28160 pops the menu stack.
The list is not 2-D text: every character is an `ALETTER` cube (80 slots at 0x11DB78, built 0x2B044, animated 0x2B9CC), 640 apart,
lines 768 apart; the selected line's letters face the viewer, the others are turned by π (4π rad/s). Eight fly-in styles (table
0x10221C). Camera at (0, 0, 4100). No key repeat; Up/Down do not wrap. Sounds `smenu1..7`: 0 enter/back, 1 move, 2 cycle, 3 start,
4 records cursor, 5 name cursor, 6 car/track step. Screen change: palette fades at 2/s out and 1.5/s in (list 0.6/s).
Flow of every game type: name → track → car → loading (`LOADn`, "LOADING" in font 3 at y 160) → race (0x2A364(laps−1, track+1,
difficulty); difficulty 3 → table E). Detail sets the far plane 0x1021D8[d] = {−27808, −27808, −43808}.

**Car selection (0x2BEDC / 0x2CB20 / 0x2E21C).** 14 records of 68 bytes at 0x11D550; cars 2k and 2k+1 share model `AAUTO0k`
(automatic / manual). Car i stands at (−4000·i, 0, 2900) and turns at π/2 rad/s; camera (−4000·car, 500, 4100), pitch −π/8, eased
with t⁴. Left/Right without wrap; cars 0–11, plus 12 once the Bullet is unlocked. Texts: title (font 3), name (font 0),
transmission, `MAX SPEED %d KMH`, GRIP bar sprite 4 + value, ACCELERATION bar sprite 9 + value; arrow sprites 0–3.

**Track selection (0x2C188 / 0x2CC98 / 0x2E58C).** 12 records (six tracks, then the six reversed); model `AMAPn` at (−40000·i, 0,
2900) turning at π/4 rad/s; camera y 4800, z 13000, pitch −π/5. Reachable: track < unlock count (CHOICE +0x454) + 2. Reversed
tracks share the records of the forward ones.

**Name entry (0x2C430 / 0x2CE84 / 0x2E724).** First step of every game type. 26 `ALETTER` cubes on a circle of radius 3500 that
drop in and bounce; Left/Right pick the letter (wraps), Up/Down the position 0–2; default name "GRA".

**Records (0x2C954 / 0x2D4B8, writer 0x2E82C).** Per track two tables of five: best lap (CHOICE +0x6C, default 180 s) and best
total time of 3-lap races (+0x24C, default 900 s). A new time is inserted above the first slower entry. Total-table ints 0–4 =
replay slot (shown as `R`), 5–9 = game mode. Only normal races record; Time Attack and the cone games do not.

**Saved progress.** CHOICE.DAT is written at the end of every race and on quitting (0x1BE6C). Further fields: +0x0C detail, +0x10
difficulty, +0x14 lap index, +0x434 intro track, +0x438 speech, +0x43C music, +0x458 tracks seen. Unlocks come only from the
championship: stages 12 / 25 / 38 open tracks 4–6; the final win sets the Bullet, all reversed tracks and difficulty 3.

## More traced behaviour

*Championship, cheats and the CD player are now rebuilt in `play.html` (see below). Controls, replays and network play are documented only.*


**Championship** (rebuilt in `play.html`). Stage table 0x1022BC: 53 records of 44 bytes `{kind, difficulty | threshold, track | league | unlock, message,
next, fail, picture[12], race number, font}`; kinds 0 race, 1 promotion, 2 ending, 3 standings. Four leagues (ROOKIE, AMATEUR, PRO,
BULLET = rival tables A–D), each the six circuits in order, 3 laps, never reversed. Points 0x1021F0: 9 / 7 / 5 for places 1–3, else
0. After a race (0x29BAC) the best still reachable total is checked against the league's threshold 42 / 46 / 50 / 54. On the standings
screen (0x293A8) the run is lost if the place was 4th or worse, the clock ran out, the threshold cannot be met, or — in the Bullet
league — the race was not won; RESUME then retries that race. In the Bullet league every rival drives car 12 (0x14377). Standings
screen 0x2CF68: league name, columns TRACK / POS / TIME / SCORE at x 56 / 176 / 340 / 492, rows at y 124 + 28·i, TOTAL SCORE at y 300,
`QUALIFY:n` at y 348. Text screens advance by themselves after 10 s. Unlocks: promotions (stages 12 / 25 / 38) raise the track count
to 1 / 2 / 3; the final stage 51 sets the Bullet, track count 9 (all reversed tracks) and difficulty 3. The save file is written
before and right after each race, i.e. before the stage is advanced — a result reaches the disk with the next save.

**Cheats** (rebuilt in `play.html`; 0x289BC, menu only; names from `MENU.DTR`, records at 0x102E04 `{name, pointer, value, xor flag}`). Letters count on key
release; five matching letters fire the cheat and play menu sound 8; Q cannot be typed. TAZOR: Bullet selectable. VTELO: six tracks.
INVER: twelve tracks (reversed ones). ABURN: difficulty AFTERBURNER. MONTY / JOINT: obstacle model column 1 / 2 of `OSTACLES` (they
assign the whole flag word 0x11D274 and so clear the next three). CLOCK (xor 4): the clock stands still. MIRRO (xor 0x10): mirrored
picture, steering reversed. UPDOW (xor 0x20): picture upside down. The unlock cheats are not saved.

**CD player** (rebuilt in `play.html`; key P, 0x21338; not in network play). Frame darkened twice, overlay `CDFRONT`; all sound fades out while it is open.
Seven buttons along y 194, only the selected one drawn (Left / Right move, Enter presses for 0.5 s): play (118; leaves the screen),
eject (166), previous (226), next (274), volume − and + (334), MODE (434; which volume is set: CD, FX, MU). Track numbers in font 5 at
(128 + 26·k, 156 / 170), the current one blinking; the volume as up to 31 lines from x 170; messages NO DISK / PLEASE EJECT DISK /
PLEASE INSERT DISK at (128,140) — the door is unlocked so that another audio CD can be put in. Tracks chosen here repeat.

**Controls** (0x24DA0). Binding record (28 bytes at 0x1197D8): used, analogue flag, device (0 / 2 joystick, else keyboard), stick,
axis or group, sign, scan code or button mask. Calibration record (0x1192A4): present, centre, raw, divisor, port, positive and
negative scale. Each of the six actions becomes −1023…1023: a key or button gives 1023; an axis gives (reading ÷ divisor − centre) ×
scale, zero below 102. Throttle = value ÷ 1023. Brake: analogue directly, otherwise eased towards 1 (index 0x52). Steering: an
analogue stick sets the angle directly; keys ease towards (left − right) × limit (index 0x50, 0x55 while sliding, 0x58 in wheelspin).
In-race keys: P, M (map size), Esc; F1 / F2 / F3 / F4 pick camera rows 0 / 1 / 2 / 6 of the table 0x101DA4 (F3 is the default).

**Replays** (0x22DF8, 0x22F54, 0x22E94). A replay is the list of frames: the two frame times and the six action values (20 bytes).
Playback overwrites the frame time and the actions and runs the whole simulation again, rivals included; no random seed exists.
One stored frame is played per drawn frame. The buffer is the largest free memory block; recording stops growing when it is full.
A finished race or championship race is saved as `temp.rpl`; a single race is then replayed at once (camera row 3, the track-side
cameras; F-keys off; a blinking R on screen). A new best total time takes the lowest free slot n and `temp.rpl` becomes
`REPLAY<track><n>.RPL`. The file begins with the control set-up (1328 bytes), which playback loads and afterwards restores.

**Network** (IPX socket 0x4545, up to 8 players). Addresses are sorted, so every machine numbers the players alike and the lowest
address is the master. Lobby messages (0x2D7C4): 0 presence (each frame), 1 leave, 2 start, 3 the track chooser's record, 4 go,
0x8844 who chooses the track (a random player picked by the master). Race: each frame every machine sends its state (12-byte header,
type 0x1234; 116 bytes of which 76 are used: flags and hit mask, car, lap, position, progress, race time, collision impulse,
position, angles, ground height, shadow angles) and waits for the others (0x1EAE0); after about 0.8 s without a packet it resends,
and after three resends the missing player is dropped. The race clock follows the lowest-numbered active player. The final list is
sorted by time. No serial or modem code exists in the game program.

## Formats (reverse engineered)

| File | What | Layout |
|---|---|---|
| `*.DAT` | archive | directory at EOF: `u32 dirsize` last; 32-byte entries `name[16]^0x3A, offset, stored size, size, type` (0 raw, 2/3 LZW). LZW is GIF-style: LSB-first, 9–12 bit, 256 clear, 257 end |
| `.PCX` `.BCK` | pictures | standard 8-bit PCX |
| `.SPR` | sprite sheet | `u32 count, u32 datasize`, `count × (i32 xoff, yoff, w, h, dataoffset)`, raw 8-bit pixels |
| `.FNT` | fonts | `u8 nfonts-1`, per font `u32 height, firstchar, nchars`, per glyph `u32 width, offset`, `u32 datasize`, 4-bit pixels (high nibble left), rows padded to a byte |
| `.PKC` | screen overlay | stream of `i32`: negative = skip n pixels, positive = n literal bytes follow (640×400 or 320×200) |
| `.COL` | palette | 256 × RGB, 6-bit |
| `.SMG` | shade table | 64 × 256 colour remap |
| `.MLB` | textures | 16-byte entries `type, descptr, w, h` up to a zero entry; desc = `u32 nframes, u32 colour, u32 pixelptr[nframes]`; pixels are stored in 256-wide pages (row stride 256) |
| `.3DX` | model | 0x330 header (`count` at 0x14, object offsets from 0x18). Object: `+0x10 nverts, +0x14 nfaces, +0x1C vertex ptr (3×i16), +0x24 UV ptr (3×u16, 0..255 across the texture), +0x28 16 pre-sorted face lists, +0x68 name[16], +0x78 faces`. Face (0x24 bytes): `u16 0, u16 colour, u16 texture slot×16, u16 n, u16 vertexoffset[5], u16 0, i32 normal[3], i32 d`. Lower-detail copies follow an object after a 0x28-byte block |
| `.UNR` | track sections | `u32 size, u32 count, u32 offsets[count]`, then that many embedded 3DX files |
| `.MMP` | track layout | 64-byte placement records `section, flag, x, y, z, 0, angle`: the piece is turned by `angle` × π/1024 about the vertical axis (`x cos a − z sin a, z cos a + x sin a`), then moved (ground query 0x11D84). 256 pointers → 256 pointers → cell (solid pieces: ptr +0, count +0x14; scenery: ptr +4, count +0x18; centre-line nodes `f32 heading, x, z`: ptr +8, count +0x1C; road-edge nodes `f32 dir, x, z, x1, z1, x2, z2`: ptr +0xC, count +0x20; visibility box `xmin, ?, zmin, xmax, ?, zmax`: ptr +0x10, count +0x24) → 64-byte records `i32 section, flag, x, y, z, 0, angle` (angle in 1/1024 π, used by the collision query; the viewer does not need it to draw the track) |
| `.SPL` | splines | repeated `u32 nknots, u32 start knot` (the grid slot on `OPP` lines), knots of 56 bytes: `i32 a, P(x, z, height), i32 b, C1, C2, 12 zero bytes` |
| `.MRK` | markers | `u32 count`, 32-byte records `i32 radius, i32 a, f32 speed factor, f32, i32 type, i32 x, y, z` (`MAPn.MRK` = AI speed zones) |
| `.RAW` | sound | unsigned 8-bit mono PCM, no header (11025 Hz, the rate the driver is opened with) |
| `.BNK` | AdLib bank | `ADLIB-` header, 128 × 12-byte names, 128 × 30-byte OPL2 records |
| `CHOICE.DAT` | save file | 0x460-byte image of 0x1203C4: +0x00 car, track, name; +0x18 championship stage, resume, points; +0x24 times[6], +0x3C positions[6], +0x54 points[6]; +0x6C and +0x24C six 80-byte record tables each (5 f32, 5 × char[4], 10 i32); +0x42C Bullet unlocked; +0x454 track unlock count; +0x45C max difficulty |
| `PERSP01.TAB` | lookup | i32 2^23/(i−65664) |
| `.HMP` | music | HMI MIDI (`HMIMIDIP`), 120 ticks/s |
| `.DTR` `.TXT` | tables/text | plain text; DTR values are prefixed `s`/`d`/`f`/`x` |

| `.RPL` | replay | 1328 bytes control setup (as `CONTROLS.CFG`), 24-byte header (`ticks, car, laps, table, mode, flags`), `ticks` × 20 bytes (`f32 dt, f32 dt2, i16 input[6]`) |
| `.ATK` | time-attack ghost | 36-byte header (`.., count, count, valid, slot, flags, .., f32 best time, ..`), `count` × 40-byte samples (position, angles, time at +0x24) |

No `.RPL` or `.ATK` files exist in this installation, so these two layouts come from the save/load code only.

`.RPL` header fields (0x1B738): frames (0x118E70), car (0x11D2A0), laps − 1 (0x11D2B0), rival table index (0x11D2B4, the letter of
`MAPn<A…>`), game mode word (0x11D260), flag word (0x11D274). The track is not stored; only the file name carries it. The six
control values are in binding order: throttle, brake, steer left, steer right, gear up, gear down. `.ATK` header: +0x04 samples
recorded, +0x08 samples saved, +0x0C valid, +0x10 buffer (0 / 1), +0x14 flag word, +0x1C best time, +0x20 a memory pointer.

Binding record fields (`CONTROLS.CFG`, reader 0x24DA0): +0 used (1), +4 analogue (1), +8 device (0 joystick, 2 pad, else keyboard),
+12 stick, +16 axis, +20 sign, +24 scan code or button mask. Calibration record index = axis × 10 + stick: +4 centre, +12 divisor,
+16 port, +20 / +24 scale above / below centre; the reader does not use +0 and +8. An analogue action whose axis and stick match an
earlier action reuses that action's value. A pad (device 2) snaps to ±1023 beyond 511.

The viewer's "Control set-up" and "Replay files" pages decode these files; the replay page has only been tried on a made-up file.

`CONTROLS.CFG`: 6×28-byte bindings, 40×28-byte axis calibrations, 10 ports. `SETUP.CFG`: see `setup_cfg()` in extract.py. `VIS.TAB`: 40256 i32, half-width of the view cone by depth, indexed backwards from entry 40128. `.3DX`: LOD part lists at 0x14/0x118/0x21C (only the first is used), part +0x0C → transform block.

## Game logic (from STARTH.EXE; LE image, code object based at 0x10000, data at 0x100000)

Structures: opponents are 0x590-byte structs at 0x110AB8 (count at 0x10F8EC); the player struct is at 0x10F91C.
`OPPONENTS` rows load to opponent+0x2E4 (`max_spd, accel, brakes, skill, sband`), `TRACK_DATA` to 0x10CF44,
`MAPn.MRK` to 0x107250 (count 0x107ED0), `MAPnSLA.MRK` to 0x107890 (count 0x107ED4, Slalom only).

| Address | What |
|---|---|
| 0x1CEE0 | opponent speed control: target = `max_spd` × zone factor (+0x3FC); `+ skill` when player position (0x10FFA4) < opponent position (+0x410) |
| 0x20431 | race order: swap positions when player/opponent progress crosses |
| 0x1D30C / 0x1D55C | advance along own spline (+0x248 = car index, +0x24C knot, +0x250 t); knot+0x10 = next knot index |
| 0x1CD44 / 0x1D6BC | position = spline point + offset (+0x454/+0x45C); offset pushed by collisions, decays after 3 s |
| 0x1E30C | active flag (+0x414): within 35000 units of the player |
| 0x1D00C / 0x1D200 | opponent–opponent collision (two circles each, radius +0x44C); spin state (+0x2F8) after a 5000 speed loss |
| 0x1E414 | faster opponent overlapping the player is shifted aside |
| 0x175E0 / 0x1782C | player hitting an opponent (knock, lean, player spin impulse) |
| 0x1DC13 | opponent passes a marker: takes speed factor (marker+8) |
| 0x1821C | player passes a marker: takes skid factor (marker+0xC), `a`, type |
| 0x17D14 | player skid check: speed² × yaw rate × 1e-4/dt × skid factor against grip |
| 0x194A0 / 0x1960C | checkpoint (type bit 2) and lap: time = time/5 + `bonus_time` (or `carnage` when mode & 0x60) |
| 0x18B60 / 0x18BA8 | Cone Carnage +1 s per cone; Slalom + gate `type` seconds |
| 0x18AE9 | countdown (starts 15.0 at 0x1421A) |
| 0x1DF34 | `sband`: opponent lean from (speed × sband)² × heading change |
| 0x14310 | opponent car choice; table index > 2 → car 12 |
| 0x2A22B | options difficulty (0x102C38+0x18): 0/1/2 → A/B/C, 3 → 4 (E, "AFTERBURNER") |
| 0x1D834 | opponent crash states (+0x2F8): 2→1 flip (vy 3000, g 6000, 4 bounces ×0.4), 3→4 spin (24 rad/s, ends at 4π) |
| 0x27770 | intro sequence before the menu: mode 0x100, forces table B |
| 0x11C00 / 0x11CCC | ground query: map cell → placement records → point-in-polygon; returns height, normal, surface byte (model+0x6B) |
| 0x11A30 | player wheels: ground height, surface 0x65 sets the off-road bit (+0x2F0) |
| 0x11E74 / 0x11F98 / 0x120C0 | player body corners off the mesh; nearest edge node gives the push-back |
| 0x16B98 / 0x16CA0 | edge response: push back, speed −90 % × impact, rebound, or crash (state +0x148 = 2) |
| 0x18528 | player states: 2→1 crash flip like the opponents; 5 wheelspin (squeal, shake, steer on the spot), 6 exit |
| 0x16468 / 0x16246 | off-road steering wobble and skid trigger |
| 0x1517C | obstacle setup: one per knot of the OST/CNG/SLA spline; knot+0xC = index into the `OSTACLES` model list |
| 0x124C0 | player hits obstacle: launch at 1.4 × speed along heading, +1 to the cone counter on first hit; no effect on the player |
| 0x205C4 | obstacle flight: drag 2000/s, ground bounce ×0.8, edge bounce ×0.3, removed if it comes to rest off the mesh |
| 0x18DB0 | gearbox/engine: auto shift up > 8500+gear rpm, down < 4000−gear; wheelspin state 5 (exit via 6) |
| 0x12D10 | network race setup: no AI cars; remote cars at 0x113CD8 (0x2A8 bytes each, count 0x115218, own index 0x11D250) |
| 0x1EAE0 / 0x1EC7C / 0x1ED04 / 0x1EED8 | per-frame lockstep: build own 116-byte state, send to all, wait for everyone's packet of this frame |
| 0x175DC / 0x17B54 | player vs remote car: detector is pushed out and bounced at 5000, hit flagged in the packet |
| 0x16FEF | network handicap: travel scale (+0x300) = (position/players)·k + (1−k), k = (sqrt(0.1·players) − 0.3)·0.7 |
| 0x22F54 / 0x22E94 | replay record / playback of one 20-byte tick (f32 dt, f32 dt2, 6 × i16 inputs) |
| 0x1B738 / 0x1B840 | save / load .RPL |
| 0x1A930 / 0x1A630 | replay cameras: nearest CAM.SPL / RPL.SPL knot, aimed at the car |
| 0x2303C | time-attack ghost playback (40-byte samples, 4-point spline) |
| 0x1B974 / 0x1BA4C | save / load .ATK |
| 0x13D20 | per-car limits: slide = grip×16000, crash = grip×26000, off-road skid = grip×11500, wall crash = 0.3 × top speed |
| 0x18FA9 / 0x190B3 | engine: speed cap, rpm integration, torque curve; gear factors at 0x101D8C |
| 0x160A8 / 0x16150 | throttle / brake input; brake = 0.3 × maxspd |
| 0x1629F | steering limit and turn radius |
| 0x289BC | cheat input: scan-code table 0x102108, 24-byte cheat records 0x102E04 (name, +0xC pointer, +0x10 value, +0x14 xor) |
| 0x11D274 | flag word: 3 obstacle set, 4 clock stopped, 8 reverse, 0x10 mirrored (0x1075F), 0x20 upside down (0x107A1) |
| 0x29BAC / 0x293A8 | championship result / next stage; points table 0x1021F0 |
| 0x19B00 / 0x19E78 | camera selection / dispatch; records of 5 i32 at 0x101DA4 |
| 0x1F1A0 / 0x1E170 | sound driver setup / opponent engine sound |
| 0x1BBC8 / 0x1BE6C | load / save CHOICE.DAT |
| 0x24DA0 | control reader (bindings 0x1197D8, calibration 0x1192A4, ports 0x119704) |
| 0x81AB0 | frame renderer; 0x83354 cell/object selection, 0x8AA60 culling and sort keys, 0x8ADAC part loop |
| 0x8BD54 | far plane from 0x1021D8[detail]; squared-distance limit 0x284AF100 (÷4) at 0x8340B |
| 0x838BF | face loop using VIS.TAB (buffer 0x8C1C8, base 0xB34C8) |
| 0x83CA8 | sky picture |
| 0x11E06 | surface byte = fourth letter of the part name |
| 0x242C0 / 0x24880 / 0x101FB4 | speech triggers / queue / event table (27 × 3 sample indices) |
| 0xC7FD0 | network open: IPX, socket 0x4545 fixed |
| 0x102DE8 | menu list; entry 2 (NETWORK / SERIAL GAME, 0x102CA8) is never opened |
| 0x139F0 / 0x101D5C | wheel slots from names: 0 FL, 1 RL, 2 FR, 3 RR |
| 0x1100A4 | number of rivals (player+0x788) |
| 0x1815C | marker `a` → reflection picture (0xC26D8 sliding scale, player+0x7B0 phase) |
| 0x173A4 | car texture phase: paint scheme + 0x4000 not braking + 0x2000 slow |
| 0xC2270 / 0xC25E0 | reflection texture coordinates / rotated normals |
| 0x8AFC4 / 0x8AEA8 | per-part animation matrix (0x30 bytes per frame) / frame from time |
| 0xD5C40 | texture frame = count × phase |
| 0x23A94 / 0x1057C | minimap; zoom mode 0x11D2A4 |
| 0x211E0 / 0x21338 | race keys / pause screen and CD player |
| 0x20954 / 0x21B9C | traffic objects / their sound |
| 0x19828 | tyre smoke |
| 0x157B8 | disc identity check (ISO volume descriptor) |
| 0x2E82C | record entry |
| 0x1022BC | championship stage table, 44-byte records `kind (0 race, 1 league won, 2 end, 3 result), league or points needed, track, text, next if won, next if lost, picture[12], race index`: leagues use 0,1,2,3 (A–D) |

Game mode word 0x11D260: 1 normal, 2 championship, 4 time attack, 0x10 network, 0x20 Cone Carnage, 0x40 Slalom.
SPL knots are `i32 a, x, y, flags, next, C1(x,y,z), C2(x,y,z)`.
