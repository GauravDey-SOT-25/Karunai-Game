# Chapter 04: Black Box

Chapter 4 is a Vite entry page in the main game project. It uses the project's
installed `three` package and Vite build; it does not load a separate Three.js
version from a CDN.

## Mission flow

1. Recover four flight recorder fragments while avoiding patrols.
2. Follow the active fragment marker and directional target readout.
3. Reach the extraction LZ after all fragments are secured.
4. Hold inside the LZ perimeter for 15 seconds to complete extraction.

The mission has a seven-minute deadline. Patrol contact reduces health, and
running out of health or time opens the failure screen. The end screen supports
replay and links back to Chapters 1, 2, 3, and the campaign menu.

## Controls

- `W`, `A`, `S`, `D`: move
- `Shift`: sprint
- Mouse or `Q` / `E`: look
- `Space`: secure a fragment or begin extraction
- Pause button: pause or resume
- Sound button: toggle ambience and effects

## Runtime assets

- `../3D/little_saint_james.glb`: island terrain
- `../3D/TacticalSoldier.glb`: patrol model, with a built-in primitive fallback
- `../lara-croft-lara-croft-realistic-3d-model/source/player.glb`: player model,
  with a built-in primitive fallback
- `../Audio/seawaves.wav`: ambient audio
- `../assets/main.png` and `../assets/air-command-flypast.png`: command and
  loading screen images
- `../Images/favicon.png`: browser favicon

These shared assets are copied to the production output by the root
`vite.config.js` asset-copy plugin.

## Build

From the repository root, run `npm run build`. Vite emits Chapter 4 alongside
the campaign menu and Chapters 1 through 3.
