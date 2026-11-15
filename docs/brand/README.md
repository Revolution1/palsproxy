# PalsProxy 品牌

用户于 2026-11-04 再次指定使用 [已确认参考图](approved-logo-reference.png) 的相扣双 P 方案。此决定替代早期以 Network 通用图标作为品牌的实现和截图记录。

- 图形：两个相扣的 P，保持中间白色间隙和两个圆形负空间，不加网络拓扑图标或装饰圆点。
- 导航与登录：透明底黑色双 P，加 PalsProxy 字标，统一由 Brand 组件呈现。字标保持产品字体粗体；参考图的字体没有可用字体源，当前使用站点字体实现，并非原图字体轮廓的逐像素复制。
- 应用图标/favicon：圆角黑底白色双 P；小尺寸仍保持可辨识间隙。
- 颜色：Neutral 黑白，不另设绿色主色。亮色页面使用透明底黑标。
- 文件：apps/web/public/brand/palsproxy-mark.svg、palsproxy-icon.svg 为依据参考图轮廓实现的轻量矢量素材；不在网页加载这张完整参考 PNG。原图仅作为仓库设计依据。
- 统一接入：演示导航、真实桌面/手机导航和登录入口复用同一组件；更换图形时同时复核 favicon。使用固定宽高防止加载位移，图形作为装饰，品牌文字提供可访问名称。

验收须对照用户参考图，而不只是检查演示和真实页面互相一致。

## 完整备用资产包

完整格式、尺寸、黑白/反色及图文组合位于 [assets/brand](../../assets/brand/README.md)，[预览页](../../assets/brand/preview.html) 可直接本地打开。`assets/brand/source/mark.svg` 为几何母版，执行 `pnpm brand:export` 重建全部衍生文件和网页使用的两份 SVG，不直接修改生成副本。字标使用锁定的 Inter ExtraBold 转路径，许可证随包保留；它是当前实现字标，不冒称原始概念图的未知字体。
