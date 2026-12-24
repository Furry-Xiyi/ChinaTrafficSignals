# 惜忆城建1：国标交通信号灯

**Xiyi City 1: Chinese Traffic Signals**

一款面向 Minecraft 基岩版现代城市道路的交通信号灯 Add-on，提供中国式路口信号设施、可配置联动逻辑和模块化安装组件。

A traffic signal add-on for modern urban roads in Minecraft Bedrock Edition, featuring Chinese-style intersection equipment, configurable signal coordination and modular installation components.

## 展示 / Gallery

![惜忆城建1：国标交通信号灯 / Xiyi City 1: Chinese Traffic Signals (1)](docs/catalog/01.png)

<details>
<summary>更多展示 / More gallery views</summary>

![惜忆城建1：国标交通信号灯 / Xiyi City 1: Chinese Traffic Signals (2)](docs/catalog/02.png)

</details>

图鉴由发布包的模型与贴图渲染，展示代表性状态；并非游戏实录。

Catalog images are rendered from the release-pack models and textures; representative states are shown, not in-game screenshots.

## 主要内容 / Features

- **机动车、非机动车、公交、有轨电车及行人信号灯，支持多种灯面与倒计时。**  
  Vehicle, bicycle, bus, tram and pedestrian signals, with multiple signal faces and countdown displays.
- **路口配置器与多种控制柜，用于配置方向、相位及信号联动。**  
  Intersection configuration tools and control cabinets for direction, phase and signal coordination.
- **拼接灯杆、安装支架及道路监控设备，可用于多种路口布局。**  
  Modular poles, mounting hardware and road monitoring equipment for different intersection layouts.
- **主包与便携信号灯扩展分开提供，扩展包依赖主包。**  
  The main add-on and portable signal extension are distributed separately; the extension requires the main pack.

## 安装 / Installation

1. 从 [Releases](../../releases) 下载对应的 .mcaddon 文件。
2. 使用 Minecraft 基岩版打开文件，在世界设置中启用配套行为包和资源包。
3. 兼容的游戏版本、详细更新记录与已知问题以具体 Release 为准。

1. Download the appropriate .mcaddon from [Releases](../../releases).
2. Open it with Minecraft Bedrock Edition, then enable the matching behavior and resource packs in your world settings.
3. Refer to the release notes for supported game versions, changes and known issues.

便携信号灯扩展需要同时启用主包。

Enable the main add-on when using the portable signal extension.

## 源码与开发 / Source and development

- [bp](bp) / [rp](rp)：国际版主包的行为包和资源包。 / Main international behavior and resource packs.
- [extensions/portable](extensions/portable)：便携信号灯扩展源码。 / Portable signal extension source.
- 构建时将各 pack 的内容分别压缩，确保 manifest.json 位于其根目录，再打包为 mcaddon。 / Build each pack with manifest.json at its archive root, then bundle the packs into an mcaddon.

## 许可证与致谢 / License & attribution

原创模组内容采用 **GPL-3.0-only（GNU General Public License v3.0）**，详见 [LICENSE](LICENSE)。第三方素材依原许可使用，不因本仓库的许可而重新授权。

Original add-on content is licensed under **GPL-3.0-only (GNU General Public License v3.0)**; see [LICENSE](LICENSE). Third-party assets retain their original licenses.

第三方素材详情 / Third-party material details: [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt).

本项目是独立创作的 Minecraft Add-on，与 Mojang、Microsoft 无官方隶属关系。

This is an independently created Minecraft add-on, not affiliated with or endorsed by Mojang, Microsoft.
