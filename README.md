# AI Puppet Studio · 1 张图打造你的类 Live2D 风格 2D 可动 IP 工作台

<p align="center">
  <a href="https://0xmulight.github.io/ai-puppet-studio/"><strong>🚀 在线试玩 Demo（无需安装，浏览器直接打开玩）</strong></a>
  &nbsp;·&nbsp;
  <a href="prompts/split-layers.md">🧩 拆件提示词</a>
  &nbsp;·&nbsp;
  <a href="AGENTS.md">🤖 AI Agent 一键复刻清单</a>
</p>

![AI Puppet Studio 6 套动态空间背景预览](docs/preview-scenes.png)

> 上传 1 张 IP 形象参考图 → AI 像素锁定拆图层 → 纯 WebGL2 网格蒙皮 + Verlet 头发物理 + 6 套 60FPS 动态空间背景，零商业 SDK 授权费，直接在浏览器里驱动、录屏、导出贴纸与直播推流。

*(注：本项目为纯自研 WebGL2 2D 骨骼/网格变形工作台，呈“类 Live2D 风格”，并非 Live2D Inc. 官方软件，也不依赖 Cubism SDK。)*

---

## 核心特性

- **开箱即用 Demo**：仓库内置完整 **28 部件紫发赛博护目镜 IP 示例**，拉下来 `npm install && npm run dev` 即可体验。
- **1 张图复刻你的专属 IP**：附带完整 Nano Banana 3 / Gemini 拆件提示词（[`prompts/split-layers.md`](prompts/split-layers.md)）、配置化装配脚本（[`character.config.json`](character.config.json)）与 AI Agent 自动化清单（[`AGENTS.md`](AGENTS.md)），支持任意分辨率 `.jpg` / `.png` 自动缩放与自适应去白边。
- **6 套 60FPS 3D 视差动态空间背景**：
  - `星空 (Starry Sky)`：多层视差星团、体积星云与流星
  - `都市 (Cyber City)`：三景深赛博霓虹天际线与穿梭车流光轨
  - `科技 (Holo Tech)`：无限透视 3D 赛博网格与全息旋转光环
  - `太空 (Deep Space)`：光环气态巨行星、深空星云与漂浮冰晶
  - `空间站 (Space Station)`：全景舷窗骨架、弧形行星大气晨昏线与轨道环
  - `穿梭 (Hyperspace)`：3D 纵深星光跃迁隧道与能量冲击波
  - 另内置 `深空 / 浅色 / 网格 / OBS 绿幕` 4 种实用棚拍背景。
- **类 Live2D 丝滑驱动与物理**：
  - 同心 3D 椭球头颈与护目镜投影（`±35°` 转头 / `±25°` 躯干扭动，0 穿帮、护目镜紧贴脸颊）
  - 独立双臂肩肘双关节骨骼轴向屈肘 + 外套锁骨联动耸肩
  - Verlet 柔性物理链（前刘海、左右鬓角、后发、头顶呆毛、拉链头、悬浮皇冠）
  - **AE 风格自由图钉**：左键点角色任意部位即扎钉、悬停滚轮调影响半径、右键拔钉、一键开关松手回弹与防穿帮跨层联动
  - **真实麦克风语音驱动**：说话实时驱动护目镜 LED 频谱声波与头部律动
- **一键导出与直播**：
  - 透明背景 PNG 贴纸导出
  - 带动态空间背景的高清海报 PNG 导出
  - **60 秒 60FPS MP4 动态短视频录制**（优先原生 H.264 MP4，同步合成动态空间背景；不支持原生 MP4 的浏览器自动回退 WebM；录制中可随时再次点击提前结束导出）
  - 按 `H` 或访问 `http://127.0.0.1:5173/?clean=1` 进入纯净无 UI 模式，直接作为 OBS 浏览器源推流。

---

## 快速体验内置 Demo

环境要求：Node.js `>= 18`

```bash
git clone https://github.com/0xMulight/ai-puppet-studio.git
cd ai-puppet-studio
npm install
npm run dev
```

打开浏览器访问 `http://127.0.0.1:5173/` 即可体验。

---

## 用你自己的 1 张图生成同款可动小人

### 方式一：AI Agent 全自动（最省事）
1. 把你的 1 张 IP 角色图放进 `input/` 目录；
2. 用支持生图工具的 AI 编程助手（如 Antigravity / Claude Code / Cursor）打开本仓库，直接告诉它：
   > “按 `AGENTS.md` 和 `prompts/split-layers.md`，把 `input/` 里的角色做成同款可动小人。”
3. AI 会自动完成母图规范化、6 层像素锁定拆件、更新 `character.config.json` 并运行 `npm run process-rig`。

### 方式二：手动 Nano Banana / Gemini 拆件
1. 打开 [`prompts/split-layers.md`](prompts/split-layers.md)，先用 Step 0 把你的参考图生成标准 `3:4` 正面 A-Pose 纯白底母图；
2. 以母图为参考，按 Step 1 ~ Step 6 拆出 6 张纯白底图，保存到 `raw-assets/`（`.png` 或 `.jpg` 均可，任意分辨率都会自动缩放到 `864×1152`）：
   - `raw-assets/layer_head_base.png`
   - `raw-assets/layer_front_hair.png`
   - `raw-assets/layer_back_hair.png`
   - `raw-assets/layer_visor.png`
   - `raw-assets/layer_torso_only.png`
   - `raw-assets/layer_arms_only.png`
3. 编辑根目录的 [`character.config.json`](character.config.json)：
   - 改 `name` 为你的 IP 名称；
   - 如果穿**浅色/白色外套**，把 `features.defringeDarkJacket` 设为 `false`；
   - 按角色调整 `features.extractGoldEarring`、`features.crownDoodle` 和 `colors`（裤子/潮鞋配色）。
4. 运行拆件装配并启动预览：
   ```bash
   npm run process-rig
   npm run dev
   ```
   装配脚本会自动在 `preview-out/rig_fullbody_sanity.png` 生成一张暗底合图供你检查抠图边缘。

---

## 适用边界说明

- **角度范围**：单正面原画拆件与业界常规 Live2D 模型一致，最佳表现在 **±35° 左右转头、±25° 身体扭动**；不包含 360° 背面旋转（单正面图强行拉伸侧面/背面必然穿帮，如需真 360° 建议使用 VRM / Three.js 3D 建模）。
- **脸部模板**：当前表情系统针对“护目镜 + 发光 LED 眼”潮玩/赛博 IP 设计；如果你要改普通二次元睁眼/张嘴角色，可在 `scripts/process_rig.mjs` 中替换护目镜与眼部图层逻辑。

---

## 开源协议与素材声明

- **代码部分**：采用 [MIT License](LICENSE) 开源，欢迎自由二创、部署与商用。
- **内置 Demo 角色素材**：`public/model/parts/` 中的紫发赛博护目镜示例立绘**仅供演示与学习使用，未经授权禁止商用或冒用品牌**；你用自己的原画生成的角色归你本人所有。
