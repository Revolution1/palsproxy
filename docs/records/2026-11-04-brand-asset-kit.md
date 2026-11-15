# 完整品牌备用资产包

用户要求将整套 Logo 的规格和格式放入项目备用。已整理 `assets/brand/`，包含双 P 几何母版、10 种 SVG 组合（标志、字标、横版、上下组合的黑/白版本，以及深/浅应用图标）、常用尺寸 PNG/无损 WebP、16/32/48 三图层 ICO、Apple 180 与 Android 192/512 图标和 manifest 示例。共 107 个导出文件，另附 README、预览 HTML、文件校验索引、字体许可和母版。

原始概念图保留在 docs/brand，字标采用锁定的 Inter ExtraBold 800 转路径，不依赖访问者或导出机器的字体。原图未附字体文件，因此不宣称字标逐像素一致。全部衍生几何来自同一 SVG 母版；导出只同步站点现用的两份 SVG，其余资源不进入网页部署。

`pnpm brand:export` 使用 sharp、opentype.js、png-to-ico 和 @fontsource/inter；开发依赖及锁文件已更新。固定 Latin 字标通过字体库的字形轮廓和字距 API 导出，避开字体表中无关的复杂上下文替换。无 Python、无运行时字体或在线转换服务。

验证：全部 107 个文件校验值通过；全部 PNG/WebP 宽高与 manifest 一致；ICO 目录确有 3 个尺寸；二次导出完整 manifest 和哈希不变。浏览器实际解码 10 种 SVG 并生成 `/Users/revol/Documents/Codex/2026-10-29/wo/brand-asset-sheet.png`，已查看黑白反色、字标、组合、应用图标及留白。检查和构建日志为 /tmp/palsproxy-brand-pack-check.log、/tmp/palsproxy-brand-pack-build.log。完整回归结果随后记录。

这次交付仅补全品牌素材与维护方式，不关闭 A4 或 A0–A8 的其他未完成事项，不声明 PWA/离线能力已实现。

导出后的公开 SVG 已重新通过品牌浏览器流程：演示/真实、桌面/手机和登录入口均加载成功，尺寸与样式一致。日志 `/tmp/palsproxy-brand-pack-browser.log`。当前资产包约 1.3 MB，仅使用两份 SVG 的站点没有新增整包下载。

最终完整回归 `pnpm test`：370 项通过，0 失败/跳过。日志 `/tmp/palsproxy-brand-pack-tests.log`。检查、构建、导出文件验证和品牌浏览器验证均通过。
