# AGENTS.md — AI Agent One-Click Character Pipeline

When a user drops a single reference character image into `input/` and asks you to generate their own animated 2D puppet ("把 input/ 里的角色做成同款可动小人"), follow this exact workflow:

## 1. Inspect the Reference Image
- Find the user's image in `input/`.
- Identify its main palette: hair color, outfit color (dark vs light/white), whether it has a curved cyber-visor, gold earring, or floating crown, and matching streetwear pants/sneakers colors.

## 2. Generate the 6 Pixel-Locked Layer Sheets
- Follow `prompts/split-layers.md` verbatim using your image generation / editing tool (Nano Banana 3 / Gemini Image Edit):
  1. Generate canonical `3:4` front A-pose `master_front` on solid pure white `#FFFFFF`.
  2. From `master_front`, generate the 6 pixel-locked isolated layers into `raw-assets/` (`.png` or `.jpg`, any resolution — `scripts/process_rig.mjs` auto-resizes to canonical `864×1152`):
     - `raw-assets/layer_head_base.(png|jpg)`
     - `raw-assets/layer_front_hair.(png|jpg)`
     - `raw-assets/layer_back_hair.(png|jpg)`
     - `raw-assets/layer_visor.(png|jpg)`
     - `raw-assets/layer_torso_only.(png|jpg)`
     - `raw-assets/layer_arms_only.(png|jpg)`

## 3. Update `character.config.json`
- Set `name` to the user's IP name.
- Set `features.defringeDarkJacket`: `true` for dark jackets/hoodies, `false` for white/light/pastel outfits.
- Set `features.extractGoldEarring` & `features.crownDoodle` to match the character.
- Tune `colors` (`pantsBase`, `shoeUpper`, `shoeTongue`, `shoeSoleAccent`, `crownStroke`) to harmonize with the character's palette.
- If the visor sits higher/lower than default, measure `layer_visor` center on the `864×1152` grid and update `visorEyes` (`rightX`, `leftX`, `y`).

## 4. Build Rig & Verify
```bash
npm install
npm run process-rig
npm run build
npm run dev
```
- Inspect `./preview-out/rig_fullbody_sanity.png` to verify zero white matte halos, crisp alignment, and balanced proportions.
- Open `http://127.0.0.1:5173/` and verify 0 console errors, cursor tracking (`±35°` yaw), wave motion, AE puppet pins, and dynamic spatial scenes.
