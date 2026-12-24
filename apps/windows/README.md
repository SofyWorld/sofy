# Windows 版

Tauri 2 包一层网页版：界面就是 `apps/web` 构建出来的 `dist`，装进安装包里，不连远程网址。系统自带的 WebView2 来画，自己发的安装包两三 MB。

壳里只做系统层面的事（`src-tauri/src/main.rs` 一个文件）：

- 只开一个：再双击图标、点系统通知，叫出开着的那个。
- 记住窗口大小、位置、是否最大化（默认 1180×820，最小 860×600，和 Mac 主窗口一样）。
- 关窗口收进任务栏右下角的托盘，消息照样弹通知；托盘左键打开，右键菜单「打开 Sofy / 退出」，跟着系统语言（六种，别的用英文）。
- Ctrl+Alt+空格（Mac 是 ⌥空格，Windows 的 Alt+空格是窗口菜单）：叫出窗口，光标放进输入框。网页那边在 `apps/web/src/ui/native/windows.ts`。
- 通知：`tauri-plugin-notification` 把网页的 `window.Notification` 换成 Windows 系统通知，网页代码不用分支；Windows 版不注册 Service Worker（WebView2 里从它弹不出来）。
- 网页里 `window.open` 的网址交给系统浏览器。

网页里的窗口来源是 `http://tauri.localhost`，后端的跨域白名单（`apps/api/src/cors.ts`）已经有了。

## 打包

云端（Linux 交叉编译，只出 NSIS 安装包，没签名）：

```sh
# 一次性：rustup target add x86_64-pc-windows-msvc；cargo install cargo-xwin；apt install nsis lld llvm clang
pnpm --filter @sofy/windows build:cloud
```

第一次会下载微软的 Windows SDK 头文件和库（cargo-xwin 自动下，存在 `~/.cache/cargo-xwin`）。出来的安装包在
`src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/Sofy_<版本>_x64-setup.exe`。

在 Windows 上（装好 Rust 和 pnpm）：`pnpm --filter @sofy/windows build`；开发时 `pnpm --filter @sofy/windows dev`，连本机的 vite（`127.0.0.1:5173`）。

两种打包都会先跑 `vite build` 构建网页。版本号在 `src-tauri/tauri.conf.json`。

## 图标

`icon-source.png` 是 iPhone 的图标切了圆角，改了图标重跑 `pnpm --filter @sofy/windows icons`，再删掉 Windows 用不上的（只留 `32x32.png`、`128x128.png`、`128x128@2x.png`、`icon.ico`、`icon.png`）。

## 还没做

自动更新（要签名密钥）、开机启动、代码签名（没签名的安装包 SmartScreen 会拦一下，点「仍要运行」）、微软商店。
