import UIKit
import WebKit

// Vanne en appli : Instagram en plein écran, avec le bloqueur de reels dedans.
// « -adresse » ne sert qu'aux essais automatiques.
let accueil = UserDefaults.standard.string(forKey: "adresse").flatMap(URL.init(string:)) ?? URL(string: "https://www.instagram.com/")!
let scriptEnLigne = URL(string: "https://vanne.nicolasgullon.fr/vanne.user.js")!

// Le script livré avec l'appli, ou la dernière version prise sur le site de Nicolas.
enum Script {
    static var copie: URL {
        let dossier = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        try? FileManager.default.createDirectory(at: dossier, withIntermediateDirectories: true)
        return dossier.appendingPathComponent("vanne.user.js")
    }

    static func version(_ texte: String) -> [Int] {
        for ligne in texte.split(separator: "\n").prefix(20) where ligne.contains("@version") {
            let numero = ligne.split(separator: " ").last ?? ""
            return numero.split(separator: ".").compactMap { Int($0.trimmingCharacters(in: .whitespaces)) }
        }
        return []
    }

    static func texte() -> String {
        let livre = Bundle.main.url(forResource: "vanne.user", withExtension: "js").flatMap { try? String(contentsOf: $0, encoding: .utf8) } ?? ""
        guard let recu = try? String(contentsOf: copie, encoding: .utf8) else { return livre }
        return version(livre).lexicographicallyPrecedes(version(recu)) ? recu : livre
    }

    // Une nouvelle version sert au prochain lancement.
    static func mettreAJour() {
        let demande = URLRequest(url: scriptEnLigne, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
        URLSession.shared.dataTask(with: demande) { donnees, reponse, _ in
            guard let donnees = donnees, (reponse as? HTTPURLResponse)?.statusCode == 200,
                  let texte = String(data: donnees, encoding: .utf8),
                  texte.hasPrefix("// ==UserScript=="), !version(texte).isEmpty else { return }
            try? texte.write(to: copie, atomically: true, encoding: .utf8)
        }.resume()
    }
}

final class Ecran: UIViewController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    private var page: WKWebView!
    private let bleu = UIColor(red: 0x14 / 255, green: 0x30 / 255, blue: 0x7e / 255, alpha: 1)
    private var porteFermee = false {
        didSet {
            view.backgroundColor = porteFermee ? bleu : fond
            setNeedsStatusBarAppearanceUpdate()
        }
    }
    override var preferredStatusBarStyle: UIStatusBarStyle { porteFermee ? .lightContent : .default }

    // Messages du bloqueur : la plaque bleue est là, elle est partie, ou la dose commence.
    func userContentController(_ controleur: WKUserContentController, didReceive message: WKScriptMessage) {
        switch message.body as? String {
        case "fermee": porteFermee = true
        case "levee": porteFermee = false
        case "dose": UIImpactFeedbackGenerator(style: .heavy).impactOccurred()
        default: break
        }
    }

