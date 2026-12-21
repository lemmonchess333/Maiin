import Capacitor
import UIKit

/// Registers the app-owned native bridges before the web view starts loading
/// and mirrors UIKit keyboard frame overlap into `--keyboard-inset` +
/// `tropos:keyboardinset` so sheets, dialogs, and pinned inputs stay clear of
/// the iOS soft keyboard (WKWebView does not resize `visualViewport`).
/// Capacitor's package scanner only discovers package plugins, not classes in
/// the application target.
@objc(TroposBridgeViewController)
final class TroposBridgeViewController: CAPBridgeViewController {
    private var lastKeyboardInsetPx: Int = -1

    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(WatchRunPlugin())
        bridge?.registerPluginInstance(HeartRateSensorPlugin())
        bridge?.registerPluginInstance(MotionActivityPlugin())
        bridge?.registerPluginInstance(HomeWidgetsPlugin())
        bridge?.registerPluginInstance(AccessibilityPrefsPlugin())
        bridge?.registerPluginInstance(TroposHapticsPlugin())
        bridge?.registerPluginInstance(TroposBarcodeScannerPlugin())
        bridge?.registerPluginInstance(TroposRunAudioPlugin())
        bridge?.registerPluginInstance(TroposTabBarPlugin())

        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleKeyboardWillChangeFrame(_:)),
            name: UIResponder.keyboardWillChangeFrameNotification,
            object: nil
        )
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleKeyboardWillHide(_:)),
            name: UIResponder.keyboardWillHideNotification,
            object: nil
        )
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    @objc private func handleKeyboardWillChangeFrame(_ notification: Notification) {
        guard
            let webView = bridge?.webView,
            let endFrame = notification.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect
        else {
            return
        }
        let localFrame = webView.convert(endFrame, from: nil)
        let overlap = max(0, Int(round(webView.bounds.maxY - localFrame.minY)))
        publishKeyboardInset(overlap)
    }

    @objc private func handleKeyboardWillHide(_ notification: Notification) {
        publishKeyboardInset(0)
    }

    private func publishKeyboardInset(_ heightPx: Int) {
        guard heightPx != lastKeyboardInsetPx else { return }
        lastKeyboardInsetPx = heightPx
        DispatchQueue.main.async { [weak self] in
            guard let webView = self?.bridge?.webView else { return }
            let js =
                "document.documentElement.style.setProperty('--keyboard-inset','\(heightPx)px');" +
                "window.dispatchEvent(new CustomEvent('tropos:keyboardinset',{detail:{height:\(heightPx)}}));"
            webView.evaluateJavaScript(js, completionHandler: nil)
        }
    }
}
