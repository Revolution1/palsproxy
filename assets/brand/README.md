# PalsProxy 品牌资产包

以用户确认的 [原始参考图](../../docs/brand/approved-logo-reference.png) 为依据，使用相扣双 P 和黑白 Neutral。双击 `preview.html` 可本地查看整套组合；`manifest.json` 列出每个文件的尺寸、格式、字节数和 SHA-256。

## 目录和选择

| 目录 / 文件 | 用途 |
| --- | --- |
| `source/mark.svg` | 双 P 几何母版；修改图形只改这里，再统一导出 |
| `svg/mark-{black,white}.svg` | 透明底独立标志，适合头像、角标和小空间 |
| `svg/wordmark-{black,white}.svg` | PalsProxy 独立字标，已转路径，不依赖访问者字体 |
| `svg/lockup-horizontal-{black,white}.svg` | 横版图文组合，适合导航、网站和横向宣传材料 |
| `svg/lockup-stacked-{black,white}.svg` | 上下组合，适合方形宣传区域 |
| `svg/app-icon-{dark,light}.svg` | 圆角应用图标，黑底白标 / 白底黑标 |
| `png/` | 带透明通道的通用位图；大尺寸适合文档与设计工具 |
| `webp/` | 256 及以上尺寸的无损压缩版本，适合网页与社交素材 |
| `favicon/` | SVG、16/32/48 多尺寸 ICO、180 Apple、192/512 Android 和 manifest 示例 |
| `licenses/Inter-OFL.txt` | 字标所用开源字体许可证 |

PNG：独立标志按 32/64/128/256/512/1024 的方形画布居中；应用图标另提供 16/24/48/180/192。横版与字标按宽 256/512/1024/2048 等比导出；上下组合按宽 256/512/1024。实际宽高以 manifest 为准。不要把非方形组合拉伸成方形。

白色透明素材在白底查看器里可能不可见，请在深色背景中使用。Apple/Android 图标填满背景，避免平台为透明角落补上不一致的颜色；manifest 声明 purpose:any，不将未经安全区校准的图标标成 maskable。

## 导出与维护

在项目根目录安装锁定依赖后执行：

```sh
pnpm brand:export
```

使用 sharp、opentype.js、png-to-ico 和锁定的 @fontsource/inter 导出，无需 Python 或系统字体。母版为图形唯一来源，字标按 Inter ExtraBold 800 转路径；不随系统字体变化。Inter 是项目的字标实现字体，原始参考图没有附字体文件，**不声称字标与概念图逐像素一致**。

脚本生成的文件可直接提交或打包交付。修改生成文件会在下次导出时被覆盖。导出同步网页当前使用的两份 SVG 到 `apps/web/public/brand/`；其余备用资源留在本目录，不增加每次站点构建的部署文件。当前网页文字字标仍遵循共享 Brand 组件，不因生成备用横版图而改变页面布局。

favicon 的 site.webmanifest 是可选部署示例，路径相对于它所在目录；它本身不代表 PWA/离线支持已接入。部署前按实际站点路径核对。素材为 sRGB，SVG 可无限缩放；印刷需要的 CMYK/出血由印刷流程处理，不能把普通 RGB PNG 当作印刷色彩校样。

## 使用约束

保持原比例和两个 P 之间的负空间；不替换为 Network 通用图标，不增加绿色主色。图形四周至少留出标志宽度的 1/8；横版组合的内置间距不替代外部留白。网站使用 SVG 优先，PNG 用于不支持 SVG 的工具。原始大图仅作设计依据，不作为页面 Logo 下载。
