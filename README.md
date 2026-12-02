# Kenshi Biome Map Editor

A zero-install browser tool for editing Kenshi's biome map (`biomemap.png`) and weather-region map (`areasmap.tga`), and compiling the matching `blendinfo.dat`, `blendMap.png`, and `RE_Kenshi.json` files automatically.

Exported mods work in both original Kenshi (with RE_Kenshi) and MeitouClient (`https://meitou.kenshi.wiki`).

## Use it online

Open the live editor directly in your browser (no download or installation required):

https://teppum.github.io/kenshi-biome-editor/

New to biome map editing? Open the built-in interactive walkthrough directly:

https://teppum.github.io/kenshi-biome-editor/#guide

Everything runs locally inside your browser - none of your game files are uploaded anywhere. You can also download `index.html` from this repository and double-click it to run completely offline.

## Examples

The four before-and-after pairs below were captured at the exact same world coordinates, camera angle, and 11:00 in-game time in MeitouClient 0.24.3 (`https://meitou.kenshi.wiki`) from a single compiled mod:

![Border Zone painted as Swamp](examples/trial_1_border_zone_to_swamp.png)

![Okran's Pride painted as Gut](examples/trial_2_okrans_pride_to_gut.png)

![Great Desert painted as an Okran's Pride oasis](examples/trial_3_great_desert_to_oasis.png)

![Three-biome smooth border blend](examples/trial_4_three_biome_blend.png)

Original Kenshi 1.0.65 with RE_Kenshi 0.3.5 (The Hub painted as Swamp using the exact files exported by the editor):

![The Hub painted as Swamp in original Kenshi 1.0.65 with RE_Kenshi 0.3.5](examples/trial_5_original_kenshi_rekenshi.png)

## What it does

In Kenshi, foliage spawning and terrain textures depend on three files staying in sync: `biomemap.png` (flat biome colors), `blendinfo.dat` (the binary table and quadtree listing up to five biomes per 2-by-2-zone cell), and `blendMap.png` (per-pixel texture weights for those five slots).

This editor handles all of that in one place:

- Reads your Kenshi install (`gamedata.base`, `Newwworld.mod`, `Dialogue.mod`, `rebirth.mod`, plus any extra `.mod` files you add) so you paint with named biomes instead of raw color codes.
- Shows a faint terrain preview (`distant.png`) and the 32-by-32 cell grid so you know where coastlines and mountains sit and immediately see any cell approaching or exceeding the five-biome limit.
- Includes hard-edged Brush, Flood Fill, Eyedropper, 30-step Undo/Redo, zoom, and pan, plus drag-and-drop import for `biomemap.png` or `areasmap.tga` files painted in Photoshop, Krita, or GIMP.
- Includes a second tab for `areasmap.tga` (weather regions, zone names, and roaming squads).
- Compiles valid `blendinfo.dat`, `blendMap.png` (crisp or 1-pixel smooth border blend), `biomemap.png`, and `RE_Kenshi.json` into a ready-to-extract mod archive (or saves directly to a mod folder in Chrome and Edge).

## Quick start

1. Open the editor and click `Open Kenshi Folder`, then choose your main Kenshi installation folder (the one containing `data`).
2. Paint biomes on the map, or click `Import Map Image` to load a `biomemap.png` you already painted in another program.
3. Make sure the right-hand validation panel shows `Valid` (zero cells over five biomes), or enable `Auto-fix cells over 5 biomes on export`.
4. Enter your mod's folder name and click `Export Mod ZIP` (or `Save Directly to Mod Folder`).
5. Place the exported folder inside `Kenshi/mods/`, create or keep a matching `<ModName>.mod` file inside it, and enable the mod in RE_Kenshi or MeitouClient.

## Companion desktop tool (heightmap and clean-slate map clearing)

If you are also replacing Kenshi's 537 MB terrain heightmap (`fullmap.tif`) or clearing vanilla buildings, towns, roads, road paint, map features, and placed fog volumes into a clean-slate world, use the companion standalone Windows utility:

https://github.com/teppuM/kenshi-world-map-tool

## Building from source

The live page (`index.html`) is built from `core.js` and `template.html` with Node.js:

```
node build.mjs
```

## License

The Unlicense (public domain). See `LICENSE`.
