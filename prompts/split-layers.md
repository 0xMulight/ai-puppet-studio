# AI 拆图层提示词模板（1 张参考图 → 6 张像素锁定分层图）

本套提示词适用于 **Nano Banana 3 / Gemini Image Edit** 或任何支持图生图编辑的视觉模型。  
核心秘诀：**先生成标准 `3:4` 正面 A-Pose 母图，再以母图为参考，严格“像素锁定”拆分 6 张纯白底 (`#FFFFFF`) 图层**。

生成的 6 张图无需手动改尺寸，直接以 `.png` 或 `.jpg` 放进 `raw-assets/`，运行 `npm run process-rig` 即可自动双线性缩放至 `864×1152` 并抠图装配。

---

## Step 0：从任意 1 张 IP 图生成标准正面 A-Pose 母图（`master_front`）

上传用户放在 `input/` 中的 1 张参考图，使用以下 Prompt：

```text
Generate a canonical front-facing 2D rigged puppet master character sheet (3:4 vertical portrait aspect ratio) faithfully based on the character in the reference image.

Strict requirements:
1. Keep the EXACT character design, art style, shading, hair color, outfit, and color palette of the reference IP character (cute stylized 2.5D vinyl-soft chibi proportions with curved glossy horizontal visor/goggles and glowing LED eyes, smooth minimalist face).
2. Pose & Framing (critical for layer splitting):
   - Symmetrical straight-on front-facing waist-up neutral standing pose (head centered horizontally, facing straight forward, generous pure white margin around hair and shoulders).
   - Relaxed A-pose: both arms hanging naturally slightly away from the torso so the sleeves do NOT overlap the jacket torso.
   - Remove any props, held items, background text, or floating doodles — show ONLY the clean character.
3. Background & Lighting:
   - Completely flat, uniform pure solid white (#FFFFFF) background with ZERO floor shadows, ZERO cast shadows, and ZERO gradients.
```

---

## Step 1 ~ Step 6：基于 `master_front` 像素锁定拆出 6 张图层

> 以下 6 条 Prompt 全部以 **Step 0 生成的 `master_front`** 为唯一参考图（建议并行生成），保存对应文件名到 `raw-assets/`：

### 1. `raw-assets/layer_head_base.png`（或 `.jpg`）— 光头脸部、双耳与颈部
```text
Pixel-locked 2D puppet layer isolation edit of this exact master image.
TASK: Isolate ONLY the clean hairless/bald chibi head, both ears, extended neck, and inner shirt collar.
STRICT RULES:
- Keep the EXACT 3:4 aspect ratio, camera framing, scale, and pixel position of the head, ears, and neck.
- COMPLETELY REMOVE all hair (front bangs, side locks, back hair, ahoge), COMPLETELY REMOVE the visor/eyes, and COMPLETELY REMOVE the outer jacket and arms.
- Inpaint the revealed forehead and top of the head smoothly with matching clean skin shading (no shadows from bangs or visor).
- Keep both ears in their exact positions and extend the neck slightly downward into the inner crew-neck collar.
- Pure flat uniform solid white (#FFFFFF) background everywhere else with zero shadows.
```

### 2. `raw-assets/layer_front_hair.png`（或 `.jpg`）— 前刘海、顶发、呆毛与左右鬓角
```text
Pixel-locked 2D puppet layer isolation edit of this exact master image.
TASK: Isolate ONLY the front hair layer (top crown hair, top ahoge strand, front bangs, and left/right side framing locks).
STRICT RULES:
- Keep the EXACT 3:4 aspect ratio, framing, scale, and pixel position of the hair.
- COMPLETELY REMOVE the face, ears, visor, eyes, neck, jacket, arms, and behind-the-neck back hair.
- Leave pure white (#FFFFFF) in the open face/visor cutout area underneath the bangs.
- Match the exact hair shading, highlights, and crisp strand silhouettes from the reference.
- Pure flat uniform solid white (#FFFFFF) background everywhere else.
```

### 3. `raw-assets/layer_back_hair.png`（或 `.jpg`）— 连续完整后发层
```text
Pixel-locked 2D puppet layer isolation edit of this exact master image.
TASK: Isolate ONLY the continuous BACK HAIR layer that sits behind the head, ears, and neck.
STRICT RULES:
- Keep the EXACT 3:4 aspect ratio, framing, scale, and pixel position of the outer hair silhouette.
- COMPLETELY REMOVE the face, ears, visor, front bangs, neck, jacket, and arms.
- Fill the entire back-hair volume continuously behind where the head and neck sit with matching deeper back-hair shading, preserving outer fluffy spikes and lower nape tufts.
- Pure flat uniform solid white (#FFFFFF) background everywhere else.
```

### 4. `raw-assets/layer_visor.png`（或 `.jpg`）— 无眼空白护目镜
```text
Pixel-locked 2D puppet layer isolation edit of this exact master image.
TASK: Isolate ONLY the sleek curved glossy horizontal visor/goggles (with NO glowing LED eyes inside).
STRICT RULES:
- Keep the EXACT 3:4 aspect ratio, framing, scale, and pixel position of the visor.
- COMPLETELY REMOVE the hair, face, ears, neck, jacket, arms, AND REMOVE the glowing eyes inside the visor.
- Inpaint the visor surface cleanly as a blank curved glossy dark visor (keeping subtle edge glass highlights) and fill in the top edge smoothly where bangs previously overlapped it.
- Pure flat uniform solid white (#FFFFFF) background everywhere else.
```

### 5. `raw-assets/layer_torso_only.png`（或 `.jpg`）— 独立无袖外套躯干
```text
Pixel-locked 2D puppet layer isolation edit of this exact master image.
TASK: Isolate ONLY the sleeveless jacket/hoodie torso (with collar, zipper, and pockets) and REMOVE both sleeves and hands.
STRICT RULES:
- Keep the EXACT 3:4 aspect ratio, framing, scale, and pixel position of the jacket torso.
- COMPLETELY REMOVE the head, hair, visor, neck, AND COMPLETELY REMOVE both left and right sleeves and hands!
- Cleanly close the left and right shoulder armhole edges as a neat sleeveless vest silhouette, preserving the open white collar cavity and metallic zipper pull.
- Pure flat uniform solid white (#FFFFFF) background everywhere else with zero shadows.
```

### 6. `raw-assets/layer_arms_only.png`（或 `.jpg`）— 独立球形肩关节双臂与双手
```text
Pixel-locked 2D puppet layer isolation edit of this exact master image.
TASK: Isolate ONLY both A-pose sleeves, cuffs, and chibi hands, with the entire center torso REMOVED.
STRICT RULES:
- Keep the EXACT 3:4 aspect ratio, framing, scale, and pixel position of both arms and hands.
- COMPLETELY REMOVE the head, hair, visor, neck, AND COMPLETELY REMOVE the entire center jacket torso, collar, zipper, pockets, and bottom hem!
- Smoothly round off the top inner shoulder ends of both sleeves into clean spherical shoulder caps so the arms can rotate independently behind the jacket torso without leaving seams or gaps.
- Pure flat uniform solid white (#FFFFFF) background everywhere else with zero shadows.
```

---

## 完成拆件后

1. 把 6 张图放进 `raw-assets/`（文件名对应 `character.config.json`）。
2. 按你的角色配色调整 `character.config.json`（裤子、潮鞋、护目镜眼位、是否保留皇冠/耳钉、浅色衣服设 `defringeDarkJacket: false`）。
3. 运行：
   ```bash
   npm run process-rig
   npm run dev
   ```
