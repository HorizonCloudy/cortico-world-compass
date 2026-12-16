import AppKit
import WebKit

final class CompassPanel: NSPanel {
    override var canBecomeKey: Bool { true }
}

final class Overlay: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, NSWindowDelegate, WKDownloadDelegate {
    let url: URL
    var window: NSWindow?
    var ready = false

    init(url: URL) { self.url = url }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.userContentController.add(self, name: "compass")
        let view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = self
        view.uiDelegate = self
        view.setValue(false, forKey: "drawsBackground")
        let mouse = NSEvent.mouseLocation
        let screen = NSScreen.screens.first { $0.frame.contains(mouse) } ?? NSScreen.main
        let visible = screen?.visibleFrame ?? NSRect(x: 0, y: 0, width: 960, height: 720)
        let width = min(1440, visible.width * 0.97)
        let height = min(1020, visible.height * 0.97)
        let bounds = NSRect(x: visible.midX - width / 2, y: visible.midY - height / 2,
                            width: width, height: height)
        let panel = CompassPanel(contentRect: bounds, styleMask: [.borderless, .nonactivatingPanel],
                            backing: .buffered, defer: false)
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.level = .floating
        panel.hasShadow = true
        panel.isMovableByWindowBackground = true
        panel.collectionBehavior = [.moveToActiveSpace, .fullScreenAuxiliary]
        panel.delegate = self
        panel.contentView = view
        window = panel
        view.load(URLRequest(url: url))
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        exit(EXIT_FAILURE)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        exit(EXIT_FAILURE)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let next = action.request.url else { decisionHandler(.cancel); return }
        // The launch URL carries a session fragment. Blob URLs contain only the origin and UUID.
        if action.shouldPerformDownload,
           let origin = URL(string: "/", relativeTo: url)?.absoluteURL,
           next.absoluteString.hasPrefix("blob:" + origin.absoluteString) {
            decisionHandler(.download)
            return
        }
        if next.scheme == url.scheme && next.host == url.host && next.port == url.port {
            decisionHandler(.allow)
        } else {
            if next.scheme == "https" && action.navigationType == .linkActivated { NSWorkspace.shared.open(next) }
            decisionHandler(.cancel)
        }
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let next = action.request.url, next.scheme == "https", action.navigationType == .linkActivated {
            NSWorkspace.shared.open(next)
        }
        return nil
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame,
              message.frameInfo.securityOrigin.host == url.host,
              message.frameInfo.securityOrigin.port == url.port,
              let command = message.body as? String else { return }
        if command == "ready", !ready {
            ready = true
            NSApp.activate(ignoringOtherApps: true)
            window?.makeKeyAndOrderFront(nil)
            print("READY")
            fflush(stdout)
        } else if command == "close" {
            NSApp.terminate(nil)
        }
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let dialog = NSSavePanel()
        dialog.nameFieldStringValue = URL(fileURLWithPath: suggestedFilename).lastPathComponent
        dialog.directoryURL = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first
        if let window {
            dialog.beginSheetModal(for: window) { result in completionHandler(result == .OK ? dialog.url : nil) }
        } else {
            completionHandler(nil)
        }
    }

    func windowWillClose(_ notification: Notification) { NSApp.terminate(nil) }
}

guard CommandLine.arguments.count == 2,
      let url = URL(string: CommandLine.arguments[1]),
      url.scheme == "http", url.host == "127.0.0.1" else { exit(EXIT_FAILURE) }
let app = NSApplication.shared
let delegate = Overlay(url: url)
app.setActivationPolicy(.accessory)
app.delegate = delegate
app.run()