    // Une nouvelle page repart sans plaque ; le bloqueur la remet s'il faut.
    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) { porteFermee = false }

    private let fond = UIColor { $0.userInterfaceStyle == .dark ? UIColor(red: 0.047, green: 0.063, blue: 0.078, alpha: 1) : .white }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = fond

        let reglages = WKWebViewConfiguration()
        reglages.allowsInlineMediaPlayback = true
        reglages.mediaTypesRequiringUserActionForPlayback = []
        reglages.websiteDataStore = .default() // on reste connecté
        // Le script tourne à part de la page, comme dans une extension Safari.
        if UserDefaults.standard.string(forKey: "sans") == nil { reglages.userContentController.addUserScript(WKUserScript(
            source: Script.texte(), injectionTime: .atDocumentStart, forMainFrameOnly: true, in: .world(name: "vanne"))) }

        reglages.userContentController.add(self, contentWorld: .world(name: "vanne"), name: "vanne")

        page = WKWebView(frame: .zero, configuration: reglages)
        page.navigationDelegate = self
        page.uiDelegate = self
        page.allowsBackForwardNavigationGestures = true
        page.isOpaque = false
        page.backgroundColor = fond
        page.scrollView.backgroundColor = fond
        page.scrollView.contentInsetAdjustmentBehavior = .never
        let v = UIDevice.current.systemVersion.split(separator: ".").first.map(String.init) ?? "18"
        page.customUserAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/\(v).0 Mobile/15E148 Safari/604.1"

        page.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(page)
        NSLayoutConstraint.activate([
            page.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            page.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            page.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            page.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor)
        ])

        let tirer = UIRefreshControl()
        tirer.addTarget(self, action: #selector(recharger(_:)), for: .valueChanged)
        page.scrollView.refreshControl = tirer

        page.load(URLRequest(url: accueil))
        Script.mettreAJour()
    }

    @objc private func recharger(_ tirer: UIRefreshControl) {
        if page.url == nil { page.load(URLRequest(url: accueil)) } else { page.reload() }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { tirer.endRefreshing() }
    }

    private func chezInstagram(_ url: URL) -> Bool {
        guard let hote = url.host?.lowercased() else { return true }
        return ["instagram.com", "facebook.com", "meta.com", "accountscenter.instagram.com"].contains { hote == $0 || hote.hasSuffix("." + $0) }
    }

    // Les liens vers d'autres sites s'ouvrent dans Safari.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        print("NAV", action.navigationType.rawValue, action.targetFrame?.isMainFrame ?? true, url.absoluteString.prefix(160)); fflush(stdout)
        let principal = action.targetFrame?.isMainFrame ?? true
        if !principal || ["about", "blob", "data"].contains(url.scheme ?? "") { decisionHandler(.allow); return }
        if url.scheme == "https", chezInstagram(url) || url.host == "l.instagram.com" {
            decisionHandler(.allow)
            return
        }
        if url.scheme == "https" || url.scheme == "http" { UIApplication.shared.open(url) }
        decisionHandler(.cancel) // et les liens « ouvrir dans l'appli » sont ignorés
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        guard let url = action.request.url else { return nil }
        if chezInstagram(url), url.host != "l.instagram.com" { webView.load(action.request) } else { UIApplication.shared.open(url) }
        return nil
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { print("PROCESSUS MORT"); fflush(stdout); webView.reload() }
    func webView(_ webView: WKWebView, decidePolicyFor r: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if r.isForMainFrame { print("REPONSE", (r.response as? HTTPURLResponse)?.statusCode ?? 0, r.response.url?.absoluteString.prefix(120) ?? "", r.response.expectedContentLength); fflush(stdout) }
        decisionHandler(.allow)
    }
    func webView(_ webView: WKWebView, didFinish n: WKNavigation!) {
        print("CHARGE", webView.url?.absoluteString ?? ""); fflush(stdout)
        for t in [5.0, 20, 45] { DispatchQueue.main.asyncAfter(deadline: .now() + t) {
            webView.evaluateJavaScript("JSON.stringify([location.href,document.title,document.body?document.body.innerText.slice(0,200):'',document.querySelectorAll('*').length,document.documentElement.getAttribute('data-vanne-ferme')])") { r, e in print("PAGE", t, r ?? "", e ?? ""); fflush(stdout) } } }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        let code = (error as NSError).code
        guard { print("ECHEC", error); fflush(stdout); return true }() && code == NSURLErrorNotConnectedToInternet || code == NSURLErrorTimedOut || code == NSURLErrorCannotFindHost else { return }
        let boite = UIAlertController(title: "Pas de connexion", message: "Instagram ne répond pas.", preferredStyle: .alert)
        boite.addAction(UIAlertAction(title: "Réessayer", style: .default) { _ in webView.load(URLRequest(url: accueil)) })
        present(boite, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let boite = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        boite.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        present(boite, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let boite = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        boite.addAction(UIAlertAction(title: "Annuler", style: .cancel) { _ in completionHandler(false) })
        boite.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        present(boite, animated: true)
    }
}

final class Appli: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let fenetre = UIWindow(frame: UIScreen.main.bounds)
        fenetre.rootViewController = Ecran()
        fenetre.makeKeyAndVisible()
        window = fenetre
        return true
    }
}

UIApplicationMain(CommandLine.argc, CommandLine.unsafeArgv, nil, NSStringFromClass(Appli.self))
