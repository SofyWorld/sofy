// Windows 版 Sofy：界面就是网页版（apps/web 的 dist），这里只管系统层面的事：
// 只开一个、记住窗口大小位置、关窗口收进托盘、Ctrl+Alt+空格随手交给 Sofy、系统通知。
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_window_state::StateFlags;

/// Mac 上是 ⌥空格；Windows 的 Alt+空格是窗口的系统菜单，所以用 Ctrl+Alt+空格（Mac 那边被占时退的也是这一组）。
fn quick_capture_shortcut() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::Space)
}

fn main() {
    tauri::Builder::default()
        // 第二次打开 Sofy（双击图标、点系统通知）不再开一个，把开着的那个叫到前面。要排在最前面。
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show(app)))
        // 记住大小、位置、是否最大化；不记「看不看得见」，不然收在托盘里退出的，下次打开窗口出不来。
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::all().difference(StateFlags::VISIBLE))
                .build(),
        )
        // 网页里的 Notification 由这个插件接到 Windows 的系统通知上（它替换了 window.Notification），网页照常用。
        .plugin(tauri_plugin_notification::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        quick_capture(app);
                    }
                })
                .build(),
        )
        .setup(|app| {
            let config = app.config().app.windows.first().cloned().expect("tauri.conf.json 里少了主窗口");
            let window = WebviewWindowBuilder::from_config(app.handle(), &config)?
                // 网页里 window.open 的网址（隐私政策、卡片上的「去看看」）交给系统浏览器；blob: 这类（新标签页里看 PDF）照常开个小窗。
                .on_new_window(|url, _features| {
                    if matches!(url.scheme(), "http" | "https" | "mailto") {
                        open_external(url.as_str());
                        NewWindowResponse::Deny
                    } else {
                        NewWindowResponse::Allow
                    }
                })
                .build()?;
            window.show()?;
            window.set_focus()?;
            tray(app.handle())?;
            // 被别的软件占了就算了，Sofy 照常用，只是没有这个快捷键。
            if let Err(error) = app.global_shortcut().register(quick_capture_shortcut()) {
                eprintln!("Ctrl+Alt+Space is taken: {error}");
            }
            Ok(())
        })
        // 关窗口只是收进托盘，Sofy 还在，消息照样弹通知；真退出走托盘菜单。
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .run(tauri::generate_context!())
        .expect("Sofy failed to start");
}

fn show(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// 叫出窗口，让网页把光标放进输入框（apps/web/src/ui/native/windows.ts 听这个事件）。
fn quick_capture(app: &AppHandle) {
    show(app);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.eval("window.dispatchEvent(new Event('sofy:quick-capture'))");
    }
}

fn tray(app: &AppHandle) -> tauri::Result<()> {
    let (open_label, quit_label) = tray_labels();
    let open = MenuItem::with_id(app, "open", open_label, true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", quit_label, true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;
    let mut builder = TrayIconBuilder::with_id("sofy")
        .tooltip("Sofy")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show(app),
            "quit" => app.exit(0),
            _ => {}
        })
        // 左键点托盘图标直接打开，右键出菜单。
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

/// 托盘菜单跟着系统语言，六种语言和网页一样，别的语言用英文。
fn tray_labels() -> (&'static str, &'static str) {
    let locale = sys_locale::get_locale().unwrap_or_default().to_lowercase();
    let traditional = ["hant", "-tw", "-hk", "-mo"].iter().any(|mark| locale.contains(mark));
    match locale.split(['-', '_']).next().unwrap_or("") {
        "zh" if traditional => ("打開 Sofy", "結束"),
        "zh" => ("打开 Sofy", "退出"),
        "ja" => ("Sofy を開く", "終了"),
        "ko" => ("Sofy 열기", "종료"),
        "es" => ("Abrir Sofy", "Salir"),
        _ => ("Open Sofy", "Quit"),
    }
}

fn open_external(url: &str) {
    #[cfg(windows)]
    let result = std::process::Command::new("rundll32").args(["url.dll,FileProtocolHandler", url]).spawn();
    #[cfg(target_os = "macos")]
    let result = std::process::Command::new("open").arg(url).spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let result = std::process::Command::new("xdg-open").arg(url).spawn();
    if let Err(error) = result {
        eprintln!("could not open {url}: {error}");
    }
}
