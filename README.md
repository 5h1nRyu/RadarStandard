# RadarStandard Studio v2

Windows 和 Linux x64 免安装雷达图动画编辑器。保留经典玻璃、NASA 朋克、v1 作品文件夹和 VideoMaker 逐帧协议。工程和素材都在本地处理。

[桌面版使用指南](docs/desktop.md) · [网页兼容模式](docs/web-v1.md) · [v1 数据格式](docs/work-format.md)

### 制作流程

1. 新建工程，导出 Excel 样表并填入选手数据，或直接粘贴含表头的表格。
2. 按选手姓名、队伍和赛事阶段匹配素材。
3. 设置雷达指标、刻度、均值和优劣方向。
4. 编排选手顺序、换队入场、片头说明和片尾。
5. 在 1920×1080 画布调整组件，切换主题并预览。
6. 保存 .radar 工程或 .radartpl 模板，导出 1080p / 4K MP4 或 PNG。

内置示例使用 40 位选手、8 维数据、3 页自动说明，时长 210.5 秒。图片是占位素材。

### 开发与构建

使用 Node.js 22.18+ 或 24 LTS。执行 npm ci 安装开发依赖。npm run dev 后访问 /?studio 可调试编辑器，桌面文件管理和离线导出需要 Electron。普通网页路径仍提供原有 v1 编辑器，支持 ?work=example。

在 Debian / Ubuntu x64 上安装 Python 3、curl、zip、tar、gzip、common-licenses（由 base-files 提供），运行以下命令生成两种免安装包。

~~~sh
npm ci
npm test
npm run portable
~~~

scripts/package.py 下载校验固定版本 Electron 和 FFmpeg，缓存到 work/downloads。产物位于 release，包含 Windows ZIP 与 Linux tar.gz，均不需要安装向导。程序不自动登记文件关联。不要单独复制可执行文件。

### 验证

~~~sh
npm run format:check
npm run build
npx playwright-core install chromium
npm run test:browser
ELECTRON_PATH="$PWD/release/RadarStandard-Linux-x64/RadarStandard" PACKAGED=1 node tests/desktop.mjs
~~~

在有图形桌面的普通用户会话运行桌面测试。测试使用临时用户目录，模拟本地文件对话框，实际读写工程、模板、Excel、PNG 和 MP4。浏览器测试可用 CHROMIUM_PATH 指定浏览器。

### 代码入口

- src/studio/model.ts 管理表格转换、指标刻度、分组入场，并生成兼容 v1 的播放记录。
- src/studio/files.ts 读写工程包、模板和表格。src/studio/ui.ts 管理六个工作页面。
- src/app、src/components、src/themes 提供预览和成片共享的渲染器。
- desktop/main.cjs 负责本地资源协议、窗口和文件读写。preload.cjs 限定桌面接口。
- desktop/output.cjs 在独立离屏窗口按绝对时间取帧，通过管道送入 FFmpeg。内置两套主题可以直接定位到指定时间。新增依赖前序帧的主题时，需为桌面片段和单帧输出实现预推进。网页端的顺序协议保持不变。
