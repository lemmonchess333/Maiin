import Capacitor
import UIKit

/// The iPhone's own tab bar, drawn by UIKit over the web view in place of
/// the web's (`src/components/BottomNavigation.tsx`), so the five tabs look
/// and behave as every other iPhone app's do: the system's glass and
/// selection, the long-press label at large text sizes, and VoiceOver's
/// "Tab, 1 of 5".
///
/// The web keeps every decision. `src/lib/nativeTabBar.ts` sends the tabs
/// once (`configure`) and the state on every change (`setState`: shown or
/// not, which tab is open, which carry a dot), and a tap comes back as a
/// `tabTap` event with the tab's address for the web to open. The bar's
/// height above the home indicator goes back as `sizeChange`, so pages
/// leave room for it as they did for the web's bar.
///
/// The icons are the web bar's own, drawn into the asset catalog by
/// `scripts/ios/tab-icons.ts`. `configure` answers with an error when it
/// cannot draw the bar, and the web then keeps its own.
/// Registered by `TroposBridgeViewController`.
@objc(TroposTabBarPlugin)
final class TroposTabBarPlugin: CAPPlugin, CAPBridgedPlugin, UITabBarDelegate {
    let identifier = "TroposTabBarPlugin"
    let jsName = "TroposTabBar"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "configure", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setState", returnType: CAPPluginReturnPromise)
    ]

    private struct Tab {
        let id: String
        let item: UITabBarItem
    }

    /// A tab bar that says when it has been laid out, which is when its
    /// height (the home indicator's included) is known.
    private final class MeasuredTabBar: UITabBar {
        var onLayout: (() -> Void)?

        override func layoutSubviews() {
            super.layoutSubviews()
            onLayout?()
        }
    }

    // Touched on the main queue only.
    private var tabBar: MeasuredTabBar?
    private var tabs: [Tab] = []
    private var shown = false
    private var lastSize = -1

    @objc func configure(_ call: CAPPluginCall) {
        guard let specs = call.getArray("tabs", JSObject.self), !specs.isEmpty else {
            call.reject("No tabs to show")
            return
        }
        DispatchQueue.main.async {
            guard let host = self.bridge?.viewController?.view else {
                call.reject("No view to show the tab bar on")
                return
            }
            var built: [Tab] = []
            for (index, spec) in specs.enumerated() {
                guard
                    let id = spec["id"] as? String,
                    let label = spec["label"] as? String,
                    let icon = spec["icon"] as? String,
                    let image = UIImage(named: icon),
                    let selectedImage = UIImage(named: "\(icon)Filled")
                else {
                    call.reject("Tab \(index) has no icon in the app")
                    return
                }
                let item = UITabBarItem(
                    title: label,
                    image: image.withRenderingMode(.alwaysTemplate),
                    selectedImage: selectedImage.withRenderingMode(.alwaysTemplate)
                )
                item.tag = index
                // New activity is news, not an alarm: the label colour,
                // as the web's dot is (`bg-primary`), not the system red.
                item.badgeColor = .label
                built.append(Tab(id: id, item: item))
            }

            let bar = self.tabBar ?? self.makeBar(on: host)
            self.tabs = built
            bar.setItems(built.map(\.item), animated: false)
            host.layoutIfNeeded()
            // A page that loaded again has lost the size it was sent, and
            // shows the bar again when it has a screen with tabs.
            self.lastSize = -1
            self.show(false, animated: false)
            call.resolve(["size": self.measure()])
        }
    }

    @objc func setState(_ call: CAPPluginCall) {
        let visible = call.getBool("visible") ?? false
        let selected = call.getString("selected")
        let dots = call.getObject("dots") ?? [:]
        let dark = call.getBool("dark")
        let animated = call.getBool("animated") ?? true
        DispatchQueue.main.async {
            guard let bar = self.tabBar else {
                call.reject("The tab bar is not set up")
                return
            }
            if let dark {
                bar.overrideUserInterfaceStyle = dark ? .dark : .light
            }
            bar.selectedItem = self.tabs.first { $0.id == selected }?.item
            for tab in self.tabs {
                // The web words the tab for VoiceOver while its dot shows
                // ("Social, new activity"); the dot itself has no text.
                let spoken = dots[tab.id] as? String
                tab.item.badgeValue = spoken == nil ? nil : ""
                tab.item.accessibilityLabel = spoken
            }
            self.show(visible, animated: animated)
            call.resolve()
        }
    }

    // MARK: - UITabBarDelegate

    func tabBar(_ tabBar: UITabBar, didSelect item: UITabBarItem) {
        guard let tab = tabs.first(where: { $0.item === item }) else { return }
        notifyListeners("tabTap", data: ["id": tab.id])
    }

    // MARK: - The bar

    private func makeBar(on host: UIView) -> MeasuredTabBar {
        let bar = MeasuredTabBar()
        bar.delegate = self
        bar.tintColor = .label
        bar.isHidden = true
        bar.alpha = 0
        bar.isUserInteractionEnabled = false
        bar.translatesAutoresizingMaskIntoConstraints = false
        bar.onLayout = { [weak self] in self?.publishSize() }
        // The host is the web view itself; the bar goes over its page. A
        // tab bar pinned to the screen's foot grows to take in the home
        // indicator, as the system's own does.
        host.addSubview(bar)
        NSLayoutConstraint.activate([
            bar.leadingAnchor.constraint(equalTo: host.leadingAnchor),
            bar.trailingAnchor.constraint(equalTo: host.trailingAnchor),
            bar.bottomAnchor.constraint(equalTo: host.bottomAnchor)
        ])
        if #available(iOS 26.0, *), let scrollView = bridge?.webView?.scrollView {
            // The page under the bar fades into it as it scrolls, as it
            // does under a tab bar controller's bar.
            let edge = UIScrollEdgeElementContainerInteraction()
            edge.scrollView = scrollView
            edge.edge = .bottom
            bar.addInteraction(edge)
        }
        tabBar = bar
        return bar
    }

    /// The bar's height above the home indicator, in points: what the web
    /// bar's `--tab-bar-size` measured.
    private func measure() -> Int {
        guard let bar = tabBar else { return 0 }
        return max(0, Int((bar.bounds.height - bar.safeAreaInsets.bottom).rounded()))
    }

    private func publishSize() {
        let size = measure()
        guard size > 0, size != lastSize else { return }
        lastSize = size
        notifyListeners("sizeChange", data: ["size": size])
    }

    /// Shows or hides the bar. It drops a little as it fades, as a bar
    /// leaving for a pushed page does; with Reduce Motion it fades only.
    private func show(_ visible: Bool, animated: Bool) {
        guard let bar = tabBar, visible != shown else { return }
        shown = visible
        bar.isUserInteractionEnabled = visible
        let still = UIAccessibility.isReduceMotionEnabled
        let settle = {
            bar.alpha = visible ? 1 : 0
            bar.transform = visible || still ? .identity : CGAffineTransform(translationX: 0, y: 12)
        }
        guard animated else {
            settle()
            bar.isHidden = !visible
            return
        }
        if visible {
            bar.isHidden = false
            if !still { bar.transform = CGAffineTransform(translationX: 0, y: 12) }
        }
        UIView.animate(
            withDuration: visible ? 0.24 : 0.18,
            delay: 0,
            options: [.beginFromCurrentState, .curveEaseOut, .allowUserInteraction],
            animations: settle
        ) { _ in
            if !self.shown { bar.isHidden = true }
        }
    }
}
